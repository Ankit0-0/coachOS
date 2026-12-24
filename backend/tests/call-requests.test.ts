import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../src/config/prisma.config.js";
import { createCallRequest, isAllowedCallMove, isCallDateAllowed } from "../src/features/call-request/service.js";
import { addDays, INDIA_TIME_ZONE, shortDayLabel, todayIn } from "../src/utils/calendar.js";
import { normalizeIndianMobile } from "../src/utils/phone.js";
import { sendPushMessages, type PushMessage } from "../src/utils/push.js";
import { api, cleanupUser, createAcceptedInvite, registerUser, type TestUser } from "./helpers.js";

// Expo is stood in for; every push the backend would send lands here.
vi.mock("../src/utils/push.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/utils/push.js")>();
  return { ...original, sendPushMessages: vi.fn(async () => [] as string[]) };
});
const sent = vi.mocked(sendPushMessages);

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

const users: string[] = [];
let tokenCounter = 0;

async function withPushToken(user: TestUser): Promise<string> {
  tokenCounter += 1;
  const token = `ExponentPushToken[call-${Date.now()}-${tokenCounter}]`;
  expect((await api.post("/v1/push-tokens").set(auth(user)).send({ token, platform: "ANDROID" })).status).toBe(201);
  return token;
}

function pushesTo(token: string): PushMessage[] {
  return sent.mock.calls.flatMap(([messages]) => messages).filter((message) => message.to === token);
}

async function listedCoach(prefix: string, profile: Record<string, unknown> = {}) {
  const coach = await registerUser("COACH", prefix);
  users.push(coach.id);
  expect((await api.patch("/v1/coach/profile").set(auth(coach)).send({ listedInExplore: true, ...profile })).status).toBe(200);
  return coach;
}

async function client(prefix: string) {
  const created = await registerUser("CLIENT", prefix);
  users.push(created.id);
  return created;
}

const today = () => todayIn(INDIA_TIME_ZONE);
const MESSAGE = "I want to lose 5 kg before March.";

function request(coachId: string, overrides: Record<string, unknown> = {}) {
  return { coachId, date: addDays(today(), 1), message: MESSAGE, phone: "98765 43210", ...overrides };
}

function post(user: TestUser, body: Record<string, unknown>) {
  return api.post("/v1/client/call-requests").set(auth(user)).send(body);
}

