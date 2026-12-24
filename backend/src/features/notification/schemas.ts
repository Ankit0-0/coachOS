import { z } from "zod";

import { isExpoPushToken } from "../../utils/push.js";

const token = z.string().trim().max(200).refine(isExpoPushToken, "Not an Expo push token");

export const registerPushTokenSchema = z.object({
  token,
  platform: z.enum(["IOS", "ANDROID"]),
});

export const removePushTokenSchema = z.object({ token });

export const inboxQuerySchema = z.object({
  /** The createdAt of the last item already shown, for the next page. */
  before: z.iso.datetime().optional(),
});

export const markInboxReadSchema = z.object({
  /** Omitted: mark everything read. */
  ids: z.array(z.string().min(1).max(64)).min(1).max(100).optional(),
});
