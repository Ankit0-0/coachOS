import { createHash } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { env } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.config.js";
import { verifyAppleIdentityToken } from "../src/utils/apple-identity.js";
import { verifyGoogleIdToken } from "../src/utils/google-identity.js";
import { sendAdminInviteEmail } from "../src/utils/mailer.js";
import { generateResetCode, hashResetCode } from "../src/utils/reset-code.js";
import { api, cleanupUser, createAdmin, registerUser, type TestUser } from "./helpers.js";

vi.mock("../src/utils/google-identity.js", () => ({ verifyGoogleIdToken: vi.fn() }));
vi.mock("../src/utils/apple-identity.js", () => ({ verifyAppleIdentityToken: vi.fn() }));

const google = vi.mocked(verifyGoogleIdToken);
const apple = vi.mocked(verifyAppleIdentityToken);

const userIds: string[] = [];
const invitedEmails: string[] = [];
let counter = 0;

let superAdmin: TestUser;
let otherSuperAdmin: TestUser;
let admin: TestUser;
let coach: TestUser;
let client: TestUser;

function freshEmail(prefix: string): string {
  counter += 1;
  const email = `sa-${prefix}-${Date.now()}-${counter}@vitest.local`;
  invitedEmails.push(email);
  return email;
}

const bearer = (user: { token: string }) => `Bearer ${user.token}`;

async function makeSuperAdmin(prefix: string): Promise<TestUser> {
  const user = await createAdmin(prefix);
  await prisma.user.update({ where: { id: user.id }, data: { isSuperAdmin: true } });
  return user;
}

function invite(body: Record<string, unknown>, actor: TestUser = superAdmin) {
  return api.post("/v1/admin/admins/invites").set("Authorization", bearer(actor)).send(body);
}

async function inviteOk(prefix: string) {
  const email = freshEmail(prefix);
  const res = await invite({ name: "Ivy Invited", email });
  expect(res.status).toBe(201);
  return { email, id: res.body.invite.id as string, token: tokenOf(res.body.inviteUrl), body: res.body };
}

function tokenOf(inviteUrl: string): string {
  return new URL(inviteUrl).hash.replace("#token=", "");
}

const lookup = (token: string) => api.post("/v1/admin-invites/lookup").send({ token });

async function accept(token: string, extra: Record<string, unknown> = {}) {
  const res = await api.post("/v1/admin-invites/accept").send({ token, password: "password123", ...extra });
  if (res.body.user?.id) userIds.push(res.body.user.id);
  return res;
}

function setActive(target: TestUser, action: "deactivate" | "reactivate", actor: TestUser = superAdmin) {
  return api.post(`/v1/admin/admins/${target.id}/${action}`).set("Authorization", bearer(actor));
}

beforeAll(async () => {
  superAdmin = await makeSuperAdmin("sa-super");
  otherSuperAdmin = await makeSuperAdmin("sa-super2");
  admin = await createAdmin("sa-admin");
  coach = await registerUser("COACH", "sa-coach");
  client = await registerUser("CLIENT", "sa-client");
  userIds.push(superAdmin.id, otherSuperAdmin.id, admin.id, coach.id, client.id);
});

afterEach(() => {
  vi.unstubAllGlobals();
  google.mockReset();
  apple.mockReset();
});

afterAll(async () => {
  await prisma.adminInvite.deleteMany({ where: { email: { in: invitedEmails } } });
  for (const id of userIds) await cleanupUser(id);
});

