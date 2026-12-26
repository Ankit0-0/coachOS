import { Router } from "express";

import { requireActiveAdmin } from "./middleware/admin.js";
import { requireAuth } from "./middleware/auth.js";
import { accountRouter, meRouter } from "./features/account/routes.js";
import { adminCoachRouter, adminPlanRouter } from "./features/admin/routes.js";
import { adminAdminRouter, adminInviteRouter } from "./features/admin-access/routes.js";
import { authRouter } from "./features/auth/routes.js";
import {
  clientCoachRequestRouter,
  clientDirectoryRouter,
  coachCoachRequestRouter,
} from "./features/explore/routes.js";
import { coachClientRouter } from "./features/client/routes.js";
import { adminEarlyAccessRouter, earlyAccessRouter } from "./features/early-access/routes.js";
import { clientInviteRouter, coachInviteRouter } from "./features/invite/routes.js";
import {
  adminDietItemRouter,
  adminExerciseRouter,
  coachDietItemRouter,
  coachExerciseRouter,
} from "./features/library/routes.js";
import { clientNutritionRouter, coachNutritionRouter } from "./features/nutrition/routes.js";
import { coachPlanImportRouter } from "./features/plan-import/routes.js";
import { clientSubscriptionRouter, coachSubscriptionRouter } from "./features/subscription/routes.js";
import { clientScheduleRouter, coachAssignmentRouter, coachPlanRouter } from "./features/plan/routes.js";
import { clientProfileRouter, coachProfileRouter } from "./features/profile/routes.js";
import { clientSessionRouter, coachSessionRouter, legacyCoachCallRouter } from "./features/session/routes.js";
import { pushTokenRouter } from "./features/notification/routes.js";
import { trackingRouter } from "./features/tracking/routes.js";
import { uploadRouter } from "./features/upload/routes.js";

const router: ReturnType<typeof Router> = Router();

router.use("/auth", authRouter);
router.use("/account", accountRouter);
router.use("/push-tokens", pushTokenRouter);
// Public: the landing page posts here with no token. Rate limited in its router.
router.use("/early-access", earlyAccessRouter);
// Public: an invited admin has no account yet. Rate limited in its router.
router.use("/admin-invites", adminInviteRouter);
// Every admin route goes below this line, under /admin: it checks the account
// in the database, so a deactivated admin loses access at once.
router.use("/admin", requireAuth, requireActiveAdmin);
router.use("/admin/admins", adminAdminRouter);
router.use("/admin/early-access", adminEarlyAccessRouter);
router.use("/admin/coaches", adminCoachRouter);
router.use("/admin/plans", adminPlanRouter);
router.use("/admin/exercises", adminExerciseRouter);
router.use("/admin/diet-items", adminDietItemRouter);
router.use("/tracking", trackingRouter);
router.use("/uploads", uploadRouter);
router.use("/coach/invites", coachInviteRouter);
router.use("/client/invites", clientInviteRouter);
router.use("/coach/plans", coachPlanRouter);
router.use("/coach/assignments", coachAssignmentRouter);
router.use("/coach/exercises", coachExerciseRouter);
router.use("/coach/diet-items", coachDietItemRouter);
// Two routers share this prefix; Express tries them in order.
router.use("/coach/clients", coachClientRouter);
router.use("/coach/clients", coachSubscriptionRouter);
router.use("/coach/profile", coachProfileRouter);
router.use("/coach/sessions", coachSessionRouter);
// Legacy: coach builds up to c52e68b book here; served from sessions.
router.use("/coach/calls", legacyCoachCallRouter);
router.use("/coach/nutrition", coachNutritionRouter);
router.use("/coach/plan-imports", coachPlanImportRouter);
router.use("/client/profile", clientProfileRouter);
router.use("/client/schedule", clientScheduleRouter);
router.use("/client/sessions", clientSessionRouter);
router.use("/client/subscription", clientSubscriptionRouter);
router.use("/client/nutrition", clientNutritionRouter);
router.use("/client/coaches", clientDirectoryRouter);
router.use("/client/coach-requests", clientCoachRequestRouter);
router.use("/coach/coach-requests", coachCoachRequestRouter);

router.get("/health", (_request, response) => {
  response.json({ message: "Health check successful.", status: "ok" });
});

router.use("/me", meRouter);

export { router };