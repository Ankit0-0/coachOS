/**
 * Grams for the measures Indian coaches actually write. Approximations: the
 * composition table is per 100 g and nobody writes grams for a roti. Liquids
 * are taken at 1 g per ml.
 */
export const HOUSEHOLD_MEASURES = {
  /** 1 egg (medium). */
  egg: 50,
  /** 1 roti or chapati. */
  roti: 40,
  /** 1 katori, 150 ml. */
  katori: 150,
  /** 1 glass of milk, 200 ml. */
  glass: 200,
  /** 1 tbsp of oil or ghee. */
  tbspOil: 14,
  /** 1 tbsp of anything else, 15 ml. */
  tbsp: 15,
  tsp: 5,
  /** 1 slice of bread. */
  slice: 30,
  /** 1 scoop of whey. */
  scoop: 30,
} as const;

export const MEASURE_UNITS = ["g", "ml", "piece", "katori", "tbsp", "tsp", "slice", "scoop"] as const;
export type MeasureUnit = (typeof MEASURE_UNITS)[number];

const PIECE_GRAMS: { pattern: RegExp; grams: number }[] = [
  { pattern: /\beggs?\b/, grams: HOUSEHOLD_MEASURES.egg },
  { pattern: /\b(rotis?|chapatis?|chapatti?s?|phulkas?)\b/, grams: HOUSEHOLD_MEASURES.roti },
  { pattern: /\bbread\b/, grams: HOUSEHOLD_MEASURES.slice },
];

const FAT_FOODS = /\b(oil|ghee|butter)\b/;

/** Grams for a quantity of a food, or null when the unit can't be weighed ("1 piece" of an unknown thing). */
export function toGrams(quantity: number, unit: MeasureUnit, food: string): number | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  const name = food.toLowerCase();
  let grams: number | null;
  switch (unit) {
    case "g":
    case "ml":
      grams = quantity;
      break;
    case "katori":
      grams = quantity * HOUSEHOLD_MEASURES.katori;
      break;
    case "tbsp":
      grams = quantity * (FAT_FOODS.test(name) ? HOUSEHOLD_MEASURES.tbspOil : HOUSEHOLD_MEASURES.tbsp);
      break;
    case "tsp":
      grams = quantity * HOUSEHOLD_MEASURES.tsp;
      break;
    case "slice":
      grams = quantity * HOUSEHOLD_MEASURES.slice;
      break;
    case "scoop":
      grams = quantity * HOUSEHOLD_MEASURES.scoop;
      break;
    case "piece": {
      const known = PIECE_GRAMS.find((entry) => entry.pattern.test(name));
      grams = known ? quantity * known.grams : null;
      break;
    }
  }
  return grams === null ? null : Math.round(grams * 10) / 10;
}
