import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const photoReads: string[] = [];

vi.mock("../src/features/upload/service.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/features/upload/service.js")>();
  return {
    ...actual,
    getObjectBytes: vi.fn(async (key: string) => {
      photoReads.push(key);
      return { contentType: "image/jpeg", bytes: Buffer.from("not really a jpeg") };
    }),
  };
});

const { api, cleanupUser, createAcceptedInvite, grantAiConsent, registerPendingCoach, registerUser } = await import("./helpers.js");
const { nullAiProvider, setAiProviderForTesting } = await import("../src/features/ai/index.js");
const { prisma } = await import("../src/config/prisma.config.js");
type TestUser = Awaited<ReturnType<typeof registerUser>>;
type AiProvider = import("../src/features/ai/index.js").AiProvider;

function auth(user: TestUser) {
  return { Authorization: `Bearer ${user.token}` };
}

/** A provider that answers with `data` for every call and records what it was sent. */
function stubProvider(data: unknown, supportsImages = true) {
  const calls: { user: string; images: number }[] = [];
  const provider: AiProvider = {
    name: "stub",
    supportsImages,
    async complete(request, validate) {
      calls.push({ user: request.user, images: request.images?.length ?? 0 });
      try {
        return { status: "ok", data: validate(data) };
      } catch {
        return { status: "unusable", reason: "invalid_shape" };
      }
    },
  };
  return { provider, calls };
}

const PANEER_100G = { kcal: 258, proteinG: 18.9, fatG: 14.8, carbG: 12.4, fibreG: 0 };
const EGGS_4 = { kcal: 270, proteinG: 26.6, fatG: 18.4, carbG: 0, fibreG: 0 };

/** Two meals with macros, one without (as every plan before this feature). */
const MACRO_DIET = {
  focus: "Protein first",
  summary: "Two tracked meals and a snack.",
  days: [
    {
      dayIndex: 0,
      label: "Every day",
      calories: "about 900",
      meals: [
        {
          id: "breakfast",
          label: "Breakfast: 100 g paneer / 4 eggs",
          macros: { kcal: 528, proteinG: 45.5, fatG: 33.2, carbG: 12.4, fibreG: 0 },
          items: [
            { food: "paneer", quantity: 100, unit: "g", grams: 100, matchedCode: "L003" },
            { food: "eggs", quantity: 4, unit: "piece", grams: 200, matchedCode: "M001" },
          ],
        },
        {
          id: "lunch",
          label: "Lunch: whatever's in the tiffin",
          macros: { kcal: 400, proteinG: 20, fatG: 10, carbG: 55, fibreG: 6 },
        },
        { id: "snack", label: "Snack: fruit" },
      ],
    },
  ],
};

const DATE = "2026-11-02";

