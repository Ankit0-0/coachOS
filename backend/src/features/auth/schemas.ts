import { z } from "zod";

const role = z.enum(["COACH", "CLIENT"]);

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().trim().min(1).max(100),
  role,
  /** "I'm 18 or older", ticked on the sign-up screen. Optional so older builds can still register. */
  ageConfirmed: z.literal(true).optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const googleSchema = z.object({
  idToken: z.string().min(1),
  role: role.optional(),
});

export const appleSchema = z.object({
  identityToken: z.string().min(1),
  /** Apple gives the app the person's name on the first sign-in only, never in the token. */
  name: z.string().trim().min(1).max(100).optional(),
  role: role.optional(),
  /** Exchanged for a refresh token so account deletion can revoke Apple access. Older builds omit it. */
  authorizationCode: z.string().min(1).max(2048).optional(),
  /** Web only: the redirect URI the code was issued for. Apple refuses the exchange without the same one. */
  redirectUri: z.string().url().max(2048).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({
  email: z.string().email(),
  code: z.string().length(8),
  newPassword: z.string().min(8),
});
