import { z } from "zod";

export const upsertReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  /** Only the coach sees it. Blank clears it. */
  comment: z.string().trim().max(500).optional(),
});
