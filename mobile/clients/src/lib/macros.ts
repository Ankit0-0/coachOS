/** Meal macros: sums, ring fractions and labels. Same file in both apps. */

import type { ThemeColor } from '@coachos/theme';

/** Grams, except kcal. */
export type Macros = { kcal: number; proteinG: number; fatG: number; carbG: number; fibreG: number };

/**
 * PLANNED: the coach's numbers as planned. ESTIMATED: adjusted from the
 * client's photo. COACH: the coach typed them in, final.
 */
export type MacroSource = 'PLANNED' | 'ESTIMATED' | 'COACH';

/** One food a meal label parsed into; `grams` and `matchedCode` are null where the table had no answer. */
export type MealItem = { food: string; quantity: number; unit: string; grams: number | null; matchedCode: string | null };

/** One row of the "how was this worked out" sheet. */
export type MacroBreakdownRow = {
  food: string;
  grams: number | null;
  matchedName: string | null;
  portionEaten: number;
  kcal: number;
  proteinG: number;
  fatG: number;
  carbG: number;
};

/** What a stored meal came to, as check-ins and the estimate route return it. */
export type MealMacrosRow = Macros & { mealItemId: string; source: MacroSource };

export type NutritionDayMeal = {
  mealItemId: string;
  label: string;
  planned: Macros | null;
  eaten: Macros | null;
  source: MacroSource | null;
  breakdown: MacroBreakdownRow[] | null;
  completed: boolean;
  hasPhoto: boolean;
};

export type NutritionDay = {
  date: string;
  assignmentId: string;
  checkInId: string | null;
  /** The day's planned totals; null when no meal has macros. */
  targets: Macros | null;
  eaten: Macros | null;
  meals: NutritionDayMeal[];
};

export const ZERO_MACROS: Macros = { kcal: 0, proteinG: 0, fatG: 0, carbG: 0, fibreG: 0 };

const round1 = (value: number) => Math.round(value * 10) / 10;

/** The sum of whatever is known, or null when nothing is. */
export function sumMacros(values: (Macros | null | undefined)[]): Macros | null {
  const known = values.filter((value): value is Macros => Boolean(value));
  if (known.length === 0) return null;
  return known.reduce(
    (total, value) => ({
      kcal: Math.round(total.kcal + value.kcal),
      proteinG: round1(total.proteinG + value.proteinG),
      fatG: round1(total.fatG + value.fatG),
      carbG: round1(total.carbG + value.carbG),
      fibreG: round1(total.fibreG + value.fibreG),
    }),
    ZERO_MACROS,
  );
}

/**
 * The day's planned and eaten totals from the plan's meals, the ticked ids
 * and any stored rows. A meal counts from its row (photo estimate or coach),
 * else at its planned macros once ticked. Null when no meal has macros.
 */
export function summariseDay(
  meals: { id: string; macros?: Macros | null }[],
  completedItemIds: readonly string[],
  rows: readonly MealMacrosRow[] = [],
): { planned: Macros; eaten: Macros } | null {
  const planned = sumMacros(meals.map((meal) => meal.macros));
  if (!planned) return null;
  const done = new Set(completedItemIds);
  const byMeal = new Map(rows.map((row) => [row.mealItemId, row]));
  const eaten = sumMacros(
    meals.map((meal) => {
      const row = byMeal.get(meal.id);
      if (row) return row;
      return done.has(meal.id) ? (meal.macros ?? null) : null;
    }),
  );
  return { planned, eaten: eaten ?? ZERO_MACROS };
}

/** Eaten over planned. Over 1 is allowed: the ring shows full, never a warning. */
export function macroFraction(eaten: number, planned: number): number {
  return planned > 0 && Number.isFinite(eaten) ? Math.max(0, eaten / planned) : 0;
}

/** "1,840", the Indian grouping, without relying on Intl being present. */
export function formatAmount(value: number): string {
  const digits = String(Math.round(Math.abs(value)));
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return rest ? `${rest},${lastThree}` : lastThree;
}

export type MacroKey = 'kcal' | 'proteinG' | 'carbG' | 'fatG' | 'fibreG';

const NAMES: Record<MacroKey, { unit: string; name: string }> = {
  kcal: { unit: 'kcal', name: '' },
  proteinG: { unit: 'g', name: 'protein' },
  carbG: { unit: 'g', name: 'carbs' },
  fatG: { unit: 'g', name: 'fat' },
  fibreG: { unit: 'g', name: 'fibre' },
};

/** "128 / 150 g protein", "1,840 / 2,000 kcal". Neutral whichever is bigger. */
export function eatenOfPlannedLabel(key: MacroKey, eaten: number, planned: number): string {
  const { unit, name } = NAMES[key];
  return `${formatAmount(eaten)} / ${formatAmount(planned)} ${unit}${name ? ` ${name}` : ''}`;
}

/** "420 kcal · 30 g protein · 40 g carbs · 12 g fat". */
export function macroLine(value: Macros): string {
  return [
    `${formatAmount(value.kcal)} kcal`,
    `${formatAmount(value.proteinG)} g protein`,
    `${formatAmount(value.carbG)} g carbs`,
    `${formatAmount(value.fatG)} g fat`,
  ].join(' · ');
}

/** One colour per macro, the same wherever a ring is drawn. Over target keeps it. */
export const MACRO_RING_COLORS: Record<'proteinG' | 'carbG' | 'fatG', ThemeColor> = {
  proteinG: 'chartDiet',
  carbG: 'chartWorkout',
  fatG: 'chartAxis',
};

