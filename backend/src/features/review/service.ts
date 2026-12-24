import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import * as messages from "../notification/messages.js";
import { nameOf, notifyInBackground } from "../notification/service.js";

/** How long a client must have been coached before they may rate. */
export const REVIEW_AFTER_DAYS = 7;
/** Below this many ratings, Explore shows "New coach" instead of stars. */
export const MIN_PUBLIC_RATINGS = 3;
const TOP_RATED_MIN_COUNT = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export type CoachBadge = "TOP_RATED" | "CERTIFIED" | "NEW_COACH" | "FREE_CALL";
export type RatingSummary = { count: number; sum: number };

/**
 * One decimal, cut rather than rounded so a rating is never shown higher than
 * it is: 4.66 reads 4.6. Integer maths, so 4.7 can't come out as 4.69999.
 */
export function averageOf(summary: RatingSummary): number | null {
  return summary.count === 0 ? null : Math.floor((10 * summary.sum) / summary.count) / 10;
}

/** The public rating: null until there are enough ratings to mean something. */
export function publicRating(summary: RatingSummary): { average: number; count: number } | null {
  const average = averageOf(summary);
  return summary.count >= MIN_PUBLIC_RATINGS && average !== null ? { average, count: summary.count } : null;
}

export function badgesFor(summary: RatingSummary, profile: { certifications: string[]; acceptsCallRequests: boolean }): CoachBadge[] {
  const badges: CoachBadge[] = [];
  // sum / count >= 4.5 on the exact average, not the shown one.
  if (summary.count >= TOP_RATED_MIN_COUNT && 2 * summary.sum >= 9 * summary.count) badges.push("TOP_RATED");
  if (profile.certifications.length > 0) badges.push("CERTIFIED");
  if (summary.count < MIN_PUBLIC_RATINGS) badges.push("NEW_COACH");
  if (profile.acceptsCallRequests) badges.push("FREE_CALL");
  return badges;
}

/** Count and star total per coach, in one grouped query. */
export async function ratingSummariesFor(coachIds: string[]): Promise<Map<string, RatingSummary>> {
  const groups = await prisma.coachReview.groupBy({
    by: ["coachId"],
    where: { coachId: { in: coachIds } },
    _count: { _all: true },
    _sum: { rating: true },
  });
  const summaries = new Map<string, RatingSummary>(coachIds.map((id) => [id, { count: 0, sum: 0 }]));
  for (const group of groups) summaries.set(group.coachId, { count: group._count._all, sum: group._sum.rating ?? 0 });
  return summaries;
}

/**
 * Only someone this coach has actually coached, for at least a week: an
 * ACCEPTED or ENDED relationship that began that long ago.
 */
export async function canReview(clientId: string, coachId: string, now: Date = new Date()): Promise<boolean> {
  const invite = await prisma.coachClientInvite.findFirst({
    where: {
      coachId,
      clientId,
      status: { in: ["ACCEPTED", "ENDED"] },
      respondedAt: { lte: new Date(now.getTime() - REVIEW_AFTER_DAYS * DAY_MS) },
    },
    select: { id: true },
  });
  return invite !== null;
}

function serializeOwnReview(row: { rating: number; comment: string | null; createdAt: Date; updatedAt: Date }) {
  return { rating: row.rating, comment: row.comment, createdAt: row.createdAt, updatedAt: row.updatedAt };
}

export async function getOwnReview(clientId: string, coachId: string) {
  const [review, allowed] = await Promise.all([
    prisma.coachReview.findUnique({ where: { coachId_clientId: { coachId, clientId } } }),
    canReview(clientId, coachId),
  ]);
  return { review: review ? serializeOwnReview(review) : null, canReview: allowed };
}

/** Creates or replaces the client's rating. The coach hears about the first one only. */
export async function upsertReview(clientId: string, coachId: string, input: { rating: number; comment?: string | undefined }) {
  if (!(await canReview(clientId, coachId))) {
    getLogger().debug({ clientId, coachId }, "upsertReview: rejected — not coached by them long enough");
    throw new Error("REVIEW_NOT_ALLOWED");
  }
  const comment = input.comment ? input.comment : null;
  const existing = await prisma.coachReview.findUnique({ where: { coachId_clientId: { coachId, clientId } }, select: { id: true } });
  const review = await prisma.coachReview.upsert({
    where: { coachId_clientId: { coachId, clientId } },
    create: { coachId, clientId, rating: input.rating, comment },
    update: { rating: input.rating, comment },
  });
  getLogger().info({ clientId, coachId, first: !existing }, "upsertReview: rating saved");
  if (!existing) {
    notifyInBackground(async () => ({ userIds: [coachId], notification: messages.coachRated(await nameOf(clientId)) }));
  }
  return serializeOwnReview(review);
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/** Everything a coach's clients said, comments included: those are only for the coach. */
export async function listCoachReviews(coachId: string) {
  const rows = await prisma.coachReview.findMany({
    where: { coachId },
    include: { client: { select: { name: true } } },
    orderBy: { updatedAt: "desc" },
  });
  const summary = { count: rows.length, sum: rows.reduce((total, row) => total + row.rating, 0) };
  return {
    average: averageOf(summary),
    count: summary.count,
    reviews: rows.map((row) => ({
      id: row.id,
      clientFirstName: firstName(row.client.name),
      rating: row.rating,
      comment: row.comment,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  };
}
