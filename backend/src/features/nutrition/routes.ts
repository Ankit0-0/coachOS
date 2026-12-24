import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { createAiRateLimit } from "../../middleware/rate-limit.js";
import { requireRole } from "../../middleware/role.js";
import { COACH_NOT_APPROVED_STATUS } from "../../utils/coach-approval.js";
import { sendError } from "../../utils/http-error.js";
import {
  clientDayQuerySchema,
  coachDayQuerySchema,
  coachMacrosParamsSchema,
  coachMacrosSchema,
  estimateSchema,
  parseMealsSchema,
} from "./schemas.js";
import { estimateMeal, getClientDay, getCoachDay, parseMeals, setCoachMacros } from "./service.js";

function respondToNutritionError(response: Response, request: Request, error: unknown): void {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "COACH_NOT_APPROVED") {
    sendError(response, COACH_NOT_APPROVED_STATUS);
  } else if (code === "NOT_YOUR_CLIENT" || code === "FORBIDDEN") {
    getLogger().warn({ url: request.originalUrl, reason: code }, "nutrition: rejected — not this caller's client or plan");
    sendError(response, 403);
  } else if (code === "FORBIDDEN_KEY") {
    getLogger().warn({ url: request.originalUrl }, "nutrition: rejected — photo key is not namespaced to the caller");
    sendError(response, 403);
  } else if (code === "AI_CONSENT_REQUIRED") {
    sendError(response, 403);
  } else if (code === "ASSIGNMENT_NOT_FOUND" || code === "MEAL_NOT_FOUND" || code === "CHECK_IN_NOT_FOUND") {
    getLogger().debug({ url: request.originalUrl, reason: code }, "nutrition: rejected — not found");
    sendError(response, 404);
  } else if (code === "NO_PHOTO" || code === "NO_PLANNED_MACROS") {
    getLogger().debug({ url: request.originalUrl, reason: code }, "nutrition: rejected — this meal can't be estimated yet");
    sendError(response, 409);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "nutrition: unexpected error");
    sendError(response, 500);
  }
}

export const coachNutritionRouter: ReturnType<typeof Router> = Router();
coachNutritionRouter.use(requireAuth);

coachNutritionRouter.post("/parse-meals", createAiRateLimit(), async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = parseMealsSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /coach/nutrition/parse-meals: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.json({ message: "Meals parsed successfully.", meals: await parseMeals(user.id, parsed.data.labels) });
  } catch (error) {
    respondToNutritionError(response, request, error);
  }
});

coachNutritionRouter.get("/day", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const parsed = coachDayQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /coach/nutrition/day: rejected — invalid query parameters");
    sendError(response, 400);
    return;
  }

  try {
    response.json({ message: "Nutrition day retrieved successfully.", day: await getCoachDay(user.id, parsed.data) });
  } catch (error) {
    respondToNutritionError(response, request, error);
  }
});

coachNutritionRouter.patch("/:checkInId/:mealItemId", async (request, response) => {
  const user = requireRole(request, response, "COACH");
  if (!user) return;

  const params = coachMacrosParamsSchema.safeParse(request.params);
  const body = coachMacrosSchema.safeParse(request.body);
  if (!params.success || !body.success) {
    getLogger().debug({ url: request.originalUrl }, "PATCH /coach/nutrition: rejected — invalid request");
    sendError(response, 400);
    return;
  }

  try {
    response.json({
      message: "Meal macros saved successfully.",
      mealMacros: await setCoachMacros(user.id, params.data, body.data),
    });
  } catch (error) {
    respondToNutritionError(response, request, error);
  }
});

export const clientNutritionRouter: ReturnType<typeof Router> = Router();
clientNutritionRouter.use(requireAuth);

clientNutritionRouter.post("/estimate", createAiRateLimit(), async (request, response) => {
  const user = requireRole(request, response, "CLIENT");
  if (!user) return;

  const parsed = estimateSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /client/nutrition/estimate: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.json({ message: "Meal estimated successfully.", mealMacros: await estimateMeal(user.id, parsed.data) });
  } catch (error) {
    respondToNutritionError(response, request, error);
  }
});

clientNutritionRouter.get("/day", async (request, response) => {
  const user = requireRole(request, response, "CLIENT");
  if (!user) return;

  const parsed = clientDayQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /client/nutrition/day: rejected — invalid query parameters");
    sendError(response, 400);
    return;
  }

  try {
    response.json({ message: "Nutrition day retrieved successfully.", day: await getClientDay(user.id, parsed.data) });
  } catch (error) {
    respondToNutritionError(response, request, error);
  }
});
