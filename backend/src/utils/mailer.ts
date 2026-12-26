import { env } from "../config/env.js";
import { getLogger } from "../config/logger.js";

const RESEND_ENDPOINT = "https://api.resend.com/emails";

type EmailContent = { subject: string; text: string; html: string };

function resetEmailBody(code: string): EmailContent {
  return {
    subject: "Your CoachFolio password reset code",
    text: [
      "Use this code to reset your CoachFolio password:",
      "",
      code,
      "",
      "The code expires in 15 minutes and can only be used once.",
      "If you didn't ask to reset your password, you can ignore this email.",
    ].join("\n"),
    html: [
      "<p>Use this code to reset your CoachFolio password:</p>",
      `<p style="font-family:ui-monospace,monospace;font-size:28px;letter-spacing:4px;font-weight:700">${code}</p>`,
      "<p>The code expires in 15 minutes and can only be used once.</p>",
      "<p>If you didn't ask to reset your password, you can ignore this email.</p>",
    ].join(""),
  };
}

/**
 * Posts one email to Resend and says whether it was accepted. Never throws: a
 * delivery failure is the caller's to handle, not a reason to fail the request.
 */
async function sendEmail(
  to: string,
  content: EmailContent,
  log: {
    /** What the email is, for the log line. */
    label: string;
    fields?: Record<string, unknown>;
    /** Off for an email carrying a link that must never be logged: the provider's reply could quote it. */
    includeReply: boolean;
  },
): Promise<boolean> {
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: env.resendFromEmail, to: [to], ...content }),
    });

    if (!response.ok) {
      getLogger().error(
        {
          ...log.fields,
          status: response.status,
          ...(log.includeReply ? { body: await response.text().catch(() => "") } : {}),
        },
        `mailer: Resend rejected the ${log.label} email`,
      );
      return false;
    }

    getLogger().debug({ ...log.fields }, `mailer: ${log.label} email sent`);
    return true;
  } catch (error) {
    getLogger().error({ err: error, ...log.fields }, `mailer: ${log.label} email failed to send`);
    return false;
  }
}

/**
 * Sends the reset code. With no RESEND_API_KEY configured this logs the code
 * instead, so the whole flow is exercisable locally without an email account.
 *
 * That fallback is refused outright in production: printing a working reset
 * code into a log aggregator is a credential leak, so a missing key there is an
 * error to fix, not something to route around. The `code` field is redacted by
 * the logger as a second line of defence.
 */
export async function sendPasswordResetEmail(to: string, code: string): Promise<void> {
  if (!env.resendApiKey) {
    if (env.nodeEnv === "production") {
      getLogger().error(
        { to },
        "mailer: RESEND_API_KEY is not set — no password reset email sent, and the code is not logged in production",
      );
      return;
    }
    getLogger().info(
      { to, code },
      "mailer: RESEND_API_KEY not set — logging code instead of sending (dev fallback)",
    );
    return;
  }

  // The result is ignored: a delivery failure must not tell the caller whether
  // the address exists, and forgot-password always answers the same way.
  await sendEmail(to, resetEmailBody(code), { label: "password reset", fields: { to }, includeReply: true });
}

function adminInviteEmailBody(inviteUrl: string): EmailContent {
  return {
    subject: "You've been invited to manage CoachFolio",
    text: [
      "You've been invited to manage CoachFolio. Open this link to choose a password and create your admin account:",
      "",
      inviteUrl,
      "",
      "The link works once and expires in 48 hours.",
      "If you weren't expecting this, you can ignore this email.",
    ].join("\n"),
    html: [
      "<p>You've been invited to manage CoachFolio. Open this link to choose a password and create your admin account:</p>",
      `<p><a href="${inviteUrl}">${inviteUrl}</a></p>`,
      "<p>The link works once and expires in 48 hours.</p>",
      "<p>If you weren't expecting this, you can ignore this email.</p>",
    ].join(""),
  };
}

/**
 * Sends an admin invite and says whether it went out; the super admin passes
 * the link on by hand when it didn't. Unlike the reset code, the link is never
 * logged, not even in development: it creates an admin.
 */
export async function sendAdminInviteEmail(to: string, inviteUrl: string): Promise<boolean> {
  if (!env.resendApiKey) {
    getLogger().warn("mailer: RESEND_API_KEY is not set — no admin invite email sent");
    return false;
  }
  return sendEmail(to, adminInviteEmailBody(inviteUrl), { label: "admin invite", includeReply: false });
}
