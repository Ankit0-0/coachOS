import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import { APPLE_PROVIDER } from "../../constants/auth.js";
import { revokeAppleToken } from "../../utils/apple-tokens.js";
import { publicUser } from "../auth/service.js";
import * as messages from "../notification/messages.js";
import { notifyUsers } from "../notification/service.js";
import { deleteUserObjects } from "../upload/service.js";

/**
 * Deletes a coach's or client's account and everything that is theirs: plans
 * they wrote, plan assignments and check-ins on either side, weigh-ins,
 * profiles, invites, requests, subscriptions, linked Google/Apple sign-ins,
 * push tokens, and their uploaded images. Required by both app stores.
 *
 * Admins are refused: they are created by hand and removed the same way.
 */
export async function deleteAccount(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true, role: true } });
  if (!user) {
    getLogger().warn({ userId }, "deleteAccount: rejected — no such user (already deleted?)");
    throw new Error("USER_NOT_FOUND");
  }
  if (user.role === "ADMIN") {
    getLogger().warn({ userId }, "deleteAccount: rejected — admin accounts are not self-deletable");
    throw new Error("ADMIN_ACCOUNT");
  }

  // A coach's current clients are told afterwards; collected first, while the rows exist.
  const clientIds =
    user.role === "COACH"
      ? (
          await prisma.coachClientInvite.findMany({
            where: { coachId: userId, status: "ACCEPTED", clientId: { not: null } },
            select: { clientId: true },
          })
        ).flatMap((invite) => (invite.clientId ? [invite.clientId] : []))
      : [];

  // Also collected first: once the rows are gone, these keys are only findable by listing the bucket.
  const imageKeys = await collectImageKeys(userId);

  await revokeAppleAccess(userId);

  await prisma.$transaction(async (tx) => {
    // PlanAssignment's coach and client relations have no cascade, so they go
    // first (their check-ins cascade with them). Plans the user wrote go too;
    // shared default plans (no author) stay.
    await tx.planAssignment.deleteMany({ where: { OR: [{ coachId: userId }, { clientId: userId }] } });
    await tx.plan.deleteMany({ where: { createdById: userId } });
    // Invites that name them by id or by address: the address is theirs too.
    await tx.coachClientInvite.deleteMany({ where: { OR: [{ clientId: userId }, { clientEmail: user.email }] } });
    await tx.earlyAccessSignup.deleteMany({ where: { email: user.email } });
    // An admin invite sent to this address before it was used to sign up here.
    await tx.adminInvite.deleteMany({ where: { email: user.email } });
    // Everything else cascades from the user row: profiles, weigh-ins,
    // subscriptions, requests, sent invites, coach sessions (with their
    // attendees and exceptions) and session attendance, accounts, reset codes,
    // push tokens.
    await tx.user.delete({ where: { id: userId } });
  });
  getLogger().info({ userId, role: user.role }, "deleteAccount: account and its data deleted");

  // After the commit, and never fatal: the account is gone either way, and a
  // leftover image under a deleted user's prefix is unreachable through the API.
  try {
    const removed = await deleteUserObjects(userId, imageKeys);
    getLogger().info({ userId, removed }, "deleteAccount: uploaded images deleted");
  } catch (error) {
    getLogger().error({ err: error, userId }, "deleteAccount: could not delete uploaded images — remove users/<id>/ by hand");
  }

  if (clientIds.length > 0) void notifyUsers(clientIds, messages.coachLeft(user.name));
}

/**
 * App Store rule: deleting an account revokes Sign in with Apple. A failure
 * never blocks deletion; the error log is the cue to revoke by hand.
 */
