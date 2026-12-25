import jwt from "jsonwebtoken";

import { env } from "../config/env.js";
import { getLogger } from "../config/logger.js";

const APPLE_AUDIENCE = "https://appleid.apple.com";
const TOKEN_URL = "https://appleid.apple.com/auth/token";
const REVOKE_URL = "https://appleid.apple.com/auth/revoke";
const TIMEOUT_MS = 5000;
const CLIENT_SECRET_TTL_SECONDS = 5 * 60;

/** Revocation needs all three; without them sign-in still works, nothing is stored. */
export function appleRevocationConfigured(): boolean {
  return Boolean(env.appleTeamId && env.appleKeyId && env.applePrivateKey);
}

/** The short-lived ES256 JWT Apple takes as `client_secret`. */
export function appleClientSecret(clientId: string): string {
  if (!env.appleTeamId || !env.appleKeyId || !env.applePrivateKey) throw new Error("APPLE_REVOCATION_NOT_CONFIGURED");
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { iss: env.appleTeamId, iat: now, exp: now + CLIENT_SECRET_TTL_SECONDS, aud: APPLE_AUDIENCE, sub: clientId },
    env.applePrivateKey,
    { algorithm: "ES256", keyid: env.appleKeyId },
  );
}

async function postForm(url: string, fields: Record<string, string>): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/**
 * Trades a sign-in's authorization code for a refresh token; null on any failure.
 * `redirectUri` is for codes issued on the web; a native app's code has none.
 */
export async function exchangeAppleCode(code: string, clientId: string, redirectUri?: string): Promise<string | null> {
  try {
    const response = await postForm(TOKEN_URL, {
      client_id: clientId,
      client_secret: appleClientSecret(clientId),
      code,
      grant_type: "authorization_code",
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    });
    if (!response.ok) {
      getLogger().warn({ status: response.status }, "exchangeAppleCode: Apple refused the code");
      return null;
    }
    const body = (await response.json()) as { refresh_token?: unknown };
    return typeof body.refresh_token === "string" && body.refresh_token ? body.refresh_token : null;
  } catch (error) {
    getLogger().warn({ reason: error instanceof Error ? error.name : "unknown" }, "exchangeAppleCode: request failed");
    return null;
  }
}

export type RevokeResult = { ok: true } | { ok: false; status: number | null };

/** Asks Apple to revoke a refresh token, ending this app's access to the Apple ID. */
export async function revokeAppleToken(refreshToken: string, clientId: string): Promise<RevokeResult> {
  try {
    const response = await postForm(REVOKE_URL, {
      client_id: clientId,
      client_secret: appleClientSecret(clientId),
      token: refreshToken,
      token_type_hint: "refresh_token",
    });
    return response.ok ? { ok: true } : { ok: false, status: response.status };
  } catch {
    return { ok: false, status: null };
  }
}
