import { z } from "zod";

/** Calls the coach can book: at least a quarter hour, at most four hours. */
export const MIN_CALL_MINUTES = 15;
export const MAX_CALL_MINUTES = 240;

/** An instant with its offset, as `Date.prototype.toISOString()` writes it. */
const instant = z.iso.datetime({ offset: true });

export const listCallsQuerySchema = z.object({
  /** The earliest start to include; the app sends the start of its local today. Defaults to now. */
  from: instant.optional(),
});

export const createCallSchema = z.object({
  clientId: z.string().min(1),
  startsAt: instant,
  durationMinutes: z.number().int().min(MIN_CALL_MINUTES).max(MAX_CALL_MINUTES).optional(),
});
