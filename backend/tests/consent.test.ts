import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../src/config/prisma.config.js";
import { api, cleanupUser, registerUser, type TestUser } from "./helpers.js";

const userIds: string[] = [];
let counter = 0;

function auth(user: { token: string }) {
  return { Authorization: `Bearer ${user.token}` };
}

async function register(body: Record<string, unknown>) {
  counter += 1;
  const email = `consent-${Date.now()}-${counter}@vitest.local`;
  const res = await api.post("/v1/auth/register").send({ email, password: "password123", name: "Consent Test", role: "CLIENT", ...body });
  if (res.body.user?.id) userIds.push(res.body.user.id as string);
  return res;
}

async function fresh(role: "COACH" | "CLIENT"): Promise<TestUser> {
  const user = await registerUser(role, "consent");
  userIds.push(user.id);
  return user;
}

describe("age confirmation and AI consent", () => {
  afterAll(async () => {
    for (const id of userIds) await cleanupUser(id);
  });

  describe("registration", () => {
    it("records the sign-up checkbox and says so in the user", async () => {
      const res = await register({ ageConfirmed: true });
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ ageConfirmed: true, aiConsent: false });
      const stored = await prisma.user.findUnique({ where: { id: res.body.user.id } });
      expect(stored?.ageConfirmedAt).toBeInstanceOf(Date);
      expect(stored?.aiConsentAt).toBeNull();
    });

    it("still registers an older build that sends nothing, unconfirmed", async () => {
      const res = await register({});
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ ageConfirmed: false, aiConsent: false });
    });

    it("rejects anything but true", async () => {
      expect((await register({ ageConfirmed: false })).status).toBe(400);
      expect((await register({ ageConfirmed: "yes" })).status).toBe(400);
    });

    it("carries both flags on sign-in", async () => {
      const user = await fresh("CLIENT");
      const res = await api.post("/v1/auth/login").send({ email: user.email, password: "password123" });
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ id: user.id, ageConfirmed: false, aiConsent: false });
    });
  });

  describe("POST /v1/me/age-confirmation", () => {
    it("confirms once and keeps the first date", async () => {
      const user = await fresh("COACH");
      const first = await api.post("/v1/me/age-confirmation").set(auth(user));
      expect(first.status).toBe(200);
      expect(first.body.user).toMatchObject({ id: user.id, ageConfirmed: true });
      const firstDate = (await prisma.user.findUnique({ where: { id: user.id } }))?.ageConfirmedAt;
      expect(firstDate).toBeInstanceOf(Date);

      expect((await api.post("/v1/me/age-confirmation").set(auth(user))).status).toBe(200);
      expect((await prisma.user.findUnique({ where: { id: user.id } }))?.ageConfirmedAt).toEqual(firstDate);

      const me = await api.get("/v1/me").set(auth(user));
      expect(me.body.user).toMatchObject({ ageConfirmed: true, aiConsent: false });
    });

    it("answers 401 without a token", async () => {
      expect((await api.post("/v1/me/age-confirmation")).status).toBe(401);
    });
  });

  describe("PUT /v1/me/ai-consent", () => {
    it("sets and clears the consent date", async () => {
      const user = await fresh("CLIENT");
      const on = await api.put("/v1/me/ai-consent").set(auth(user)).send({ granted: true });
      expect(on.status).toBe(200);
      expect(on.body.user).toMatchObject({ aiConsent: true });
      expect((await prisma.user.findUnique({ where: { id: user.id } }))?.aiConsentAt).toBeInstanceOf(Date);
      expect((await api.get("/v1/me").set(auth(user))).body.user.aiConsent).toBe(true);

      const off = await api.put("/v1/me/ai-consent").set(auth(user)).send({ granted: false });
      expect(off.status).toBe(200);
      expect(off.body.user).toMatchObject({ aiConsent: false });
      expect((await prisma.user.findUnique({ where: { id: user.id } }))?.aiConsentAt).toBeNull();
    });

    it("answers 400 for a bad body and 401 without a token", async () => {
      const user = await fresh("COACH");
      expect((await api.put("/v1/me/ai-consent").set(auth(user)).send({})).status).toBe(400);
      expect((await api.put("/v1/me/ai-consent").set(auth(user)).send({ granted: "yes" })).status).toBe(400);
      expect((await api.put("/v1/me/ai-consent").send({ granted: true })).status).toBe(401);
    });

    it("answers 401 for a token whose account is gone", async () => {
      const user = await fresh("CLIENT");
      expect((await api.delete("/v1/account").set(auth(user))).status).toBe(200);
      expect((await api.put("/v1/me/ai-consent").set(auth(user)).send({ granted: true })).status).toBe(401);
      expect((await api.post("/v1/me/age-confirmation").set(auth(user))).status).toBe(401);
    });
  });
});
