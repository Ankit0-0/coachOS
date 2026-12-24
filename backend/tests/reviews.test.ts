import { afterAll, describe, expect, it, vi } from "vitest";

import { prisma } from "../src/config/prisma.config.js";
import { averageOf, badgesFor, publicRating } from "../src/features/review/service.js";
import { api, cleanupUser, createAcceptedInvite, registerUser, type TestUser } from "./helpers.js";

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const users: string[] = [];

async function listedCoach(prefix: string, profile: Record<string, unknown> = {}) {
  const coach = await registerUser("COACH", prefix);
  users.push(coach.id);
  const res = await api.patch("/v1/coach/profile").set(auth(coach)).send({ listedInExplore: true, ...profile });
  expect(res.status).toBe(200);
  return coach;
}

async function client(prefix: string) {
  const created = await registerUser("CLIENT", prefix);
  users.push(created.id);
  return created;
}

/** Coached for `daysAgo` days: an accepted invite answered that long ago. */
async function coachedFor(coach: TestUser, someone: TestUser, daysAgo: number, status: "ACCEPTED" | "ENDED" = "ACCEPTED") {
  const inviteId = await createAcceptedInvite(coach, someone);
  await prisma.coachClientInvite.update({
    where: { id: inviteId },
    data: { status, respondedAt: new Date(Date.now() - daysAgo * DAY_MS) },
  });
}

/** Ratings from fresh clients, written straight to the table. */
async function seedRatings(coachId: string, ratings: number[]) {
  for (const rating of ratings) {
    const rater = await prisma.user.create({
      data: { email: `rater-${Date.now()}-${Math.random().toString(36).slice(2)}@vitest.local`, name: "Rater Test", role: "CLIENT" },
    });
    users.push(rater.id);
    await prisma.coachReview.create({ data: { coachId, clientId: rater.id, rating } });
  }
}

async function directoryEntry(viewer: TestUser, coachId: string) {
  const res = await api.get("/v1/client/coaches").set(auth(viewer));
  expect(res.status).toBe(200);
  return res.body.coaches.find((coach: { id: string }) => coach.id === coachId);
}

