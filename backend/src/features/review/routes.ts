import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/role.js";
import { sendError } from "../../utils/http-error.js";
import { upsertReviewSchema } from "./schemas.js";
import { getOwnReview, listCoachReviews, upsertReview } from "./service.js";

/** /client/coaches/:coachId/review — a client's rating of a coach. Shares its prefix with the directory. */
export const clientReviewRouter: ReturnType<typeof Router> = Router();
/** /coach/profile/reviews — the ratings a coach has received. */
export const coachReviewRouter: ReturnType<typeof Router> = Router();

clientReviewRouter.use(requireAuth);
coachReviewRouter.use(requireAuth);

function respondToReviewError(response: Response, request: Request, error: unknown) {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "REVIEW_NOT_ALLOWED") {
    sendError(response, 403);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "review: unexpected error");
    sendError(response, 500);
  }
}

clientReviewRouter.get("/:coachId/review", async (request, response) => {
  const user = requireRole(request, response, "CLIENT");
  if (!user) return;
  try {
    response.json({ message: "Review retrieved successfully.", ...(await getOwnReview(user.id, request.params.coachId)) });
  } catch (error) {
    respondToReviewError(response, request, error);
  }
});

clientReviewRouter.put("/:coachId/review", async (request, response) => {
  const user = requireRole(request, response, "CLIENT");
  if (!user) return;
  const parsed = upsertReviewSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "PUT /client/coaches/:coachId/review: rejected — invalid request body");
    sendError(response, 400);
    return;
  }
  try {
    response.json({ message: "Rating saved.", review: await upsertReview(user.id, request.params.coachId, parsed.data) });
  } catch (error) {
    respondToReviewError(response, request, error);
  }
});

coachReviewRouter.get("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;
  try {
    response.json({ message: "Reviews retrieved successfully.", ...(await listCoachReviews(user.id)) });
  } catch (error) {
    respondToReviewError(response, request, error);
  }
});
