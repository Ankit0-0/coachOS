import { Prisma, type CheckIn, type MacroSource, type MealMacros, type Plan, type PlanAssignment } from "@prisma/client";
import { z } from "zod";

import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import { assertAiConsent, hasAiConsent } from "../../utils/ai-consent.js";
import { dateKeyOf, parseDateKey, type DateKey } from "../../utils/calendar.js";
import { findAcceptedInvite } from "../../utils/coach-access.js";
import { assertCoachApproved } from "../../utils/coach-approval.js";
import { getAiProvider } from "../ai/index.js";
import { normalizePlanContent, type DietContent, type MacroValues, type Meal } from "../plan/content.js";
import { mealMacrosSchema } from "../plan/schemas.js";
import { assignmentOn, cycleStartDate, resolveDayIndex } from "../plan/schedule.js";
import { getObjectBytes, isOwnedKey } from "../upload/service.js";
import { lookUpItem, lookUpStoredItem, scaleMacros, sumMacros, ZERO_MACROS, type LookedUpItem } from "./lookup.js";
import { parseLabels } from "./parse.js";

/** Photos past this aren't sent anywhere. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PORTION = 1.5;
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

type AssignmentWithPlan = PlanAssignment & { plan: Plan };

/** One row of the "how was this worked out" sheet. */
export type BreakdownRow = {
  food: string;
  grams: number | null;
  matchedName: string | null;
  portionEaten: number;
  kcal: number;
  proteinG: number;
  fatG: number;
  carbG: number;
};

// --- Stage 1 and 2: the plan builder ---------------------------------

export type ParsedMeal = {
  label: string;
  items: LookedUpItem[];
  /** The sum of the items the table knew; null when it knew none. */
  macros: MacroValues | null;
  /** False when any item "needs a number". */
  complete: boolean;
};

/** Labels to items to macros. Writes nothing. */
export async function parseMeals(coachId: string, labels: string[]): Promise<ParsedMeal[]> {
  await assertCoachApproved(coachId);
  const allowAi = await hasAiConsent(coachId);
  const unique = [...new Set(labels)];
  const parsed = await parseLabels(unique, { allowAi });
  const byLabel = new Map(
    unique.map((label, index) => {
      const items = (parsed[index] ?? []).map(lookUpItem);
      const total = sumMacros(items.map((item) => item.macros));
      // A total the plan couldn't store is left for the coach to type.
      const macros = total && mealMacrosSchema.safeParse(total).success ? total : null;
      return [
        label,
        {
          label,
          items,
          macros,
          complete: macros !== null && items.length > 0 && items.every((item) => item.macros !== null),
        },
      ] as const;
    }),
  );
  return labels.map((label) => byLabel.get(label) ?? { label, items: [], macros: null, complete: false });
}

// --- Shared: which meals a date had, and what was eaten ---------------

function dietDayMeals(assignment: AssignmentWithPlan, date: DateKey): Meal[] {
  if (assignment.plan.type !== "DIET") return [];
  const content = normalizePlanContent("DIET", assignment.plan.content) as DietContent;
  const dayIndex = resolveDayIndex(date, cycleStartDate(assignment), content.days.length);
  return content.days[dayIndex]?.meals ?? [];
}

function photoKeyOf(checkIn: CheckIn | null, mealItemId: string): string | null {
  const keys = checkIn?.photoKeys;
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) return null;
  const key = (keys as Record<string, unknown>)[mealItemId];
  return typeof key === "string" && key.length > 0 ? key : null;
}

function macrosOf(row: MealMacros): MacroValues {
  return { kcal: row.kcal, proteinG: row.proteinG, fatG: row.fatG, carbG: row.carbG, fibreG: row.fibreG };
}

function readBreakdown(value: unknown): BreakdownRow[] | null {
  return Array.isArray(value) ? (value as BreakdownRow[]) : null;
}