describe("who may manage admins", () => {
  const routes = [
    ["get", "/v1/admin/admins"],
    ["post", "/v1/admin/admins/invites"],
    ["post", "/v1/admin/admins/invites/some-id/resend"],
    ["delete", "/v1/admin/admins/invites/some-id"],
    ["post", "/v1/admin/admins/some-id/deactivate"],
    ["post", "/v1/admin/admins/some-id/reactivate"],
  ] as const;

  it.each(routes)("%s %s: 401 without a token, 403 for a coach, a client and a normal admin", async (method, path) => {
    expect((await api[method](path)).status).toBe(401);
    for (const user of [coach, client, admin]) {
      expect((await api[method](path).set("Authorization", bearer(user))).status).toBe(403);
    }
  });

  it("goes by the database, not the token: a super admin who lost the flag is refused at once", async () => {
    const demoted = await makeSuperAdmin("sa-demoted");
    userIds.push(demoted.id);
    expect((await api.get("/v1/admin/admins").set("Authorization", bearer(demoted))).status).toBe(200);

    await prisma.user.update({ where: { id: demoted.id }, data: { isSuperAdmin: false } });

    expect((await api.get("/v1/admin/admins").set("Authorization", bearer(demoted))).status).toBe(403);
    expect((await api.get("/v1/admin/coaches").set("Authorization", bearer(demoted))).status).toBe(200);
  });

  it("refuses a token whose account no longer exists", async () => {
    const gone = await createAdmin("sa-gone");
    await cleanupUser(gone.id);
    expect((await api.get("/v1/admin/coaches").set("Authorization", bearer(gone))).status).toBe(401);
  });
});

describe("what sign-in and /me say about super admins", () => {
  it("returns isSuperAdmin for admins and leaves coach and client responses alone", async () => {
    const me = async (user: TestUser) => (await api.get("/v1/me").set("Authorization", bearer(user))).body.user;
    expect((await me(superAdmin)).isSuperAdmin).toBe(true);
    expect((await me(admin)).isSuperAdmin).toBe(false);
    expect(await me(coach)).not.toHaveProperty("isSuperAdmin");
    expect(await me(client)).not.toHaveProperty("isSuperAdmin");
    const login = await api.post("/v1/auth/login").send({ email: superAdmin.email, password: "password123" });
    expect(login.body.user.isSuperAdmin).toBe(true);
  });
});

