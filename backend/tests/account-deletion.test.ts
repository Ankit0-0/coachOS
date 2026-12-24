import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../src/config/prisma.config.js";
import {
  api,
  cleanupUser,
  createAcceptedInvite,
  createAdmin,
  registerUser,
  VALID_WORKOUT_CONTENT,
  type TestUser,
} from "./helpers.js";

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

const leftovers: string[] = [];

/** A coach and client with a plan, an assignment, a check-in, a weigh-in and a daily session between them. */
async function coachingPair(prefix: string) {
  const coach = await registerUser("COACH", `${prefix}-coach`);
  const client = await registerUser("CLIENT", `${prefix}-client`);
  leftovers.push(coach.id, client.id);
  await createAcceptedInvite(coach, client);

  const plan = await api.post("/v1/coach/plans").set(auth(coach)).send({ type: "WORKOUT", title: "Deletable", content: VALID_WORKOUT_CONTENT });
  const assignment = await api.post("/v1/coach/assignments").set(auth(coach)).send({ clientId: client.id, planId: plan.body.plan.id });
  expect(assignment.status).toBe(201);
  const today = new Date().toISOString().slice(0, 10);
  const checkIn = await api
    .post("/v1/tracking/checkin")
    .set(auth(client))
    .send({ assignmentId: assignment.body.assignment.id, date: today, completedItemIds: [] });
  expect(checkIn.status).toBeLessThan(300);
  await prisma.mealMacros.create({
    data: { checkInId: checkIn.body.checkIn.id, mealItemId: "meal", kcal: 1, proteinG: 1, fatG: 1, carbG: 1, fibreG: 0 },
  });
  expect((await api.post("/v1/tracking/weight").set(auth(client)).send({ date: today, weightKg: 70 })).status).toBeLessThan(300);
  const session = await api
    .post("/v1/coach/sessions")
    .set(auth(coach))
    .send({
      title: "Morning strength",
      recurrence: "WEEKLY",
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      startDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      startMinute: 7 * 60,
      timeZone: "Asia/Kolkata",
      clientIds: [client.id],
    });
  expect(session.status).toBe(201);
  const sessionId = session.body.session.id as string;
  const firstDate = session.body.session.startDate as string;
  expect((await api.post(`/v1/coach/sessions/${sessionId}/occurrences/${firstDate}/cancel`).set(auth(coach))).status).toBe(200);

  return {
    coach,
    client,
    sessionId,
    planId: plan.body.plan.id as string,
    assignmentId: assignment.body.assignment.id as string,
  };
}

describe("DELETE /v1/account", () => {
  afterAll(async () => {
    for (const id of leftovers) await cleanupUser(id);
  });

  it("deletes a client and everything of theirs, and leaves their coach and the coach's plan alone", async () => {
    const { coach, client, sessionId, planId, assignmentId } = await coachingPair("del-c");

    const res = await api.delete("/v1/account").set(auth(client));

    expect(res.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: client.id } })).toBeNull();
    expect(await prisma.planAssignment.findUnique({ where: { id: assignmentId } })).toBeNull();
    expect(await prisma.checkIn.count({ where: { assignmentId } })).toBe(0);
    expect(await prisma.mealMacros.count({ where: { checkIn: { assignmentId } } })).toBe(0);
    expect(await prisma.weightEntry.count({ where: { clientId: client.id } })).toBe(0);
    expect(await prisma.coachClientInvite.count({ where: { clientEmail: client.email } })).toBe(0);
    expect(await prisma.sessionAttendee.count({ where: { clientId: client.id } })).toBe(0);
    // The coach's session stays; only the client comes off it.
    expect(await prisma.coachSession.findUnique({ where: { id: sessionId } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: coach.id } })).not.toBeNull();
    expect(await prisma.plan.findUnique({ where: { id: planId } })).not.toBeNull();
  });

  it("deletes a coach with the plans they wrote and their clients' assignments, and leaves the client's account", async () => {
    const { coach, client, sessionId, planId, assignmentId } = await coachingPair("del-k");

    const res = await api.delete("/v1/account").set(auth(coach));

    expect(res.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: coach.id } })).toBeNull();
    expect(await prisma.plan.findUnique({ where: { id: planId } })).toBeNull();
    expect(await prisma.planAssignment.findUnique({ where: { id: assignmentId } })).toBeNull();
    expect(await prisma.coachSession.findUnique({ where: { id: sessionId } })).toBeNull();
    expect(await prisma.sessionAttendee.count({ where: { sessionId } })).toBe(0);
    expect(await prisma.sessionException.count({ where: { sessionId } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: client.id } })).not.toBeNull();
  });

  it("removes ratings, call requests and inbox items with either side's account", async () => {
    const coach = await registerUser("COACH", "del-calls-coach");
    const client = await registerUser("CLIENT", "del-calls-client");
    const other = await registerUser("CLIENT", "del-calls-other");
    leftovers.push(coach.id, client.id, other.id);
    const call = { coachId: coach.id, date: "2026-12-30", message: "Intro call please.", phone: "+919876543210" };
    await prisma.callRequest.createMany({ data: [{ ...call, clientId: client.id }, { ...call, clientId: other.id }] });
    await prisma.coachReview.createMany({ data: [{ coachId: coach.id, clientId: client.id, rating: 5 }, { coachId: coach.id, clientId: other.id, rating: 4 }] });
    await prisma.inboxItem.createMany({ data: [{ userId: client.id, title: "T", body: "B" }, { userId: coach.id, title: "T", body: "B" }] });

    expect((await api.delete("/v1/account").set(auth(client))).status).toBe(200);
    expect(await prisma.callRequest.count({ where: { clientId: client.id } })).toBe(0);
    expect(await prisma.coachReview.count({ where: { clientId: client.id } })).toBe(0);
    expect(await prisma.inboxItem.count({ where: { userId: client.id } })).toBe(0);
    expect(await prisma.callRequest.count({ where: { coachId: coach.id } })).toBe(1);

    expect((await api.delete("/v1/account").set(auth(coach))).status).toBe(200);
    expect(await prisma.callRequest.count({ where: { coachId: coach.id } })).toBe(0);
    expect(await prisma.coachReview.count({ where: { coachId: coach.id } })).toBe(0);
    expect(await prisma.inboxItem.count({ where: { userId: coach.id } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: other.id } })).not.toBeNull();
  });

  it("stops the deleted user's still-unexpired token from restoring a session", async () => {
    const client = await registerUser("CLIENT", "del-me");
    leftovers.push(client.id);
    expect((await api.get("/v1/me").set(auth(client))).status).toBe(200);

    expect((await api.delete("/v1/account").set(auth(client))).status).toBe(200);

    expect((await api.get("/v1/me").set(auth(client))).status).toBe(401);
    expect((await api.delete("/v1/account").set(auth(client))).status).toBe(404);
  });

  it("refuses admins and anonymous callers", async () => {
    const admin = await createAdmin("del-admin");
    leftovers.push(admin.id);
    expect((await api.delete("/v1/account").set(auth(admin))).status).toBe(403);
    expect((await api.delete("/v1/account")).status).toBe(401);
  });
});
