import { describe, expect, it } from "vitest";

import { HOUSEHOLD_MEASURES, toGrams } from "../src/features/nutrition/household-measures.js";

describe("household measures", () => {
  it("keeps the agreed approximations", () => {
    expect(HOUSEHOLD_MEASURES).toMatchObject({
      egg: 50,
      roti: 40,
      katori: 150,
      glass: 200,
      tbspOil: 14,
      tsp: 5,
      slice: 30,
      scoop: 30,
    });
  });

  it("weighs pieces of foods it knows", () => {
    expect(toGrams(4, "piece", "eggs")).toBe(200);
    expect(toGrams(1, "piece", "Egg")).toBe(50);
    expect(toGrams(2, "piece", "roti")).toBe(80);
    expect(toGrams(3, "piece", "chapatis")).toBe(120);
    expect(toGrams(2, "piece", "brown bread")).toBe(60);
  });

  it("can't weigh a piece of something unknown", () => {
    expect(toGrams(1, "piece", "apple")).toBeNull();
  });

  it("converts the other units", () => {
    expect(toGrams(100, "g", "paneer")).toBe(100);
    expect(toGrams(250, "ml", "milk")).toBe(250);
    expect(toGrams(1, "katori", "dal")).toBe(150);
    expect(toGrams(1, "tbsp", "olive oil")).toBe(14);
    expect(toGrams(1, "tbsp", "ghee")).toBe(14);
    expect(toGrams(2, "tbsp", "peanut butter")).toBe(28);
    expect(toGrams(1, "tbsp", "honey")).toBe(15);
    expect(toGrams(2, "tsp", "sugar")).toBe(10);
    expect(toGrams(2, "slice", "bread")).toBe(60);
    expect(toGrams(1.5, "scoop", "whey")).toBe(45);
  });

  it("refuses a quantity that isn't positive", () => {
    expect(toGrams(0, "g", "rice")).toBeNull();
    expect(toGrams(-1, "katori", "dal")).toBeNull();
    expect(toGrams(Number.NaN, "g", "rice")).toBeNull();
  });
});
