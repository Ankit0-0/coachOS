import { describe, expect, it } from 'vitest';

import {
  eatenOfPlannedLabel,
  foodsNeedingNumbers,
  formatAmount,
  macroFraction,
  macroInputsFrom,
  macroLine,
  macroRingValues,
  macroSummary,
  macrosFromInputs,
  parseMacroInput,
  readMacros,
  sameMacros,
  shouldWorkOut,
  storedMealItem,
  sumMacros,
  summariseDay,
  type Macros,
} from './macros';

const breakfast: Macros = { kcal: 500, proteinG: 40, fatG: 20, carbG: 40, fibreG: 4 };
const lunch: Macros = { kcal: 700, proteinG: 35.5, fatG: 25, carbG: 80, fibreG: 8 };

describe('sumMacros', () => {
  it('adds what is known and is null when nothing is', () => {
    expect(sumMacros([breakfast, null, lunch, undefined])).toEqual({
      kcal: 1200,
      proteinG: 75.5,
      fatG: 45,
      carbG: 120,
      fibreG: 12,
    });
    expect(sumMacros([null, undefined])).toBeNull();
  });
});

describe('summariseDay', () => {
  const meals = [
    { id: 'b', macros: breakfast },
    { id: 'l', macros: lunch },
    { id: 's' },
  ];

  it('counts ticked meals at their planned macros', () => {
    expect(summariseDay(meals, ['b', 's'])).toEqual({ planned: sumMacros([breakfast, lunch]), eaten: breakfast });
  });

  it('prefers a stored row, ticked or not', () => {
    const row = { mealItemId: 'l', source: 'ESTIMATED' as const, kcal: 350, proteinG: 18, fatG: 12, carbG: 40, fibreG: 4 };
    expect(summariseDay(meals, [], [row])?.eaten.kcal).toBe(350);
  });

  it('is zero eaten before anything is ticked, and null for a plan without macros', () => {
    expect(summariseDay(meals, [])?.eaten).toEqual({ kcal: 0, proteinG: 0, fatG: 0, carbG: 0, fibreG: 0 });
    expect(summariseDay([{ id: 'x' }], ['x'])).toBeNull();
  });
});

describe('macroFraction', () => {
  it('lets over-target past 1 and never goes negative', () => {
    expect(macroFraction(75, 150)).toBe(0.5);
    expect(macroFraction(180, 150)).toBeCloseTo(1.2);
    expect(macroFraction(-5, 150)).toBe(0);
    expect(macroFraction(10, 0)).toBe(0);
  });
});

describe('labels', () => {
  it('groups amounts the Indian way', () => {
    expect(formatAmount(1840)).toBe('1,840');
    expect(formatAmount(150000)).toBe('1,50,000');
    expect(formatAmount(127.6)).toBe('128');
  });

  it('writes eaten over planned, neutral whichever is bigger', () => {
    expect(eatenOfPlannedLabel('proteinG', 128, 150)).toBe('128 / 150 g protein');
    expect(eatenOfPlannedLabel('proteinG', 170, 150)).toBe('170 / 150 g protein');
    expect(eatenOfPlannedLabel('kcal', 1840, 2000)).toBe('1,840 / 2,000 kcal');
  });

  it('writes a meal on one line', () => {
    expect(macroLine(breakfast)).toBe('500 kcal · 40 g protein · 40 g carbs · 20 g fat');
  });

  it('gives the rings protein, carbs and fat, outermost first', () => {
    expect(macroRingValues(breakfast, lunch).map((ring) => ring.label)).toEqual(['Protein', 'Carbs', 'Fat']);
    expect(macroRingValues(lunch, lunch).every((ring) => ring.value === 1)).toBe(true);
  });

  it('summarises for a screen reader', () => {
    expect(macroSummary(breakfast, lunch)).toBe(
      'Eaten 500 of 700 kcal; protein 40 of 36 g; carbs 40 of 80 g; fat 20 of 25 g',
    );
  });
});

