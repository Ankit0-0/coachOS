import { Prisma } from "@prisma/client";

import { prisma } from "../../config/prisma.config.js";
import { dateKeyOf, parseDateKey } from "../../utils/calendar.js";
import { normalizePlanContent } from "../plan/content.js";
import { getSignedReadUrl } from "../upload/service.js";

export type PhotoKind = "all" | "physique" | "meal";

export type GalleryPhoto = {
  /** Stable: `weight-<entryId>` or `checkin-<checkInId>-<mealId>`. */
  id: string;
  kind: "physique" | "meal";
  date: string;
  /** Signed, good for about an hour. */
  url: string;
  /** "62 kg" for a physique update, the meal's label for a meal photo. */
  title: string;
};

/** Where one source stopped. `meal` is set when a check-in's photos were cut off part-way. */
type Position = { date: string; id: string; meal?: string };

/** What the opaque cursor carries: how far each source has been read. */
type Cursor = { w?: Position; c?: Position };

type Candidate = { id: string; kind: "physique" | "meal"; date: string; key: string; title: string; position: Position };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function readPosition(value: unknown): Position | undefined | null {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object") return null;
  const { date, id, meal } = value as Record<string, unknown>;
  if (typeof date !== "string" || !DATE_PATTERN.test(date) || typeof id !== "string" || !id) return null;
  if (meal !== undefined && typeof meal !== "string") return null;
  return meal === undefined ? { date, id } : { date, id, meal };
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

/** Null when the cursor wasn't one this route handed out. */
export function decodeCursor(value: string): Cursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const w = readPosition((parsed as Record<string, unknown>).w);
    const c = readPosition((parsed as Record<string, unknown>).c);
    if (w === null || c === null) return null;
    return { ...(w ? { w } : {}), ...(c ? { c } : {}) };
  } catch {
    return null;
  }
}

/** Newest first; on the same date a physique update before meals, then by id. */
function compare(a: Candidate, b: Candidate): number {
  if (a.date !== b.date) return a.date > b.date ? -1 : 1;
  if (a.kind !== b.kind) return a.kind === "physique" ? -1 : 1;
  return 0;
}

/** Rows strictly after `after` in (date desc, id desc), or from the top. */
function afterPosition(after: Position | undefined, inclusive: boolean) {
  if (!after) return {};
  const date = parseDateKey(after.date);
  return { OR: [{ date: { lt: date } }, { date, id: inclusive ? { lte: after.id } : { lt: after.id } }] };
}

async function physiqueAfter(clientId: string, after: Position | undefined, want: number): Promise<Candidate[]> {
  const rows = await prisma.weightEntry.findMany({
    where: { clientId, photoKey: { not: null }, ...afterPosition(after, false) },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: want,
    select: { id: true, date: true, weightKg: true, photoKey: true },
  });
  return rows.map((row) => {
    const date = dateKeyOf(row.date);
    return {
      id: `weight-${row.id}`,
      kind: "physique",
      date,
      key: row.photoKey as string,
      title: `${row.weightKg} kg`,
      position: { date, id: row.id },
    };
  });
}

/** The label of a meal in a diet plan, e.g. "Breakfast", or null if it can't be found. */
function mealLabel(plan: { type: string; content: unknown } | undefined, mealId: string): string | null {
  if (!plan || plan.type !== "DIET") return null;
  const content = normalizePlanContent("DIET", plan.content);
  // Any day of the cycle may own the id, and a photo outlives the day it was
  // taken on, so the whole plan is searched rather than one day of it.
  for (const day of content.days) {
    const meals = "meals" in day ? day.meals : [];
    const match = meals.find((meal) => meal.id === mealId);
    if (match) return match.label;
  }
  return null;
}

function photoKeysOf(value: unknown): [string, string][] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Meal photos after `after`. A check-in holds several, so rows are read until
 * `want` photos are found or the rows run out.
 */
async function mealsAfter(clientId: string, after: Position | undefined, want: number): Promise<Candidate[]> {
  const found: Candidate[] = [];
  let position = after;
  for (;;) {
    const rows = await prisma.checkIn.findMany({
      where: {
        assignment: { clientId },
        photoKeys: { not: Prisma.DbNull },
        // A check-in cut off part-way is read again for its remaining meals.
        ...afterPosition(position, position?.meal !== undefined),
      },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: want,
      select: { id: true, date: true, photoKeys: true, assignment: { select: { plan: { select: { type: true, content: true } } } } },
    });
    for (const row of rows) {
      const date = dateKeyOf(row.date);
      const skipThrough = row.id === position?.id ? position.meal : undefined;
      for (const [mealId, key] of photoKeysOf(row.photoKeys)) {
        if (skipThrough !== undefined && mealId <= skipThrough) continue;
        found.push({
          id: `checkin-${row.id}-${mealId}`,
          kind: "meal",
          date,
          key,
          title: mealLabel(row.assignment.plan, mealId) ?? "Meal",
          position: { date, id: row.id, meal: mealId },
        });
      }
    }
    const last = rows[rows.length - 1];
    if (found.length >= want || rows.length < want || !last) return found;
    position = { date: dateKeyOf(last.date), id: last.id };
  }
}

/** The page's last item from a source, as a fully read position for physique and a part-way one for meals. */
function lastPosition(page: Candidate[], kind: "physique" | "meal", previous: Position | undefined) {
  const last = page.filter((photo) => photo.kind === kind).at(-1);
  if (!last) return previous;
  return kind === "physique" ? { date: last.position.date, id: last.position.id } : last.position;
}

/**
 * One page of a client's photos, newest first. Only this page's photos are
 * signed. `nextCursor` is null when there is nothing older.
 */
export async function listClientPhotos(
  clientId: string,
  input: { kind: PhotoKind; cursor: Cursor; limit: number },
): Promise<{ photos: GalleryPhoto[]; nextCursor: string | null }> {
  // One more than a page from each, so whether more remain is known.
  const want = input.limit + 1;
  const [physique, meals] = await Promise.all([
    input.kind === "meal" ? [] : physiqueAfter(clientId, input.cursor.w, want),
    input.kind === "physique" ? [] : mealsAfter(clientId, input.cursor.c, want),
  ]);
  const merged = [...physique, ...meals].sort(compare);
  const page = merged.slice(0, input.limit);

  const signed = await Promise.all(
    page.map(async (photo) => {
      const url = await getSignedReadUrl(photo.key);
      return url ? [{ id: photo.id, kind: photo.kind, date: photo.date, url, title: photo.title }] : [];
    }),
  );

  const next: Cursor = {};
  const w = lastPosition(page, "physique", input.cursor.w);
  const c = lastPosition(page, "meal", input.cursor.c);
  if (w) next.w = w;
  if (c) next.c = c;
  return { photos: signed.flat(), nextCursor: merged.length > input.limit ? encodeCursor(next) : null };
}
