import { z } from "zod";

import { getAiProvider } from "../ai/index.js";
import { HOUSEHOLD_MEASURES, MEASURE_UNITS, type MeasureUnit } from "./household-measures.js";

/** One food as a coach wrote it: "100 g paneer" → { food: "paneer", quantity: 100, unit: "g" }. */
export type ParsedItem = { food: string; quantity: number; unit: MeasureUnit };

const MAX_ITEMS_PER_LABEL = 20;
/** What a plan stores per item (`mealItemSchema`): longer names are cut, bigger amounts left to the model. */
const MAX_FOOD_LENGTH = 100;
const MAX_QUANTITY = 10_000;

/** Spellings of each unit, singular; a trailing "s" or "." is allowed. */
const UNIT_WORDS: Record<string, MeasureUnit | "glass"> = {
  g: "g",
  gm: "g",
  gms: "g",
  gr: "g",
  gram: "g",
  grams: "g",
  ml: "ml",
  piece: "piece",
  pc: "piece",
  pcs: "piece",
  katori: "katori",
  bowl: "katori",
  tbsp: "tbsp",
  tablespoon: "tbsp",
  tsp: "tsp",
  teaspoon: "tsp",
  slice: "slice",
  scoop: "scoop",
  glass: "glass",
};

/** "Breakfast:" and the like, before the foods. */
const MEAL_NAME_PREFIX = /^[^:\d]{1,30}:\s*/;
/** Between foods: "/", ",", ";", "+", "&", newlines, "and", "with". */
const SEPARATORS = /\s*(?:[/,;+&\n]|\band\b|\bwith\b)\s*/i;

/** "1/2" and "½" as decimals, so "/" can separate foods. */
function decimalFractions(label: string): string {
  return label
    .replace(/½/g, "0.5")
    .replace(/¼/g, "0.25")
    .replace(/(\d+)\s*\/\s*(\d+)/g, (_, top: string, bottom: string) =>
      Number(bottom) > 0 ? String(Math.round((Number(top) / Number(bottom)) * 100) / 100) : `${top} ${bottom}`,
    );
}

/** The foods in a label, one string each. */
export function splitLabel(label: string): string[] {
  return decimalFractions(label)
    .replace(MEAL_NAME_PREFIX, "")
    .split(SEPARATORS)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function unitOf(word: string): MeasureUnit | "glass" | undefined {
  const plain = word.toLowerCase().replace(/\.$/, "");
  return UNIT_WORDS[plain] ?? UNIT_WORDS[plain.replace(/es$/, "")] ?? UNIT_WORDS[plain.replace(/s$/, "")];
}

/** A segment of the regular shape "<number> [unit] <food>", or null. */
export function parseSegment(segment: string): ParsedItem | null {
  const match = /^(\d+(?:\.\d+)?)\s*(.+)$/.exec(segment.trim());
  if (!match) return null;
  const quantity = Number(match[1]);
  const rest = (match[2] ?? "").trim();
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QUANTITY || !/[a-z]/i.test(rest)) return null;

  const [firstWord = "", ...others] = rest.split(/\s+/);
  const unit = unitOf(firstWord);
  if (!unit) return { food: rest.slice(0, MAX_FOOD_LENGTH), quantity, unit: "piece" }; // "4 eggs", "2 roti"

  const food = others.join(" ").replace(/^of\s+/i, "").trim().slice(0, MAX_FOOD_LENGTH);
  if (!food) return null;
  if (unit === "glass") {
    const ml = quantity * HOUSEHOLD_MEASURES.glass;
    return ml <= MAX_QUANTITY ? { food, quantity: ml, unit: "ml" } : null;
  }
  return { food, quantity, unit };
}

const aiItemsSchema = z.object({
  items: z
    .array(
      z.object({
        segment: z.number().int().min(0),
        food: z.string().trim().min(1).max(MAX_FOOD_LENGTH),
        quantity: z.number().positive().max(MAX_QUANTITY),
        unit: z.enum(MEASURE_UNITS),
      }),
    )
    .max(200),
});

const AI_ITEMS_JSON_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          segment: { type: "integer", description: "Index of the note the food came from." },
          food: { type: "string", description: "The food's name as written, without the amount." },
          quantity: { type: "number" },
          unit: { type: "string", enum: [...MEASURE_UNITS] },
        },
        required: ["segment", "food", "quantity", "unit"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
};

const PARSE_SYSTEM_PROMPT = [
  "You split a fitness coach's meal notes into food items. Each note is numbered.",
  "Extract only what is written. Never add a food that isn't in the note, and never change an amount.",
  "Give each food's name in plain words as written, without the amount or unit.",
  `Units must be one of: ${MEASURE_UNITS.join(", ")}. Use "katori" for a bowl, "ml" for drinks (a glass is 200 ml, a cup 240 ml).`,
  'When a food has no amount written, use quantity 1 and unit "piece".',
].join("\n");

/**
 * The items in each label, in order. Regular segments are parsed here; the
 * rest go to the model in one call. When the model can't help, a leftover
 * segment stays as one unweighed item, so it shows as "needs a number".
 */
export async function parseLabels(labels: string[], options: { allowAi: boolean }): Promise<ParsedItem[][]> {
  const segmentsByLabel = labels.map(splitLabel);
  const parsed = segmentsByLabel.map((segments) => segments.map(parseSegment));

  const leftovers: { label: number; position: number; text: string }[] = [];
  parsed.forEach((items, label) =>
    items.forEach((item, position) => {
      if (!item) leftovers.push({ label, position, text: segmentsByLabel[label]?.[position] ?? "" });
    }),
  );

  const fromModel = new Map<number, ParsedItem[]>();
  // Without the user's consent, leftovers stay "needs a number".
  if (leftovers.length > 0 && options.allowAi) {
    const result = await getAiProvider().complete(
      {
        system: PARSE_SYSTEM_PROMPT,
        user: leftovers.map((leftover, index) => `${index}. ${leftover.text}`).join("\n"),
        schema: AI_ITEMS_JSON_SCHEMA,
        maxOutputTokens: 4096,
      },
      (value) => aiItemsSchema.parse(value),
    );
    if (result.status === "ok") {
      for (const item of result.data.items) {
        if (item.segment >= leftovers.length) continue;
        const list = fromModel.get(item.segment) ?? [];
        list.push({ food: item.food, quantity: item.quantity, unit: item.unit });
        fromModel.set(item.segment, list);
      }
    }
  }

  return parsed.map((items, label) =>
    items
      .flatMap((item, position) => {
        if (item) return [item];
        const index = leftovers.findIndex((leftover) => leftover.label === label && leftover.position === position);
        const text = leftovers[index]?.text ?? "";
        return fromModel.get(index) ?? [{ food: text.slice(0, MAX_FOOD_LENGTH), quantity: 1, unit: "piece" as const }];
      })
      .slice(0, MAX_ITEMS_PER_LABEL),
  );
}