describe("nutrition", () => {
  let coach: TestUser;
  let otherCoach: TestUser;
  let pendingCoach: TestUser;
  let client: TestUser;
  let otherClient: TestUser;
  let planId: string;
  let assignmentId: string;
  let otherAssignmentId: string;
  const mealKey = (name: string) => `users/${client.id}/diet/${name}.jpg`;

  beforeAll(async () => {
    coach = await registerUser("COACH", "nutricoach");
    otherCoach = await registerUser("COACH", "nutriother");
    pendingCoach = await registerPendingCoach("nutripending");
    client = await registerUser("CLIENT", "nutriclient");
    otherClient = await registerUser("CLIENT", "nutriclient2");
    await createAcceptedInvite(coach, client);
    await createAcceptedInvite(otherCoach, otherClient);
    for (const user of [coach, client, otherClient]) await grantAiConsent(user);

    const plan = await api
      .post("/v1/coach/plans")
      .set(auth(coach))
      .send({ type: "DIET", title: "Macro diet", cycleLengthDays: 1, content: MACRO_DIET });
    expect(plan.status).toBe(201);
    planId = plan.body.plan.id;
    const assigned = await api.post("/v1/coach/assignments").set(auth(coach)).send({ clientId: client.id, planId });
    assignmentId = assigned.body.assignment.id;

    const otherPlan = await api
      .post("/v1/coach/plans")
      .set(auth(otherCoach))
      .send({ type: "DIET", title: "Other diet", cycleLengthDays: 1, content: MACRO_DIET });
    const otherAssigned = await api
      .post("/v1/coach/assignments")
      .set(auth(otherCoach))
      .send({ clientId: otherClient.id, planId: otherPlan.body.plan.id });
    otherAssignmentId = otherAssigned.body.assignment.id;
  });

  afterEach(() => {
    setAiProviderForTesting(null);
    photoReads.length = 0;
  });

  afterAll(async () => {
    for (const user of [coach, otherCoach, pendingCoach, client, otherClient]) await cleanupUser(user.id);
  });

  describe("plan content", () => {
    it("keeps meal macros and items through a save and a read", async () => {
      const saved = await api.get(`/v1/coach/plans/${planId}`).set(auth(coach));
      expect(saved.status).toBe(200);
      const meals = saved.body.plan.content.days[0].meals;
      expect(meals[0].macros).toEqual(MACRO_DIET.days[0]!.meals[0]!.macros);
      expect(meals[0].items).toEqual(MACRO_DIET.days[0]!.meals[0]!.items);
      expect(meals[1].macros).toEqual(MACRO_DIET.days[0]!.meals[1]!.macros);
      expect(meals[1]).not.toHaveProperty("items");
      // A meal without macros reads back without them, never as zeros.
      expect(meals[2]).toEqual({ id: "snack", label: "Snack: fruit" });
    });

    it("sends the macros to the client in the schedule", async () => {
      const schedule = await api.get(`/v1/client/schedule?from=${DATE}&to=${DATE}`).set(auth(client));
      const diet = schedule.body.schedule.find((entry: { type: string }) => entry.type === "DIET");
      expect(diet.content.meals[0].macros.kcal).toBe(528);
    });

    it("refuses malformed macros", async () => {
      const bad = structuredClone(MACRO_DIET);
      (bad.days[0]!.meals[0]!.macros as { kcal: number }).kcal = -5;
      const res = await api.post("/v1/coach/plans").set(auth(coach)).send({ type: "DIET", title: "Bad", cycleLengthDays: 1, content: bad });
      expect(res.status).toBe(400);
    });
  });

  describe("POST /v1/coach/nutrition/parse-meals", () => {
    it("parses a regular label without the model, with an unknown food as a null item", async () => {
      const { provider, calls } = stubProvider({ items: [] });
      setAiProviderForTesting(provider);

      const res = await api
        .post("/v1/coach/nutrition/parse-meals")
        .set(auth(coach))
        .send({ labels: ["Breakfast: 100 g paneer / 4 eggs / 100 g tofu"] });

      expect(res.status).toBe(200);
      expect(calls).toHaveLength(0);
      const [meal] = res.body.meals;
      expect(meal.items.map((item: { food: string }) => item.food)).toEqual(["paneer", "eggs", "tofu"]);
      expect(meal.items[0]).toMatchObject({ grams: 100, matchedCode: "L003", macros: PANEER_100G });
      expect(meal.items[1]).toMatchObject({ unit: "piece", grams: 200, matchedCode: "M001", macros: EGGS_4 });
      expect(meal.items[2]).toMatchObject({ food: "tofu", grams: 100, matchedCode: null, macros: null });
      // The miss doesn't break the total: paneer and eggs still add up.
      expect(meal.macros.kcal).toBe(528);
      expect(meal.complete).toBe(false);
    });

    it("sends only the irregular parts to the model", async () => {
      const { provider, calls } = stubProvider({ items: [{ segment: 0, food: "dal", quantity: 0.5, unit: "katori" }] });
      setAiProviderForTesting(provider);

      const res = await api
        .post("/v1/coach/nutrition/parse-meals")
        .set(auth(coach))
        .send({ labels: ["Lunch: 100 g paneer, half katori dal"] });

      expect(res.status).toBe(200);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.user).toBe("0. half katori dal");
      expect(res.body.meals[0].items.map((item: { food: string }) => item.food)).toEqual(["paneer", "dal"]);
      expect(res.body.meals[0].items[1].grams).toBe(75);
    });

    it("leaves a katori of a grain or pulse as 'needs a number', since the table is raw", async () => {
      const res = await api
        .post("/v1/coach/nutrition/parse-meals")
        .set(auth(coach))
        .send({ labels: ["1 katori moong dal / 250 ml brown rice / 60 g oats / 1 katori spinach"] });

      const [dal, rice, , spinach] = res.body.meals[0].items;
      expect(dal).toMatchObject({ grams: 150, matchedCode: "B010", macros: null });
      expect(rice).toMatchObject({ grams: 250, macros: null });
      expect(spinach.macros).not.toBeNull();
    });

    it("never calls the provider without the coach's AI consent, and leaves the rest as 'needs a number'", async () => {
      const { provider, calls } = stubProvider({ items: [{ segment: 0, food: "dal", quantity: 0.5, unit: "katori" }] });
      setAiProviderForTesting(provider);
      await prisma.user.update({ where: { id: coach.id }, data: { aiConsentAt: null } });

      const res = await api
        .post("/v1/coach/nutrition/parse-meals")
        .set(auth(coach))
        .send({ labels: ["Lunch: 100 g paneer, half katori dal"] });

      await grantAiConsent(coach);
      expect(res.status).toBe(200);
      expect(calls).toHaveLength(0);
      const [paneer, dal] = res.body.meals[0].items;
      expect(paneer).toMatchObject({ food: "paneer", grams: 100 });
      expect(dal).toMatchObject({ food: "half katori dal", macros: null });
    });

    it("keeps an unparsed part as 'needs a number' when the model is unavailable", async () => {
      setAiProviderForTesting(nullAiProvider);
      const res = await api
        .post("/v1/coach/nutrition/parse-meals")
        .set(auth(coach))
        .send({ labels: ["100 g paneer, some salad", "100 g paneer, some salad"] });

      expect(res.status).toBe(200);
      expect(res.body.meals).toHaveLength(2);
      expect(res.body.meals[0].items[1]).toMatchObject({ food: "some salad", macros: null });
      expect(res.body.meals[0].macros.kcal).toBe(258);
    });

    it("answers only with items and totals a plan can store", async () => {
      setAiProviderForTesting(nullAiProvider);
      const longName = `paneer ${"tikka ".repeat(30)}`.trim();
      const res = await api
        .post("/v1/coach/nutrition/parse-meals")
        .set(auth(coach))
        .send({ labels: [`100 g ${longName}`, "9000 g ghee / 20000 g rice", "80 katori ghee"] });
      expect(res.status).toBe(200);

      const [long, huge, heavy] = res.body.meals;
      expect(long.items[0].food.length).toBeLessThanOrEqual(100);
      // 20,000 g is past what an item stores, so it stays unweighed.
      expect(huge.items[1]).toMatchObject({ grams: null, macros: null });
      // 9 kg of ghee is 81,000 kcal: no total rather than one the plan would refuse.
      expect(huge.macros).toBeNull();
      expect(huge.complete).toBe(false);
      expect(heavy.items[0]).toMatchObject({ grams: null, macros: null });

      type Item = { food: string; quantity: number; unit: string; grams: number | null; matchedCode: string | null };
      const meals = res.body.meals.map((meal: { label: string; items: Item[] }, index: number) => ({
        id: `m${index}`,
        label: meal.label,
        items: meal.items.map(({ food, quantity, unit, grams, matchedCode }) => ({
          food,
          quantity,
          unit,
          grams,
          matchedCode,
        })),
      }));
      const saved = await api
        .post("/v1/coach/plans")
        .set(auth(coach))
        .send({
          type: "DIET",
          title: "Edge cases",
          cycleLengthDays: 1,
          content: { focus: "f", summary: "s", days: [{ dayIndex: 0, label: "Day 1", calories: "", meals }] },
        });
      expect(saved.status).toBe(201);
    });

    it("answers 400 for a bad body, 401 without a token, 403 for a client and 423 for a pending coach", async () => {
      expect((await api.post("/v1/coach/nutrition/parse-meals").set(auth(coach)).send({ labels: [] })).status).toBe(400);
      expect((await api.post("/v1/coach/nutrition/parse-meals").send({ labels: ["4 eggs"] })).status).toBe(401);
      expect((await api.post("/v1/coach/nutrition/parse-meals").set(auth(client)).send({ labels: ["4 eggs"] })).status).toBe(403);
      expect((await api.post("/v1/coach/nutrition/parse-meals").set(auth(pendingCoach)).send({ labels: ["4 eggs"] })).status).toBe(423);
    });
  });

  describe("POST /v1/client/nutrition/estimate", () => {
    const estimate = (mealItemId: string, user = client, id = assignmentId) =>
      api.post("/v1/client/nutrition/estimate").set(auth(user)).send({ assignmentId: id, date: DATE, mealItemId });
    const saveCheckIn = (photoKeys: Record<string, string | null>, completedItemIds: string[] = []) =>
      api.post("/v1/tracking/checkin").set(auth(client)).send({ assignmentId, date: DATE, completedItemIds, photoKeys });

    it("answers 409 when the meal has no photo", async () => {
      expect((await estimate("breakfast")).status).toBe(409);
      expect(photoReads).toEqual([]);
    });

    it("answers 404 for a meal not in the day's plan, and 409 for one without planned macros", async () => {
      await saveCheckIn({ snack: mealKey("snack") });
      expect((await estimate("dinner")).status).toBe(404);
      expect((await estimate("snack")).status).toBe(409);
    });

    it("answers 403 without AI consent, before reading the photo or calling the provider", async () => {
      const { provider, calls } = stubProvider({ items: [{ food: "paneer", portionEaten: 1 }, { food: "eggs", portionEaten: 1 }] });
      setAiProviderForTesting(provider);
      await saveCheckIn({ breakfast: mealKey("b-consent") });
      await prisma.user.update({ where: { id: client.id }, data: { aiConsentAt: null } });

      expect((await estimate("breakfast")).status).toBe(403);
      expect(calls).toHaveLength(0);
      expect(photoReads).toEqual([]);

      await grantAiConsent(client);
      expect((await estimate("breakfast")).status).toBe(200);
      expect(calls).toHaveLength(1);
    });

    it("falls back to the planned macros when the provider is down, and answers 200", async () => {
      setAiProviderForTesting(nullAiProvider);
      await saveCheckIn({ breakfast: mealKey("b1") });

      const res = await estimate("breakfast");

      expect(res.status).toBe(200);
      expect(res.body.mealMacros).toMatchObject({ mealItemId: "breakfast", source: "PLANNED", kcal: 528 });
      expect(photoReads).toEqual([]);
    });

    it("scales the planned macros by the portions judged from the photo, clamped to 1.5", async () => {
      const { provider, calls } = stubProvider({
        items: [
          { food: "paneer", portionEaten: 0.5 },
          { food: "eggs", portionEaten: 9 },
        ],
        notes: "Half the paneer left.",
      });
      setAiProviderForTesting(provider);
      await saveCheckIn({ breakfast: mealKey("b2") });

      const res = await estimate("breakfast");

      expect(res.status).toBe(200);
      expect(calls).toEqual([{ user: "Planned items:\n1. 100 g paneer\n2. 4 piece eggs", images: 1 }]);
      expect(photoReads).toEqual([mealKey("b2")]);
      expect(res.body.mealMacros.source).toBe("ESTIMATED");
      // 0.5 × 258 + 1.5 × 270
      expect(res.body.mealMacros.kcal).toBe(534);
      expect(res.body.mealMacros.breakdown.map((row: { portionEaten: number }) => row.portionEaten)).toEqual([0.5, 1.5]);
    });

    it("answers 403 for another client's assignment and for a coach", async () => {
      expect((await estimate("breakfast", otherClient)).status).toBe(403);
      expect((await estimate("breakfast", coach)).status).toBe(403);
      expect((await estimate("breakfast", client, otherAssignmentId)).status).toBe(403);
      expect((await api.post("/v1/client/nutrition/estimate").send({ assignmentId, date: DATE, mealItemId: "x" })).status).toBe(401);
      expect((await api.post("/v1/client/nutrition/estimate").set(auth(client)).send({ assignmentId })).status).toBe(400);
    });
  });

  describe("days and the coach's numbers", () => {
    it("shows the client's targets and what was eaten", async () => {
      await api
        .post("/v1/tracking/checkin")
        .set(auth(client))
        .send({ assignmentId, date: DATE, completedItemIds: ["breakfast", "lunch"] });

      const res = await api.get(`/v1/client/nutrition/day?assignmentId=${assignmentId}&date=${DATE}`).set(auth(client));

      expect(res.status).toBe(200);
      const { day } = res.body;
      expect(day.targets.kcal).toBe(928);
      const lunch = day.meals.find((meal: { mealItemId: string }) => meal.mealItemId === "lunch");
      expect(lunch).toMatchObject({ completed: true, source: "PLANNED", eaten: { kcal: 400 } });
      const snack = day.meals.find((meal: { mealItemId: string }) => meal.mealItemId === "snack");
      expect(snack).toMatchObject({ planned: null, eaten: null, source: null });
      // The estimated breakfast plus the ticked lunch.
      expect(day.eaten.kcal).toBe(934);
    });

    it("lists meal macros on the check-in", async () => {
      const res = await api.get(`/v1/tracking/checkin?assignmentId=${assignmentId}&from=${DATE}&to=${DATE}`).set(auth(client));
      expect(res.body.checkIns[0].mealMacros).toEqual([
        expect.objectContaining({ mealItemId: "breakfast", source: "ESTIMATED", kcal: 534 }),
      ]);
    });

    it("lets the coach set a meal's numbers, which a later estimate leaves alone", async () => {
      const day = await api.get(`/v1/coach/nutrition/day?clientId=${client.id}&date=${DATE}`).set(auth(coach));
      expect(day.status).toBe(200);
      expect(day.body.day.assignmentId).toBe(assignmentId);
      const checkInId = day.body.day.checkInId as string;

      const mine = { kcal: 610, proteinG: 50, fatG: 35, carbG: 15, fibreG: 1 };
      const set = await api.patch(`/v1/coach/nutrition/${checkInId}/breakfast`).set(auth(coach)).send(mine);
      expect(set.status).toBe(200);
      expect(set.body.mealMacros).toMatchObject({ ...mine, source: "COACH", breakdown: null });

      const { provider } = stubProvider({ items: [{ food: "paneer", portionEaten: 0 }, { food: "eggs", portionEaten: 0 }], notes: "" });
      setAiProviderForTesting(provider);
      const later = await api
        .post("/v1/client/nutrition/estimate")
        .set(auth(client))
        .send({ assignmentId, date: DATE, mealItemId: "breakfast" });
      expect(later.status).toBe(200);
      expect(later.body.mealMacros).toMatchObject({ ...mine, source: "COACH" });

      const row = await prisma.mealMacros.findUnique({ where: { checkInId_mealItemId: { checkInId, mealItemId: "breakfast" } } });
      expect(row).toMatchObject({ kcal: 610, source: "COACH" });
    });

    it("refuses another coach, a client, a pending coach, a bad body and an unknown meal", async () => {
      const day = await api.get(`/v1/coach/nutrition/day?clientId=${client.id}&date=${DATE}`).set(auth(coach));
      const checkInId = day.body.day.checkInId as string;
      const numbers = { kcal: 1, proteinG: 1, fatG: 1, carbG: 1, fibreG: 0 };

      expect((await api.get(`/v1/coach/nutrition/day?clientId=${client.id}&date=${DATE}`).set(auth(otherCoach))).status).toBe(403);
      expect((await api.patch(`/v1/coach/nutrition/${checkInId}/breakfast`).set(auth(otherCoach)).send(numbers)).status).toBe(403);
      expect((await api.patch(`/v1/coach/nutrition/${checkInId}/breakfast`).set(auth(client)).send(numbers)).status).toBe(403);
      expect((await api.get(`/v1/coach/nutrition/day?clientId=${client.id}&date=${DATE}`).set(auth(client))).status).toBe(403);
      expect((await api.patch(`/v1/coach/nutrition/${checkInId}/breakfast`).set(auth(pendingCoach)).send(numbers)).status).toBe(423);
      expect((await api.patch(`/v1/coach/nutrition/${checkInId}/breakfast`).set(auth(coach)).send({ kcal: -1 })).status).toBe(400);
      expect((await api.patch(`/v1/coach/nutrition/${checkInId}/dinner`).set(auth(coach)).send(numbers)).status).toBe(404);
      expect((await api.patch(`/v1/coach/nutrition/no-such-check-in/breakfast`).set(auth(coach)).send(numbers)).status).toBe(404);
      expect((await api.get(`/v1/coach/nutrition/day?clientId=${client.id}`).set(auth(coach))).status).toBe(400);
      expect((await api.get(`/v1/coach/nutrition/day?clientId=${client.id}&date=${DATE}`)).status).toBe(401);
    });
  });
});