describe('parseMacroInput', () => {
  it('reads a plain number and refuses anything else', () => {
    expect(parseMacroInput('42')).toBe(42);
    expect(parseMacroInput(' 12.55 ')).toBe(12.6);
    expect(parseMacroInput('1,200')).toBe(1200);
    expect(parseMacroInput('')).toBeNull();
    expect(parseMacroInput('-3')).toBeNull();
    expect(parseMacroInput('abc')).toBeNull();
    expect(parseMacroInput('20000')).toBeNull();
    expect(parseMacroInput('2500', 2000)).toBeNull();
  });
});

describe('macro inputs', () => {
  it('round-trips through the five fields', () => {
    expect(macrosFromInputs(macroInputsFrom(lunch))).toEqual({ macros: lunch });
    expect(macroInputsFrom(null)).toEqual({ kcal: '', proteinG: '', carbG: '', fatG: '', fibreG: '' });
  });

  it('names the first field that is not a usable number, and lets fibre be blank', () => {
    const inputs = { kcal: '420', proteinG: '30', carbG: '', fatG: '12', fibreG: '' };
    expect(macrosFromInputs(inputs)).toEqual({ invalid: 'carbG' });
    expect(macrosFromInputs({ ...inputs, carbG: '40' })).toEqual({
      macros: { kcal: 420, proteinG: 30, carbG: 40, fatG: 12, fibreG: 0 },
    });
    // Grams stop at what the API stores; kcal goes higher.
    expect(macrosFromInputs({ ...inputs, carbG: '40', proteinG: '2500' })).toEqual({ invalid: 'proteinG' });
    expect(macrosFromInputs({ ...inputs, carbG: '40', kcal: '2500' })).toEqual({
      macros: { kcal: 2500, proteinG: 30, carbG: 40, fatG: 12, fibreG: 0 },
    });
  });

  it('compares all five numbers', () => {
    expect(sameMacros(lunch, { ...lunch })).toBe(true);
    expect(sameMacros(lunch, { ...lunch, fibreG: 9 })).toBe(false);
    expect(sameMacros(null, undefined)).toBe(false);
    expect(sameMacros(null, null)).toBe(true);
  });
});

describe('meal items', () => {
  const paneer = { food: 'paneer', quantity: 100, unit: 'g', grams: 100, matchedCode: 'L003', matchedName: 'Paneer', macros: breakfast };
  const rice = { food: 'rice', quantity: 1, unit: 'katori', grams: 150, matchedCode: 'A015', matchedName: 'Rice', macros: null };
  const salad = { food: 'some salad', quantity: 1, unit: 'piece', grams: null, matchedCode: null, matchedName: null, macros: null };

  it('stores only what a plan keeps, unmatching what the table could not count', () => {
    expect(storedMealItem(paneer)).toEqual({ food: 'paneer', quantity: 100, unit: 'g', grams: 100, matchedCode: 'L003' });
    expect(storedMealItem(rice).matchedCode).toBeNull();
  });

  it('works out new meals, and on request the ones still missing a number, never typed totals', () => {
    const items = [paneer, salad].map(storedMealItem);
    expect(shouldWorkOut({ label: '4 eggs' }, false)).toBe(true);
    expect(shouldWorkOut({ label: '  ' }, true)).toBe(false);
    expect(shouldWorkOut({ label: 'Lunch', macros: breakfast }, true)).toBe(false);
    expect(shouldWorkOut({ label: 'Lunch', macros: breakfast, items }, false)).toBe(false);
    expect(shouldWorkOut({ label: 'Lunch', macros: breakfast, items }, true)).toBe(true);
    expect(shouldWorkOut({ label: 'Lunch', macros: breakfast, items: [storedMealItem(paneer)] }, true)).toBe(false);
  });

  it('lists the foods that need a number', () => {
    expect(foodsNeedingNumbers([paneer, rice, salad].map(storedMealItem))).toEqual(['rice', 'some salad']);
    expect(foodsNeedingNumbers(undefined)).toEqual([]);
  });
});

describe('readMacros', () => {
  it('accepts all five numbers and nothing less', () => {
    expect(readMacros(breakfast)).toEqual(breakfast);
    expect(readMacros({ kcal: 1 })).toBeNull();
    expect(readMacros(null)).toBeNull();
  });
});
