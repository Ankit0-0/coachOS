import { describe, expect, it } from "vitest";

import {
  MAX_WINDOW_DAYS,
  expandSession,
  findClash,
  type ExceptionRule,
  type SessionRule,
} from "../src/features/session/expand.js";
import { zonedTimeToUtc } from "../src/utils/calendar.js";

const MON = 1;
const WED = 3;
const FRI = 5;

/** 8:00 am, an hour long, in IST, from 1 Dec 2026. */
function rule(overrides: Partial<SessionRule> = {}): SessionRule {
  return {
    id: "s1",
    recurrence: "WEEKLY",
    daysOfWeek: [MON, WED, FRI],
    startDate: "2026-12-01",
    endDate: null,
    startMinute: 8 * 60,
    durationMinutes: 60,
    timeZone: "Asia/Kolkata",
    cancelledAt: null,
    ...overrides,
  };
}

function exception(overrides: Partial<ExceptionRule> & { originalDate: string }): ExceptionRule {
  return { isCancelled: false, overrideDate: null, overrideMinute: null, overrideDuration: null, ...overrides };
}

const dates = (occurrences: { date: string }[]) => occurrences.map((occurrence) => occurrence.date);

describe("zonedTimeToUtc", () => {
  it("reads 8:00 am in Kolkata as 02:30Z", () => {
    expect(zonedTimeToUtc("2026-12-15", 480, "Asia/Kolkata").toISOString()).toBe("2026-12-15T02:30:00.000Z");
  });
});

