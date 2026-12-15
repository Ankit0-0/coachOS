import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/role.js";
import { COACH_NOT_APPROVED_STATUS } from "../../utils/coach-approval.js";
import { sendError } from "../../utils/http-error.js";
import {
  createSessionSchema,
  endSessionSchema,
  legacyCreateCallSchema,
  legacyListCallsQuerySchema,
  listSessionsQuerySchema,
  occurrenceParamsSchema,
  overrideOccurrenceSchema,
  updateSessionSchema,
} from "./schemas.js";
import {
  cancelOccurrence,
  createLegacyCall,
  createSession,
  deleteSession,
  endSession,
  listClientSessions,
  listCoachSessions,
  listLegacyCalls,
  overrideOccurrence,
  updateSession,
} from "./service.js";

export const coachSessionRouter: ReturnType<typeof Router> = Router();
coachSessionRouter.use(requireAuth);

export const clientSessionRouter: ReturnType<typeof Router> = Router();
clientSessionRouter.use(requireAuth);

function respondToSessionError(response: Response, request: Request, error: unknown) {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "COACH_NOT_APPROVED") {
    sendError(response, COACH_NOT_APPROVED_STATUS);
  } else if (code === "NOT_YOUR_CLIENT" || code === "FORBIDDEN") {
    sendError(response, 403);
  } else if (code === "SESSION_NOT_FOUND" || code === "OCCURRENCE_NOT_FOUND") {
    sendError(response, 404);
  } else if (code === "INVALID_SESSION_TIME" || code === "WINDOW_TOO_WIDE") {
    sendError(response, 400);
  } else if (code === "SESSION_OVERLAP" || code === "SESSION_HAS_HISTORY") {
    sendError(response, 409);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "session: unexpected error");
    sendError(response, 500);
  }
}

coachSessionRouter.get("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = listSessionsQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/sessions: rejected — invalid query");
    sendError(response, 400);
    return;
  }

  try {
    const { sessions, occurrences } = await listCoachSessions(user.id, parsed.data.from, parsed.data.to);
    response.json({ message: "Sessions retrieved successfully.", sessions, occurrences });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

coachSessionRouter.post("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = createSessionSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /coach/sessions: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.status(201).json({ message: "Session created successfully.", session: await createSession(user.id, parsed.data) });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

coachSessionRouter.patch("/:id", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = updateSessionSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "PATCH /coach/sessions/:id: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Session updated successfully.",
      session: await updateSession(user.id, request.params.id, parsed.data),
    });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

coachSessionRouter.delete("/:id", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  try {
    await deleteSession(user.id, request.params.id);
    response.status(204).end();
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

coachSessionRouter.post("/:id/end", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = endSessionSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /coach/sessions/:id/end: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Session ended successfully.",
      session: await endSession(user.id, request.params.id, parsed.data.date),
    });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

coachSessionRouter.post("/:id/occurrences/:date/cancel", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const params = occurrenceParamsSchema.safeParse(request.params);
  if (!params.success) {
    getLogger().debug({ issues: params.error.flatten() }, "POST /coach/sessions/:id/occurrences/:date/cancel: rejected — invalid date");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Occurrence cancelled successfully.",
      session: await cancelOccurrence(user.id, params.data.id, params.data.date),
    });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

coachSessionRouter.patch("/:id/occurrences/:date", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const params = occurrenceParamsSchema.safeParse(request.params);
  const parsed = overrideOccurrenceSchema.safeParse(request.body);
  if (!params.success || !parsed.success) {
    getLogger().debug(
      { issues: params.success ? parsed.error?.flatten() : params.error.flatten() },
      "PATCH /coach/sessions/:id/occurrences/:date: rejected — invalid request",
    );
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Occurrence moved successfully.",
      session: await overrideOccurrence(user.id, params.data.id, params.data.date, parsed.data),
    });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

/** Read-only: a client sees their sessions and changes nothing. */
clientSessionRouter.get("/", async (request, response) => {
  const user = requireRole(request, response, "CLIENT");
  if (!user) return;

  const parsed = listSessionsQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /client/sessions: rejected — invalid query");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Sessions retrieved successfully.",
      occurrences: await listClientSessions(user.id, parsed.data.from, parsed.data.to),
    });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

// Legacy: /v1/coach/calls for coach builds up to c52e68b. Remove once none is installed.
export const legacyCoachCallRouter: ReturnType<typeof Router> = Router();
legacyCoachCallRouter.use(requireAuth);

legacyCoachCallRouter.get("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = legacyListCallsQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/calls: rejected — invalid query");
    sendError(response, 400);
    return;
  }

  try {
    const from = parsed.data.from === undefined ? undefined : new Date(parsed.data.from);
    response.json({ message: "Calls retrieved successfully.", calls: await listLegacyCalls(user.id, from) });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

legacyCoachCallRouter.post("/", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = legacyCreateCallSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /coach/calls: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.status(201).json({
      message: "Call scheduled successfully.",
      call: await createLegacyCall(user.id, { ...parsed.data, startsAt: new Date(parsed.data.startsAt) }),
    });
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});

legacyCoachCallRouter.delete("/:id", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  try {
    await deleteSession(user.id, request.params.id);
    response.status(204).end();
  } catch (error) {
    respondToSessionError(response, request, error);
  }
});