async function revokeAppleAccess(userId: string) {
  const accounts = await prisma.account.findMany({
    where: { userId, provider: APPLE_PROVIDER, appleRefreshToken: { not: null }, appleClientId: { not: null } },
    select: { appleRefreshToken: true, appleClientId: true },
  });
  for (const account of accounts) {
    if (!account.appleRefreshToken || !account.appleClientId) continue;
    const outcome = await revokeAppleToken(account.appleRefreshToken, account.appleClientId);
    if (outcome.ok) {
      getLogger().info({ userId }, "deleteAccount: Apple access revoked");
    } else {
      getLogger().error({ userId, status: outcome.status }, "deleteAccount: Apple revoke failed — revoke by hand");
    }
  }
}

/**
 * Every S3 key the database holds for images this user uploaded: avatars,
 * progress photos, meal photos on their check-ins, and images on their own
 * library entries.
 */
async function collectImageKeys(userId: string): Promise<string[]> {
  const [coachProfile, clientProfile, weights, checkIns, exercises, dietItems] = await Promise.all([
    prisma.coachProfile.findUnique({ where: { userId }, select: { avatarKey: true } }),
    prisma.clientProfile.findUnique({ where: { userId }, select: { avatarKey: true } }),
    prisma.weightEntry.findMany({ where: { clientId: userId, photoKey: { not: null } }, select: { photoKey: true } }),
    prisma.checkIn.findMany({ where: { assignment: { clientId: userId } }, select: { photoKeys: true } }),
    prisma.exercise.findMany({ where: { createdById: userId, imageKey: { not: null } }, select: { imageKey: true } }),
    prisma.dietItem.findMany({ where: { createdById: userId, imageKey: { not: null } }, select: { imageKey: true } }),
  ]);

  const checkInKeys = checkIns.flatMap(({ photoKeys }) =>
    photoKeys && typeof photoKeys === "object" && !Array.isArray(photoKeys)
      ? Object.values(photoKeys).filter((value): value is string => typeof value === "string")
      : [],
  );
  return [
    coachProfile?.avatarKey,
    clientProfile?.avatarKey,
    ...weights.map((entry) => entry.photoKey),
    ...checkInKeys,
    ...exercises.map((exercise) => exercise.imageKey),
    ...dietItems.map((item) => item.imageKey),
  ].filter((key): key is string => typeof key === "string" && key.length > 0);
}

/**
 * The signed-in user as the database has them now, or null when the account is
 * gone or deactivated. A token outlives the
 * account it was issued for (deleted accounts, for one), so /me checks the row
 * rather than echoing the token — the apps call it on start to restore a session.
 */
export async function getCurrentUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { ...PUBLIC_USER_FIELDS, deactivatedAt: true },
  });
  return user && !user.deactivatedAt ? publicUser(user) : null;
}

const PUBLIC_USER_FIELDS = {
  id: true,
  email: true,
  name: true,
  role: true,
  ageConfirmedAt: true,
  aiConsentAt: true,
  isSuperAdmin: true,
} as const;

/** "I'm 18 or older". Idempotent: the first confirmation's date is kept. */
export async function confirmAge(userId: string) {
  const existing = await prisma.user.findUnique({ where: { id: userId }, select: PUBLIC_USER_FIELDS });
  if (!existing) throw new Error("USER_NOT_FOUND");
  if (existing.ageConfirmedAt) return publicUser(existing);
  const user = await prisma.user.update({ where: { id: userId }, data: { ageConfirmedAt: new Date() }, select: PUBLIC_USER_FIELDS });
  getLogger().info({ userId }, "confirmAge: age confirmed");
  return publicUser(user);
}

/** Turns AI features on or off: the date is the consent, null withdraws it. */
export async function setAiConsent(userId: string, granted: boolean) {
  const existing = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!existing) throw new Error("USER_NOT_FOUND");
  const user = await prisma.user.update({
    where: { id: userId },
    data: { aiConsentAt: granted ? new Date() : null },
    select: PUBLIC_USER_FIELDS,
  });
  getLogger().info({ userId, granted }, "setAiConsent: AI consent changed");
  return publicUser(user);
}
