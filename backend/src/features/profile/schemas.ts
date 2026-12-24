import { z } from "zod";

import { MAX_WEIGHT_KG } from "../../utils/weight.js";

/**
 * A UPI ID ("name@bank"), stored lowercase: UPI IDs are case-insensitive.
 * Blank or null removes it.
 */
export const upiIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(100)
  .refine((value) => value === "" || /^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,64}$/.test(value), "not a UPI ID")
  .transform((value) => (value === "" ? null : value))
  .nullable();

/** An S3 object key from POST /uploads/presign. Null removes the avatar. */
const avatarKeySchema = z.string().min(1).max(512).nullable();

export const MAX_CERTIFICATIONS = 10;
export const MAX_LANGUAGES = 6;

/** Trimmed labels, the first of any case-insensitive repeat kept. */
function labelList(minLength: number, maxLength: number, maxItems: number) {
  return z
    .array(z.string().trim().min(minLength).max(maxLength))
    .max(maxItems)
    .transform((labels) => labels.filter((label, index) => labels.findIndex((other) => other.toLowerCase() === label.toLowerCase()) === index));
}

export const updateCoachProfileSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    bio: z.string().max(1000).optional(),
    specialties: z.array(z.string().min(1).max(60)).max(12).optional(),
    yearsExperience: z.number().int().min(0).max(80).nullable().optional(),
    phone: z.string().max(40).optional(),
    avatarKey: avatarKeySchema.optional(),
    /** Opt in to (or out of) being browsable by clients in Explore. */
    listedInExplore: z.boolean().optional(),
    /** Where clients pay this coach; see upiIdSchema. */
    upiId: upiIdSchema.optional(),
    /** Self-declared; Explore labels them "as listed by the coach". */
    certifications: labelList(2, 60, MAX_CERTIFICATIONS).optional(),
    languages: labelList(2, 30, MAX_LANGUAGES).optional(),
    /** Whether clients may ask for a free intro call from Explore. */
    acceptsCallRequests: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export const updateClientProfileSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    heightCm: z.number().int().min(50).max(280).nullable().optional(),
    /**
     * Self-reported. Distinct from WeightEntry, which is the day-by-day
     * tracked history — this is a single value the client sets themselves.
     */
    weightKg: z.number().min(20).max(MAX_WEIGHT_KG).nullable().optional(),
    goals: z.string().max(1000).optional(),
    /** Null clears it back to unanswered. */
    dietPreference: z.enum(["VEGETARIAN", "NON_VEGETARIAN"]).nullable().optional(),
    phone: z.string().max(40).optional(),
    avatarKey: avatarKeySchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });
