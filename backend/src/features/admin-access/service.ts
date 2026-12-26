import { createHash, randomBytes } from "node:crypto";

import type { AdminInvite } from "@prisma/client";

import { env } from "../../config/env.js";
import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import { normalizeEmail } from "../../utils/email.js";
import { sendAdminInviteEmail } from "../../utils/mailer.js";
import { hashPassword } from "../../utils/password.js";
import { isUniqueViolation } from "../../utils/prisma-errors.js";
import { signInResult } from "../auth/service.js";

const INVITE_TTL_HOURS = 48;

const ADMIN_FIELDS = {
  id: true,
  name: true,
  email: true,
  isSuperAdmin: true,
  deactivatedAt: true,
  createdAt: true,
} as const;

/** Neither accepted nor revoked. It may still have expired. */
const OPEN = { acceptedAt: null, revokedAt: null } as const;

/** Case matters in a base64url token, so not hashResetCode, which upper-cases its input. */
function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function issueToken() {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: hashInviteToken(token),
    expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000),
  };
}

/** What a super admin sees of an invite: never the token or its hash. */
function publicInvite(invite: Pick<AdminInvite, "id" | "name" | "email" | "createdAt" | "expiresAt">) {
  return {
    id: invite.id,
    name: invite.name,
    email: invite.email,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    isExpired: invite.expiresAt <= new Date(),
  };
}

/** Checked before anything is written: no invite goes out with a link that can't work. */
function requireAdminAppUrl(): string {
  if (!env.adminAppUrl) {
    getLogger().error("adminInvite: rejected — ADMIN_APP_URL is not configured on the server");
    throw new Error("ADMIN_APP_URL_NOT_SET");
  }
  return env.adminAppUrl;
}

/** Emails the link and returns it, so it can be passed on by hand if the email fails. */
async function deliverInvite(invite: AdminInvite, token: string, adminAppUrl: string) {
  // After the "#": browsers never send that part to a server, so it stays out of access logs.
  const inviteUrl = `${adminAppUrl}/accept-invite#token=${token}`;
  const emailSent = await sendAdminInviteEmail(invite.email, inviteUrl);
  return { invite: publicInvite(invite), inviteUrl, emailSent };
}

async function assertEmailIsFree(email: string): Promise<void> {
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    getLogger().debug("adminInvite: rejected — the address already has an account");
    throw new Error("EMAIL_IN_USE");
  }
}

export async function listAdmins() {
  const [admins, invites] = await Promise.all([
    prisma.user.findMany({ where: { role: "ADMIN" }, select: ADMIN_FIELDS, orderBy: { createdAt: "asc" } }),
    prisma.adminInvite.findMany({ where: OPEN, orderBy: { createdAt: "desc" } }),
  ]);
  return { admins, invites: invites.map(publicInvite) };
}

export async function createAdminInvite(actorId: string, input: { name: string; email: string }) {
  const adminAppUrl = requireAdminAppUrl();
  const email = normalizeEmail(input.email);
  await assertEmailIsFree(email);

  const { token, tokenHash, expiresAt } = issueToken();
  let invite: AdminInvite;
  try {
    invite = await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.adminInvite.updateMany({ where: { email, ...OPEN, expiresAt: { lte: now } }, data: { revokedAt: now } });
      return tx.adminInvite.create({ data: { email, name: input.name, tokenHash, expiresAt, invitedById: actorId } });
    });
  } catch (error) {
    // The database allows one open invite per address, so two requests at once can't both pass.
    if (isUniqueViolation(error)) {
      getLogger().debug({ actorId }, "createAdminInvite: rejected — the address already has an open invite");
      throw new Error("INVITE_EXISTS");
    }
    throw error;
  }
  getLogger().info({ actorId, inviteId: invite.id }, "createAdminInvite: admin invited");
  return deliverInvite(invite, token, adminAppUrl);
}

