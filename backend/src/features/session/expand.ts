/**
 * Turns a session rule into the occurrences it produces in a window. Pure: no
 * Prisma, no clock, so it is tested directly (tests/session-expand.test.ts).
 */
import { addDays, daysBetween, eachDate, weekdayOf, zonedTimeToUtc, type DateKey } from "../../utils/calendar.js";

/** Widest window one request may expand, in days. */
export const MAX_WINDOW_DAYS = 400;
/** Most occurrences one expansion returns. */
export const MAX_OCCURRENCES = 400;
/** Rule dates this far either side of the window are expanded too, so a moved occurrence lands where it was moved. */
export const WINDOW_PADDING_DAYS = 7;

const MS_PER_MINUTE = 60 * 1000;

export type SessionRule = {
  id: string;
  recurrence: "NONE" | "WEEKLY";
  /** 0 = Sunday … 6 = Saturday. */
  daysOfWeek: number[];
  startDate: DateKey;
  endDate: DateKey | null;
  startMinute: number;
  durationMinutes: number;
  timeZone: string;
  /** Occurrences on or after this date are dropped. */
  cancelledAt: DateKey | null;
};

export type ExceptionRule = {
  originalDate: DateKey;
  isCancelled: boolean;
  overrideDate: DateKey | null;
  overrideMinute: number | null;
  overrideDuration: number | null;
};

export type Occurrence = {
  sessionId: string;
  /** The date the rule produced it on — the stable key for exceptions. */
  originalDate: string; // YYYY-MM-DD
  /** Where it actually lands after any override. */
  date: string; // YYYY-MM-DD
  startsAt: string; // ISO instant
  endsAt: string; // ISO instant
  durationMinutes: number;
  isMoved: boolean;
};

/** Throws WINDOW_TOO_WIDE past MAX_WINDOW_DAYS, and INVALID_SESSION_TIME when `to` is before `from`. */
export function assertWindow(windowFrom: DateKey, windowTo: DateKey): void {
  const span = daysBetween(windowFrom, windowTo);
  if (span < 0) throw new Error("INVALID_SESSION_TIME");
  if (span + 1 > MAX_WINDOW_DAYS) throw new Error("WINDOW_TOO_WIDE");
}

/** Whether the rule, before any exception, produces an occurrence on `date`. */
export function isRuleDate(session: SessionRule, date: DateKey): boolean {
  if (date < session.startDate) return false;
  if (session.endDate !== null && date > session.endDate) return false;
  if (session.recurrence === "NONE") return date === session.startDate;
  return session.daysOfWeek.includes(weekdayOf(date));
}

function ruleDatesIn(session: SessionRule, from: DateKey, to: DateKey): DateKey[] {
  if (session.recurrence === "NONE") {
    return session.startDate >= from && session.startDate <= to && isRuleDate(session, session.startDate)
      ? [session.startDate]
      : [];
  }
  // Clamp to the rule's own range so an open-ended series never walks the whole window for nothing.
  const first = session.startDate > from ? session.startDate : from;
  const last = session.endDate !== null && session.endDate < to ? session.endDate : to;
  return eachDate(first, last).filter((date) => isRuleDate(session, date));
}

export function expandSession(
  session: SessionRule,
  exceptions: ExceptionRule[],
  windowFrom: string, // YYYY-MM-DD, inclusive
  windowTo: string, // YYYY-MM-DD, inclusive
): Occurrence[] {
  assertWindow(windowFrom, windowTo);

  const byOriginal = new Map(exceptions.map((exception) => [exception.originalDate, exception]));
  const originals = new Set(
    ruleDatesIn(session, addDays(windowFrom, -WINDOW_PADDING_DAYS), addDays(windowTo, WINDOW_PADDING_DAYS)),
  );
  // Moved further than the padding: still found by where it lands.
  for (const exception of exceptions) {
    const lands = exception.overrideDate;
    if (lands !== null && lands >= windowFrom && lands <= windowTo && isRuleDate(session, exception.originalDate)) {
      originals.add(exception.originalDate);
    }
  }

  const occurrences: Occurrence[] = [];
  for (const originalDate of originals) {
    const exception = byOriginal.get(originalDate);
    if (exception?.isCancelled) continue;

    const date = exception?.overrideDate ?? originalDate;
    const minute = exception?.overrideMinute ?? session.startMinute;
    const durationMinutes = exception?.overrideDuration ?? session.durationMinutes;

    if (session.cancelledAt !== null && (originalDate >= session.cancelledAt || date >= session.cancelledAt)) continue;
    if (date < windowFrom || date > windowTo) continue;

    const startsAt = zonedTimeToUtc(date, minute, session.timeZone);
    occurrences.push({
      sessionId: session.id,
      originalDate,
      date,
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + durationMinutes * MS_PER_MINUTE).toISOString(),
      durationMinutes,
      isMoved: date !== originalDate || minute !== session.startMinute,
    });
  }

  return sortOccurrences(occurrences).slice(0, MAX_OCCURRENCES);
}

/** By start; ISO instants in UTC sort as strings. */
export function sortOccurrences<T extends { startsAt: string; sessionId: string }>(occurrences: T[]): T[] {
  return [...occurrences].sort(
    (a, b) => a.startsAt.localeCompare(b.startsAt) || a.sessionId.localeCompare(b.sessionId),
  );
}

/** Whether two [startsAt, endsAt) spans share any time. Back-to-back is not a clash. */
export function occurrencesOverlap(a: Pick<Occurrence, "startsAt" | "endsAt">, b: Pick<Occurrence, "startsAt" | "endsAt">): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/** The first pair of occurrences that clash, one from each list, or null. */
export function findClash<T extends Pick<Occurrence, "startsAt" | "endsAt">>(candidate: T[], others: T[]): [T, T] | null {
  for (const mine of candidate) {
    for (const theirs of others) {
      if (occurrencesOverlap(mine, theirs)) return [mine, theirs];
    }
  }
  return null;
}
