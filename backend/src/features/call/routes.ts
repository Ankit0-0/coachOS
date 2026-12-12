import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/role.js";
import { COACH_NOT_APPROVED_STATUS } from "../../utils/coach-approval.js";
import { sendError } from "../../utils/http-error.js";
import { createCallSchema, listCallsQuerySchema } from "./schemas.js";
import { cancelCall, createCall, listCalls } from "./service.js";

export const coachCallRouter: ReturnType<typeof Router> = Router();

coachCallRouter.use(requireAuth);

function respondToCallError(response: Response, request: Request, error: unknown) {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "COACH_NOT_APPROVED") {
    sendError(response, COACH_NOT_APPROVED_STATUS);
  } else if (code === "NOT_YOUR_CLIENT" || code === "FORBIDDEN") {
    sendError(response, 403);
  } else if (code === "CALL_NOT_FOUND") {
    sendError(response, 404);
  } else if (code === "INVALID_CALL_TIME") {
    sendError(response, 400);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "call: unexpected error");
    sendError(response, 500);
  }
}

coachCallRouter.get("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = listCallsQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/calls: rejected — invalid query");
    sendError(response, 400);
    return;
  }

  try {
    const from = parsed.data.from === undefined ? undefined : new Date(parsed.data.from);
    response.json({ message: "Calls retrieved successfully.", calls: await listCalls(user.id, from) });
  } catch (error) {
    respondToCallError(response, request, error);
  }
});

coachCallRouter.post("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = createCallSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /coach/calls: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.status(201).json({
      message: "Call scheduled successfully.",
      call: await createCall(user.id, {
        clientId: parsed.data.clientId,
        startsAt: new Date(parsed.data.startsAt),
        ...(parsed.data.durationMinutes === undefined ? {} : { durationMinutes: parsed.data.durationMinutes }),
      }),
    });
  } catch (error) {
    respondToCallError(response, request, error);
  }
});

coachCallRouter.delete("/:id", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  try {
    await cancelCall(user.id, request.params.id);
    response.status(204).end();
  } catch (error) {
    respondToCallError(response, request, error);
  }
});