describe("call requests", () => {
  beforeEach(() => sent.mockClear());

  afterAll(async () => {
    for (const id of users) await cleanupUser(id);
  });

  describe("rules", () => {
    it("allows tomorrow through five days ahead", () => {
      const day = "2026-12-29";
      expect(isCallDateAllowed(day, day)).toBe(false);
      expect(isCallDateAllowed(addDays(day, 1), day)).toBe(true);
      expect(isCallDateAllowed(addDays(day, 5), day)).toBe(true);
      expect(isCallDateAllowed(addDays(day, 6), day)).toBe(false);
      expect(isCallDateAllowed(addDays(day, -1), day)).toBe(false);
    });

    it("moves only forward", () => {
      expect(isAllowedCallMove("PENDING", "CONFIRMED")).toBe(true);
      expect(isAllowedCallMove("PENDING", "DECLINED")).toBe(true);
      expect(isAllowedCallMove("PENDING", "DONE")).toBe(false);
      expect(isAllowedCallMove("CONFIRMED", "DONE")).toBe(true);
      expect(isAllowedCallMove("CONFIRMED", "DECLINED")).toBe(true);
      expect(isAllowedCallMove("DONE", "CONFIRMED")).toBe(false);
      expect(isAllowedCallMove("DECLINED", "CONFIRMED")).toBe(false);
      expect(isAllowedCallMove("CANCELLED", "CONFIRMED")).toBe(false);
    });

    it("reads Indian mobile numbers", () => {
      expect(normalizeIndianMobile("98765 43210")).toBe("+919876543210");
      expect(normalizeIndianMobile("+91 98765-43210")).toBe("+919876543210");
      expect(normalizeIndianMobile("919876543210")).toBe("+919876543210");
      expect(normalizeIndianMobile("(987) 654-3210")).toBe("+919876543210");
      expect(normalizeIndianMobile("5876543210")).toBeNull();
      expect(normalizeIndianMobile("98765")).toBeNull();
      expect(normalizeIndianMobile("+44 7911 123456")).toBeNull();
    });

    it("labels days for notifications", () => {
      expect(shortDayLabel("2026-12-30")).toBe("Wed 30 Dec");
    });
  });

  describe("POST /v1/client/call-requests", () => {
    it("creates a request with a normalised phone and tells the coach without quoting the message", async () => {
      const coach = await listedCoach("cr-ok-coach");
      const asker = await client("cr-ok-client");
      const coachToken = await withPushToken(coach);
      const date = addDays(today(), 1);

      const res = await post(asker, request(coach.id, { phone: "+91 98765-43210" }));
      expect(res.status).toBe(201);
      expect(res.body.callRequest).toMatchObject({ coachId: coach.id, date, message: MESSAGE, phone: "+919876543210", status: "PENDING" });

      await vi.waitFor(() => expect(pushesTo(coachToken)).toHaveLength(1));
      const push = pushesTo(coachToken)[0]!;
      expect(push.title).toBe("Call request");
      expect(push.body).toBe(`cr-ok-client wants a call on ${shortDayLabel(date)}.`);
      expect(push.body).not.toContain("5 kg");
      expect(push.data).toEqual({ url: `/calendar?date=${date}` });
    });

    it("accepts tomorrow and five days ahead, and refuses today and six days ahead", async () => {
      const asker = await client("cr-days-client");
      const coachA = await listedCoach("cr-days-a");
      const coachB = await listedCoach("cr-days-b");
      expect((await post(asker, request(coachA.id, { date: today() }))).status).toBe(400);
      expect((await post(asker, request(coachA.id, { date: addDays(today(), 6) }))).status).toBe(400);
      expect((await post(asker, request(coachA.id, { date: addDays(today(), 1) }))).status).toBe(201);
      expect((await post(asker, request(coachB.id, { date: addDays(today(), 5) }))).status).toBe(201);
    });

    it("answers 404 for a coach who isn't listed, and 409 when they take no calls", async () => {
      const asker = await client("cr-404-client");
      const unlisted = await registerUser("COACH", "cr-404-unlisted");
      users.push(unlisted.id);
      const callsOff = await listedCoach("cr-409-off", { acceptsCallRequests: false });
      expect((await post(asker, request(unlisted.id))).status).toBe(404);
      expect((await post(asker, request("no-such-coach"))).status).toBe(404);
      expect((await post(asker, request(callsOff.id))).status).toBe(409);
      await expect(createCallRequest(asker.id, request(callsOff.id) as never)).rejects.toThrow("CALLS_OFF");
    });

    it("refuses the client's own coach", async () => {
      const coach = await listedCoach("cr-own-coach");
      const theirs = await client("cr-own-client");
      await createAcceptedInvite(coach, theirs);
      expect((await post(theirs, request(coach.id))).status).toBe(409);
      await expect(createCallRequest(theirs.id, { ...request(coach.id), phone: "+919876543210" } as never)).rejects.toThrow("ALREADY_YOUR_COACH");
    });

    it("allows one open request per coach and three in all", async () => {
      const asker = await client("cr-limit-client");
      const coaches = [];
      for (const letter of ["a", "b", "c", "d"]) coaches.push(await listedCoach(`cr-limit-${letter}`));
      const [a, b, c, d] = coaches as [TestUser, TestUser, TestUser, TestUser];

      expect((await post(asker, request(a.id))).status).toBe(201);
      expect((await post(asker, request(a.id, { date: addDays(today(), 2) }))).status).toBe(409);
      await expect(createCallRequest(asker.id, { ...request(a.id), phone: "+919876543210" } as never)).rejects.toThrow("CALL_ALREADY_REQUESTED");

      expect((await post(asker, request(b.id))).status).toBe(201);
      expect((await post(asker, request(c.id))).status).toBe(201);
      expect((await post(asker, request(d.id))).status).toBe(409);
      await expect(createCallRequest(asker.id, { ...request(d.id), phone: "+919876543210" } as never)).rejects.toThrow("TOO_MANY_CALL_REQUESTS");

      // A declined one no longer counts.
      const open = await prisma.callRequest.findFirstOrThrow({ where: { clientId: asker.id, coachId: c.id } });
      await prisma.callRequest.update({ where: { id: open.id }, data: { status: "DECLINED" } });
      expect((await post(asker, request(d.id))).status).toBe(201);
    });

    it("saves the phone only to an empty profile phone", async () => {
      const coachA = await listedCoach("cr-save-a");
      const coachB = await listedCoach("cr-save-b");
      const asker = await client("cr-save-client");

      expect((await post(asker, request(coachA.id, { phone: "+91 98765 43210", savePhone: true }))).status).toBe(201);
      expect((await prisma.clientProfile.findUnique({ where: { userId: asker.id } }))?.phone).toBe("919876543210");

      expect((await post(asker, request(coachB.id, { phone: "91234 56789", savePhone: true }))).status).toBe(201);
      expect((await prisma.clientProfile.findUnique({ where: { userId: asker.id } }))?.phone).toBe("919876543210");

      const quiet = await client("cr-save-quiet");
      const coachC = await listedCoach("cr-save-c");
      expect((await post(quiet, request(coachC.id))).status).toBe(201);
      expect(await prisma.clientProfile.findUnique({ where: { userId: quiet.id } })).toBeNull();
    });

    it("rejects bad bodies, anonymous callers and coaches", async () => {
      const coach = await listedCoach("cr-bad-coach");
      const asker = await client("cr-bad-client");
      expect((await post(asker, request(coach.id, { message: "Call me" }))).status).toBe(400);
      expect((await post(asker, request(coach.id, { message: "x".repeat(501) }))).status).toBe(400);
      expect((await post(asker, request(coach.id, { phone: "12345" }))).status).toBe(400);
      expect((await post(asker, request(coach.id, { phone: "5876543210" }))).status).toBe(400);
      expect((await post(asker, request(coach.id, { date: "2026-02-30" }))).status).toBe(400);
      expect((await api.post("/v1/client/call-requests").send(request(coach.id))).status).toBe(401);
      expect((await post(coach, request(coach.id))).status).toBe(403);
    });
  });

  describe("the client's list and cancelling", () => {
    it("lists, cancels with a note to the coach, and refuses other people's and repeats", async () => {
      const coach = await listedCoach("cr-cancel-coach");
      const asker = await client("cr-cancel-client");
      const other = await client("cr-cancel-other");
      const coachToken = await withPushToken(coach);
      const created = (await post(asker, request(coach.id))).body.callRequest;

      const listed = await api.get("/v1/client/call-requests").set(auth(asker));
      expect(listed.status).toBe(200);
      expect(listed.body.callRequests).toEqual([expect.objectContaining({ id: created.id, coach: { id: coach.id, name: "cr-cancel-coach Test" } })]);

      const detail = await api.get(`/v1/client/coaches/${coach.id}`).set(auth(asker));
      expect(detail.body.coach.openCallRequest).toEqual({ id: created.id, date: created.date, status: "PENDING" });

      expect((await api.delete(`/v1/client/call-requests/${created.id}`).set(auth(other))).status).toBe(404);
      const cancelled = await api.delete(`/v1/client/call-requests/${created.id}`).set(auth(asker));
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.callRequest.status).toBe("CANCELLED");
      expect((await api.delete(`/v1/client/call-requests/${created.id}`).set(auth(asker))).status).toBe(409);

      await vi.waitFor(() =>
        expect(pushesTo(coachToken).map((push) => push.body)).toContain(`cr-cancel-client cancelled their call request for ${shortDayLabel(created.date)}.`),
      );
      expect((await api.get(`/v1/client/coaches/${coach.id}`).set(auth(asker))).body.coach.openCallRequest).toBeNull();
      expect((await api.get("/v1/client/call-requests").set(auth(coach))).status).toBe(403);
    });
  });

  describe("the coach's side", () => {
    it("lists requests in a window with the client's name, phone and message, and only their own", async () => {
      const coach = await listedCoach("cr-list-coach");
      const otherCoach = await listedCoach("cr-list-other");
      const asker = await client("cr-list-client");
      await post(asker, request(coach.id, { date: addDays(today(), 2) }));

      const window = { from: today(), to: addDays(today(), 7) };
      const res = await api.get("/v1/coach/call-requests").query(window).set(auth(coach));
      expect(res.status).toBe(200);
      expect(res.body.callRequests).toEqual([
        expect.objectContaining({
          client: { id: asker.id, name: "cr-list-client Test", avatarUrl: null },
          date: addDays(today(), 2),
          message: MESSAGE,
          phone: "+919876543210",
          status: "PENDING",
        }),
      ]);
      expect((await api.get("/v1/coach/call-requests").query(window).set(auth(otherCoach))).body.callRequests).toEqual([]);
      expect((await api.get("/v1/coach/call-requests").query({ from: today(), to: today() }).set(auth(coach))).body.callRequests).toEqual([]);
      expect((await api.get("/v1/coach/call-requests").query({ from: window.to, to: window.from }).set(auth(coach))).status).toBe(400);
      expect((await api.get("/v1/coach/call-requests").set(auth(coach))).status).toBe(400);
      expect((await api.get("/v1/coach/call-requests").query(window).set(auth(asker))).status).toBe(403);
      expect((await api.get("/v1/coach/call-requests").query(window)).status).toBe(401);
    });

    it("confirms, marks done, and refuses moves that skip or go back", async () => {
      const coach = await listedCoach("cr-move-coach");
      const asker = await client("cr-move-client");
      const clientToken = await withPushToken(asker);
      const created = (await post(asker, request(coach.id))).body.callRequest;
      const patch = (status: string, as: TestUser = coach) => api.patch(`/v1/coach/call-requests/${created.id}`).set(auth(as)).send({ status });

      expect((await patch("DONE")).status).toBe(409);
      const confirmed = await patch("CONFIRMED");
      expect(confirmed.status).toBe(200);
      expect(confirmed.body.callRequest.status).toBe("CONFIRMED");
      expect(confirmed.body.callRequest.respondedAt).not.toBeNull();
      await vi.waitFor(() => expect(pushesTo(clientToken)).toHaveLength(1));
      expect(pushesTo(clientToken)[0]).toMatchObject({
        title: "Call confirmed",
        body: `cr-move-coach confirmed your call on ${shortDayLabel(created.date)}. Keep your phone handy.`,
        data: { url: `/coaches/${coach.id}` },
      });
      expect((await api.get(`/v1/client/coaches/${coach.id}`).set(auth(asker))).body.coach.openCallRequest.status).toBe("CONFIRMED");

      expect((await patch("DONE")).status).toBe(200);
      expect((await patch("CONFIRMED")).status).toBe(409);
      expect((await patch("DECLINED")).status).toBe(409);
      expect((await patch("CANCELLED")).status).toBe(400);
      // Marking done doesn't notify the client.
      expect(pushesTo(clientToken)).toHaveLength(1);
    });

    it("declines with a note to the client, and keeps other coaches and pending coaches out", async () => {
      const coach = await listedCoach("cr-decline-coach");
      const other = await listedCoach("cr-decline-other");
      const asker = await client("cr-decline-client");
      const clientToken = await withPushToken(asker);
      const created = (await post(asker, request(coach.id))).body.callRequest;
      const url = `/v1/coach/call-requests/${created.id}`;

      expect((await api.patch(url).set(auth(other)).send({ status: "CONFIRMED" })).status).toBe(404);
      expect((await api.patch(url).set(auth(asker)).send({ status: "CONFIRMED" })).status).toBe(403);
      expect((await api.patch(url).send({ status: "CONFIRMED" })).status).toBe(401);

      await prisma.user.update({ where: { id: coach.id }, data: { coachApprovalStatus: "PENDING" } });
      expect((await api.patch(url).set(auth(coach)).send({ status: "DECLINED" })).status).toBe(423);
      await prisma.user.update({ where: { id: coach.id }, data: { coachApprovalStatus: "APPROVED" } });

      expect((await api.patch(url).set(auth(coach)).send({ status: "DECLINED" })).status).toBe(200);
      await vi.waitFor(() => expect(pushesTo(clientToken)).toHaveLength(1));
      expect(pushesTo(clientToken)[0]).toMatchObject({
        title: "Call not possible",
        body: `cr-decline-coach can't take a call on ${shortDayLabel(created.date)}. Pick another day on their profile.`,
      });
      expect((await api.get(`/v1/client/coaches/${coach.id}`).set(auth(asker))).body.coach.openCallRequest).toBeNull();
    });
  });

  describe("coach profile fields", () => {
    it("saves certifications, languages and the call switch, trimmed and de-duplicated", async () => {
      const coach = await registerUser("COACH", "cr-profile-coach");
      users.push(coach.id);
      const res = await api
        .patch("/v1/coach/profile")
        .set(auth(coach))
        .send({ certifications: [" ACE CPT ", "ace cpt", "ISSA"], languages: ["Hindi", "hindi", "English"], acceptsCallRequests: false });
      expect(res.status).toBe(200);
      expect(res.body.profile).toMatchObject({ certifications: ["ACE CPT", "ISSA"], languages: ["Hindi", "English"], acceptsCallRequests: false });

      const fresh = await registerUser("COACH", "cr-profile-fresh");
      users.push(fresh.id);
      expect((await api.get("/v1/coach/profile").set(auth(fresh))).body.profile).toMatchObject({
        certifications: [],
        languages: [],
        acceptsCallRequests: true,
      });
    });

    it("rejects too many or badly sized labels", async () => {
      const coach = await registerUser("COACH", "cr-profile-bad");
      users.push(coach.id);
      const patch = (body: Record<string, unknown>) => api.patch("/v1/coach/profile").set(auth(coach)).send(body);
      expect((await patch({ certifications: Array.from({ length: 11 }, (_, index) => `Cert ${index}`) })).status).toBe(400);
      expect((await patch({ certifications: ["A"] })).status).toBe(400);
      expect((await patch({ certifications: ["x".repeat(61)] })).status).toBe(400);
      expect((await patch({ languages: ["Hindi", "English", "Tamil", "Telugu", "Bengali", "Marathi", "Gujarati"] })).status).toBe(400);
      expect((await patch({ languages: ["x".repeat(31)] })).status).toBe(400);
      expect((await patch({ acceptsCallRequests: "yes" })).status).toBe(400);
    });
  });
});
