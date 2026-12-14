import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../src/config/prisma.config.js";
import { addDays, dateKeyOf, parseDateKey, weekdayOf } from "../src/utils/calendar.js";
import { api, cleanupUser, createAcceptedInvite, registerPendingCoach, registerUser, type TestUser } from "./helpers.js";

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

const created: TestUser[] = [];

afterAll(async () => {
  for (const user of created) await cleanupUser(user.id);
});

async function user(role: "COACH" | "CLIENT", prefix: string): Promise<TestUser> {
  const made = await registerUser(role, prefix);
  created.push(made);
  return made;
}

/** A coach with two clients of their own. */
async function setup(prefix: string) {
  const coach = await user("COACH", `${prefix}coach`);
  const client = await user("CLIENT", `${prefix}client`);
  const other = await user("CLIENT", `${prefix}other`);
  await createAcceptedInvite(coach, client);
  await createAcceptedInvite(coach, other);
  return { coach, client, other };
}

/** A date key `days` from today (UTC). */
function day(days: number): string {
  return addDays(dateKeyOf(new Date()), days);
}

/** The first date at least `minDays` out that falls on `weekday`. */
function nextWeekday(weekday: number, minDays: number): string {
  let date = day(minDays);
  while (weekdayOf(date) !== weekday) date = addDays(date, 1);
  return date;
}

function oneOff(clientIds: string[], overrides: Record<string, unknown> = {}) {
  return {
    title: "1:1 check-in",
    recurrence: "NONE",
    startDate: day(3),
    startMinute: 8 * 60,
    durationMinutes: 60,
    timeZone: "Asia/Kolkata",
    clientIds,
    ...overrides,
  };
}

function weekly(clientIds: string[], overrides: Record<string, unknown> = {}) {
  return {
    title: "Morning strength",
    recurrence: "WEEKLY",
    daysOfWeek: [1, 3, 5],
    startDate: nextWeekday(1, 2),
    startMinute: 7 * 60,
    durationMinutes: 45,
    timeZone: "Asia/Kolkata",
    clientIds,
    ...overrides,
  };
}

function create(coach: TestUser, body: Record<string, unknown>) {
  return api.post("/v1/coach/sessions").set(auth(coach)).send(body);
}

function list(person: TestUser, from: string, to: string, role: "coach" | "client" = "coach") {
  return api.get(`/v1/${role}/sessions`).query({ from, to }).set(auth(person));
}

type OccurrenceBody = { sessionId: string; date: string; originalDate: string; isMoved: boolean; startsAt: string };

function occurrencesOf(res: { body: { occurrences: OccurrenceBody[] } }, sessionId: string) {
  return res.body.occurrences.filter((occurrence) => occurrence.sessionId === sessionId);
}

