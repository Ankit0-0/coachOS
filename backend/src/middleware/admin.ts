import type { NextFunction, Request, Response } from "express";

import { getLogger } from "../config/logger.js";
import { prisma } from "../config/prisma.config.js";
import { sendError } from "../utils/http-error.js";

/**
 * Checks the signed-in admin against the database, after requireAuth. A token
 * lasts for days and only says what was true when it was issued, so without
 * this a deactivated admin would keep access until it expired. Mounted once in
 * router.ts for everything under /admin.
 */
export async function requireActiveAdmin(request: Request, response: Response, next: NextFunction): Promise<void> {
  const userId = request.user?.id;
  const user = userId
    ? await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, isSuperAdmin: true, deactivatedAt: true },
      })
    : null;

  if (!user || user.deactivatedAt) {
    getLogger().warn(
      { method: request.method, url: request.originalUrl, userId },
      "requireActiveAdmin: rejected — account is gone or deactivated",
    );
    sendError(response, 401);
    return;
  }
  if (user.role !== "ADMIN") {
    getLogger().warn(
      { method: request.method, url: request.originalUrl, userId, userRole: user.role },
      "requireActiveAdmin: rejected — not an admin",
    );
    sendError(response, 403);
    return;
  }

  request.admin = { id: user.id, isSuperAdmin: user.isSuperAdmin };
  next();
}

/** For routes only a super admin may use. Runs after requireActiveAdmin and refuses if that didn't. */
export function requireSuperAdmin(request: Request, response: Response, next: NextFunction): void {
  if (!request.admin?.isSuperAdmin) {
    getLogger().warn(
      { method: request.method, url: request.originalUrl, userId: request.user?.id },
      "requireSuperAdmin: rejected — not a super admin",
    );
    sendError(response, 403);
    return;
  }
  next();
}
