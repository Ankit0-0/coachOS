import "dotenv/config";
import { createRequire } from "node:module";

/** The running version, for log lines — package.json ships in the image next to src/. */
const packageJson = createRequire(import.meta.url)("../../package.json") as { version?: string };

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

/** An on/off switch from the environment. Anything but "false"/"0" keeps the default on. */
function boolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return !["false", "0", "no", "off"].includes(value.trim().toLowerCase());
}

/** A positive integer from the environment, or the fallback when unset or invalid. */
function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const env = {
  databaseUrl: required("DATABASE_URL"),
  /**
   * Optional. PEM text of the CA that signed the database's certificate (Aiven:
   * service → Overview → "CA certificate"); a literal "\n" is read as a newline.
   * Set, the certificate is fully verified. Unset, DATABASE_URL's sslmode decides.
   */
  databaseCaCert: process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim() || undefined,
  jwtSecret: required("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
  googleClientId: process.env.GOOGLE_CLIENT_ID?.split(",")[0]?.trim(),
  /**
   * Audiences allowed to verify Google id_tokens. Accepts a comma-separated
   * list so native iOS/Android client IDs can be verified alongside the web
   * client ID (each platform mints id_tokens for its own client).
   */
  googleClientAudiences: (process.env.GOOGLE_CLIENT_ID ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean),
  /**
   * Bundle IDs whose Sign in with Apple identity tokens are accepted — the
   * token's audience is the iOS app's bundle ID. Comma-separated: both apps.
   * Unset means Apple sign-in answers 503.
   */
  appleBundleIds: (process.env.APPLE_BUNDLE_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean),
  /**
   * Optional, all three together: Sign in with Apple token revocation, which
   * the App Store requires on account deletion. APPLE_PRIVATE_KEY is the .p8
   * key's contents; a literal "\n" is read as a newline. Any missing turns it off.
   */
  appleTeamId: process.env.APPLE_TEAM_ID?.trim() || undefined,
  appleKeyId: process.env.APPLE_KEY_ID?.trim() || undefined,
  applePrivateKey: process.env.APPLE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim() || undefined,
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? "development",
  /**
   * Browser origins allowed through CORS. Accepts a comma-separated list, since
   * production has more than one browser client (the admin website and any
   * Expo web build).
   */
  clientUrls: (process.env.CLIENT_URL ?? "http://localhost:8081")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean),
  /**
   * The admin website's address, which admin invite links point to. Defaults to
   * the local dev server, except in production: there it stays undefined and
   * inviting answers 503, rather than sending out a localhost link.
   */
  adminAppUrl:
    process.env.ADMIN_APP_URL?.trim().replace(/\/+$/, "") ||
    (process.env.NODE_ENV === "production" ? undefined : "http://localhost:5173"),
  /** Unset (or blank) means "info" in production, "debug" anywhere else. */
  logLevel: process.env.LOG_LEVEL?.trim() || (process.env.NODE_ENV === "production" ? "info" : "debug"),
  appVersion: process.env.APP_VERSION ?? packageJson.version ?? "unknown",
  /**
   * Whether a successful poll of / or /heartbeat is logged. On by default while
   * it's worth seeing that the service is alive and being polled; set
   * LOG_HEALTH_CHECKS=false to silence them — Render polls continuously, so
   * that is tens of thousands of lines a month. Failing polls (4xx/5xx) are
   * logged either way.
   */
  logHealthChecks: boolean(process.env.LOG_HEALTH_CHECKS, true),
  /**
   * Upper bound on the pg pool. Kept small because managed Postgres plans cap
   * total connections (Aiven's free tier allows 20): one instance at 5 leaves
   * room for migrations, a second instance during a deploy, and psql sessions.
   */
  dbPoolMax: positiveInt(process.env.DB_POOL_MAX, 5),
  /**
   * Optional. Without it, password reset codes are written to the log instead
   * of emailed — fine for local development, but production needs a real key
   * or no one can complete a reset.
   */
  resendApiKey: process.env.RESEND_API_KEY,
  /** Resend's shared sender works without a verified domain of your own. */
  // TODO: send from coachfolio.in once the domain is verified in Resend.
  resendFromEmail: process.env.RESEND_FROM_EMAIL ?? "CoachFolio <onboarding@resend.dev>",
  /**
   * Optional, all four together. Image uploads need S3, but local development,
   * CI and the test suite must keep booting without AWS credentials — so these
   * are never `required()`. The upload feature checks them at call time and
   * fails with a clear error instead of taking the whole server down at import.
   */
  awsRegion: process.env.AWS_REGION,
  awsAccessKeyId: process.env.AWS_ACCESS_KEY_ID,
  awsSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  s3Bucket: process.env.S3_BUCKET,
  /**
   * Optional. Where unexpected errors are reported. Unset — local development,
   * CI, the test suite — Sentry is never initialised and nothing is sent.
   */
  sentryDsn: process.env.SENTRY_DSN?.trim() || undefined,
  /**
   * How many early-access signups one IP may send per ten minutes. The only
   * unauthenticated endpoint, so the only one that needs a limit; raised in the
   * test suite, which makes far more than five requests from one address.
   */
  earlyAccessRateLimitMax: positiveInt(process.env.EARLY_ACCESS_RATE_LIMIT_MAX, 5),
  /**
   * Sign-in and sign-up attempts (password, Google, Apple) one IP may make per
   * fifteen minutes. Generous enough for a family or office behind one address,
   * tight enough to make password guessing slow.
   */
  authRateLimitMax: positiveInt(process.env.AUTH_RATE_LIMIT_MAX, 30),
  /** Forgot / reset password requests per IP per fifteen minutes: each one sends an email. */
  passwordResetRateLimitMax: positiveInt(process.env.PASSWORD_RESET_RATE_LIMIT_MAX, 10),
  /**
   * Every /v1 request from one IP per minute. A backstop against a runaway
   * client or a scraper, far above what a person tapping through the apps sends.
   */
  apiRateLimitMax: positiveInt(process.env.API_RATE_LIMIT_MAX, 300),
  /**
   * Whether push notifications are actually sent to Expo. On by default; the
   * test suite turns it off so no test ever reaches the network.
   */
  pushNotificationsEnabled: boolean(process.env.PUSH_NOTIFICATIONS_ENABLED, true),
  /**
   * Optional. Required only if "Enhanced push security" is switched on for the
   * Expo account; otherwise Expo accepts pushes without it.
   */
  expoAccessToken: process.env.EXPO_ACCESS_TOKEN?.trim() || undefined,
  /**
   * Whether this process runs the daily reminder job (subscriptions about to
   * end). On for the one web service; set false on any extra instance so a
   * reminder is not sent twice.
   */
  remindersEnabled: boolean(process.env.REMINDERS_ENABLED, true),
  /**
   * Placeholder for syncing coach sessions to Google Calendar. Off by default,
   * and nothing is synced either way yet: features/session/google-sync.ts is a
   * stub until Google credentials exist.
   */
  googleCalendarEnabled: boolean(process.env.GOOGLE_CALENDAR_ENABLED, false),
  /**
   * Optional. Which model service backs meal parsing, photo portions and plan
   * import. "none" (the default) turns them off, and those features fall back
   * to manual entry.
   */
  aiProvider: aiProviderName(process.env.AI_PROVIDER),
  /** Optional. The key for AI_PROVIDER; without it the provider answers "unavailable". */
  aiProviderApiKey: process.env.AI_PROVIDER_API_KEY?.trim() || undefined,
  /** Optional. Overrides the provider's OpenAI-compatible base URL. */
  aiProviderBaseUrl: process.env.AI_PROVIDER_BASE_URL?.trim() || undefined,
  /** Optional. Model for text-only requests. */
  aiTextModel: process.env.AI_TEXT_MODEL?.trim() || undefined,
  /** Optional. Model for requests with images; without it those answer "unavailable". */
  aiVisionModel: process.env.AI_VISION_MODEL?.trim() || undefined,
  /** AI-backed requests one user may make per hour: each one costs money. */
  aiRateLimitMax: positiveInt(process.env.AI_RATE_LIMIT_MAX, 30),
};

export type AiProviderName = "huggingface" | "gemini" | "none";

/** Unknown values mean "none", so a typo turns the features off rather than crashing boot. */
function aiProviderName(value: string | undefined): AiProviderName {
  const name = value?.trim().toLowerCase();
  return name === "huggingface" || name === "gemini" ? name : "none";
}
