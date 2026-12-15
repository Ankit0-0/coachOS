import { createRequire } from "node:module";

import lunr from "lunr";

/**
 * Macros from the ICMR-NIN Indian Food Composition Tables 2017
 * (`@ifct2017/compositions`, MIT). Values are per 100 g of the raw food.
 * A lookup gives the same answer for the same meal every day; composite
 * dishes (roti, dal tadka) aren't in the table, and a miss is normal.
 */

export type FoodMacros = { kcal: number; proteinG: number; fatG: number; carbG: number; fibreG: number };
export type FoodMatch = { code: string; name: string; group: string; per100g: FoodMacros; confidence: number };

/** The columns used. `enerc` is kilojoules, not kilocalories. */
type IfctRow = {
  code: string;
  name: string;
  lang: string;
  grup: string;
  enerc: number;
  protcnt: number;
  fatce: number;
  choavldf: number;
  fibtg: number;
};

// Its bundled .d.ts doesn't parse, so it's typed here.
const ifct = createRequire(import.meta.url)("@ifct2017/compositions") as {
  load(): Promise<Map<string, IfctRow>>;
};

const KJ_PER_KCAL = 4.184;
/** Below this lunr score a full match is still too weak to trust ("oats" → wheat flour). */
const MIN_SCORE = 7;
/** Score at which confidence reads 0.5. */
const CONFIDENCE_HALF_SCORE = 8;

/** Words that say nothing about which food it is. */
const FILLER_WORDS = new Set(["a", "an", "the", "of", "with", "and", "fresh", "plain", "homemade", "small", "medium", "large", "big"]);

/** Staples whose best search hit is the wrong row ("milk" → Milk fish, "egg" → omelette). */
const COMMON_FOODS: Record<string, string> = {
  egg: "M001",
  eggs: "M001",
  "whole egg": "M001",
  "whole eggs": "M001",
  chicken: "N003",
  "chicken breast": "N003",
  milk: "L002",
  "cow milk": "L002",
  rice: "A015",
  "white rice": "A015",
};

const round1 = (value: number) => Math.round(value * 10) / 10;

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/** The table records no energy for oils and ghee, so those fall back to Atwater factors. */
function per100gOf(row: IfctRow): FoodMacros {
  const proteinG = finite(row.protcnt);
  const fatG = finite(row.fatce);
  const carbG = finite(row.choavldf);
  const fibreG = finite(row.fibtg);
  const kcal = row.enerc > 0 ? row.enerc / KJ_PER_KCAL : 4 * proteinG + 9 * fatG + 4 * carbG + 2 * fibreG;
  return {
    kcal: Math.round(kcal),
    proteinG: round1(proteinG),
    fatG: round1(fatG),
    carbG: round1(carbG),
    fibreG: round1(fibreG),
  };
}

/** Local names without their language prefixes ("H. Paneer; B. Chena" → "Paneer Chena"). */
function localNames(lang: string): string {
  return lang
    .replace(/\[.*?\]/g, " ")
    .replace(/\b[A-Z][a-z]*\.\s/g, " ")
    .replace(/[;,./()-]+/g, " ");
}

// Loaded and indexed once, at import.
const corpus = await ifct.load();

const index = lunr(function () {
  this.ref("code");
  // The part before the first comma names the food; the rest is variety.
  this.field("head", { boost: 3 });
  this.field("name");
  this.field("lang");
  for (const row of corpus.values()) {
    this.add({ code: row.code, head: row.name.split(",")[0] ?? row.name, name: row.name, lang: localNames(row.lang) });
  }
});

function normalise(query: string): string {
  return query.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
}

function matchOf(row: IfctRow, confidence: number): FoodMatch {
  return { code: row.code, name: row.name, group: row.grup, per100g: per100gOf(row), confidence };
}

/** Best match for a food name, or null when nothing clears the threshold. */
export function findFood(query: string): FoodMatch | null {
  const text = normalise(query);
  if (!text) return null;

  const alias = COMMON_FOODS[text];
  const aliased = alias ? corpus.get(alias) : undefined;
  if (aliased) return matchOf(aliased, 1);

  const words = text.split(" ").filter((word) => !FILLER_WORDS.has(word));
  const terms = [...new Set(words.map((word) => lunr.stemmer(new lunr.Token(word, {})).toString()))];
  if (terms.length === 0) return null;

  const results = index.query((query) => {
    for (const term of terms) query.term(term, { usePipeline: false });
  });

  // Every word has to match: "olive oil" must not land on coconut oil.
  const best = results.find(
    (result) => Object.keys(result.matchData.metadata).length === terms.length && result.score >= MIN_SCORE,
  );
  const row = best ? corpus.get(best.ref) : undefined;
  if (!best || !row) return null;
  return matchOf(row, Math.round((best.score / (best.score + CONFIDENCE_HALF_SCORE)) * 100) / 100);
}

/** Macros for a quantity of a matched food. */
export function macrosFor(match: FoodMatch, grams: number): FoodMacros {
  const factor = Math.max(0, grams) / 100;
  return {
    kcal: Math.round(match.per100g.kcal * factor),
    proteinG: round1(match.per100g.proteinG * factor),
    fatG: round1(match.per100g.fatG * factor),
    carbG: round1(match.per100g.carbG * factor),
    fibreG: round1(match.per100g.fibreG * factor),
  };
}

/** The food behind a stored code, for re-working macros when a coach changes a quantity. */
export function foodByCode(code: string): FoodMatch | null {
  const row = corpus.get(code);
  return row ? matchOf(row, 1) : null;
}
