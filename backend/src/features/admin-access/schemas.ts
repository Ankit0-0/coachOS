import { z } from "zod";

export const createAdminInviteSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email(),
});

const token = z.string().min(1).max(200);

export const lookupAdminInviteSchema = z.object({ token });

export const acceptAdminInviteSchema = z.object({
  token,
  password: z.string().min(8),
});