export function serializeMealMacros(row: MealMacros) {
  return {
    id: row.id,
    checkInId: row.checkInId,
    mealItemId: row.mealItemId,
    ...macrosOf(row),
    source: row.source,
    breakdown: readBreakdown(row.breakdown),
    updatedAt: row.updatedAt,
  };
}

/**
 * A day's targets and what was eaten. A meal counts as eaten from its stored
 * row (estimate or coach), else at its planned macros once ticked off.
 */
function buildDay(
  assignment: AssignmentWithPlan,
  date: DateKey,
  checkIn: (CheckIn & { mealMacros: MealMacros[] }) | null,
) {
  const completed = new Set(checkIn?.completedItemIds ?? []);
  const rows = new Map((checkIn?.mealMacros ?? []).map((row) => [row.mealItemId, row]));

  const meals = dietDayMeals(assignment, date).map((meal) => {
    const row = rows.get(meal.id);
    const planned = meal.macros ?? null;
    const isDone = completed.has(meal.id);
    const eaten = row ? macrosOf(row) : isDone && planned ? planned : null;
    const source: MacroSource | null = row ? row.source : eaten ? "PLANNED" : null;
    return {
      mealItemId: meal.id,
      label: meal.label,
      planned,
      eaten,
      source,
      breakdown: row ? readBreakdown(row.breakdown) : null,
      completed: isDone,
      hasPhoto: photoKeyOf(checkIn, meal.id) !== null,
    };
  });

  const targets = sumMacros(meals.map((meal) => meal.planned));
  return {
    date,
    assignmentId: assignment.id,
    checkInId: checkIn?.id ?? null,
    targets,
    eaten: sumMacros(meals.map((meal) => meal.eaten)) ?? (targets ? ZERO_MACROS : null),
    meals,
  };
}

async function checkInWithMacros(assignmentId: string, date: DateKey) {
  return prisma.checkIn.findUnique({
    where: { assignmentId_date: { assignmentId, date: parseDateKey(date) } },
    include: { mealMacros: true },
  });
}

// --- Client --------------------------------------------------------

async function clientAssignment(clientId: string, assignmentId: string): Promise<AssignmentWithPlan> {
  const assignment = await prisma.planAssignment.findUnique({ where: { id: assignmentId }, include: { plan: true } });
  if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
  if (assignment.clientId !== clientId) throw new Error("FORBIDDEN");
  return assignment;
}

export async function getClientDay(clientId: string, input: { assignmentId: string; date: DateKey }) {
  const assignment = await clientAssignment(clientId, input.assignmentId);
  return buildDay(assignment, input.date, await checkInWithMacros(assignment.id, input.date));
}

const portionsSchema = z.object({
  items: z.array(z.object({ food: z.string(), portionEaten: z.number() })),
  notes: z.string(),
});

const PORTIONS_JSON_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: { food: { type: "string" }, portionEaten: { type: "number" } },
        required: ["food", "portionEaten"],
        additionalProperties: false,
      },
    },
    notes: { type: "string" },
  },
  required: ["items", "notes"],
  additionalProperties: false,
};

const PORTIONS_SYSTEM_PROMPT = [
  "You compare a photo of a meal with the portions a fitness coach planned for it.",
  "For each planned item, in the order given, say how much of the described portion the photo shows:",
  "1 means the portion described, 0.5 half of it, 0 none of it, up to 1.5 for clearly more.",
  "Judge portions only. Never estimate calories or nutrients, and never give advice.",
  "If an item can't be judged from the photo, answer 1 for it.",
  "Keep notes to one short sentence about what you could see.",
].join("\n");

/** A unit the photo is judged against: an item the table knew, or the whole meal. */
type Portion = { food: string; describedAs: string; grams: number | null; matchedName: string | null; macros: MacroValues };

