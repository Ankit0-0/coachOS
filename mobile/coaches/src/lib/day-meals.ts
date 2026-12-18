import { readMacros, summariseDay, type Macros, type MacroSource, type MealMacrosRow } from '@/lib/macros';

export type DayMeal = {
  mealItemId: string;
  label: string;
  planned: Macros | null;
  /** The stored row (photo estimate or the coach's numbers), else the plan's once ticked, else null. */
  eaten: Macros | null;
  /** Null when nothing is stored for the meal. */
  source: MacroSource | null;
  ticked: boolean;
};

export type DayMeals = {
  checkInId: string;
  /** Null when no meal of the day has numbers. */
  totals: { planned: Macros; eaten: Macros } | null;
  meals: DayMeal[];
};

type DietEntry = { type: 'WORKOUT' | 'DIET'; isRestDay: boolean; content: unknown };
type DietCheckIn = { id: string; completedItemIds: string[]; mealMacros?: MealMacrosRow[] };

function mealsOf(content: unknown): { id: string; label: string; macros: Macros | null }[] {
  const meals = content && typeof content === 'object' ? (content as { meals?: unknown }).meals : null;
  if (!Array.isArray(meals)) return [];
  return meals.flatMap((meal) => {
    if (!meal || typeof meal !== 'object' || typeof (meal as { id?: unknown }).id !== 'string') return [];
    const { id, label, macros } = meal as { id: string; label?: unknown; macros?: unknown };
    return [{ id, label: typeof label === 'string' && label ? label : 'Meal', macros: readMacros(macros) }];
  });
}

/**
 * What each of a day's planned meals came to, for a diet day with a check-in;
 * null otherwise. Counted as on the client's ring: a stored row wins, and a
 * ticked meal without one counts at its planned numbers.
 */
export function dayMeals(entry: DietEntry | undefined, checkIn: DietCheckIn | undefined): DayMeals | null {
  if (!entry || entry.type !== 'DIET' || entry.isRestDay || !checkIn) return null;
  const meals = mealsOf(entry.content);
  const rows = checkIn.mealMacros ?? [];
  const byMeal = new Map(rows.map((row) => [row.mealItemId, row]));
  const ticked = new Set(checkIn.completedItemIds);
  return {
    checkInId: checkIn.id,
    totals: summariseDay(meals, checkIn.completedItemIds, rows),
    meals: meals.map((meal) => {
      const row = byMeal.get(meal.id);
      const done = ticked.has(meal.id);
      return {
        mealItemId: meal.id,
        label: meal.label,
        planned: meal.macros,
        eaten: row ? readMacros(row) : done ? meal.macros : null,
        source: row ? row.source : null,
        ticked: done,
      };
    }),
  };
}
