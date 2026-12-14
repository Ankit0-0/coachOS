import type { CoachSession, Prisma, SessionException } from "@prisma/client";

import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import { addDays, dateKeyOf, parseDateKey, zonedTimeToUtc, type DateKey } from "../../utils/calendar.js";
import { findAcceptedInvite } from "../../utils/coach-access.js";
import { assertCoachApproved } from "../../utils/coach-approval.js";
import {
  MAX_OCCURRENCES,
  MAX_WINDOW_DAYS,
  WINDOW_PADDING_DAYS,
  assertWindow,
  expandSession,
  findClash,
  isRuleDate,
  sortOccurrences,
  type ExceptionRule,
  type Occurrence,
  type SessionRule,
} from "./expand.js";
import { pushOccurrenceOverride, pushSessionToGoogle, removeSessionFromGoogle } from "./google-sync.js";

/** Matches the column default. */
export const DEFAULT_SESSION_MINUTES = 60;
/** Far enough for any real booking; further out is a typo. */
const MAX_DAYS_AHEAD = 366;
/** How far ahead a new or edited session is checked for clashes. */
const OVERLAP_DAYS = 90;
/** A session set up a few minutes late (slow network, slow tap) still counts as now. */
const PAST_GRACE_MS = 5 * 60 * 1000;

type Person = { id: string; name: string; email: string };

type SessionRow = CoachSession & {
  exceptions: SessionException[];
  attendees: { client: Person }[];
};

/** Attendees the coach still coaches: a former client drops off the session's list. */
function sessionInclude(coachId: string) {
  return {
    exceptions: true,
    attendees: {
      where: { client: { receivedInvites: { some: { coachId, status: "ACCEPTED" as const } } } },
      orderBy: [{ client: { name: "asc" as const } }, { createdAt: "asc" as const }],
      select: { client: { select: { id: true, name: true, email: true } } },
    },
  } satisfies Prisma.CoachSessionInclude;
}

function toRule(row: CoachSession): SessionRule {
  return {
    id: row.id,
    recurrence: row.recurrence,
    daysOfWeek: row.daysOfWeek,
    startDate: dateKeyOf(row.startDate),
    endDate: row.endDate ? dateKeyOf(row.endDate) : null,
    startMinute: row.startMinute,
    durationMinutes: row.durationMinutes,
    timeZone: row.timeZone,
    cancelledAt: row.cancelledAt ? dateKeyOf(row.cancelledAt) : null,
  };
}

function toExceptionRule(row: SessionException): ExceptionRule {
  return {
    originalDate: dateKeyOf(row.originalDate),
    isCancelled: row.isCancelled,
    overrideDate: row.overrideDate ? dateKeyOf(row.overrideDate) : null,
    overrideMinute: row.overrideMinute,
    overrideDuration: row.overrideDuration,
  };
}

