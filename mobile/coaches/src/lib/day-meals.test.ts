import { describe, expect, it } from 'vitest';

import { dayMeals } from '@/lib/day-meals';

const oats = { kcal: 300, proteinG: 10, fatG: 5, carbG: 50, fibreG: 6 };
const rice = { kcal: 600, proteinG: 20, fatG: 10, carbG: 100, fibreG: 4 };
const diet = {
  type: 'DIET' as const,
  isRestDay: false,
  content: {
    meals: [
      { id: 'breakfast', label: 'Oats', macros: oats },
      { id: 'lunch', label: 'Rice and dal', macros: rice },
      { id: 'snack', label: '' },
    ],
  },
};

describe('dayMeals', () => {
  it('is null without a diet check-in', () => {
    expect(dayMeals(diet, undefined)).toBeNull();
    expect(dayMeals(undefined, { id: 'c1', completedItemIds: [] })).toBeNull();
    expect(dayMeals({ ...diet, type: 'WORKOUT' }, { id: 'c1', completedItemIds: [] })).toBeNull();
  });

  it('takes a stored row first, the plan once ticked, and nothing otherwise', () => {
    const coachNumbers = { ...oats, kcal: 350 };
    const result = dayMeals(diet, {
      id: 'c1',
      completedItemIds: ['breakfast', 'lunch'],
      mealMacros: [{ mealItemId: 'breakfast', source: 'COACH', ...coachNumbers }],
    });
    expect(result?.checkInId).toBe('c1');
    expect(result?.meals).toEqual([
      { mealItemId: 'breakfast', label: 'Oats', planned: oats, eaten: coachNumbers, source: 'COACH', ticked: true },
      { mealItemId: 'lunch', label: 'Rice and dal', planned: rice, eaten: rice, source: null, ticked: true },
      { mealItemId: 'snack', label: 'Meal', planned: null, eaten: null, source: null, ticked: false },
    ]);
    expect(result?.totals?.eaten.kcal).toBe(950);
    expect(result?.totals?.planned.kcal).toBe(900);
  });

  it('has no totals when no meal has numbers', () => {
    const plain = { ...diet, content: { meals: [{ id: 'snack', label: 'Fruit' }] } };
    expect(dayMeals(plain, { id: 'c1', completedItemIds: ['snack'] })?.totals).toBeNull();
  });
});
