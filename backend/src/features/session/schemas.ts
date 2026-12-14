import { z } from "zod";

import { dateKeyOf, parseDateKey } from "../../utils/calendar.js";

/** A session lasts at least a quarter hour and at most four hours. */
export const MIN_SESSION_MINUTES = 15;
export const MAX_SESSION_MINUTES = 240;
export const MAX_TITLE_LENGTH = 80;
export const MAX_ATTENDEES = 50;
const LAST_MINUTE_OF_DAY = 24 * 60 - 1;

/** A real calendar date, YYYY-MM-DD: "2026-02-30" is not one. */
export const dateKey = z
  .string()
  .refine(
    (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = parseDateKey(value);
      return !Number.isNaN(date.getTime()) && dateKeyOf(date) === value;
    },
    "must be a calendar date, YYYY-MM-DD",
  );

/** An IANA zone this server's Intl knows, so a junk zone is never stored. */
export const timeZone = z
  .string()
  .trim()
  .min(1)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "unknown time zone");

const title = z.string().trim().min(1).max(MAX_TITLE_LENGTH);
const recurrence = z.enum(["NONE", "WEEKLY"]);
const daysOfWeek = z
  .array(z.number().int().min(0).max(6))
  .max(7)
  .refine((days) => new Set(days).size === days.length, "days must be unique");
const startMinute = z.number().int().min(0).max(LAST_MINUTE_OF_DAY);
const durationMinutes = z.number().int().min(MIN_SESSION_MINUTES).max(MAX_SESSION_MINUTES);
const clientIds = z
  .array(z.string().min(1))
  .min(1)
  .max(MAX_ATTENDEES)
  .refine((ids) => new Set(ids).size === ids.length, "clients must be unique");

/** WEEKLY needs 1–7 weekdays, NONE none; an end date never comes before the start. */
function checkRuleShape(
  rule: { recurrence?: "NONE" | "WEEKLY" | undefined; daysOfWeek?: number[] | undefined; startDate?: string | undefined; endDate?: string | null | undefined },
  context: z.RefinementCtx,
) {
  if (rule.recurrence === "WEEKLY" && rule.daysOfWeek !== undefined && rule.daysOfWeek.length === 0) {
    context.addIssue({ code: "custom", path: ["daysOfWeek"], message: "a weekly session needs at least one day" });
  }
  if (rule.recurrence === "NONE" && rule.daysOfWeek !== undefined && rule.daysOfWeek.length > 0) {
    context.addIssue({ code: "custom", path: ["daysOfWeek"], message: "a one-off session has no weekdays" });
  }
  if (rule.startDate !== undefined && rule.endDate != null && rule.endDate < rule.startDate) {
    context.addIssue({ code: "custom", path: ["endDate"], message: "endDate must not be before startDate" });
  }
}

export const listSessionsQuerySchema = z
  .object({ from: dateKey, to: dateKey })
  .refine((query) => query.from <= query.to, { message: "from must not be after to", path: ["to"] });

export const createSessionSchema = z
  .object({
    title,
    recurrence,
    daysOfWeek: daysOfWeek.default([]),
    startDate: dateKey,
    endDate: dateKey.nullish(),
    startMinute,
    durationMinutes: durationMinutes.optional(),
    timeZone,
    clientIds,
  })
  .superRefine(checkRuleShape);

/** Any create field; `clientIds`, when sent, replaces the attendee list. `endDate: null` makes it open-ended. */
export const updateSessionSchema = z
  .object({
    title: title.optional(),
    recurrence: recurrence.optional(),
    daysOfWeek: daysOfWeek.optional(),
    startDate: dateKey.optional(),
    endDate: dateKey.nullish(),
    startMinute: startMinute.optional(),
    durationMinutes: durationMinutes.optional(),
    timeZone: timeZone.optional(),
    clientIds: clientIds.optional(),
  })
  .superRefine(checkRuleShape);

/** The app's local today: the series stops from there, keeping anything that has already started. */
export const endSessionSchema = z.object({ date: dateKey });

export const occurrenceParamsSchema = z.object({ id: z.string().min(1), date: dateKey });

export const overrideOccurrenceSchema = z
  .object({
    overrideDate: dateKey.optional(),
    overrideMinute: startMinute.optional(),
    overrideDuration: durationMinutes.optional(),
  })
  .refine(
    (body) => body.overrideDate !== undefined || body.overrideMinute !== undefined || body.overrideDuration !== undefined,
    "nothing to change",
  );

// Legacy: coach builds up to c52e68b booked one-off calls here. Remove with legacyCoachCallRouter.

const instant = z.iso.datetime({ offset: true });

export const legacyListCallsQuerySchema = z.object({ from: instant.optional() });

export const legacyCreateCallSchema = z.object({
  clientId: z.string().min(1),
  startsAt: instant,
  durationMinutes: durationMinutes.optional(),
});
