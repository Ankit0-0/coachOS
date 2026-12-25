import { generateKeyPairSync } from "node:crypto";
import jwt from "jsonwebtoken";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { env } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.config.js";
import { verifyAppleIdentityToken } from "../src/utils/apple-identity.js";
import { appleClientSecret } from "../src/utils/apple-tokens.js";
import { api, cleanupUser } from "./helpers.js";

vi.mock("../src/utils/apple-identity.js", () => ({ verifyAppleIdentityToken: vi.fn() }));
const apple = vi.mocked(verifyAppleIdentityToken);

const BUNDLE_ID = "in.coachfolio.client";
const SERVICES_ID = "in.coachfolio.test-services-id";
const WEB_REDIRECT_URI = "https://app.example.com/auth";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const PRIVATE_KEY_PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const original = { teamId: env.appleTeamId, keyId: env.appleKeyId, privateKey: env.applePrivateKey };

function configure(on: boolean) {
  env.appleTeamId = on ? "TEAM123456" : undefined;
  env.appleKeyId = on ? "KEY1234567" : undefined;
  env.applePrivateKey = on ? PRIVATE_KEY_PEM : undefined;
}

const userIds: string[] = [];
let counter = 0;

async function signIn(authorizationCode?: string, web?: { redirectUri: string }) {
  counter += 1;
  const sub = `revoke-sub-${Date.now()}-${counter}`;
  apple.mockResolvedValueOnce({ sub, audience: web ? SERVICES_ID : BUNDLE_ID, email: `revoke-${Date.now()}-${counter}@vitest.local`, emailVerified: true });
  const res = await api
    .post("/v1/auth/apple")
    .send({ identityToken: "token", ...(authorizationCode ? { authorizationCode } : {}), ...web });
  expect(res.status).toBe(200);
  userIds.push(res.body.user.id as string);
  return { sub, userId: res.body.user.id as string, token: res.body.accessToken as string };
}

function storedAccount(sub: string) {
  return prisma.account.findUnique({ where: { provider_providerAccountId: { provider: "apple", providerAccountId: sub } } });
}

function formOf(call: Parameters<typeof fetch>) {
  return new URLSearchParams(String(call[1]?.body));
}

describe("Sign in with Apple token revocation", () => {
  let fetchSpy: MockInstance<typeof fetch>;

  beforeEach(() => {
    apple.mockReset();
    fetchSpy = vi.spyOn(globalThis, "fetch");
    configure(true);
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  afterAll(async () => {
    env.appleTeamId = original.teamId;
    env.appleKeyId = original.keyId;
    env.applePrivateKey = original.privateKey;
    for (const id of userIds) await cleanupUser(id);
  });

  it("builds a client secret Apple accepts: ES256, kid, and the right claims", () => {
    const secret = appleClientSecret(BUNDLE_ID);
    const decoded = jwt.verify(secret, publicKey.export({ type: "spki", format: "pem" }).toString(), {
      algorithms: ["ES256"],
      complete: true,
    });
    expect(decoded.header).toMatchObject({ alg: "ES256", kid: "KEY1234567" });
    const claims = decoded.payload as jwt.JwtPayload;
    expect(claims).toMatchObject({ iss: "TEAM123456", aud: "https://appleid.apple.com", sub: BUNDLE_ID });
    expect(claims.exp! - claims.iat!).toBe(300);
  });

  it("exchanges the authorization code and stores the refresh token with the bundle ID", async () => {
    fetchSpy.mockResolvedValueOnce(Response.json({ refresh_token: "apple-refresh-1" }));

    const { sub } = await signIn("auth-code-1");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const call = fetchSpy.mock.calls[0]!;
    expect(String(call[0])).toBe("https://appleid.apple.com/auth/token");
    const form = formOf(call);
    expect(form.get("client_id")).toBe(BUNDLE_ID);
    expect(form.get("code")).toBe("auth-code-1");
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("client_secret")).toBeTruthy();
    expect(form.has("redirect_uri")).toBe(false);

    const account = await storedAccount(sub);
    expect(account).toMatchObject({ appleRefreshToken: "apple-refresh-1", appleClientId: BUNDLE_ID });
  });

  it("exchanges a web code with its redirect URI, and remembers the Services ID for revocation", async () => {
    fetchSpy.mockResolvedValueOnce(Response.json({ refresh_token: "apple-refresh-web" }));

    const { sub } = await signIn("auth-code-web", { redirectUri: WEB_REDIRECT_URI });

    const form = formOf(fetchSpy.mock.calls[0]!);
    expect(form.get("client_id")).toBe(SERVICES_ID);
    expect(form.get("redirect_uri")).toBe(WEB_REDIRECT_URI);
    expect(await storedAccount(sub)).toMatchObject({ appleRefreshToken: "apple-refresh-web", appleClientId: SERVICES_ID });
  });

  it("rejects a redirect URI that isn't a URL", async () => {
    const res = await api
      .post("/v1/auth/apple")
      .send({ identityToken: "token", authorizationCode: "code", redirectUri: "not a url" });
    expect(res.status).toBe(400);
    expect(apple).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never returns the stored token from a route", async () => {
    fetchSpy.mockResolvedValueOnce(Response.json({ refresh_token: "apple-refresh-hidden" }));
    const { token } = await signIn("auth-code-hidden");
    const me = await api.get("/v1/me").set("Authorization", `Bearer ${token}`);
    expect(JSON.stringify(me.body)).not.toContain("apple-refresh-hidden");
  });

  it("still signs in when Apple refuses the code", async () => {
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 400 }));
    const { sub } = await signIn("bad-code");
    expect((await storedAccount(sub))?.appleRefreshToken).toBeNull();
  });

  it("still signs in when Apple can't be reached", async () => {
    fetchSpy.mockRejectedValueOnce(new Error("network down"));
    const { sub } = await signIn("code-offline");
    expect((await storedAccount(sub))?.appleRefreshToken).toBeNull();
  });

  it("calls Apple for nothing when the settings are missing", async () => {
    configure(false);
    const { sub, token } = await signIn("code-unconfigured");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await storedAccount(sub))?.appleRefreshToken).toBeNull();

    expect((await api.delete("/v1/account").set("Authorization", `Bearer ${token}`)).status).toBe(200);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("calls Apple for nothing when an older build sends no code", async () => {
    await signIn();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("revokes the stored token when the account is deleted", async () => {
    fetchSpy.mockResolvedValueOnce(Response.json({ refresh_token: "apple-refresh-2" }));
    const { userId, token } = await signIn("auth-code-2");
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 200 }));

    expect((await api.delete("/v1/account").set("Authorization", `Bearer ${token}`)).status).toBe(200);

    const call = fetchSpy.mock.calls[1]!;
    expect(String(call[0])).toBe("https://appleid.apple.com/auth/revoke");
    const form = formOf(call);
    expect(form.get("client_id")).toBe(BUNDLE_ID);
    expect(form.get("token")).toBe("apple-refresh-2");
    expect(form.get("token_type_hint")).toBe("refresh_token");
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull();
  });

  it("deletes the account even when Apple refuses the revoke", async () => {
    fetchSpy.mockResolvedValueOnce(Response.json({ refresh_token: "apple-refresh-3" }));
    const { userId, token } = await signIn("auth-code-3");
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 500 }));

    expect((await api.delete("/v1/account").set("Authorization", `Bearer ${token}`)).status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull();
  });

  it("rejects an oversized authorization code", async () => {
    expect((await api.post("/v1/auth/apple").send({ identityToken: "token", authorizationCode: "x".repeat(2049) })).status).toBe(400);
  });
});
