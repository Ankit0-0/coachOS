import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { createAiRateLimit } from "../../middleware/rate-limit.js";
import { requireRole } from "../../middleware/role.js";
import { COACH_NOT_APPROVED_STATUS } from "../../utils/coach-approval.js";
import { sendError } from "../../utils/http-error.js";
import { importSchema } from "./schemas.js";
import { importPlan } from "./service.js";

function respondToImportError(response: Response, request: Request, error: unknown): void {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "COACH_NOT_APPROVED") {
    sendError(response, COACH_NOT_APPROVED_STATUS);
  } else if (code === "FORBIDDEN_KEY") {
    getLogger().warn({ url: request.originalUrl }, "plan-imports: rejected — key is not the caller's import");
    sendError(response, 403);
  } else if (code === "AI_CONSENT_REQUIRED") {
    sendError(response, 403);
  } else if (code === "UNSUPPORTED_FILE" || code === "FILE_TOO_LARGE") {
    getLogger().debug({ reason: code }, "plan-imports: rejected — file can't be read");
    sendError(response, 400);
  } else if (code === "FILE_NOT_FOUND") {
    getLogger().debug({ url: request.originalUrl }, "plan-imports: rejected — no file at that key");
    sendError(response, 404);
  } else if (code === "EXTRACTION_EMPTY") {
    getLogger().debug("plan-imports: nothing usable in the file");
    sendError(response, 422);
  } else if (code === "AI_UNAVAILABLE" || code === "S3_NOT_CONFIGURED") {
    getLogger().warn({ reason: code }, "plan-imports: unavailable");
    sendError(response, 503);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "plan-imports: unexpected error");
    sendError(response, 500);
  }
}

export const coachPlanImportRouter: ReturnType<typeof Router> = Router();
coachPlanImportRouter.use(requireAuth);

coachPlanImportRouter.post("/", createAiRateLimit(), async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = importSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /coach/plan-imports: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.json({ message: "Plan drafted successfully.", draft: await importPlan(user.id, parsed.data) });
  } catch (error) {
    respondToImportError(response, request, error);
  }
});