describe("/v1/coach/sessions", () => {
  it("creates a one-off session and lists its occurrence with the session and attendees", async () => {
    const { coach, client } = await setup("sesone");
    const res = await create(coach, oneOff([client.id]));

    expect(res.status).toBe(201);
    expect(res.body.message).toBeTruthy();
    expect(res.body.session).toMatchObject({
      title: "1:1 check-in",
      recurrence: "NONE",
      daysOfWeek: [],
      startDate: day(3),
      endDate: null,
      startMinute: 480,
      durationMinutes: 60,
      timeZone: "Asia/Kolkata",
      cancelledAt: null,
    });
    expect(res.body.session.attendees).toEqual([{ id: client.id, name: expect.any(String), email: client.email }]);

    const listed = await list(coach, day(0), day(30));
    expect(listed.status).toBe(200);
    expect(listed.body.sessions.map((session: { id: string }) => session.id)).toContain(res.body.session.id);
    const [occurrence] = occurrencesOf(listed, res.body.session.id);
    expect(occurrence).toMatchObject({
      date: day(3),
      originalDate: day(3),
      startsAt: `${day(3)}T02:30:00.000Z`,
      endsAt: `${day(3)}T03:30:00.000Z`,
      isMoved: false,
      session: { id: res.body.session.id, title: "1:1 check-in", recurrence: "NONE" },
      attendees: [{ id: client.id, email: client.email }],
    });
  });

  it("creates a weekly session and reads back Mon, Wed and Fri for four weeks", async () => {
    const { coach, client, other } = await setup("sesweekly");
    const res = await create(coach, weekly([client.id, other.id]));
    expect(res.status).toBe(201);
    expect(res.body.session.attendees).toHaveLength(2);

    const start = res.body.session.startDate as string;
    const listed = await list(coach, start, addDays(start, 27));
    const dates = occurrencesOf(listed, res.body.session.id).map((occurrence) => occurrence.date);
    expect(dates).toHaveLength(12);
    expect(dates.slice(0, 3)).toEqual([start, addDays(start, 2), addDays(start, 4)]);
    expect(dates.every((date) => [1, 3, 5].includes(weekdayOf(date)))).toBe(true);
  });

  it("rejects bad bodies and bad windows", async () => {
    const { coach, client } = await setup("sesbad");
    const bad = [
      oneOff([client.id], { title: "   " }),
      oneOff([client.id], { title: "x".repeat(81) }),
      oneOff([client.id], { timeZone: "Mars/Olympus" }),
      oneOff([client.id], { timeZone: "" }),
      oneOff([client.id], { daysOfWeek: [1] }),
      oneOff([client.id], { startMinute: 1440 }),
      oneOff([client.id], { durationMinutes: 10 }),
      oneOff([client.id], { durationMinutes: 241 }),
      oneOff([client.id], { startDate: "2026-02-30" }),
      oneOff([client.id], { startDate: "2026-13-45" }),
      oneOff([]),
      oneOff([client.id, client.id]),
      weekly([client.id], { daysOfWeek: [] }),
      weekly([client.id], { daysOfWeek: [1, 1] }),
      weekly([client.id], { daysOfWeek: [7] }),
      weekly([client.id], { endDate: day(1) }),
    ];
    for (const body of bad) expect((await create(coach, body)).status, JSON.stringify(body)).toBe(400);

    // Well formed but not allowed: in the past, or more than a year out.
    expect((await create(coach, oneOff([client.id], { startDate: day(-2) }))).status).toBe(400);
    expect((await create(coach, weekly([client.id], { startDate: day(-5) }))).status).toBe(400);
    expect((await create(coach, oneOff([client.id], { startDate: day(400) }))).status).toBe(400);

    expect((await list(coach, day(5), day(1))).status).toBe(400);
    expect((await list(coach, day(0), day(400))).status).toBe(400);
    expect((await api.get("/v1/coach/sessions").query({ from: day(0) }).set(auth(coach))).status).toBe(400);
    expect((await list(coach, day(0), day(399))).status).toBe(200);
  });

  it("needs a token, an approved coach, and the coach's own clients", async () => {
    const { coach, client } = await setup("sesgate");
    const pending = await registerPendingCoach("sespending");
    created.push(pending);
    const stranger = await user("CLIENT", "sesstranger");

    expect((await api.get("/v1/coach/sessions").query({ from: day(0), to: day(7) })).status).toBe(401);
    expect((await api.post("/v1/coach/sessions").send(oneOff([client.id]))).status).toBe(401);
    expect((await create(pending, oneOff([client.id]))).status).toBe(423);
    expect((await list(pending, day(0), day(7))).status).toBe(423);
    expect((await create(coach, oneOff([client.id, stranger.id]))).status).toBe(403);
    expect(await prisma.coachSession.count({ where: { coachId: { in: [pending.id, coach.id] } } })).toBe(0);
  });

  it("refuses a client on every coach route", async () => {
    const { coach, client } = await setup("sesrole");
    const id = (await create(coach, weekly([client.id]))).body.session.id as string;
    const date = (await list(coach, day(0), day(14))).body.occurrences[0].originalDate as string;

    const asClient = [
      api.get("/v1/coach/sessions").query({ from: day(0), to: day(7) }),
      api.post("/v1/coach/sessions").send(oneOff([client.id])),
      api.patch(`/v1/coach/sessions/${id}`).send({ title: "Mine now" }),
      api.delete(`/v1/coach/sessions/${id}`),
      api.post(`/v1/coach/sessions/${id}/end`).send({ date: day(0) }),
      api.post(`/v1/coach/sessions/${id}/occurrences/${date}/cancel`),
      api.patch(`/v1/coach/sessions/${id}/occurrences/${date}`).send({ overrideMinute: 600 }),
    ];
    for (const req of asClient) expect((await req.set(auth(client))).status).toBe(403);
    expect(await prisma.sessionException.count({ where: { sessionId: id } })).toBe(0);
  });

  it("never lets another coach see or touch a session", async () => {
    const { coach, client } = await setup("sesown");
    const otherCoach = await user("COACH", "sesowncoach2");
    const id = (await create(coach, weekly([client.id]))).body.session.id as string;
    const date = (await list(coach, day(0), day(14))).body.occurrences[0].originalDate as string;

    const listed = await list(otherCoach, day(0), day(30));
    expect(listed.body.sessions).toEqual([]);
    expect(listed.body.occurrences).toEqual([]);

    const asOther = [
      api.patch(`/v1/coach/sessions/${id}`).send({ title: "Mine now" }),
      api.delete(`/v1/coach/sessions/${id}`),
      api.post(`/v1/coach/sessions/${id}/end`).send({ date: day(0) }),
      api.post(`/v1/coach/sessions/${id}/occurrences/${date}/cancel`),
      api.patch(`/v1/coach/sessions/${id}/occurrences/${date}`).send({ overrideMinute: 600 }),
    ];
    for (const req of asOther) expect((await req.set(auth(otherCoach))).status).toBe(403);
    expect((await api.patch("/v1/coach/sessions/no-such-session").set(auth(coach)).send({ title: "x" })).status).toBe(404);
    expect((await prisma.coachSession.findUniqueOrThrow({ where: { id } })).title).toBe("Morning strength");
  });

  it("refuses a slot that clashes with another session, but not back-to-back or the session's own", async () => {
    const { coach, client, other } = await setup("sesclash");
    const first = await create(coach, oneOff([client.id], { startDate: day(4) }));
    expect(first.status).toBe(201);

    expect((await create(coach, oneOff([other.id], { startDate: day(4), startMinute: 8 * 60 + 30 }))).status).toBe(409);
    const weekday = weekdayOf(day(4));
    expect((await create(coach, weekly([other.id], { daysOfWeek: [weekday], startDate: day(2), startMinute: 7 * 60 + 30 }))).status).toBe(409);
    const nextDoor = await create(coach, oneOff([other.id], { startDate: day(4), startMinute: 9 * 60 }));
    expect(nextDoor.status).toBe(201);

    // Editing a session is not a clash with itself, only with others.
    expect((await api.patch(`/v1/coach/sessions/${first.body.session.id}`).set(auth(coach)).send({ title: "Renamed" })).status).toBe(200);
    expect(
      (await api.patch(`/v1/coach/sessions/${first.body.session.id}`).set(auth(coach)).send({ startMinute: 9 * 60 + 15 })).status,
    ).toBe(409);
  });

  it("replaces the attendee list on edit", async () => {
    const { coach, client, other } = await setup("sesattend");
    const id = (await create(coach, oneOff([client.id]))).body.session.id as string;

    const res = await api.patch(`/v1/coach/sessions/${id}`).set(auth(coach)).send({ clientIds: [other.id], durationMinutes: 30 });
    expect(res.status).toBe(200);
    expect(res.body.session.attendees.map((attendee: { id: string }) => attendee.id)).toEqual([other.id]);
    expect(res.body.session.durationMinutes).toBe(30);
    const rows = await prisma.sessionAttendee.findMany({ where: { sessionId: id } });
    expect(rows.map((row) => row.clientId)).toEqual([other.id]);
  });

  it("cancels one occurrence and leaves the rest", async () => {
    const { coach, client } = await setup("sescancel");
    const res = await create(coach, weekly([client.id]));
    const id = res.body.session.id as string;
    const start = res.body.session.startDate as string;
    const wednesday = addDays(start, 2);

    const cancelled = await api.post(`/v1/coach/sessions/${id}/occurrences/${wednesday}/cancel`).set(auth(coach));
    expect(cancelled.status).toBe(200);

    const dates = occurrencesOf(await list(coach, start, addDays(start, 6)), id).map((occurrence) => occurrence.date);
    expect(dates).toEqual([start, addDays(start, 4)]);

    // Tuesday is not one of its days.
    expect((await api.post(`/v1/coach/sessions/${id}/occurrences/${addDays(start, 1)}/cancel`).set(auth(coach))).status).toBe(404);
    expect((await api.post(`/v1/coach/sessions/${id}/occurrences/not-a-date/cancel`).set(auth(coach))).status).toBe(400);
  });

  it("moves one occurrence to another day and time", async () => {
    const { coach, client } = await setup("sesmove");
    const res = await create(coach, weekly([client.id]));
    const id = res.body.session.id as string;
    const start = res.body.session.startDate as string;
    const tuesday = addDays(start, 1);

    const moved = await api
      .patch(`/v1/coach/sessions/${id}/occurrences/${start}`)
      .set(auth(coach))
      .send({ overrideDate: tuesday, overrideMinute: 18 * 60 });
    expect(moved.status).toBe(200);

    const occurrences = occurrencesOf(await list(coach, start, addDays(start, 6)), id);
    expect(occurrences.map((occurrence) => occurrence.date)).toEqual([tuesday, addDays(start, 2), addDays(start, 4)]);
    expect(occurrences[0]).toMatchObject({ originalDate: start, isMoved: true, startsAt: `${tuesday}T12:30:00.000Z` });

    expect((await api.patch(`/v1/coach/sessions/${id}/occurrences/${start}`).set(auth(coach)).send({})).status).toBe(400);
  });

  it("ends a series: later occurrences stop, earlier ones stay", async () => {
    const { coach, client } = await setup("sesend");
    const res = await create(coach, weekly([client.id], { daysOfWeek: [0, 1, 2, 3, 4, 5, 6], timeZone: "UTC", startMinute: 5 }));
    const id = res.body.session.id as string;
    // As if it had been running for ten days.
    await prisma.coachSession.update({ where: { id }, data: { startDate: parseDateKey(day(-10)) } });

    const ended = await api.post(`/v1/coach/sessions/${id}/end`).set(auth(coach)).send({ date: day(0) });
    expect(ended.status).toBe(200);
    // Today's 00:05 UTC occurrence has started, so the series stops from tomorrow.
    expect(ended.body.session.cancelledAt).toBe(day(1));

    const dates = occurrencesOf(await list(coach, day(-10), day(10)), id).map((occurrence) => occurrence.date);
    expect(dates[0]).toBe(day(-10));
    expect(dates).toContain(day(-1));
    expect(dates.every((date) => date <= day(0))).toBe(true);

    expect((await api.post(`/v1/coach/sessions/${id}/end`).set(auth(coach)).send({ date: day(-5) })).status).toBe(400);
  });

  it("deletes a session with nothing past, and refuses one with history", async () => {
    const { coach, client } = await setup("sesdelete");
    const future = await create(coach, weekly([client.id]));
    const futureId = future.body.session.id as string;
    await api.post(`/v1/coach/sessions/${futureId}/occurrences/${future.body.session.startDate}/cancel`).set(auth(coach));

    expect((await api.delete(`/v1/coach/sessions/${futureId}`).set(auth(coach))).status).toBe(204);
    expect(await prisma.coachSession.findUnique({ where: { id: futureId } })).toBeNull();
    expect(await prisma.sessionAttendee.count({ where: { sessionId: futureId } })).toBe(0);
    expect(await prisma.sessionException.count({ where: { sessionId: futureId } })).toBe(0);
    expect((await api.delete(`/v1/coach/sessions/${futureId}`).set(auth(coach))).status).toBe(404);

    const running = await create(coach, weekly([client.id], { startMinute: 19 * 60 }));
    const runningId = running.body.session.id as string;
    await prisma.coachSession.update({ where: { id: runningId }, data: { startDate: parseDateKey(day(-14)) } });
    expect((await api.delete(`/v1/coach/sessions/${runningId}`).set(auth(coach))).status).toBe(409);
    expect(await prisma.coachSession.findUnique({ where: { id: runningId } })).not.toBeNull();
  });
});

