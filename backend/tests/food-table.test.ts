import { describe, expect, it } from "vitest";

import { findFood, foodByCode, macrosFor } from "../src/features/nutrition/food-table.js";

describe("food composition table", () => {
  it("reads paneer per 100 g, with energy converted from kJ to kcal", () => {
    const paneer = findFood("paneer");
    expect(paneer?.code).toBe("L003");
    expect(paneer?.per100g).toEqual({ kcal: 258, proteinG: 18.9, fatG: 14.8, carbG: 12.4, fibreG: 0 });
  });

  it("converts kilojoules, not reading them as kilocalories", () => {
    // 1079 kJ in the table; read as kcal it would be 1079.
    const paneer = foodByCode("L003");
    expect(paneer?.per100g.kcal).toBe(Math.round(1079 / 4.184));
    expect(paneer?.per100g.kcal).toBeLessThan(300);
  });

  it("falls back to Atwater factors where the table records no energy", () => {
    expect(findFood("ghee")?.per100g.kcal).toBe(900);
  });

  it("scales macros to a quantity", () => {
    const paneer = findFood("paneer");
    expect(paneer).not.toBeNull();
    expect(macrosFor(paneer!, 50)).toEqual({ kcal: 129, proteinG: 9.5, fatG: 7.4, carbG: 6.2, fibreG: 0 });
    expect(macrosFor(paneer!, 0).kcal).toBe(0);
  });

  it("finds a whole raw egg", () => {
    expect(findFood("egg, poultry, whole, raw")?.code).toBe("M001");
    expect(findFood("eggs")?.code).toBe("M001");
  });

  it("returns null for foods the table doesn't have, rather than a wrong match", () => {
    expect(findFood("tofu")).toBeNull();
    expect(findFood("roti")).toBeNull();
    expect(findFood("chapati")).toBeNull();
    // "oil" alone matches coconut oil; olive oil must not.
    expect(findFood("olive oil")).toBeNull();
  });

  it("does not send chicken to the chicken mushroom", () => {
    expect(findFood("chicken")?.name).toMatch(/^Chicken, poultry/);
    expect(findFood("chicken thigh")?.code).toBe("N002");
    expect(findFood("chicken")?.code).not.toBe("J002");
  });

  it("returns null for an empty or meaningless query", () => {
    expect(findFood("")).toBeNull();
    expect(findFood("   ")).toBeNull();
    expect(findFood("123 !!")).toBeNull();
    expect(findFood("the")).toBeNull();
  });

  it("gives a confidence between 0 and 1", () => {
    const match = findFood("spinach");
    expect(match?.code).toBe("C033");
    expect(match?.confidence).toBeGreaterThan(0);
    expect(match?.confidence).toBeLessThanOrEqual(1);
  });
});