function portionsOf(meal: Meal & { macros: MacroValues }): Portion[] {
  const items = (meal.items ?? [])
    .map(lookUpStoredItem)
    .filter((item): item is LookedUpItem & { macros: MacroValues } => item.macros !== null)
    .map((item) => ({
      food: item.food,
      describedAs: `${item.quantity} ${item.unit} ${item.food}`,
      grams: item.grams,
      matchedName: item.matchedName,
      macros: item.macros,
    }));
  return items.length > 0
    ? items
    : [{ food: meal.label, describedAs: meal.label, grams: null, matchedName: null, macros: meal.macros }];
}

/**
 * Portion fractions times the planned macros, rescaled so 1.0 everywhere is
 * exactly the coach's totals, even where the coach adjusted them by hand.
 */
function eatenFrom(meal: Meal & { macros: MacroValues }, portions: Portion[], fractions: number[]) {
  const itemsTotal = sumMacros(portions.map((portion) => portion.macros)) ?? ZERO_MACROS;
  const keys = ["kcal", "proteinG", "fatG", "carbG", "fibreG"] as const;
  const eatenEach = portions.map((portion, index) => {
    const fraction = fractions[index] ?? 1;
    const value = { ...ZERO_MACROS };
    for (const key of keys) {
      const ratio = itemsTotal[key] > 0 ? meal.macros[key] / itemsTotal[key] : 0;
      value[key] = portion.macros[key] * fraction * ratio;
    }
    return scaleMacros(value, 1);
  });
  const rows: BreakdownRow[] = portions.map((portion, index) => {
    const { kcal, proteinG, fatG, carbG } = eatenEach[index] ?? ZERO_MACROS;
    return {
      food: portion.food,
      grams: portion.grams,
      matchedName: portion.matchedName,
      portionEaten: fractions[index] ?? 1,
      kcal,
      proteinG,
      fatG,
      carbG,
    };
  });
  return { eaten: sumMacros(eatenEach) ?? ZERO_MACROS, rows };
}

/** Stage 3, or null when the photo couldn't be judged. Never throws for a provider failure. */
async function judgePortions(key: string, portions: Portion[]): Promise<number[] | null> {
  const provider = getAiProvider();
  if (!provider.supportsImages) return null;

  let photo: { contentType: string; bytes: Buffer };
  try {
    photo = await getObjectBytes(key, MAX_PHOTO_BYTES);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "UNKNOWN";
    getLogger().warn({ key, reason }, "estimateMeal: photo not read — falling back to planned macros");
    return null;
  }
  if (!PHOTO_TYPES.has(photo.contentType)) return null;

  const result = await provider.complete(
    {
      system: PORTIONS_SYSTEM_PROMPT,
      user: ["Planned items:", ...portions.map((portion, index) => `${index + 1}. ${portion.describedAs}`)].join("\n"),
      schema: PORTIONS_JSON_SCHEMA,
      images: [{ contentType: photo.contentType, base64: photo.bytes.toString("base64") }],
      maxOutputTokens: 2048,
    },
    (value) => {
      const parsed = portionsSchema.parse(value);
      if (parsed.items.length !== portions.length) throw new Error("item count mismatch");
      return parsed.items.map((item) => item.portionEaten);
    },
  );
  if (result.status !== "ok") return null;
  return result.data.map((value) => (Number.isFinite(value) ? Math.min(MAX_PORTION, Math.max(0, value)) : 1));
}

/**
 * Estimates one eaten meal from the photo already on the check-in. Only on an
 * explicit call: never from the check-in save, which must stay fast.
 */
