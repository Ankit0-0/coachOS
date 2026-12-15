import type { MacroValues, MealItem } from "../plan/content.js";
import { findFood, foodByCode, macrosFor, type FoodMatch } from "./food-table.js";
import { toGrams, MEASURE_UNITS, type MeasureUnit } from "./household-measures.js";
import type { ParsedItem } from "./parse.js";

/** An item with what the table said about it; `macros` is null where it had no answer. */
export type LookedUpItem = MealItem & { matchedName: string | null; macros: MacroValues | null };

export const ZERO_MACROS: MacroValues = { kcal: 0, proteinG: 0, fatG: 0, carbG: 0, fibreG: 0 };

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Grains and pulses measured by the katori or cup are cooked, and the table is
 * raw: a cup of rice would read about three times too high. Those need a number.
 */
const RAW_ONLY_GROUPS = new Set(["Cereals and Millets", "Grain Legumes"]);
const VOLUME_UNITS = new Set(["katori", "ml"]);
const MAX_ITEM_GRAMS = 10_000;

function macrosForItem(match: FoodMatch | null, grams: number | null, unit: string): MacroValues | null {
  if (!match || grams === null) return null;
  if (VOLUME_UNITS.has(unit) && RAW_ONLY_GROUPS.has(match.group)) return null;
  return macrosFor(match, grams);
}

export function addMacros(a: MacroValues, b: MacroValues): MacroValues {
  return {
    kcal: Math.round(a.kcal + b.kcal),
    proteinG: round1(a.proteinG + b.proteinG),
    fatG: round1(a.fatG + b.fatG),
    carbG: round1(a.carbG + b.carbG),
    fibreG: round1(a.fibreG + b.fibreG),
  };
}

export function scaleMacros(value: MacroValues, factor: number): MacroValues {
  return {
    kcal: Math.round(value.kcal * factor),
    proteinG: round1(value.proteinG * factor),
    fatG: round1(value.fatG * factor),
    carbG: round1(value.carbG * factor),
    fibreG: round1(value.fibreG * factor),
  };
}

/** The sum of whatever is known, or null when nothing is. */
export function sumMacros(values: (MacroValues | null | undefined)[]): MacroValues | null {
  const known = values.filter((value): value is MacroValues => Boolean(value));
  return known.length > 0 ? known.reduce(addMacros, ZERO_MACROS) : null;
}

function isMeasureUnit(unit: string): unit is MeasureUnit {
  return (MEASURE_UNITS as readonly string[]).includes(unit);
}

/** Stage 2: grams from the household measures, then the composition table. Deterministic. */
export function lookUpItem(item: ParsedItem): LookedUpItem {
  const weighed = toGrams(item.quantity, item.unit, item.food);
  // A plan stores at most 10 kg an item (`mealItemSchema`); past that it needs a number.
  const grams = weighed !== null && weighed <= MAX_ITEM_GRAMS ? weighed : null;
  const match = findFood(item.food);
  return {
    food: item.food,
    quantity: item.quantity,
    unit: item.unit,
    grams,
    matchedCode: match?.code ?? null,
    matchedName: match?.name ?? null,
    macros: macrosForItem(match, grams, item.unit),
  };
}

/** The same for an item stored in a plan, trusting its stored grams and code. */
export function lookUpStoredItem(item: MealItem): LookedUpItem {
  const match = item.matchedCode ? foodByCode(item.matchedCode) : null;
  const grams = item.grams ?? (isMeasureUnit(item.unit) ? toGrams(item.quantity, item.unit, item.food) : null);
  return {
    ...item,
    grams,
    matchedName: match?.name ?? null,
    macros: macrosForItem(match, grams, item.unit),
  };
}