function toSession(row: SessionRow) {
  const rule = toRule(row);
  return {
    id: row.id,
    title: row.title,
    recurrence: rule.recurrence,
    daysOfWeek: rule.daysOfWeek,
    startDate: rule.startDate,
    endDate: rule.endDate,
    startMinute: rule.startMinute,
    durationMinutes: rule.durationMinutes,
    timeZone: rule.timeZone,
    /** Date key the series stopped from, or null while it runs. */
    cancelledAt: rule.cancelledAt,
    attendees: row.attendees.map((attendee) => attendee.client),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function expandRow(row: CoachSession & { exceptions: SessionException[] }, from: DateKey, to: DateKey): Occurrence[] {
  return expandSession(toRule(row), row.exceptions.map(toExceptionRule), from, to);
}

/**
 * Sessions that may have an occurrence in the window: the rule's range meets
 * it (padded, as expandSession pads), or an occurrence was moved into it.
 * A superset; expandSession decides.
 */
function inWindow(from: DateKey, to: DateKey): Prisma.CoachSessionWhereInput {
  const paddedFrom = parseDateKey(addDays(from, -WINDOW_PADDING_DAYS));
  const paddedTo = parseDateKey(addDays(to, WINDOW_PADDING_DAYS));
  return {
    OR: [
      {
        startDate: { lte: paddedTo },
        AND: [
          { OR: [{ endDate: null }, { endDate: { gte: paddedFrom } }] },
          { OR: [{ cancelledAt: null }, { cancelledAt: { gt: paddedFrom } }] },
        ],
      },
      { exceptions: { some: { overrideDate: { gte: parseDateKey(from), lte: parseDateKey(to) } } } },
    ],
  };
}

async function findOwnSession(coachId: string, sessionId: string, fn: string): Promise<SessionRow> {
  const row = await prisma.coachSession.findUnique({ where: { id: sessionId }, include: sessionInclude(coachId) });
  if (!row) {
    getLogger().debug({ coachId, sessionId }, `${fn}: rejected — no such session`);
    throw new Error("SESSION_NOT_FOUND");
  }
  if (row.coachId !== coachId) {
    getLogger().warn({ coachId, sessionId }, `${fn}: rejected — another coach's session`);
    throw new Error("FORBIDDEN");
  }
  return row;
}

async function assertOwnClients(coachId: string, clientIds: string[], fn: string): Promise<void> {
  for (const clientId of clientIds) {
    if (!(await findAcceptedInvite(coachId, clientId))) {
      getLogger().warn({ coachId, clientId }, `${fn}: rejected — not this coach's client`);
      throw new Error("NOT_YOUR_CLIENT");
    }
  }
}

/** Not in the past (a one-off) or before yesterday (a series), and within a year. */
function assertStartAcceptable(rule: SessionRule, now: number, fn: string): void {
  const today = dateKeyOf(new Date(now));
  const tooFar = rule.startDate > addDays(today, MAX_DAYS_AHEAD);
  // Yesterday by UTC: the coach's own today may still be that date.
  const tooEarly =
    rule.recurrence === "NONE"
      ? zonedTimeToUtc(rule.startDate, rule.startMinute, rule.timeZone).getTime() < now - PAST_GRACE_MS
      : rule.startDate < addDays(today, -1);
  if (tooFar || tooEarly) {
    getLogger().debug({ sessionId: rule.id }, `${fn}: rejected — start in the past or too far ahead`);
    throw new Error("INVALID_SESSION_TIME");
  }
}

/**
 * Throws SESSION_OVERLAP when any of `candidate` that is still ahead, within
 * OVERLAP_DAYS, shares time with another of the coach's occurrences.
 * `exclude` leaves out a whole session (the one being edited) or just one
 * occurrence of it (the one being moved).
 */
async function assertNoOverlap(
  coachId: string,
  candidate: Occurrence[],
  exclude: { sessionId: string; originalDate?: DateKey } | null,
  now: number,
  fn: string,
): Promise<void> {
  const nowIso = new Date(now).toISOString();
  const horizonIso = new Date(now + OVERLAP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const ahead = (occurrence: Occurrence) => occurrence.endsAt > nowIso && occurrence.startsAt < horizonIso;

  const mine = candidate.filter(ahead);
  if (mine.length === 0) return;

  const today = dateKeyOf(new Date(now));
  const from = addDays(today, -1);
  const to = addDays(today, OVERLAP_DAYS + 1);
  const wholeSessionExcluded = exclude !== null && exclude.originalDate === undefined;
  const rows = await prisma.coachSession.findMany({
    where: {
      coachId,
      ...(wholeSessionExcluded ? { id: { not: exclude.sessionId } } : {}),
      AND: [inWindow(from, to)],
    },
    include: { exceptions: true },
  });
  const theirs = rows
    .flatMap((row) => expandRow(row, from, to))
    .filter(
      (occurrence) =>
        ahead(occurrence) &&
        !(exclude !== null && occurrence.sessionId === exclude.sessionId && occurrence.originalDate === exclude.originalDate),
    );

  const clash = findClash(mine, theirs);
  if (clash) {
    getLogger().debug(
      { coachId, sessionId: exclude?.sessionId ?? null, clashesWith: clash[1].sessionId },
      `${fn}: rejected — clashes with another session`,
    );
    throw new Error("SESSION_OVERLAP");
  }
}

/** The occurrences that make the overlap check: the next OVERLAP_DAYS of the rule. */
function upcomingOf(rule: SessionRule, exceptions: ExceptionRule[], now: number): Occurrence[] {
  const today = dateKeyOf(new Date(now));
  return expandSession(rule, exceptions, addDays(today, -1), addDays(today, OVERLAP_DAYS + 1));
}

/** Whether any occurrence has already started. A series running for over a year has, by definition. */
function hasStarted(rule: SessionRule, exceptions: ExceptionRule[], now: number): boolean {
  const to = addDays(dateKeyOf(new Date(now)), 1);
  const earliest = addDays(to, -(MAX_WINDOW_DAYS - 1));
  if (rule.startDate < earliest) return true;
  if (rule.startDate > to) return false;
  return expandSession(rule, exceptions, rule.startDate, to).some((occurrence) => Date.parse(occurrence.startsAt) <= now);
}

/** Google sync must never fail the coach's request. */
async function syncSafely(fn: string, sessionId: string, sync: () => Promise<unknown>): Promise<void> {
  try {
    await sync();
  } catch (error) {
    getLogger().warn({ err: error, sessionId }, `${fn}: Google Calendar sync failed`);
  }
}

// ---------------------------------------------------------------------------
// Coach
// ---------------------------------------------------------------------------

/**
 * The coach's occurrences in a window, each with its session and attendees,
 * plus the rules behind them for a "your classes" list.
 */
export async function listCoachSessions(coachId: string, from: DateKey, to: DateKey) {
  await assertCoachApproved(coachId);
  assertWindow(from, to);

  const rows = await prisma.coachSession.findMany({
    where: { coachId, AND: [inWindow(from, to)] },
    include: sessionInclude(coachId),
    orderBy: [{ startDate: "asc" }, { startMinute: "asc" }],
  });

  const occurrences = sortOccurrences(
    rows.flatMap((row) =>
      expandRow(row, from, to).map((occurrence) => ({
        ...occurrence,
        session: { id: row.id, title: row.title, recurrence: row.recurrence },
        attendees: row.attendees.map((attendee) => attendee.client),
      })),
    ),
  ).slice(0, MAX_OCCURRENCES);

  return { sessions: rows.map(toSession), occurrences };
}

export type CreateSessionInput = {
  title: string;
  recurrence: "NONE" | "WEEKLY";
  daysOfWeek: number[];
  startDate: DateKey;
  endDate?: DateKey | null | undefined;
  startMinute: number;
  durationMinutes?: number | undefined;
  timeZone: string;
  clientIds: string[];
};

export async function createSession(coachId: string, input: CreateSessionInput, now: number = Date.now()) {
  await assertCoachApproved(coachId);
  await assertOwnClients(coachId, input.clientIds, "createSession");

  const rule: SessionRule = {
    id: "new",
    recurrence: input.recurrence,
    daysOfWeek: input.recurrence === "NONE" ? [] : [...input.daysOfWeek].sort((a, b) => a - b),
    startDate: input.startDate,
    endDate: input.recurrence === "NONE" ? null : (input.endDate ?? null),
    startMinute: input.startMinute,
    durationMinutes: input.durationMinutes ?? DEFAULT_SESSION_MINUTES,
    timeZone: input.timeZone,
    cancelledAt: null,
  };
  assertStartAcceptable(rule, now, "createSession");
  await assertNoOverlap(coachId, upcomingOf(rule, [], now), null, now, "createSession");

  const row = await prisma.coachSession.create({
    data: {
      coachId,
      title: input.title,
      recurrence: rule.recurrence,
      daysOfWeek: rule.daysOfWeek,
      startDate: parseDateKey(rule.startDate),
      endDate: rule.endDate === null ? null : parseDateKey(rule.endDate),
      startMinute: rule.startMinute,
      durationMinutes: rule.durationMinutes,
      timeZone: rule.timeZone,
      attendees: { create: input.clientIds.map((clientId) => ({ clientId })) },
    },
    include: sessionInclude(coachId),
  });
  getLogger().info(
    { coachId, sessionId: row.id, recurrence: row.recurrence, attendees: input.clientIds.length },
    "createSession: session created",
  );

  await syncSafely("createSession", row.id, () => pushSessionToGoogle(row));
  return toSession(row);
}

export type UpdateSessionInput = { [K in keyof CreateSessionInput]?: CreateSessionInput[K] | undefined };

/** Edits the rule. `clientIds`, when given, replaces the attendee list. */
export async function updateSession(coachId: string, sessionId: string, input: UpdateSessionInput, now: number = Date.now()) {
  await assertCoachApproved(coachId);
  const row = await findOwnSession(coachId, sessionId, "updateSession");
  if (input.clientIds) await assertOwnClients(coachId, input.clientIds, "updateSession");

  const current = toRule(row);
  const recurrence = input.recurrence ?? current.recurrence;
  const rule: SessionRule = {
    ...current,
    recurrence,
    daysOfWeek: recurrence === "NONE" ? [] : [...(input.daysOfWeek ?? current.daysOfWeek)].sort((a, b) => a - b),
    startDate: input.startDate ?? current.startDate,
    endDate: recurrence === "NONE" ? null : input.endDate === undefined ? current.endDate : input.endDate,
    startMinute: input.startMinute ?? current.startMinute,
    durationMinutes: input.durationMinutes ?? current.durationMinutes,
    timeZone: input.timeZone ?? current.timeZone,
  };
  if (
    (rule.recurrence === "WEEKLY" && rule.daysOfWeek.length === 0) ||
    (rule.endDate !== null && rule.endDate < rule.startDate)
  ) {
    getLogger().debug({ coachId, sessionId }, "updateSession: rejected — the edited rule is not valid");
    throw new Error("INVALID_SESSION_TIME");
  }
  // A series already running keeps its past start; only a new start is checked.
  const startMoved =
    rule.startDate !== current.startDate ||
    (rule.recurrence === "NONE" &&
      (current.recurrence !== "NONE" || rule.startMinute !== current.startMinute || rule.timeZone !== current.timeZone));
  if (startMoved) assertStartAcceptable(rule, now, "updateSession");
  await assertNoOverlap(
    coachId,
    upcomingOf(rule, row.exceptions.map(toExceptionRule), now),
    { sessionId },
    now,
    "updateSession",
  );

  const clientIds = input.clientIds;
  await prisma.$transaction(async (tx) => {
    await tx.coachSession.update({
      where: { id: sessionId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        recurrence: rule.recurrence,
        daysOfWeek: rule.daysOfWeek,
        startDate: parseDateKey(rule.startDate),
        endDate: rule.endDate === null ? null : parseDateKey(rule.endDate),
        startMinute: rule.startMinute,
        durationMinutes: rule.durationMinutes,
        timeZone: rule.timeZone,
      },
    });
    if (clientIds) {
      const existing = await tx.sessionAttendee.findMany({ where: { sessionId }, select: { clientId: true } });
      const keep = new Set(clientIds);
      const had = new Set(existing.map((attendee) => attendee.clientId));
      const dropped = [...had].filter((clientId) => !keep.has(clientId));
      const added = clientIds.filter((clientId) => !had.has(clientId));
      if (dropped.length > 0) {
        await tx.sessionAttendee.deleteMany({ where: { sessionId, clientId: { in: dropped } } });
      }
      if (added.length > 0) {
        await tx.sessionAttendee.createMany({ data: added.map((clientId) => ({ sessionId, clientId })) });
      }
    }
  });

  const updated = await prisma.coachSession.findUniqueOrThrow({ where: { id: sessionId }, include: sessionInclude(coachId) });
  getLogger().info({ coachId, sessionId, attendeesReplaced: clientIds !== undefined }, "updateSession: session updated");

  await syncSafely("updateSession", sessionId, () => pushSessionToGoogle(updated));
  return toSession(updated);
}

/**
 * Deletes a session outright. Only one that has never happened: once an
 * occurrence has started, the coach ends the series instead.
 */
export async function deleteSession(coachId: string, sessionId: string, now: number = Date.now()) {
  await assertCoachApproved(coachId);
  const row = await findOwnSession(coachId, sessionId, "deleteSession");

  if (hasStarted(toRule(row), row.exceptions.map(toExceptionRule), now)) {
    getLogger().debug({ coachId, sessionId }, "deleteSession: rejected — an occurrence is already in the past");
    throw new Error("SESSION_HAS_HISTORY");
  }

  // Attendees and exceptions cascade with it.
  await prisma.coachSession.delete({ where: { id: sessionId } });
  getLogger().info({ coachId, sessionId }, "deleteSession: session deleted");

  await syncSafely("deleteSession", sessionId, () => removeSessionFromGoogle(row));
}

/**
 * Stops a series from `date`, the app's local today. An occurrence that day
 * that has already started stays, so nothing past is lost.
 */
export async function endSession(coachId: string, sessionId: string, date: DateKey, now: number = Date.now()) {
  await assertCoachApproved(coachId);
  const row = await findOwnSession(coachId, sessionId, "endSession");

  // Yesterday by UTC is as early as anyone's today can be.
  if (date < addDays(dateKeyOf(new Date(now)), -1)) {
    getLogger().debug({ coachId, sessionId }, "endSession: rejected — end date in the past");
    throw new Error("INVALID_SESSION_TIME");
  }

  const rule = toRule(row);
  const startedThatDay = expandSession(rule, row.exceptions.map(toExceptionRule), date, date).some(
    (occurrence) => Date.parse(occurrence.startsAt) <= now,
  );
  const endFrom = startedThatDay ? addDays(date, 1) : date;

  // Ending again later must not bring back what an earlier end removed.
  const alreadyEnded = rule.cancelledAt !== null && rule.cancelledAt <= endFrom;
  const updated = alreadyEnded
    ? row
    : await prisma.coachSession.update({
        where: { id: sessionId },
        data: { cancelledAt: parseDateKey(endFrom) },
        include: sessionInclude(coachId),
      });
  getLogger().info({ coachId, sessionId, endFrom: updated.cancelledAt ? dateKeyOf(updated.cancelledAt) : null }, "endSession: series ended");

  if (!alreadyEnded) await syncSafely("endSession", sessionId, () => pushSessionToGoogle(updated));
  return toSession(updated);
}

async function findOccurrenceSession(coachId: string, sessionId: string, date: DateKey, fn: string): Promise<SessionRow> {
  await assertCoachApproved(coachId);
  const row = await findOwnSession(coachId, sessionId, fn);
  const rule = toRule(row);
  if (!isRuleDate(rule, date) || (rule.cancelledAt !== null && date >= rule.cancelledAt)) {
    getLogger().debug({ coachId, sessionId }, `${fn}: rejected — the session has no occurrence that day`);
    throw new Error("OCCURRENCE_NOT_FOUND");
  }
  return row;
}

/** Skips one occurrence, by the date the rule put it on. */
export async function cancelOccurrence(coachId: string, sessionId: string, date: DateKey) {
  const row = await findOccurrenceSession(coachId, sessionId, date, "cancelOccurrence");

  const exception = await prisma.sessionException.upsert({
    where: { sessionId_originalDate: { sessionId, originalDate: parseDateKey(date) } },
    create: { sessionId, originalDate: parseDateKey(date), isCancelled: true },
    update: { isCancelled: true },
  });
  getLogger().info({ coachId, sessionId, originalDate: date }, "cancelOccurrence: occurrence cancelled");

  await syncSafely("cancelOccurrence", sessionId, () => pushOccurrenceOverride(row, exception));
  return toSession(row);
}

export type OverrideInput = {
  overrideDate?: DateKey | undefined;
  overrideMinute?: number | undefined;
  overrideDuration?: number | undefined;
};

/** Moves or re-times one occurrence. Unsent fields keep any earlier override; a cancelled one comes back. */
export async function overrideOccurrence(
  coachId: string,
  sessionId: string,
  date: DateKey,
  input: OverrideInput,
  now: number = Date.now(),
) {
  const row = await findOccurrenceSession(coachId, sessionId, date, "overrideOccurrence");
  const rule = toRule(row);
  const others = row.exceptions.map(toExceptionRule).filter((exception) => exception.originalDate !== date);
  const previous = row.exceptions.find((exception) => dateKeyOf(exception.originalDate) === date);

  const override: ExceptionRule = {
    originalDate: date,
    isCancelled: false,
    overrideDate: input.overrideDate ?? (previous?.overrideDate ? dateKeyOf(previous.overrideDate) : null),
    overrideMinute: input.overrideMinute ?? previous?.overrideMinute ?? null,
    overrideDuration: input.overrideDuration ?? previous?.overrideDuration ?? null,
  };

  const landsOn = override.overrideDate ?? date;
  const landing = expandSession(rule, [...others, override], landsOn, landsOn).filter(
    (occurrence) => occurrence.originalDate === date,
  );
  const today = dateKeyOf(new Date(now));
  if (landing.length === 0 || landsOn > addDays(today, MAX_DAYS_AHEAD)) {
    // Moved past the end of an ended series, or a year out.
    getLogger().debug({ coachId, sessionId }, "overrideOccurrence: rejected — the moved time is not valid");
    throw new Error("INVALID_SESSION_TIME");
  }
  await assertNoOverlap(coachId, landing, { sessionId, originalDate: date }, now, "overrideOccurrence");

  const data = {
    isCancelled: false,
    overrideDate: override.overrideDate === null ? null : parseDateKey(override.overrideDate),
    overrideMinute: override.overrideMinute,
    overrideDuration: override.overrideDuration,
  };
  const exception = await prisma.sessionException.upsert({
    where: { sessionId_originalDate: { sessionId, originalDate: parseDateKey(date) } },
    create: { sessionId, originalDate: parseDateKey(date), ...data },
    update: data,
  });
  getLogger().info({ coachId, sessionId, originalDate: date }, "overrideOccurrence: occurrence moved");

  await syncSafely("overrideOccurrence", sessionId, () => pushOccurrenceOverride(row, exception));
  return toSession(row);
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/**
 * The client's occurrences in a window, with the session's title and coach.
 * Never the other attendees: a client doesn't learn who else is in a class.
 * Only sessions from the coach they are with now.
 */
export async function listClientSessions(clientId: string, from: DateKey, to: DateKey) {
  assertWindow(from, to);

  const rows = await prisma.coachSession.findMany({
    where: {
      attendees: { some: { clientId } },
      coach: { sentInvites: { some: { clientId, status: "ACCEPTED" } } },
      AND: [inWindow(from, to)],
    },
    include: { exceptions: true, coach: { select: { id: true, name: true } } },
  });

  return sortOccurrences(
    rows.flatMap((row) =>
      expandRow(row, from, to).map((occurrence) => ({
        ...occurrence,
        session: { id: row.id, title: row.title, recurrence: row.recurrence },
        coach: row.coach,
      })),
    ),
  ).slice(0, MAX_OCCURRENCES);
}

// ---------------------------------------------------------------------------
// Legacy: coach builds up to c52e68b call /v1/coach/calls (one-off calls with
// one client). Served from CoachSession so those builds keep working. Remove
// with legacyCoachCallRouter once no such build is installed.
// ---------------------------------------------------------------------------

const LEGACY_CALL_MINUTES = 30;
const LEGACY_TITLE = "Call";
/** Those builds booked in India; IST has no DST, so a fixed offset is exact. */
const LEGACY_TIME_ZONE = "Asia/Kolkata";
const IST_OFFSET_MS = 330 * 60 * 1000;
const LEGACY_LIST_LIMIT = 200;

function toLegacyCall(row: SessionRow, occurrence: Occurrence, client: Person) {
  return {
    id: row.id,
    clientId: client.id,
    client,
    startsAt: occurrence.startsAt,
    durationMinutes: occurrence.durationMinutes,
    createdAt: row.createdAt.toISOString(),
  };
}

/** One-off sessions from `from` on, soonest first, as the old call shape. */
export async function listLegacyCalls(coachId: string, from: Date = new Date()) {
  const windowFrom = addDays(dateKeyOf(from), -1);
  const windowTo = addDays(windowFrom, MAX_WINDOW_DAYS - 1);
  const rows = await prisma.coachSession.findMany({
    where: { coachId, recurrence: "NONE", AND: [inWindow(windowFrom, windowTo)] },
    include: sessionInclude(coachId),
  });
  const fromIso = from.toISOString();
  const calls = rows.flatMap((row) => {
    const client = row.attendees[0]?.client;
    if (!client) return [];
    return expandRow(row, windowFrom, windowTo)
      .filter((occurrence) => occurrence.startsAt >= fromIso)
      .map((occurrence) => toLegacyCall(row, occurrence, client));
  });
  return calls.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, LEGACY_LIST_LIMIT);
}

export async function createLegacyCall(
  coachId: string,
  input: { clientId: string; startsAt: Date; durationMinutes?: number | undefined },
  now: number = Date.now(),
) {
  const local = new Date(input.startsAt.getTime() + IST_OFFSET_MS);
  const session = await createSession(
    coachId,
    {
      title: LEGACY_TITLE,
      recurrence: "NONE",
      daysOfWeek: [],
      startDate: dateKeyOf(local),
      startMinute: local.getUTCHours() * 60 + local.getUTCMinutes(),
      durationMinutes: input.durationMinutes ?? LEGACY_CALL_MINUTES,
      timeZone: LEGACY_TIME_ZONE,
      clientIds: [input.clientId],
    },
    now,
  );
  const client = session.attendees[0];
  if (!client) throw new Error("NOT_YOUR_CLIENT");
  const startsAt = zonedTimeToUtc(session.startDate, session.startMinute, session.timeZone);
  return {
    id: session.id,
    clientId: client.id,
    client,
    startsAt: startsAt.toISOString(),
    durationMinutes: session.durationMinutes,
    createdAt: session.createdAt,
  };
}