describe("inviting an admin", () => {
  it("invites, looks up and accepts; the new admin works but can't manage admins", async () => {
    const { email, token, body } = await inviteOk("flow");
    expect(body.inviteUrl).toBe(`http://localhost:5173/accept-invite#token=${token}`);
    expect(body.invite).toMatchObject({ email, name: "Ivy Invited", isExpired: false });

    const found = await lookup(token);
    expect(found.status).toBe(200);
    expect(found.body).toMatchObject({ email, name: "Ivy Invited" });

    const accepted = await accept(token);
    expect(accepted.status).toBe(201);
    expect(accepted.body.user).toMatchObject({ email, role: "ADMIN", isSuperAdmin: false });

    const created = { token: accepted.body.accessToken as string };
    expect((await api.get("/v1/admin/coaches").set("Authorization", bearer(created))).status).toBe(200);
    expect((await api.get("/v1/admin/admins").set("Authorization", bearer(created))).status).toBe(403);
    expect((await api.post("/v1/auth/login").send({ email, password: "password123" })).status).toBe(200);
  });

  it("expires after 48 hours and stores only a hash of the token", async () => {
    const { id, token } = await inviteOk("stored");
    const stored = await prisma.adminInvite.findUniqueOrThrow({ where: { id } });
    expect(stored.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(JSON.stringify(stored)).not.toContain(token);
    expect(stored.invitedById).toBe(superAdmin.id);
    const hours = (stored.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThanOrEqual(48);
  });

  it("answers 400 for a bad name, email or password", async () => {
    expect((await invite({ name: "  ", email: freshEmail("bad") })).status).toBe(400);
    expect((await invite({ name: "x".repeat(101), email: freshEmail("bad") })).status).toBe(400);
    expect((await invite({ name: "Ivy", email: "not-an-email" })).status).toBe(400);
    const { token } = await inviteOk("short");
    expect((await accept(token, { password: "short" })).status).toBe(400);
    expect((await lookup(token)).status).toBe(200);
  });

  it("gives the same 404 for unknown, used, expired, revoked and replaced tokens", async () => {
    const used = await inviteOk("used");
    expect((await accept(used.token)).status).toBe(201);

    const expired = await inviteOk("expired");
    await prisma.adminInvite.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const revoked = await inviteOk("revoked");
    const cancel = await api.delete(`/v1/admin/admins/invites/${revoked.id}`).set("Authorization", bearer(superAdmin));
    expect(cancel.status).toBe(204);

    const replaced = await inviteOk("replaced");
    const resent = await api
      .post(`/v1/admin/admins/invites/${replaced.id}/resend`)
      .set("Authorization", bearer(superAdmin));
    expect(resent.status).toBe(200);

    // A base64url token is case-sensitive: the same letters in another case are another token.
    const fresh = await inviteOk("case");
    const swapped = fresh.token.replace(/[a-zA-Z]/g, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));

    for (const token of ["unknown", used.token, expired.token, revoked.token, replaced.token, swapped]) {
      for (const res of [await lookup(token), await accept(token)]) {
        expect(res.status).toBe(404);
        expect(res.text).toBe("");
      }
    }
    expect((await accept(tokenOf(resent.body.inviteUrl))).status).toBe(201);
  });

  it("creates one admin when the same link is accepted twice at once", async () => {
    const { email, token } = await inviteOk("race");
    const results = await Promise.all([accept(token), accept(token)]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 404]);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it("refuses an address that already belongs to a coach, a client or an admin, in any case", async () => {
    for (const user of [coach, client, admin]) {
      expect((await invite({ name: "Taken", email: user.email.toUpperCase() })).status).toBe(409);
      expect(await prisma.adminInvite.count({ where: { email: user.email } })).toBe(0);
    }
  });

  it("refuses a second open invite, even when both arrive together, and replaces an expired one", async () => {
    const first = await inviteOk("second");
    expect((await invite({ name: "Again", email: first.email })).status).toBe(409);

    await prisma.adminInvite.update({ where: { id: first.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await invite({ name: "Again", email: first.email })).status).toBe(201);
    expect((await prisma.adminInvite.findUniqueOrThrow({ where: { id: first.id } })).revokedAt).not.toBeNull();

    const email = freshEmail("together");
    const both = await Promise.all([invite({ name: "A", email }), invite({ name: "B", email })]);
    expect(both.map((res) => res.status).sort()).toEqual([201, 409]);
  });

  it("answers 409 and keeps the existing account when the address signed up after the invite", async () => {
    const { id, email, token } = await inviteOk("late");
    const registered = await api
      .post("/v1/auth/register")
      .send({ email, password: "their-own-password", name: "Late Coach", role: "COACH" });
    userIds.push(registered.body.user.id);

    expect((await accept(token)).status).toBe(409);
    const resend = await api.post(`/v1/admin/admins/invites/${id}/resend`).set("Authorization", bearer(superAdmin));
    expect(resend.status).toBe(409);

    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).role).toBe("COACH");
    expect((await prisma.adminInvite.findUniqueOrThrow({ where: { id } })).acceptedAt).toBeNull();
    expect((await api.post("/v1/auth/login").send({ email, password: "their-own-password" })).status).toBe(200);

    // And deleting that account takes the invite, which holds their address, with it.
    const removed = await api
      .delete("/v1/account")
      .set("Authorization", `Bearer ${registered.body.accessToken as string}`);
    expect(removed.status).toBe(200);
    expect(await prisma.adminInvite.count({ where: { email } })).toBe(0);
  });

  it("ignores isSuperAdmin and role in the invite, accept and register bodies", async () => {
    const email = freshEmail("sneaky");
    const invited = await invite({ name: "Sneaky", email, isSuperAdmin: true });
    expect(invited.status).toBe(201);
    const accepted = await accept(tokenOf(invited.body.inviteUrl), { isSuperAdmin: true });
    expect(accepted.body.user.isSuperAdmin).toBe(false);
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).isSuperAdmin).toBe(false);

    const body = { password: "password123", name: "Sneaky", isSuperAdmin: true };
    const registered = await api.post("/v1/auth/register").send({ ...body, email: freshEmail("sneaky"), role: "CLIENT" });
    userIds.push(registered.body.user.id);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: registered.body.user.id } })).isSuperAdmin).toBe(false);
    expect((await api.post("/v1/auth/register").send({ ...body, email: freshEmail("sneaky"), role: "ADMIN" })).status).toBe(400);
  });

  it("answers 404 when resending or cancelling an invite that isn't open", async () => {
    const { id, token } = await inviteOk("closed");
    await accept(token);
    for (const target of [id, "no-such-invite"]) {
      const path = `/v1/admin/admins/invites/${target}`;
      expect((await api.post(`${path}/resend`).set("Authorization", bearer(superAdmin))).status).toBe(404);
      expect((await api.delete(path).set("Authorization", bearer(superAdmin))).status).toBe(404);
    }
  });

  it("answers 503 and writes nothing when ADMIN_APP_URL isn't set", async () => {
    const open = await inviteOk("no-url-resend");
    const email = freshEmail("no-url");
    const configured = env.adminAppUrl;
    env.adminAppUrl = undefined;
    try {
      expect((await invite({ name: "No Url", email })).status).toBe(503);
      const resend = await api.post(`/v1/admin/admins/invites/${open.id}/resend`).set("Authorization", bearer(superAdmin));
      expect(resend.status).toBe(503);
    } finally {
      env.adminAppUrl = configured;
    }
    expect(await prisma.adminInvite.count({ where: { email } })).toBe(0);
    expect((await lookup(open.token)).status).toBe(200);
  });
});

