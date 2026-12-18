import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/role.js";
import { sendError } from "../../utils/http-error.js";
import { scheduleQuerySchema } from "../plan/schemas.js";
import { checkInsQuerySchema, photosQuerySchema, weightQuerySchema } from "./schemas.js";
import {
  endClientRelationship,
  getClientExerciseProgress,
  getClientPhotos,
  getClientProfile,
  getClientScheduleForCoach,
  listClientCheckIns,
  listClientWeights,
} from "./service.js";

export const coachClientRouter: ReturnType<typeof Router> = Router();

coachClientRouter.use(requireAuth);

function respondToClientError(response: Response, request: Request, error: unknown) {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "NOT_YOUR_CLIENT") {
    sendError(response, 403);
  } else if (code === "ASSIGNMENT_NOT_FOUND" || code === "CLIENT_NOT_FOUND") {
    sendError(response, 404);
  } else if (code === "INVALID_CURSOR") {
    sendError(response, 400);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "coach/clients: unexpected error");
    sendError(response, 500);
  }
}

coachClientRouter.get("/:clientId/checkins", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = checkInsQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/clients/:clientId/checkins: rejected — invalid query parameters");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Check-ins retrieved successfully.",
      checkIns: await listClientCheckIns(user.id, request.params.clientId, parsed.data),
    });
  } catch (error) {
    respondToClientError(response, request, error);
  }
});

coachClientRouter.get("/:clientId/weight", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = weightQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/clients/:clientId/weight: rejected — invalid query parameters");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Weight entries retrieved successfully.",
      weightEntries: await listClientWeights(user.id, request.params.clientId, parsed.data),
    });
  } catch (error) {
    respondToClientError(response, request, error);
  }
});

coachClientRouter.get("/:clientId/schedule", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = scheduleQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/clients/:clientId/schedule: rejected — invalid query parameters");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Schedule retrieved successfully.",
      schedule: await getClientScheduleForCoach(user.id, request.params.clientId, parsed.data),
    });
  } catch (error) {
    respondToClientError(response, request, error);
  }
});

coachClientRouter.get("/:clientId/profile", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  try {
    response.json({
      message: "Client profile retrieved successfully.",
      profile: await getClientProfile(user.id, request.params.clientId),
    });
  } catch (error) {
    respondToClientError(response, request, error);
  }
});

/** The gallery: physique and meal photos, a page at a time, newest first. */
coachClientRouter.get("/:clientId/photos", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = photosQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/clients/:clientId/photos: rejected — invalid query parameters");
    sendError(response, 400);
    return;
  }

  try {
    const page = await getClientPhotos(user.id, request.params.clientId, parsed.data);
    response.json({ message: "Client photos retrieved successfully.", ...page });
  } catch (error) {
    respondToClientError(response, request, error);
  }
});

coachClientRouter.get("/:clientId/exercise-progress", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = weightQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/clients/:clientId/exercise-progress: rejected — invalid query parameters");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Exercise progress retrieved successfully.",
      exercises: await getClientExerciseProgress(user.id, request.params.clientId, parsed.data),
    });
  } catch (error) {
    respondToClientError(response, request, error);
  }
});

/** Removes the client from this coach's roster; their account and history stay. */
coachClientRouter.post("/:clientId/end", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  try {
    await endClientRelationship(user.id, request.params.clientId);
    response.json({ message: "Client removed." });
  } catch (error) {
    respondToClientError(response, request, error);
  }
});