describe("coach ratings", () => {
  afterAll(async () => {
    for (const id of users) await cleanupUser(id);
  });

  describe("who may rate", () => {
    it("refuses a client the coach never coached", async () => {
      const coach = await listedCoach("rv-none-coach");
      const stranger = await client("rv-none-client");

      const own = await api.get(`/v1/client/coaches/${coach.id}/review`).set(auth(stranger));
      expect(own.status).toBe(200);
      expect(own.body).toMatchObject({ review: null, canReview: false });
      expect((await api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(stranger)).send({ rating: 5 })).status).toBe(403);
    });

    it("waits until they've been coached for 7 days", async () => {
      const coach = await listedCoach("rv-week-coach");
      const fresh = await client("rv-week-client");
      await coachedFor(coach, fresh, 6);
      expect((await api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(fresh)).send({ rating: 4 })).status).toBe(403);

      await prisma.coachClientInvite.updateMany({ where: { coachId: coach.id, clientId: fresh.id }, data: { respondedAt: new Date(Date.now() - 7 * DAY_MS - 1000) } });
      const ok = await api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(fresh)).send({ rating: 4 });
      expect(ok.status).toBe(200);
    });

    it("lets a former client rate (ENDED)", async () => {
      const coach = await listedCoach("rv-ended-coach");
      const former = await client("rv-ended-client");
      await coachedFor(coach, former, 30, "ENDED");
      const own = await api.get(`/v1/client/coaches/${coach.id}/review`).set(auth(former));
      expect(own.body.canReview).toBe(true);
      expect((await api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(former)).send({ rating: 3 })).status).toBe(200);
    });
  });

  it("upserts one rating per pair and tells the coach only about the first", async () => {
    const coach = await listedCoach("rv-upsert-coach");
    const rater = await client("rv-upsert-client");
    await coachedFor(coach, rater, 10);

    const first = await api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(rater)).send({ rating: 4, comment: "  Clear plans.  " });
    expect(first.status).toBe(200);
    expect(first.body.review).toMatchObject({ rating: 4, comment: "Clear plans." });

    const changed = await api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(rater)).send({ rating: 5 });
    expect(changed.body.review).toMatchObject({ rating: 5, comment: null });
    expect(await prisma.coachReview.count({ where: { coachId: coach.id } })).toBe(1);

    const own = await api.get(`/v1/client/coaches/${coach.id}/review`).set(auth(rater));
    expect(own.body).toMatchObject({ review: { rating: 5, comment: null }, canReview: true });

    await vi.waitFor(async () => {
      const rows = await prisma.inboxItem.findMany({ where: { userId: coach.id, title: "New rating" } });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.body).toBe("rv-upsert-client rated you.");
      expect(rows[0]!.url).toBe("/profile");
    });
  });

  it("rejects bad ratings, anonymous callers and the wrong role", async () => {
    const coach = await listedCoach("rv-bad-coach");
    const rater = await client("rv-bad-client");
    await coachedFor(coach, rater, 10);
    const put = (body: unknown) => api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(rater)).send(body as object);
    expect((await put({ rating: 0 })).status).toBe(400);
    expect((await put({ rating: 6 })).status).toBe(400);
    expect((await put({ rating: 4.5 })).status).toBe(400);
    expect((await put({ rating: 4, comment: "x".repeat(501) })).status).toBe(400);
    expect((await api.put(`/v1/client/coaches/${coach.id}/review`).send({ rating: 4 })).status).toBe(401);
    expect((await api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(coach)).send({ rating: 4 })).status).toBe(403);
    expect((await api.get("/v1/coach/profile/reviews").set(auth(rater))).status).toBe(403);
    expect((await api.get("/v1/coach/profile/reviews")).status).toBe(401);
  });

  it("shows the coach every rating with first names and comments", async () => {
    const coach = await listedCoach("rv-list-coach");
    const rater = await client("rv-list-client");
    await coachedFor(coach, rater, 10);
    await api.put(`/v1/client/coaches/${coach.id}/review`).set(auth(rater)).send({ rating: 4, comment: "Good check-ins." });
    await seedRatings(coach.id, [5, 5]);

    const res = await api.get("/v1/coach/profile/reviews").set(auth(coach));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ average: 4.6, count: 3 });
    expect(res.body.reviews).toHaveLength(3);
    expect(res.body.reviews).toEqual(
      expect.arrayContaining([expect.objectContaining({ clientFirstName: "rv-list-client", rating: 4, comment: "Good check-ins." })]),
    );
  });

  describe("in Explore", () => {
    it("shows no rating under 3 ratings, then the average (cut, not rounded) and count", async () => {
      const viewer = await client("rv-dir-viewer");
      const coach = await listedCoach("rv-dir-coach");
      await seedRatings(coach.id, [5, 4]);
      let entry = await directoryEntry(viewer, coach.id);
      expect(entry).toMatchObject({ rating: null, reviewCount: 2 });
      expect(entry.badges).toContain("NEW_COACH");

      await seedRatings(coach.id, [5]);
      entry = await directoryEntry(viewer, coach.id);
      expect(entry).toMatchObject({ rating: { average: 4.6, count: 3 }, reviewCount: 3 });
      expect(entry.badges).not.toContain("NEW_COACH");

      const detail = await api.get(`/v1/client/coaches/${coach.id}`).set(auth(viewer));
      expect(detail.body.coach).toMatchObject({ rating: { average: 4.6, count: 3 }, reviewCount: 3 });
      expect(detail.body.coach.comment).toBeUndefined();
    });

    it("carries certifications, languages, the call switch and badges", async () => {
      const viewer = await client("rv-fields-viewer");
      const coach = await listedCoach("rv-fields-coach", {
        certifications: ["ACE CPT", " ace cpt ", "ISSA Nutrition"],
        languages: ["Hindi", "English"],
        acceptsCallRequests: false,
      });
      const entry = await directoryEntry(viewer, coach.id);
      expect(entry).toMatchObject({
        certifications: ["ACE CPT", "ISSA Nutrition"],
        languages: ["Hindi", "English"],
        acceptsCallRequests: false,
        badges: ["CERTIFIED", "NEW_COACH"],
      });
    });

    it("marks top rated only from 5 ratings averaging 4.5 or more", async () => {
      const viewer = await client("rv-top-viewer");
      const exact = await listedCoach("rv-top-exact");
      await seedRatings(exact.id, [5, 5, 5, 4, 4, 4]);
      expect((await directoryEntry(viewer, exact.id)).badges).toEqual(["TOP_RATED", "FREE_CALL"]);

      const under = await listedCoach("rv-top-under");
      await seedRatings(under.id, [5, 5, 4, 4, 4]);
      expect((await directoryEntry(viewer, under.id)).badges).toEqual(["FREE_CALL"]);
    });
  });

  describe("rules", () => {
    const profile = { certifications: [] as string[], acceptsCallRequests: false };

    it("cuts the average to one decimal", () => {
      expect(averageOf({ count: 3, sum: 14 })).toBe(4.6);
      expect(averageOf({ count: 10, sum: 47 })).toBe(4.7);
      expect(averageOf({ count: 0, sum: 0 })).toBeNull();
    });

    it("keeps the public rating null under 3 ratings", () => {
      expect(publicRating({ count: 2, sum: 10 })).toBeNull();
      expect(publicRating({ count: 3, sum: 15 })).toEqual({ average: 5, count: 3 });
    });

    it("applies each badge at its boundary", () => {
      expect(badgesFor({ count: 4, sum: 20 }, profile)).toEqual([]);
      expect(badgesFor({ count: 5, sum: 23 }, profile)).toEqual(["TOP_RATED"]);
      expect(badgesFor({ count: 6, sum: 27 }, profile)).toEqual(["TOP_RATED"]);
      expect(badgesFor({ count: 6, sum: 26 }, profile)).toEqual([]);
      expect(badgesFor({ count: 2, sum: 10 }, profile)).toEqual(["NEW_COACH"]);
      expect(badgesFor({ count: 3, sum: 9 }, profile)).toEqual([]);
      expect(badgesFor({ count: 0, sum: 0 }, { certifications: ["ACE"], acceptsCallRequests: true })).toEqual([
        "CERTIFIED",
        "NEW_COACH",
        "FREE_CALL",
      ]);
    });
  });
});