describe("the list", () => {
  it("shows admins and open invites, expired ones marked, with no token or hash", async () => {
    const open = await inviteOk("list-open");
    const expired = await inviteOk("list-expired");
    await prisma.adminInvite.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const used = await inviteOk("list-used");
    await accept(used.token);

    const res = await api.get("/v1/admin/admins").set("Authorization", bearer(superAdmin));

    expect(res.status).toBe(200);
    const admins = res.body.admins as { id: string }[];
    expect(admins.find((row) => row.id === admin.id)).toEqual({
      id: admin.id,
      name: "sa-admin Admin",
      email: admin.email,
      isSuperAdmin: false,
      deactivatedAt: null,
      createdAt: expect.any(String),
    });
    expect(admins.some((row) => row.id === coach.id || row.id === client.id)).toBe(false);

    const invites = res.body.invites as { id: string; isExpired: boolean }[];
    const row = invites.find((entry) => entry.id === open.id);
    expect(Object.keys(row ?? {}).sort()).toEqual(["createdAt", "email", "expiresAt", "id", "isExpired", "name"]);
    expect(row?.isExpired).toBe(false);
    expect(invites.find((entry) => entry.id === expired.id)?.isExpired).toBe(true);
    expect(invites.some((entry) => entry.id === used.id)).toBe(false);

    const stored = await prisma.adminInvite.findUniqueOrThrow({ where: { id: open.id } });
    expect(res.text).not.toContain(open.token);
    expect(res.text).not.toContain(stored.tokenHash);
  });
});

