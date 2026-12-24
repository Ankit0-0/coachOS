import type { ClientProfile, CoachProfile, DietPreference, User } from "@prisma/client";

import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import { getSignedReadUrl, isImageKey, isOwnedKey } from "../upload/service.js";

/**
 * Keys reach the server by way of the app, so the caller's own prefix is
 * re-checked before one is stored against their profile.
 */
function assertOwnedKey(key: string | null | undefined, userId: string) {
  if (key && (!isOwnedKey(key, userId) || !isImageKey(key))) throw new Error("FORBIDDEN_KEY");
}

/** Async because `avatarKey` is resolved to a freshly signed URL on the way out. */
async function serializeCoachProfile(user: User, profile: CoachProfile | null) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    memberSince: user.createdAt,
    /** Drives the pending-approval screen in the coach app. */
    approvalStatus: user.coachApprovalStatus,
    avatarUrl: await getSignedReadUrl(profile?.avatarKey ?? null),
    bio: profile?.bio ?? null,
    specialties: profile?.specialties ?? [],
    yearsExperience: profile?.yearsExperience ?? null,
    phone: profile?.phone ?? null,
    listedInExplore: profile?.listedInExplore ?? false,
    upiId: profile?.upiId ?? null,
    certifications: profile?.certifications ?? [],
    languages: profile?.languages ?? [],
    acceptsCallRequests: profile?.acceptsCallRequests ?? true,
  };
}

export async function getCoachProfile(coachId: string) {
  const [user, profile] = await Promise.all([
    prisma.user.findUnique({ where: { id: coachId } }),
    prisma.coachProfile.findUnique({ where: { userId: coachId } }),
  ]);
  if (!user) {
    getLogger().debug({ coachId }, "getCoachProfile: rejected — user record not found");
    throw new Error("USER_NOT_FOUND");
  }
  return serializeCoachProfile(user, profile);
}

export async function updateCoachProfile(
  coachId: string,
  input: {
    name?: string | undefined;
    bio?: string | undefined;
    specialties?: string[] | undefined;
    yearsExperience?: number | null | undefined;
    phone?: string | undefined;
    avatarKey?: string | null | undefined;
    listedInExplore?: boolean | undefined;
    upiId?: string | null | undefined;
    certifications?: string[] | undefined;
    languages?: string[] | undefined;
    acceptsCallRequests?: boolean | undefined;
  },
) {
  const { name, ...profileFields } = input;
  assertOwnedKey(profileFields.avatarKey, coachId);

  // The User row holds the name; everything else lives on CoachProfile, which
  // may not exist yet for coaches who have never opened this screen.
  const user = name !== undefined
    ? await prisma.user.update({ where: { id: coachId }, data: { name } })
    : await prisma.user.findUnique({ where: { id: coachId } });

  if (!user) {
    getLogger().debug({ coachId }, "updateCoachProfile: rejected — user record not found");
    throw new Error("USER_NOT_FOUND");
  }

  const hasProfileChanges = Object.values(profileFields).some((value) => value !== undefined);
  const profile = hasProfileChanges
    ? await prisma.coachProfile.upsert({
        where: { userId: coachId },
        update: {
          ...(profileFields.bio !== undefined ? { bio: profileFields.bio } : {}),
          ...(profileFields.specialties !== undefined ? { specialties: profileFields.specialties } : {}),
          ...(profileFields.yearsExperience !== undefined ? { yearsExperience: profileFields.yearsExperience } : {}),
          ...(profileFields.phone !== undefined ? { phone: profileFields.phone } : {}),
          ...(profileFields.avatarKey !== undefined ? { avatarKey: profileFields.avatarKey } : {}),
          ...(profileFields.listedInExplore !== undefined ? { listedInExplore: profileFields.listedInExplore } : {}),
          ...(profileFields.upiId !== undefined ? { upiId: profileFields.upiId } : {}),
          ...(profileFields.certifications !== undefined ? { certifications: profileFields.certifications } : {}),
          ...(profileFields.languages !== undefined ? { languages: profileFields.languages } : {}),
          ...(profileFields.acceptsCallRequests !== undefined ? { acceptsCallRequests: profileFields.acceptsCallRequests } : {}),
        },
        create: {
          userId: coachId,
          bio: profileFields.bio ?? null,
          specialties: profileFields.specialties ?? [],
          yearsExperience: profileFields.yearsExperience ?? null,
          phone: profileFields.phone ?? null,
          avatarKey: profileFields.avatarKey ?? null,
          listedInExplore: profileFields.listedInExplore ?? false,
          upiId: profileFields.upiId ?? null,
          certifications: profileFields.certifications ?? [],
          languages: profileFields.languages ?? [],
          acceptsCallRequests: profileFields.acceptsCallRequests ?? true,
        },
      })
    : await prisma.coachProfile.findUnique({ where: { userId: coachId } });

  getLogger().debug({ coachId, fields: Object.keys(input) }, "updateCoachProfile: profile updated");
  return serializeCoachProfile(user, profile);
}

