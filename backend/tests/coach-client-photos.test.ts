import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const signed: string[] = [];

// Signing needs S3 settings the suite doesn't have; record what gets signed instead.
vi.mock("../src/features/upload/service.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/features/upload/service.js")>();
  return {
    ...actual,
    getSignedReadUrl: vi.fn(async (key: string | null) => {
      if (!key) return null;
      signed.push(key);
      return `https://signed.test/${key}?signature=1`;
    }),
  };
});

const { prisma } = await import("../src/config/prisma.config.js");
const { api, cleanupUser, createAcceptedInvite, registerUser } = await import("./helpers.js");
type TestUser = Awaited<ReturnType<typeof registerUser>>;

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

const DIET_CONTENT = {
  focus: "Gallery",
  summary: "Three meals.",
  days: [
    {
      dayIndex: 0,
      label: "Every day",
      calories: "2,000 kcal",
      meals: [
        { id: "breakfast", label: "Breakfast" },
        { id: "lunch", label: "Lunch" },
        { id: "dinner", label: "Dinner" },
      ],
    },
  ],
};

type Photo = { id: string; kind: string; date: string; url: string; title: string };

describe("GET /v1/coach/clients/:clientId/photos", () => {
  let coach: TestUser;
  let otherCoach: TestUser;
  let client: TestUser;
  let emptyClient: TestUser;
  const weightIds: Record<string, string> = {};
  const checkInIds: Record<string, string> = {};

  const at = (date: string) => new Date(`${date}T00:00:00.000Z`);
  const weightKey = (name: string) => `users/${client.id}/weight/${name}.jpg`;
  const mealKey = (name: string) => `users/${client.id}/diet/${name}.jpg`;

  beforeAll(async () => {
    coach = await registerUser("COACH", "gallerycoach");
    otherCoach = await registerUser("COACH", "galleryother");
    client = await registerUser("CLIENT", "galleryclient");
    emptyClient = await registerUser("CLIENT", "galleryempty");
    await createAcceptedInvite(coach, client);
    await createAcceptedInvite(coach, emptyClient);

    const plan = await api
      .post("/v1/coach/plans")
      .set(auth(coach))
      .send({ type: "DIET", title: "Gallery diet", cycleLengthDays: 1, content: DIET_CONTENT });
    const assigned = await api
      .post("/v1/coach/assignments")
      .set(auth(coach))
      .send({ clientId: client.id, planId: plan.body.plan.id });
    const assignmentId = assigned.body.assignment.id as string;

    for (const [date, weightKg, photo] of [
      ["2026-09-01", 64, "w1"],
      ["2026-09-02", 63.5, null],
      ["2026-09-03", 63, "w3"],
      ["2026-09-05", 62, "w5"],
    ] as const) {
      const row = await prisma.weightEntry.create({
        data: { clientId: client.id, date: at(date), weightKg, photoKey: photo ? weightKey(photo) : null },
      });
      weightIds[date] = row.id;
    }
    for (const [date, photos] of [
      ["2026-09-03", { lunch: mealKey("l3"), breakfast: mealKey("b3"), dinner: mealKey("d3") }],
      ["2026-09-04", { breakfast: mealKey("b4"), gone: mealKey("x4") }],
      ["2026-09-05", { lunch: mealKey("l5") }],
      ["2026-09-06", null],
    ] as const) {
      const row = await prisma.checkIn.create({
        data: { assignmentId, date: at(date), completedItemIds: [], ...(photos ? { photoKeys: photos } : {}) },
      });
      checkInIds[date] = row.id;
    }
  });

  beforeEach(() => {
    signed.length = 0;
  });

  afterAll(async () => {
    for (const user of [coach, otherCoach, client, emptyClient]) await cleanupUser(user.id);
  });

  const get = (user: TestUser, clientId: string, query: Record<string, string | number> = {}) =>
    api.get(`/v1/coach/clients/${clientId}/photos`).query(query).set(auth(user));

  const allIds = () => [
    `weight-${weightIds["2026-09-05"]}`,
    `checkin-${checkInIds["2026-09-05"]}-lunch`,
    `checkin-${checkInIds["2026-09-04"]}-breakfast`,
    `checkin-${checkInIds["2026-09-04"]}-gone`,
    `weight-${weightIds["2026-09-03"]}`,
    `checkin-${checkInIds["2026-09-03"]}-breakfast`,
    `checkin-${checkInIds["2026-09-03"]}-dinner`,
    `checkin-${checkInIds["2026-09-03"]}-lunch`,
    `weight-${weightIds["2026-09-01"]}`,
  ];

  it("returns every photo newest first, with titles, and signs only that page", async () => {
    const res = await get(coach, client.id);
    expect(res.status).toBe(200);
    const photos = res.body.photos as Photo[];
    expect(photos.map((photo) => photo.id)).toEqual(allIds());
    expect(res.body.nextCursor).toBeNull();
    expect(photos[0]).toEqual({
      id: `weight-${weightIds["2026-09-05"]}`,
      kind: "physique",
      date: "2026-09-05",
      url: `https://signed.test/${weightKey("w5")}?signature=1`,
      title: "62 kg",
    });
    expect(photos[1]).toMatchObject({ kind: "meal", date: "2026-09-05", title: "Lunch" });
    // A meal no longer in the plan still shows, under a plain name.
    expect(photos[3]).toMatchObject({ kind: "meal", title: "Meal" });
    expect(signed).toHaveLength(9);

    signed.length = 0;
    const first = await get(coach, client.id, { limit: 2 });
    expect(first.body.photos).toHaveLength(2);
    expect(signed).toHaveLength(2);
  });

  it("pages through with the cursor without repeating or skipping a photo", async () => {
    for (const limit of [1, 2, 3, 4]) {
      const seen: string[] = [];
      let before: string | null = null;
      for (let page = 0; page < 20; page += 1) {
        const res = await get(coach, client.id, { limit, ...(before ? { before } : {}) });
        expect(res.status).toBe(200);
        seen.push(...(res.body.photos as Photo[]).map((photo) => photo.id));
        before = res.body.nextCursor;
        if (!before) break;
      }
      expect(seen).toEqual(allIds());
      expect(before).toBeNull();
    }
  });

  it("filters by kind", async () => {
    const physique = await get(coach, client.id, { kind: "physique" });
    expect((physique.body.photos as Photo[]).map((photo) => photo.id)).toEqual(allIds().filter((id) => id.startsWith("weight-")));

    const meals = await get(coach, client.id, { kind: "meal", limit: 2 });
    expect((meals.body.photos as Photo[]).every((photo) => photo.kind === "meal")).toBe(true);
    const rest = await get(coach, client.id, { kind: "meal", before: meals.body.nextCursor });
    expect([...meals.body.photos, ...rest.body.photos].map((photo: Photo) => photo.id)).toEqual(
      allIds().filter((id) => id.startsWith("checkin-")),
    );
    expect(rest.body.nextCursor).toBeNull();
  });

  it("is empty for a client with no photos", async () => {
    const res = await get(coach, emptyClient.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ photos: [], nextCursor: null });
  });

  it("refuses another coach and the client", async () => {
    expect((await get(otherCoach, client.id)).status).toBe(403);
    expect((await get(client, client.id)).status).toBe(403);
    expect(signed).toEqual([]);
  });

  it("rejects a bad cursor, kind or limit", async () => {
    expect((await get(coach, client.id, { before: "not-a-cursor" })).status).toBe(400);
    expect((await get(coach, client.id, { kind: "selfie" })).status).toBe(400);
    expect((await get(coach, client.id, { limit: 0 })).status).toBe(400);
    expect((await get(coach, client.id, { limit: 61 })).status).toBe(400);
  });
});