describe("deactivating an admin", () => {
  const presign = (user: TestUser) =>
    api
      .post("/v1/uploads/presign")
      .set("Authorization", bearer(user))
      .send({ contentType: "image/png", purpose: "exercise" });

  it("stops a token issued before it straight away, and reactivating restores it", async () => {
    const target = await createAdmin("sa-target");
    userIds.push(target.id);
    const get = (path: string) => api.get(path).set("Authorization", bearer(target));
    expect((await get("/v1/admin/coaches")).status).toBe(200);

    const off = await setActive(target, "deactivate");
    expect(off.status).toBe(200);
    expect(off.body.admin.deactivatedAt).toEqual(expect.any(String));

    for (const path of ["coaches", "plans?type=DIET", "exercises", "diet-items", "early-access", "admins"]) {
      expect((await get(`/v1/admin/${path}`)).status).toBe(401);
    }
    expect((await get("/v1/me")).status).toBe(401);
    expect((await presign(target)).status).toBe(401);

    const on = await setActive(target, "reactivate");
    expect(on.status).toBe(200);
    expect(on.body.admin.deactivatedAt).toBeNull();
    expect((await get("/v1/admin/coaches")).status).toBe(200);
    expect((await get("/v1/me")).status).toBe(200);
    expect((await presign(target)).status).not.toBe(401);
    expect((await api.post("/v1/auth/login").send({ email: target.email, password: "password123" })).status).toBe(200);
  });

  it("refuses password sign-in exactly like a wrong password", async () => {
    const target = await createAdmin("sa-login");
    userIds.push(target.id);
    await setActive(target, "deactivate");
    const right = await api.post("/v1/auth/login").send({ email: target.email, password: "password123" });
    const wrong = await api.post("/v1/auth/login").send({ email: target.email, password: "not-the-password" });
    expect([right.status, right.text]).toEqual([401, ""]);
    expect([wrong.status, wrong.text]).toEqual([401, ""]);
  });

  it("refuses Google and Apple, linked or matched by email, without linking anything", async () => {
    const target = await createAdmin("sa-social");
    userIds.push(target.id);
    const linkedSub = `sa-linked-${Date.now()}`;
    await prisma.account.create({ data: { provider: "google", providerAccountId: linkedSub, userId: target.id } });
    await setActive(target, "deactivate");

    google.mockResolvedValueOnce({ sub: linkedSub, email: target.email, emailVerified: true });
    expect((await api.post("/v1/auth/google").send({ idToken: "token" })).status).toBe(401);
    google.mockResolvedValueOnce({ sub: `sa-new-${Date.now()}`, email: target.email, emailVerified: true });
    expect((await api.post("/v1/auth/google").send({ idToken: "token" })).status).toBe(401);
    apple.mockResolvedValueOnce({
      sub: `sa-apple-${Date.now()}`,
      email: target.email,
      emailVerified: true,
      audience: "in.coachfolio.client",
    });
    expect((await api.post("/v1/auth/apple").send({ identityToken: "token" })).status).toBe(401);

    expect(await prisma.account.count({ where: { userId: target.id } })).toBe(1);
  });

  it("sends no reset code, answers as usual, and refuses a code issued earlier", async () => {
    const target = await createAdmin("sa-reset");
    userIds.push(target.id);
    // Code hashes are unique across users, and this database is never reset.
    const code = generateResetCode();
    await prisma.passwordResetToken.create({
      data: { userId: target.id, codeHash: hashResetCode(code), expiresAt: new Date(Date.now() + 600_000) },
    });
    await setActive(target, "deactivate");

    const forgot = await api.post("/v1/auth/forgot-password").send({ email: target.email });
    const unknown = await api.post("/v1/auth/forgot-password").send({ email: freshEmail("nobody") });
    expect([forgot.status, forgot.text]).toEqual([unknown.status, unknown.text]);
    expect(await prisma.passwordResetToken.count({ where: { userId: target.id } })).toBe(1);

    const reset = { email: target.email, code, newPassword: "a-new-password" };
    expect((await api.post("/v1/auth/reset-password").send(reset)).status).toBe(400);
    await setActive(target, "reactivate");
    expect((await api.post("/v1/auth/reset-password").send(reset)).status).toBe(200);
  });

  it("never deactivates a super admin, by themselves or by another", async () => {
    for (const actor of [superAdmin, otherSuperAdmin]) {
      expect((await setActive(superAdmin, "deactivate", actor)).status).toBe(409);
      expect((await setActive(superAdmin, "reactivate", actor)).status).toBe(409);
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: superAdmin.id } })).deactivatedAt).toBeNull();
  });

  it("answers 404 for a coach, a client and an unknown id", async () => {
    for (const target of [coach, client, { ...coach, id: "no-such-user" }]) {
      expect((await setActive(target, "deactivate")).status).toBe(404);
      expect((await setActive(target, "reactivate")).status).toBe(404);
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: coach.id } })).deactivatedAt).toBeNull();
  });
});

describe("the invite email", () => {
  it("still returns a working link when nothing could be sent", async () => {
    const { body, token } = await inviteOk("unsent");
    expect(body.emailSent).toBe(false);
    expect((await lookup(token)).status).toBe(200);
  });

  it("reports whether Resend took it, and puts no typed text in the HTML", async () => {
    const configured = env.resendApiKey;
    env.resendApiKey = "test-key";
    const fetchMock = vi.fn(async (_url: string, _init: { body: string }) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect((await inviteOk("sent")).body.emailSent).toBe(true);
      const sent = JSON.parse(fetchMock.mock.calls[0]?.[1].body ?? "{}") as { subject: string; html: string };
      expect(sent.subject).toBe("You've been invited to manage CoachFolio");
      expect(sent.html).toContain("/accept-invite#token=");
      expect(sent.html).not.toContain("Ivy Invited");

      fetchMock.mockResolvedValueOnce(new Response("no", { status: 403 }));
      expect(await sendAdminInviteEmail("a@vitest.local", "http://localhost/x")).toBe(false);
      fetchMock.mockRejectedValueOnce(new Error("offline"));
      expect(await sendAdminInviteEmail("a@vitest.local", "http://localhost/x")).toBe(false);
    } finally {
      env.resendApiKey = configured;
    }
  });
});
