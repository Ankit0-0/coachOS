/**
 * Seam for Google Calendar sync. Every function here is a no-op until Google
 * credentials exist: no API client, no OAuth scopes, no token store. The
 * service calls them at the points a real sync needs, inside a try/catch, so
 * a sync failure never fails the coach's request.
 */
import type { CoachSession, SessionException } from "@prisma/client";

import { env } from "../../config/env.js";
import { getLogger } from "../../config/logger.js";

export type GoogleSyncResult =
  | { synced: false }
  | { synced: true; googleCalendarId: string; googleEventId: string; syncedAt: Date };

/** Today every path ends here: the switch alone can't turn on a sync that isn't written. */
function notConfigured(fn: string, sessionId: string): void {
  getLogger().debug(
    { fn, sessionId, googleCalendarEnabled: env.googleCalendarEnabled },
    "google-sync: skipped — Google Calendar sync is not configured",
  );
}

/**
 * Creates or updates the coach's Google event for a session, after a create,
 * an edit or an end.
 *
 * TODO(google-calendar): with the coach's OAuth token (calendar.events
 * scope), insert the event into `session.googleCalendarId` (default "primary")
 * when `googleEventId` is null, else patch it. A NONE session is one timed
 * event: start from `zonedTimeToUtc(startDate, startMinute, timeZone)`, end
 * after `durationMinutes`, both with `timeZone` set. A WEEKLY session maps to
 * a single event carrying an RRULE: `RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR` from
 * `daysOfWeek`, with `UNTIL=` the earlier of `endDate` and the day before
 * `cancelledAt` (UNTIL in UTC, or omitted when open-ended). Add attendees'
 * emails as guests. Then store `googleCalendarId`, `googleEventId` and
 * `googleSyncedAt` on the row and return them.
 */
export async function pushSessionToGoogle(session: CoachSession): Promise<GoogleSyncResult> {
  if (!env.googleCalendarEnabled) {
    notConfigured("pushSessionToGoogle", session.id);
    return { synced: false };
  }
  notConfigured("pushSessionToGoogle", session.id);
  return { synced: false };
}

/**
 * Removes a deleted session's event from Google.
 *
 * TODO(google-calendar): when `googleEventId` is set, delete that event
 * (the whole series for a WEEKLY session) from `googleCalendarId`, treating
 * a 404 or 410 from Google as already gone.
 */
export async function removeSessionFromGoogle(session: CoachSession): Promise<void> {
  if (!env.googleCalendarEnabled) {
    notConfigured("removeSessionFromGoogle", session.id);
    return;
  }
  notConfigured("removeSessionFromGoogle", session.id);
}

/**
 * Mirrors one changed occurrence: cancelled, moved or re-timed.
 *
 * TODO(google-calendar): a SessionException maps to Google's exception
 * instance of the recurring event: find the instance whose
 * `recurringEventId` is `session.googleEventId` and whose
 * `originalStartTime` is `zonedTimeToUtc(exception.originalDate,
 * session.startMinute, session.timeZone)` (events.instances with
 * originalStart), then set its status to "cancelled" when `isCancelled`,
 * else patch its start and end from the override date, minute and duration,
 * each falling back to the rule. A NONE session has no instances: patch or
 * cancel the event itself.
 */
export async function pushOccurrenceOverride(session: CoachSession, exception: SessionException): Promise<void> {
  if (!env.googleCalendarEnabled) {
    notConfigured("pushOccurrenceOverride", session.id);
    return;
  }
  notConfigured("pushOccurrenceOverride", session.id);
  void exception;
}
