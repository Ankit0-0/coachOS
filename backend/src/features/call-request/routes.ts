import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { createCallRequestRateLimit } from "../../middleware/rate-limit.js";
import { requireRole } from "../../middleware/role.js";
import { COACH_NOT_APPROVED_STATUS } from "../../utils/coach-approval.js";
import { sendError } from "../../utils/http-error.js";
import { coachCallRequestsQuerySchema, createCallRequestSchema, updateCallRequestSchema } from "./schemas.js";
import {
  cancelCallRequest,
  createCallRequest,
  listClientCallRequests,
  listCoachCallRequests,
  updateCallRequestStatus,
} from "./service.js";

/** /client/call-requests — intro calls a client asked coaches for. */
export const clientCallRequestRouter: ReturnType<typeof Router> = Router();
/** /coach/call-requests — the ones a coach received. */
export const coachCallRequestRouter: ReturnType<typeof Router> = Router();

clientCallRequestRouter.use(requireAuth);
coachCallRequestRouter.use(requireAuth);

const CONFLICTS = new Set(["CALLS_OFF", "ALREADY_YOUR_COACH", "CALL_ALREADY_REQUESTED", "TOO_MANY_CALL_REQUESTS", "INVALID_STATUS"]);

function respondToCallRequestError(response: Response, request: Request, error: unknown) {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "COACH_NOT_FOUND" || code === "CALL_REQUEST_NOT_FOUND") {
    sendError(response, 404);
  } else if (CONFLICTS.has(code)) {
    // One bare 409: the app checks these from the coach's page before sending,
    // so a 409 means something changed since; it reloads and shows what's true.
    // Logged as `reason`, not `code`: `code` is redacted.
    getLogger().debug({ url: request.originalUrl, reason: code }, "call-requests: rejected — conflicting state");
    sendError(response, 409);
  } else if (code === "INVALID_CALL_DATE") {
    sendError(response, 400);
  } else if (code === "COACH_NOT_APPROVED") {
    sendError(response, COACH_NOT_APPROVED_STATUS);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "call-requests: unexpected error");
    sendError(response, 500);
  }
}

clientCallRequestRouter.post("/", createCallRequestRateLimit(), async (request, response) => {
  const user = requireRole(request, response, "CLIENT");
  if (!user) return;
  const parsed = createCallRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /client/call-requests: rejected — invalid request body");
    sendError(response, 400);
    return;
  }
  try {
    response.status(201).json({ message: "Call requested.", callRequest: await createCallRequest(user.id, parsed.data) });
  } catch (error) {
    respondToCallRequestError(response, request, error);
  }
});

clientCallRequestRouter.get("/", async (request, response) => {
  const user = requireRole(request, response, "CLIENT");
  if (!user) return;
  try {
    response.json({ message: "Call requests retrieved successfully.", callRequests: await listClientCallRequests(user.id) });
  } catch (error) {
    respondToCallRequestError(response, request, error);
  }
});

clientCallRequestRouter.delete("/:id", async (request, response) => {
  const user = requireRole(request, response, "CLIENT");
  if (!user) return;
  try {
    response.json({ message: "Call request cancelled.", callRequest: await cancelCallRequest(user.id, request.params.id) });
  } catch (error) {
    respondToCallRequestError(response, request, error);
  }
});

coachCallRequestRouter.get("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;
  const parsed = coachCallRequestsQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/call-requests: rejected — invalid query");
    sendError(response, 400);
    return;
  }
  try {
    response.json({ message: "Call requests retrieved successfully.", callRequests: await listCoachCallRequests(user.id, parsed.data) });
  } catch (error) {
    respondToCallRequestError(response, request, error);
  }
});

coachCallRequestRouter.patch("/:id", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;
  const parsed = updateCallRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "PATCH /coach/call-requests/:id: rejected — invalid request body");
    sendError(response, 400);
    return;
  }
  try {
    response.json({
      message: "Call request updated.",
      callRequest: await updateCallRequestStatus(user.id, request.params.id, parsed.data.status),
    });
  } catch (error) {
    respondToCallRequestError(response, request, error);
  }
});