describe("/v1/client/sessions", () => {
  it("shows a client their own sessions, read-only, without the other attendees", async () => {
    const { coach, client, other } = await setup("sesclient");
    const shared = await create(coach, weekly([client.id, other.id]));
    const theirsOnly = await create(coach, oneOff([other.id], { title: "Other's 1:1" }));
    expect(shared.status).toBe(201);
    expect(theirsOnly.status).toBe(201);

    const res = await list(client, day(0), day(30), "client");
    expect(res.status).toBe(200);
    const sessionIds = new Set(res.body.occurrences.map((occurrence: OccurrenceBody) => occurrence.sessionId));
    expect(sessionIds.has(shared.body.session.id)).toBe(true);
    expect(sessionIds.has(theirsOnly.body.session.id)).toBe(false);

    expect(res.body.occurrences[0]).toMatchObject({
      session: { id: shared.body.session.id, title: "Morning strength", recurrence: "WEEKLY" },
      coach: { id: coach.id, name: expect.any(String) },
    });
    expect(res.body.occurrences[0]).not.toHaveProperty("attendees");
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(other.email);
    expect(raw).not.toContain(other.id);
    expect(raw).not.toContain(client.email);

    // No writes anywhere on the client side.
    const id = shared.body.session.id as string;
    expect((await api.post("/v1/client/sessions").set(auth(client)).send(oneOff([client.id]))).status).toBe(404);
    expect((await api.delete(`/v1/client/sessions/${id}`).set(auth(client))).status).toBe(404);
  });

  it("needs a token and a client, and validates the window", async () => {
    const { coach, client } = await setup("sesclientgate");
    expect((await api.get("/v1/client/sessions").query({ from: day(0), to: day(7) })).status).toBe(401);
    expect((await list(coach, day(0), day(7), "client")).status).toBe(403);
    expect((await list(client, day(7), day(0), "client")).status).toBe(400);
    expect((await list(client, day(0), day(500), "client")).status).toBe(400);
  });

  it("drops a former coach's sessions once the relationship ends", async () => {
    const { coach, client } = await setup("sesformer");
    expect((await create(coach, weekly([client.id]))).status).toBe(201);
    expect((await list(client, day(0), day(30), "client")).body.occurrences.length).toBeGreaterThan(0);

    await api.post(`/v1/coach/clients/${client.id}/end`).set(auth(coach));

    expect((await list(client, day(0), day(30), "client")).body.occurrences).toEqual([]);
    const coachView = await list(coach, day(0), day(30));
    expect(coachView.body.sessions[0].attendees).toEqual([]);
  });
});

