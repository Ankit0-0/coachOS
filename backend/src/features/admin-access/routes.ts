import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireSuperAdmin } from "../../middleware/admin.js";
import { createAuthRateLimit } from "../../middleware/rate-limit.js";
import { requireRole } from "../../middleware/role.js";
import { sendError } from "../../utils/http-error.js";
import { acceptAdminInviteSchema, createAdminInviteSchema, lookupAdminInviteSchema } from "./schemas.js";
import {
  acceptAdminInvite,
  createAdminInvite,
  listAdmins,
  lookupAdminInvite,
  resendAdminInvite,
  revokeAdminInvite,
  setAdminActive,
} from "./service.js";

function respondToAdminAccessError(response: Response, request: Request, error: unknown) {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "INVITE_NOT_FOUND" || code === "ADMIN_NOT_FOUND") {
    sendError(response, 404);
  } else if (code === "EMAIL_IN_USE" || code === "INVITE_EXISTS" || code === "SUPER_ADMIN_PROTECTED") {
    sendError(response, 409);
  } else if (code === "ADMIN_APP_URL_NOT_SET") {
    sendError(response, 503);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "admin-access: unexpected error");
    sendError(response, 500);
  }
}

// ---------------------------------------------------------------------------
// /admin/admins: super admins only. requireAuth and requireActiveAdmin run in
// router.ts, before every /admin route.
// ---------------------------------------------------------------------------

export const adminAdminRouter: ReturnType<typeof Router> = Router();
adminAdminRouter.use(requireSuperAdmin);

adminAdminRouter.get("/", async (request, response) => {
  try {
    response.json({ message: "Admins retrieved successfully.", ...(await listAdmins()) });
  } catch (error) {
    respondToAdminAccessError(response, request, error);
  }
});

adminAdminRouter.post("/invites", async (request, response) => {
  const user = requireRole(request, response, "ADMIN");
  if (!user) return;

  const parsed = createAdminInviteSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /admin/admins/invites: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.status(201).json({ message: "Admin invited successfully.", ...(await createAdminInvite(user.id, parsed.data)) });
  } catch (error) {
    respondToAdminAccessError(response, request, error);
  }
});

adminAdminRouter.post("/invites/:id/resend", async (request, response) => {
  const user = requireRole(request, response, "ADMIN");
  if (!user) return;

  try {
    response.json({ message: "Invite link replaced successfully.", ...(await resendAdminInvite(user.id, request.params.id)) });
  } catch (error) {
    respondToAdminAccessError(response, request, error);
  }
});

adminAdminRouter.delete("/invites/:id", async (request, response) => {
  const user = requireRole(request, response, "ADMIN");
  if (!user) return;

  try {
    await revokeAdminInvite(user.id, request.params.id);
    response.status(204).end();
  } catch (error) {
    respondToAdminAccessError(response, request, error);
  }
});

adminAdminRouter.post("/:id/deactivate", async (request, response) => {
  const user = requireRole(request, response, "ADMIN");
  if (!user) return;

  try {
    response.json({ message: "Admin deactivated successfully.", admin: await setAdminActive(user.id, request.params.id, false) });
  } catch (error) {
    respondToAdminAccessError(response, request, error);
  }
});

adminAdminRouter.post("/:id/reactivate", async (request, response) => {
  const user = requireRole(request, response, "ADMIN");
  if (!user) return;

  try {
    response.json({ message: "Admin reactivated successfully.", admin: await setAdminActive(user.id, request.params.id, true) });
  } catch (error) {
    respondToAdminAccessError(response, request, error);
  }
});

// ---------------------------------------------------------------------------
// /admin-invites: public, for the person invited. The token comes in the body,
// never in the URL, which is logged.
// ---------------------------------------------------------------------------

export const adminInviteRouter: ReturnType<typeof Router> = Router();
adminInviteRouter.use(createAuthRateLimit());

adminInviteRouter.post("/lookup", async (request, response) => {
  const parsed = lookupAdminInviteSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /admin-invites/lookup: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.json({ message: "Invite retrieved successfully.", ...(await lookupAdminInvite(parsed.data.token)) });
  } catch (error) {
    respondToAdminAccessError(response, request, error);
  }
});

adminInviteRouter.post("/accept", async (request, response) => {
  const parsed = acceptAdminInviteSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /admin-invites/accept: rejected — invalid request body");
    sendError(response, 400);
    return;
  }

  try {
    response.status(201).json({ message: "Admin account created successfully.", ...(await acceptAdminInvite(parsed.data)) });
  } catch (error) {
    respondToAdminAccessError(response, request, error);
  }
});