/** A new link for an open or expired invite. The old link stops working. */
export async function resendAdminInvite(actorId: string, inviteId: string) {
  const adminAppUrl = requireAdminAppUrl();
  const existing = await prisma.adminInvite.findFirst({ where: { id: inviteId, ...OPEN } });
  if (!existing) throw inviteNotFound("resendAdminInvite");
  await assertEmailIsFree(existing.email);

  const { token, tokenHash, expiresAt } = issueToken();
  const { count } = await prisma.adminInvite.updateMany({
    where: { id: inviteId, ...OPEN },
    data: { tokenHash, expiresAt },
  });
  if (count !== 1) throw inviteNotFound("resendAdminInvite");
  getLogger().info({ actorId, inviteId }, "resendAdminInvite: invite link replaced");
  return deliverInvite({ ...existing, tokenHash, expiresAt }, token, adminAppUrl);
}

export async function revokeAdminInvite(actorId: string, inviteId: string): Promise<void> {
  const { count } = await prisma.adminInvite.updateMany({
    where: { id: inviteId, ...OPEN },
    data: { revokedAt: new Date() },
  });
  if (count !== 1) throw inviteNotFound("revokeAdminInvite");
  getLogger().info({ actorId, inviteId }, "revokeAdminInvite: invite cancelled");
}

/** Locks an admin out, or lets them back in. Repeating either is harmless. */
export async function setAdminActive(actorId: string, targetId: string, active: boolean) {
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { role: true } });
  if (target?.role !== "ADMIN") {
    getLogger().debug({ actorId, targetId }, "setAdminActive: rejected — no such admin");
    throw new Error("ADMIN_NOT_FOUND");
  }

  // The super admin check is in the write itself, so a promotion a moment earlier still counts.
  const { count } = await prisma.user.updateMany({
    where: { id: targetId, role: "ADMIN", isSuperAdmin: false },
    data: { deactivatedAt: active ? null : new Date() },
  });
  if (count !== 1) {
    getLogger().warn({ actorId, targetId }, "setAdminActive: rejected — super admins can't be changed from the website");
    throw new Error("SUPER_ADMIN_PROTECTED");
  }
  getLogger().info({ actorId, targetId }, active ? "setAdminActive: admin reactivated" : "setAdminActive: admin deactivated");
  return prisma.user.findUniqueOrThrow({ where: { id: targetId }, select: ADMIN_FIELDS });
}

/** Who an invite link is for. Unknown, expired, revoked and used links all look the same. */
export async function lookupAdminInvite(token: string) {
  const invite = await prisma.adminInvite.findFirst({
    where: { tokenHash: hashInviteToken(token), ...OPEN, expiresAt: { gt: new Date() } },
    select: { name: true, email: true },
  });
  if (!invite) throw inviteNotFound("lookupAdminInvite");
  return invite;
}

/** Creates the admin with the password they chose, and signs them in. */
export async function acceptAdminInvite(input: { token: string; password: string }) {
  // First, so a bad link never costs a password hash; the claim below is what decides.
  await lookupAdminInvite(input.token);
  const tokenHash = hashInviteToken(input.token);
  const password = await hashPassword(input.password);

  try {
    const { user, inviteId } = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.adminInvite.updateMany({
        where: { tokenHash, ...OPEN, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (count !== 1) throw inviteNotFound("acceptAdminInvite");
      const invite = await tx.adminInvite.findUniqueOrThrow({ where: { tokenHash } });
      const created = await tx.user.create({
        data: { email: invite.email, name: invite.name, password, role: "ADMIN", isSuperAdmin: false },
      });
      return { user: created, inviteId: invite.id };
    });
    getLogger().info({ userId: user.id, inviteId }, "acceptAdminInvite: admin account created");
    return signInResult(user);
  } catch (error) {
    if (isUniqueViolation(error)) {
      getLogger().debug("acceptAdminInvite: rejected — the address was registered after the invite was sent");
      throw new Error("EMAIL_IN_USE");
    }
    throw error;
  }
}

function inviteNotFound(context: string): Error {
  getLogger().debug(`${context}: rejected — no open invite`);
  return new Error("INVITE_NOT_FOUND");
}
