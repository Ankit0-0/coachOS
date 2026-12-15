import { z } from "zod";

export const importSchema = z.object({
  key: z.string().min(1).max(512),
  type: z.enum(["WORKOUT", "DIET"]),
});

/**
 * What the model answers with. Loose on purpose: lengths, counts and empty
 * rows are tidied by `normalizeDraft`, so a long note isn't a reason to retry.
 */
export const draftReplySchema = z.object({
  title: z.string(),
  focus: z.string(),
  summary: z.string(),
  difficulty: z.string(),
  cycleLengthDays: z.number(),
  days: z
    .array(
      z.object({
        label: z.string(),
        isRestDay: z.boolean(),
        duration: z.string(),
        calories: z.string(),
        exercises: z
          .array(
            z.object({
              name: z.string(),
              note: z.string(),
              sets: z.union([z.string(), z.number()]).transform(String),
              reps: z.string(),
              rest: z.string(),
            }),
          )
          .max(100),
        meals: z.array(z.object({ label: z.string() })).max(100),
      }),
    )
    .max(100),
  warnings: z.array(z.string()).max(50),
});

export type DraftReply = z.infer<typeof draftReplySchema>;

const text = { type: "string" };

/** The same shape for the model, as JSON Schema. Every field is required: an unknown one is "". */
export const DRAFT_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: text,
    focus: text,
    summary: text,
    difficulty: text,
    cycleLengthDays: { type: "integer" },
    days: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: text,
          isRestDay: { type: "boolean" },
          duration: text,
          calories: text,
          exercises: {
            type: "array",
            items: {
              type: "object",
              properties: { name: text, note: text, sets: text, reps: text, rest: text },
              required: ["name", "note", "sets", "reps", "rest"],
              additionalProperties: false,
            },
          },
          meals: {
            type: "array",
            items: {
              type: "object",
              properties: { label: text },
              required: ["label"],
              additionalProperties: false,
            },
          },
        },
        required: ["label", "isRestDay", "duration", "calories", "exercises", "meals"],
        additionalProperties: false,
      },
    },
    warnings: { type: "array", items: text },
  },
  required: ["title", "focus", "summary", "difficulty", "cycleLengthDays", "days", "warnings"],
  additionalProperties: false,
};