/** Async because `avatarKey` is resolved to a freshly signed URL on the way out. */
async function serializeClientProfile(user: User, profile: ClientProfile | null) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    memberSince: user.createdAt,
    avatarUrl: await getSignedReadUrl(profile?.avatarKey ?? null),
    heightCm: profile?.heightCm ?? null,
    weightKg: profile?.weightKg ?? null,
    goals: profile?.goals ?? null,
    dietPreference: profile?.dietPreference ?? null,
    phone: profile?.phone ?? null,
  };
}

export async function getClientProfile(clientId: string) {
  const [user, profile] = await Promise.all([
    prisma.user.findUnique({ where: { id: clientId } }),
    prisma.clientProfile.findUnique({ where: { userId: clientId } }),
  ]);
  if (!user) {
    getLogger().debug({ clientId }, "getClientProfile: rejected — user record not found");
    throw new Error("USER_NOT_FOUND");
  }
  return serializeClientProfile(user, profile);
}

export async function updateClientProfile(
  clientId: string,
  input: {
    name?: string | undefined;
    heightCm?: number | null | undefined;
    weightKg?: number | null | undefined;
    goals?: string | undefined;
    dietPreference?: DietPreference | null | undefined;
    phone?: string | undefined;
    avatarKey?: string | null | undefined;
  },
) {
  const { name, ...profileFields } = input;
  assertOwnedKey(profileFields.avatarKey, clientId);

  // The User row holds the name; the rest lives on ClientProfile, which may not
  // exist yet for clients who have never opened this screen.
  const user = name !== undefined
    ? await prisma.user.update({ where: { id: clientId }, data: { name } })
    : await prisma.user.findUnique({ where: { id: clientId } });

  if (!user) {
    getLogger().debug({ clientId }, "updateClientProfile: rejected — user record not found");
    throw new Error("USER_NOT_FOUND");
  }

  const hasProfileChanges = Object.values(profileFields).some((value) => value !== undefined);
  const profile = hasProfileChanges
    ? await prisma.clientProfile.upsert({
        where: { userId: clientId },
        update: {
          ...(profileFields.heightCm !== undefined ? { heightCm: profileFields.heightCm } : {}),
          ...(profileFields.weightKg !== undefined ? { weightKg: profileFields.weightKg } : {}),
          ...(profileFields.goals !== undefined ? { goals: profileFields.goals } : {}),
          ...(profileFields.dietPreference !== undefined ? { dietPreference: profileFields.dietPreference } : {}),
          ...(profileFields.phone !== undefined ? { phone: profileFields.phone } : {}),
          ...(profileFields.avatarKey !== undefined ? { avatarKey: profileFields.avatarKey } : {}),
        },
        create: {
          userId: clientId,
          heightCm: profileFields.heightCm ?? null,
          weightKg: profileFields.weightKg ?? null,
          goals: profileFields.goals ?? null,
          dietPreference: profileFields.dietPreference ?? null,
          phone: profileFields.phone ?? null,
          avatarKey: profileFields.avatarKey ?? null,
        },
      })
    : await prisma.clientProfile.findUnique({ where: { userId: clientId } });

  getLogger().debug({ clientId, fields: Object.keys(input) }, "updateClientProfile: profile updated");
  return serializeClientProfile(user, profile);
}
