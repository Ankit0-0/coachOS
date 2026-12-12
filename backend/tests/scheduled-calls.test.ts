import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "../src/config/prisma.config.js";
import { api, cleanupUser, createAcceptedInvite, registerPendingCoach, registerUser, type TestUser } from "./helpers.js";

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

/** An ISO instant `hours` from now. */
function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

describe("/v1/coach/calls", () => {
  let coach: TestUser;
  let otherCoach: TestUser;
  let pendingCoach: TestUser;
  let client: TestUser;
  let strangerClient: TestUser;

  beforeAll(async () => {
    coach = await registerUser("COACH", "callcoach");
    otherCoach = await registerUser("COACH", "callother");
    pendingCoach = await registerPendingCoach("callpending");
    client = await registerUser("CLIENT", "callclient");
    strangerClient = await registerUser("CLIENT", "callstranger");
    await createAcceptedInvite(coach, client);
  });

  afterAll(async () => {
    for (const user of [coach, otherCoach, pendingCoach, client, strangerClient]) await cleanupUser(user.id);
  });

  function book(user: TestUser, body: Record<string, unknown>) {
    return api.post("/v1/coach/calls").set(auth(user)).send(body);
  }

  it("books a call with a client and lists it, soonest first, with the client's name", async () => {
    const later = await book(coach, { clientId: client.id, startsAt: hoursFromNow(48), durationMinutes: 45 });
    const sooner = await book(coach, { clientId: client.id, startsAt: hoursFromNow(24) });

    expect(later.status).toBe(201);
    expect(later.body.message).toBeTruthy();
    expect(later.body.call).toMatchObject({ clientId: client.id, durationMinutes: 45 });
    expect(later.body.call.client).toMatchObject({ id: client.id, email: client.email });
    expect(sooner.body.call.durationMinutes).toBe(30);

    const list = await api.get("/v1/coach/calls").set(auth(coach));
    expect(list.status).toBe(200);
    const ids = (list.body.calls as { id: string }[]).map((call) => call.id);
    expect(ids.indexOf(sooner.body.call.id)).toBeLessThan(ids.indexOf(later.body.call.id));
  });

  it("lists from the given instant, so earlier calls today can still show", async () => {
    const soon = await book(coach, { clientId: client.id, startsAt: hoursFromNow(1) });
    const fromLater = await api.get("/v1/coach/calls").query({ from: hoursFromNow(2) }).set(auth(coach));
    const fromEarlier = await api.get("/v1/coach/calls").query({ from: hoursFromNow(-6) }).set(auth(coach));

    const has = (res: typeof fromLater) => (res.body.calls as { id: string }[]).some((call) => call.id === soon.body.call.id);
    expect(has(fromLater)).toBe(false);
    expect(has(fromEarlier)).toBe(true);
  });

  it("rejects a bad body, a bad query, and a time in the past or more than a year out", async () => {
    expect((await book(coach, { startsAt: hoursFromNow(24) })).status).toBe(400);
    expect((await book(coach, { clientId: client.id, startsAt: "next sunday" })).status).toBe(400);
    expect((await book(coach, { clientId: client.id, startsAt: hoursFromNow(24), durationMinutes: 5 })).status).toBe(400);
    expect((await book(coach, { clientId: client.id, startsAt: hoursFromNow(-2) })).status).toBe(400);
    expect((await book(coach, { clientId: client.id, startsAt: hoursFromNow(24 * 400) })).status).toBe(400);
    expect((await api.get("/v1/coach/calls").query({ from: "yesterday" }).set(auth(coach))).status).toBe(400);
  });

  it("needs a token, a coach, an approved coach, and the coach's own client", async () => {
    expect((await api.get("/v1/coach/calls")).status).toBe(401);
    expect((await api.post("/v1/coach/calls").send({ clientId: client.id, startsAt: hoursFromNow(24) })).status).toBe(401);
    expect((await api.get("/v1/coach/calls").set(auth(client))).status).toBe(403);
    expect((await book(client, { clientId: client.id, startsAt: hoursFromNow(24) })).status).toBe(403);
    expect((await book(pendingCoach, { clientId: client.id, startsAt: hoursFromNow(24) })).status).toBe(423);
    expect((await book(coach, { clientId: strangerClient.id, startsAt: hoursFromNow(24) })).status).toBe(403);
    expect((await book(otherCoach, { clientId: client.id, startsAt: hoursFromNow(24) })).status).toBe(403);
    expect(await prisma.scheduledCall.count({ where: { coachId: { in: [pendingCoach.id, otherCoach.id] } } })).toBe(0);
  });

  it("never shows a coach another coach's calls", async () => {
    const list = await api.get("/v1/coach/calls").set(auth(otherCoach));
    expect(list.status).toBe(200);
    expect(list.body.calls).toEqual([]);
  });

  it("cancels only the coach's own call", async () => {
    const call = await book(coach, { clientId: client.id, startsAt: hoursFromNow(30) });
    const id = call.body.call.id as string;

    expect((await api.delete(`/v1/coach/calls/${id}`)).status).toBe(401);
    expect((await api.delete(`/v1/coach/calls/${id}`).set(auth(otherCoach))).status).toBe(403);
    expect((await api.delete(`/v1/coach/calls/${id}`).set(auth(client))).status).toBe(403);
    expect((await api.delete("/v1/coach/calls/no-such-call").set(auth(coach))).status).toBe(404);

    expect((await api.delete(`/v1/coach/calls/${id}`).set(auth(coach))).status).toBe(204);
    expect(await prisma.scheduledCall.findUnique({ where: { id } })).toBeNull();
    expect((await api.delete(`/v1/coach/calls/${id}`).set(auth(coach))).status).toBe(404);
  });

  it("drops a former client's calls from the list once the relationship ends", async () => {
    const leavingCoach = await registerUser("COACH", "callleaving");
    const leavingClient = await registerUser("CLIENT", "callleavingclient");
    try {
      await createAcceptedInvite(leavingCoach, leavingClient);
      expect((await book(leavingCoach, { clientId: leavingClient.id, startsAt: hoursFromNow(24) })).status).toBe(201);

      await api.post(`/v1/coach/clients/${leavingClient.id}/end`).set(auth(leavingCoach));

      const list = await api.get("/v1/coach/calls").set(auth(leavingCoach));
      expect(list.body.calls).toEqual([]);
    } finally {
      await cleanupUser(leavingCoach.id);
      await cleanupUser(leavingClient.id);
    }
  });
});
