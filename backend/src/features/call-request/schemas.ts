import { z } from "zod";

import { daysBetween } from "../../utils/calendar.js";
import { normalizeIndianMobile } from "../../utils/phone.js";
import { dateKey } from "../session/schemas.js";

export const CALL_MESSAGE_MIN = 10;
export const CALL_MESSAGE_MAX = 500;
/** The widest calendar window the coach app asks for. */
const MAX_WINDOW_DAYS = 92;

/** An Indian mobile number, stored as +91XXXXXXXXXX. */
const indianMobile = z
  .string()
  .max(40)
  .transform((value, context) => {
    const normalized = normalizeIndianMobile(value);
    if (!normalized) {
      context.addIssue({ code: "custom", message: "not an Indian mobile number" });
      return z.NEVER;
    }
    return normalized;
  });

export const createCallRequestSchema = z.object({
  coachId: z.string().min(1).max(64),
  /** YYYY-MM-DD: tomorrow through five days ahead, India time (checked in the service). */
  date: dateKey,
  message: z.string().trim().min(CALL_MESSAGE_MIN).max(CALL_MESSAGE_MAX),
  phone: indianMobile,
  /** Also save the number to the client's profile, when it has none. */
  savePhone: z.boolean().optional(),
});

export const coachCallRequestsQuerySchema = z
  .object({ from: dateKey, to: dateKey })
  .refine((query) => query.from <= query.to && daysBetween(query.from, query.to) <= MAX_WINDOW_DAYS, {
    message: "from must not be after to, and the window is at most 92 days",
    path: ["to"],
  });

export const updateCallRequestSchema = z.object({
  status: z.enum(["CONFIRMED", "DECLINED", "DONE"]),
});