/** Protein, carbs and fat as rings for `MacroRing`, outermost first. */
export function macroRingValues(
  eaten: Macros,
  planned: Macros,
): { key: MacroKey; label: string; value: number; color: ThemeColor }[] {
  return (['proteinG', 'carbG', 'fatG'] as const).map((key) => ({
    key,
    label: NAMES[key].name.charAt(0).toUpperCase() + NAMES[key].name.slice(1),
    value: macroFraction(eaten[key], planned[key]),
    color: MACRO_RING_COLORS[key],
  }));
}

/** One sentence for a screen reader: "Eaten 1,200 of 2,000 kcal; protein 80 of 150 g; …". */
export function macroSummary(eaten: Macros, planned: Macros): string {
  const parts = (['proteinG', 'carbG', 'fatG'] as const).map(
    (key) => `${NAMES[key].name} ${formatAmount(eaten[key])} of ${formatAmount(planned[key])} g`,
  );
  return `Eaten ${formatAmount(eaten.kcal)} of ${formatAmount(planned.kcal)} kcal; ${parts.join('; ')}`;
}

/** The most a plan or a coach's correction may hold, as the API checks it. */
export const MACRO_LIMITS: Record<MacroKey, number> = {
  kcal: 10_000,
  proteinG: 2_000,
  fatG: 2_000,
  carbG: 2_000,
  fibreG: 2_000,
};

/** A macro typed by a coach: a number from 0 to `max`, or null when it isn't one. */
export function parseMacroInput(text: string, max = MACRO_LIMITS.kcal): number | null {
  const trimmed = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value <= max ? round1(value) : null;
}

/** The order the five fields are typed in, with their labels. */
export const MACRO_FIELDS: { key: MacroKey; label: string }[] = [
  { key: 'kcal', label: 'kcal' },
  { key: 'proteinG', label: 'Protein (g)' },
  { key: 'carbG', label: 'Carbs (g)' },
  { key: 'fatG', label: 'Fat (g)' },
  { key: 'fibreG', label: 'Fibre (g)' },
];

export type MacroInputs = Record<MacroKey, string>;

/** Text for the five fields; blank when there is nothing yet. */
export function macroInputsFrom(value: Macros | null | undefined): MacroInputs {
  const text = (amount: number | undefined) => (amount === undefined ? '' : String(amount));
  return {
    kcal: text(value?.kcal),
    proteinG: text(value?.proteinG),
    carbG: text(value?.carbG),
    fatG: text(value?.fatG),
    fibreG: text(value?.fibreG),
  };
}

/** The five fields as Macros, or the first one that isn't a usable number. A blank fibre counts as 0. */
export function macrosFromInputs(inputs: MacroInputs): { macros: Macros } | { invalid: MacroKey } {
  const read = (key: MacroKey) =>
    parseMacroInput(key === 'fibreG' && !inputs[key].trim() ? '0' : inputs[key], MACRO_LIMITS[key]);
  const kcal = read('kcal');
  const proteinG = read('proteinG');
  const carbG = read('carbG');
  const fatG = read('fatG');
  const fibreG = read('fibreG');
  if (kcal === null) return { invalid: 'kcal' };
  if (proteinG === null) return { invalid: 'proteinG' };
  if (carbG === null) return { invalid: 'carbG' };
  if (fatG === null) return { invalid: 'fatG' };
  if (fibreG === null) return { invalid: 'fibreG' };
  return { macros: { kcal, proteinG, fatG, carbG, fibreG } };
}

export function sameMacros(a: Macros | null | undefined, b: Macros | null | undefined): boolean {
  if (!a || !b) return a === b;
  return MACRO_FIELDS.every(({ key }) => a[key] === b[key]);
}

/** One item as a meal-label parse returns it, with what the table made of it. */
export type ParsedMealItem = MealItem & { matchedName: string | null; macros: Macros | null };

/**
 * The item as a plan stores it. A food the table matched but couldn't count
 * (a katori of raw-table rice) is stored unmatched, so it reads as needing a
 * number wherever the plan is opened.
 */
export function storedMealItem(item: ParsedMealItem): MealItem {
  return {
    food: item.food,
    quantity: item.quantity,
    unit: item.unit,
    grams: item.grams,
    matchedCode: item.macros ? item.matchedCode : null,
  };
}

/** The foods in a meal the table had no number for: "tofu, some salad". */
export function foodsNeedingNumbers(items: readonly MealItem[] | null | undefined): string[] {
  return (items ?? []).filter((item) => item.grams === null || item.matchedCode === null).map((item) => item.food);
}

/** A Macros value from the API, checked: all five finite numbers, or null. */
export function readMacros(value: unknown): Macros | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const keys = ['kcal', 'proteinG', 'fatG', 'carbG', 'fibreG'] as const;
  if (!keys.every((key) => typeof record[key] === 'number' && Number.isFinite(record[key]))) return null;
  return {
    kcal: record.kcal as number,
    proteinG: record.proteinG as number,
    fatG: record.fatG as number,
    carbG: record.carbG as number,
    fibreG: record.fibreG as number,
  };
}

/**
 * Whether a plan meal goes to the parser. Meals never worked out always do;
 * with `retry`, so do worked-out meals still missing a number. A meal whose
 * totals the coach typed (totals, no items) never does.
 */
export function shouldWorkOut(
  meal: { label: string; macros?: Macros | undefined; items?: readonly MealItem[] | undefined },
  retry: boolean,
): boolean {
  if (!meal.label.trim()) return false;
  if (!meal.macros && !meal.items) return true;
  if (!retry || !meal.items) return false;
  return !meal.macros || foodsNeedingNumbers(meal.items).length > 0;
}