describe("/v1/coach/calls (legacy, for older coach builds)", () => {
  function hoursFromNow(hours: number): string {
    return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  }

  it("books, lists and cancels one-off calls on top of sessions", async () => {
    const { coach, client } = await setup("seslegacy");
    const startsAt = new Date(Date.parse(hoursFromNow(48)));
    startsAt.setUTCSeconds(0, 0);

    const booked = await api.post("/v1/coach/calls").set(auth(coach)).send({ clientId: client.id, startsAt: startsAt.toISOString() });
    expect(booked.status).toBe(201);
    expect(booked.body.call).toMatchObject({
      clientId: client.id,
      client: { id: client.id, email: client.email },
      startsAt: startsAt.toISOString(),
      durationMinutes: 30,
    });
    const id = booked.body.call.id as string;

    const calls = await api.get("/v1/coach/calls").query({ from: hoursFromNow(-1) }).set(auth(coach));
    expect(calls.status).toBe(200);
    expect(calls.body.calls.map((call: { id: string }) => call.id)).toEqual([id]);
    expect((await api.get("/v1/coach/calls").query({ from: hoursFromNow(72) }).set(auth(coach))).body.calls).toEqual([]);

    const session = await prisma.coachSession.findUniqueOrThrow({ where: { id } });
    expect(session).toMatchObject({ recurrence: "NONE", title: "Call", timeZone: "Asia/Kolkata", durationMinutes: 30 });

    expect((await api.delete(`/v1/coach/calls/${id}`).set(auth(coach))).status).toBe(204);
    expect((await api.delete(`/v1/coach/calls/${id}`).set(auth(coach))).status).toBe(404);
  });

  it("keeps the old gates", async () => {
    const { client } = await setup("seslegacygate");
    const pending = await registerPendingCoach("seslegacypending");
    created.push(pending);
    expect((await api.get("/v1/coach/calls")).status).toBe(401);
    expect((await api.get("/v1/coach/calls").set(auth(client))).status).toBe(403);
    expect((await api.post("/v1/coach/calls").set(auth(pending)).send({ clientId: client.id, startsAt: hoursFromNow(24) })).status).toBe(423);
    expect((await api.post("/v1/coach/calls").set(auth(client)).send({ clientId: client.id, startsAt: hoursFromNow(-2) })).status).toBe(403);
  });
});
