import { z } from "zod";

import { mealMacrosSchema } from "../plan/schemas.js";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const dateKey = z.string().regex(DATE_PATTERN, "must be formatted YYYY-MM-DD");

/** A whole plan's meals at most: 31 days of 30 meals, though repeats are sent once. */
export const parseMealsSchema = z.object({
  labels: z.array(z.string().trim().min(1).max(200)).min(1).max(200),
});

export const estimateSchema = z.object({
  assignmentId: z.string().min(1),
  date: dateKey,
  mealItemId: z.string().min(1).max(100),
});

export const clientDayQuerySchema = z.object({
  assignmentId: z.string().min(1),
  date: dateKey,
});

export const coachDayQuerySchema = z.object({
  clientId: z.string().min(1),
  date: dateKey,
  /** Optional: without it, the diet plan the client was on that date. */
  assignmentId: z.string().min(1).optional(),
});

export const coachMacrosParamsSchema = z.object({
  checkInId: z.string().min(1),
  mealItemId: z.string().min(1).max(100),
});

/** The coach's own numbers for one eaten meal. */
export const coachMacrosSchema = mealMacrosSchema;