export async function estimateMeal(clientId: string, input: { assignmentId: string; date: DateKey; mealItemId: string }) {
  await assertAiConsent(clientId);
  const assignment = await clientAssignment(clientId, input.assignmentId);
  const meal = dietDayMeals(assignment, input.date).find((candidate) => candidate.id === input.mealItemId);
  if (!meal) throw new Error("MEAL_NOT_FOUND");
  if (!meal.macros) throw new Error("NO_PLANNED_MACROS");
  const planned = { ...meal, macros: meal.macros };

  const checkIn = await checkInWithMacros(assignment.id, input.date);
  const key = photoKeyOf(checkIn, meal.id);
  if (!checkIn || !key) throw new Error("NO_PHOTO");
  if (!isOwnedKey(key, clientId)) throw new Error("FORBIDDEN_KEY");

  // The coach's numbers are final.
  const existing = checkIn.mealMacros.find((row) => row.mealItemId === meal.id);
  if (existing?.source === "COACH") return serializeMealMacros(existing);

  const portions = portionsOf(planned);
  const fractions = await judgePortions(key, portions);
  const { eaten, rows } = eatenFrom(planned, portions, fractions ?? portions.map(() => 1));
  const source: MacroSource = fractions ? "ESTIMATED" : "PLANNED";

  const data = { ...eaten, source, breakdown: rows };
  const row = await prisma.mealMacros.upsert({
    where: { checkInId_mealItemId: { checkInId: checkIn.id, mealItemId: meal.id } },
    update: data,
    create: { checkInId: checkIn.id, mealItemId: meal.id, ...data },
  });
  getLogger().info({ checkInId: checkIn.id, mealItemId: meal.id, source }, "estimateMeal: meal macros saved");
  return serializeMealMacros(row);
}

// --- Coach ---------------------------------------------------------

export async function getCoachDay(
  coachId: string,
  input: { clientId: string; date: DateKey; assignmentId?: string | undefined },
) {
  await assertCoachApproved(coachId);
  if (!(await findAcceptedInvite(coachId, input.clientId))) {
    getLogger().warn({ coachId, clientId: input.clientId }, "getCoachDay: rejected — not this coach's client");
    throw new Error("NOT_YOUR_CLIENT");
  }

  let assignment: AssignmentWithPlan | null;
  if (input.assignmentId) {
    assignment = await prisma.planAssignment.findUnique({ where: { id: input.assignmentId }, include: { plan: true } });
    if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
    if (assignment.clientId !== input.clientId || assignment.coachId !== coachId) throw new Error("FORBIDDEN");
  } else {
    const diet = await prisma.planAssignment.findMany({
      where: { clientId: input.clientId, coachId, plan: { type: "DIET" } },
      include: { plan: true },
      orderBy: { assignedAt: "asc" },
    });
    assignment = diet.length > 0 ? assignmentOn(diet, input.date) : null;
  }
  if (!assignment) return null;
  return buildDay(assignment, input.date, await checkInWithMacros(assignment.id, input.date));
}

/** The coach's own numbers for an eaten meal. Final: later estimates leave them alone. */
export async function setCoachMacros(
  coachId: string,
  params: { checkInId: string; mealItemId: string },
  macros: MacroValues,
) {
  await assertCoachApproved(coachId);
  const checkIn = await prisma.checkIn.findUnique({
    where: { id: params.checkInId },
    include: { assignment: { include: { plan: true } } },
  });
  if (!checkIn) throw new Error("CHECK_IN_NOT_FOUND");
  const { assignment } = checkIn;
  if (!(await findAcceptedInvite(coachId, assignment.clientId))) {
    getLogger().warn({ coachId, clientId: assignment.clientId }, "setCoachMacros: rejected — not this coach's client");
    throw new Error("NOT_YOUR_CLIENT");
  }
  if (assignment.coachId !== coachId) throw new Error("FORBIDDEN");

  const meals = dietDayMeals(assignment, dateKeyOf(checkIn.date));
  if (!meals.some((meal) => meal.id === params.mealItemId)) throw new Error("MEAL_NOT_FOUND");

  const data = { ...macros, source: "COACH" as const, breakdown: Prisma.DbNull };
  const row = await prisma.mealMacros.upsert({
    where: { checkInId_mealItemId: { checkInId: checkIn.id, mealItemId: params.mealItemId } },
    update: data,
    create: { checkInId: checkIn.id, mealItemId: params.mealItemId, ...data },
  });
  getLogger().info({ coachId, checkInId: checkIn.id, mealItemId: params.mealItemId }, "setCoachMacros: coach set meal macros");
  return serializeMealMacros(row);
}