describe("expandSession", () => {
  it("yields a one-off once, on its start date", () => {
    const oneOff = rule({ recurrence: "NONE", daysOfWeek: [], startDate: "2026-12-15" });
    const occurrences = expandSession(oneOff, [], "2026-12-01", "2026-12-31");
    expect(occurrences).toEqual([
      {
        sessionId: "s1",
        originalDate: "2026-12-15",
        date: "2026-12-15",
        startsAt: "2026-12-15T02:30:00.000Z",
        endsAt: "2026-12-15T03:30:00.000Z",
        durationMinutes: 60,
        isMoved: false,
      },
    ]);
    expect(expandSession(oneOff, [], "2026-12-16", "2026-12-31")).toEqual([]);
  });

  it("yields Mon, Wed and Fri across a month", () => {
    expect(dates(expandSession(rule(), [], "2026-12-01", "2026-12-31"))).toEqual([
      "2026-12-02", "2026-12-04", "2026-12-07", "2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16",
      "2026-12-18", "2026-12-21", "2026-12-23", "2026-12-25", "2026-12-28", "2026-12-30",
    ]);
  });

  it("starts a mid-week window on its first matching day", () => {
    expect(dates(expandSession(rule(), [], "2026-12-10", "2026-12-16"))).toEqual(["2026-12-11", "2026-12-14", "2026-12-16"]);
  });

  it("never yields before the start date", () => {
    expect(dates(expandSession(rule({ startDate: "2026-12-10" }), [], "2026-12-01", "2026-12-14"))).toEqual([
      "2026-12-11",
      "2026-12-14",
    ]);
  });

  it("stops at the end date", () => {
    expect(dates(expandSession(rule({ endDate: "2026-12-09" }), [], "2026-12-01", "2026-12-31"))).toEqual([
      "2026-12-02",
      "2026-12-04",
      "2026-12-07",
      "2026-12-09",
    ]);
  });

  it("drops a single cancelled occurrence and keeps the rest", () => {
    const occurrences = expandSession(rule(), [exception({ originalDate: "2026-12-09", isCancelled: true })], "2026-12-07", "2026-12-11");
    expect(dates(occurrences)).toEqual(["2026-12-07", "2026-12-11"]);
  });

  it("moves one occurrence to another day and time, keeping its original date", () => {
    const moved = exception({ originalDate: "2026-12-09", overrideDate: "2026-12-10", overrideMinute: 18 * 60 });
    const occurrences = expandSession(rule(), [moved], "2026-12-07", "2026-12-11");
    expect(dates(occurrences)).toEqual(["2026-12-07", "2026-12-10", "2026-12-11"]);
    expect(occurrences[1]).toMatchObject({
      originalDate: "2026-12-09",
      date: "2026-12-10",
      startsAt: "2026-12-10T12:30:00.000Z",
      durationMinutes: 60,
      isMoved: true,
    });
  });

  it("re-times one occurrence's length without calling it moved", () => {
    const longer = exception({ originalDate: "2026-12-09", overrideDuration: 90 });
    const [occurrence] = expandSession(rule(), [longer], "2026-12-09", "2026-12-09");
    expect(occurrence).toMatchObject({ durationMinutes: 90, endsAt: "2026-12-09T04:00:00.000Z", isMoved: false });
  });

  it("stops a series ended with cancelledAt, keeping what came before", () => {
    expect(dates(expandSession(rule({ cancelledAt: "2026-12-09" }), [], "2026-12-01", "2026-12-31"))).toEqual([
      "2026-12-02",
      "2026-12-04",
      "2026-12-07",
    ]);
  });

  it("shows an occurrence in the window it was moved into, not the one the rule put it in", () => {
    const fridayFirst = exception({ originalDate: "2027-01-01", overrideDate: "2026-12-31" });
    const december = expandSession(rule(), [fridayFirst], "2026-12-01", "2026-12-31");
    expect(december.at(-1)).toMatchObject({ originalDate: "2027-01-01", date: "2026-12-31", isMoved: true });
    expect(dates(expandSession(rule(), [fridayFirst], "2027-01-01", "2027-01-31"))).not.toContain("2027-01-01");
  });

  it("finds an occurrence moved further than the padding", () => {
    const farMove = exception({ originalDate: "2027-01-04", overrideDate: "2026-12-12" });
    expect(dates(expandSession(rule(), [farMove], "2026-12-12", "2026-12-12"))).toEqual(["2026-12-12"]);
  });

  it("keeps the local time across a DST change while the UTC instant shifts by an hour", () => {
    const newYork = rule({ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startDate: "2026-03-01", timeZone: "America/New_York" });
    const occurrences = expandSession(newYork, [], "2026-03-07", "2026-03-09");
    expect(occurrences.map((occurrence) => occurrence.startsAt)).toEqual([
      "2026-03-07T13:00:00.000Z",
      "2026-03-08T12:00:00.000Z",
      "2026-03-09T12:00:00.000Z",
    ]);
    const localTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    for (const occurrence of occurrences) expect(localTime.format(new Date(occurrence.startsAt))).toBe("8:00 AM");
  });

  it("sorts by start, so a moved occurrence takes its new place", () => {
    const earlier = exception({ originalDate: "2026-12-11", overrideDate: "2026-12-08" });
    expect(dates(expandSession(rule(), [earlier], "2026-12-07", "2026-12-11"))).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
    ]);
  });

  it("accepts a window of up to 400 days and rejects a wider one", () => {
    const daily = rule({ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startDate: "2026-01-01" });
    expect(expandSession(daily, [], "2026-01-01", "2027-02-04")).toHaveLength(MAX_WINDOW_DAYS);
    expect(() => expandSession(daily, [], "2026-01-01", "2027-02-05")).toThrow("WINDOW_TOO_WIDE");
  });
});

describe("findClash", () => {
  const span = (startsAt: string, endsAt: string) => ({ startsAt, endsAt });

  it("finds overlapping spans and lets back-to-back ones through", () => {
    const eight = span("2026-12-15T02:30:00.000Z", "2026-12-15T03:30:00.000Z");
    expect(findClash([eight], [span("2026-12-15T03:00:00.000Z", "2026-12-15T04:00:00.000Z")])).not.toBeNull();
    expect(findClash([eight], [span("2026-12-15T03:30:00.000Z", "2026-12-15T04:30:00.000Z")])).toBeNull();
  });
});
