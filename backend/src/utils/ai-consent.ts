import { getLogger } from "../config/logger.js";
import { prisma } from "../config/prisma.config.js";

/** Whether this user has allowed AI features (Profile, or the consent sheet). */
export async function hasAiConsent(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { aiConsentAt: true } });
  return Boolean(user?.aiConsentAt);
}

/**
 * Refuses before anything is read or sent to the AI provider, so an older
 * build that never asked can't send personal data without consent.
 */
export async function assertAiConsent(userId: string): Promise<void> {
  if (await hasAiConsent(userId)) return;
  getLogger().debug({ userId }, "assertAiConsent: rejected — AI features are off for this user");
  throw new Error("AI_CONSENT_REQUIRED");
}
