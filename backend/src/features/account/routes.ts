import { Router, type Request, type Response } from "express";

import { getLogger } from "../../config/logger.js";
import { requireAuth } from "../../middleware/auth.js";
import { sendError } from "../../utils/http-error.js";
import { listInbox, markInboxRead, unreadInboxCount } from "../notification/inbox.js";
import { inboxQuerySchema, markInboxReadSchema } from "../notification/schemas.js";
import { aiConsentSchema } from "./schemas.js";
import { confirmAge, deleteAccount, getCurrentUser, setAiConsent } from "./service.js";

/** Mounted at /v1/account. */
export const accountRouter: ReturnType<typeof Router> = Router();

accountRouter.use(requireAuth);

/** Deletes the signed-in user's account and all of their data. No body. */
accountRouter.delete("/", async (request: Request, response: Response) => {
  const userId = request.user?.id;
  if (!userId) {
    getLogger().warn({ url: request.originalUrl }, "DELETE /account: rejected — no authenticated user on request");
    sendError(response, 401);
    return;
  }
  try {
    await deleteAccount(userId);
    response.json({ message: "Account deleted." });
  } catch (error) {
    const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
    if (code === "USER_NOT_FOUND") {
      sendError(response, 404);
      return;
    }
    if (code === "ADMIN_ACCOUNT") {
      sendError(response, 403);
      return;
    }
    getLogger().error({ err: error }, "DELETE /account: unexpected error");
    sendError(response, 500);
  }
});

/** Mounted at /v1/me: the current user, or 401 if their account no longer exists. */
export const meRouter: ReturnType<typeof Router> = Router();

meRouter.get("/", requireAuth, async (request: Request, response: Response) => {
  const userId = request.user?.id;
  if (!userId) {
    sendError(response, 401);
    return;
  }
  try {
    const user = await getCurrentUser(userId);
    if (!user) {
      getLogger().warn({ userId }, "GET /me: rejected — token is valid but the account no longer exists");
      sendError(response, 401);
      return;
    }
    response.json({ message: "User profile retrieved successfully.", user });
  } catch (error) {
    getLogger().error({ err: error }, "GET /me: unexpected error");
    sendError(response, 500);
  }
});

/** "I'm 18 or older", for accounts made without the sign-up checkbox. No body. */
meRouter.post("/age-confirmation", requireAuth, async (request: Request, response: Response) => {
  const userId = request.user?.id;
  if (!userId) {
    sendError(response, 401);
    return;
  }
  try {
    response.json({ message: "Age confirmed.", user: await confirmAge(userId) });
  } catch (error) {
    respondToMeError(response, request, error);
  }
});

/** Turns AI features on or off for the signed-in user. */
meRouter.put("/ai-consent", requireAuth, async (request: Request, response: Response) => {
  const userId = request.user?.id;
  if (!userId) {
    sendError(response, 401);
    return;
  }
  const parsed = aiConsentSchema.safeParse(request.body);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "PUT /me/ai-consent: rejected — invalid request body");
    sendError(response, 400);
    return;
  }
  try {
    response.json({ message: "AI consent saved.", user: await setAiConsent(userId, parsed.data.granted) });
  } catch (error) {
    respondToMeError(response, request, error);
  }
});

function respondToMeError(response: Response, request: Request, error: unknown): void {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  if (code === "USER_NOT_FOUND") {
    // A valid token for an account that no longer exists, as GET /me answers it.
    getLogger().warn({ url: request.originalUrl }, "me: rejected — the account no longer exists");
    sendError(response, 401);
  } else {
    getLogger().error({ err: error, url: request.originalUrl }, "me: unexpected error");
    sendError(response, 500);
  }
}

/** The notification inbox: newest first, a page at a time, with the unread count. */
meRouter.get("/inbox", requireAuth, async (request: Request, response: Response) => {
  const userId = request.user?.id;
  if (!userId) {
    sendError(response, 401);
    return;
  }
  const parsed = inboxQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "GET /me/inbox: rejected — invalid query");
    sendError(response, 400);
    return;
  }
  try {
    const before = parsed.data.before ? new Date(parsed.data.before) : undefined;
    response.json({ message: "Inbox retrieved successfully.", ...(await listInbox(userId, before)) });
  } catch (error) {
    respondToMeError(response, request, error);
  }
});

/** For the bell's badge. */
meRouter.get("/inbox/unread-count", requireAuth, async (request: Request, response: Response) => {
  const userId = request.user?.id;
  if (!userId) {
    sendError(response, 401);
    return;
  }
  try {
    response.json({ message: "Unread count retrieved successfully.", unreadCount: await unreadInboxCount(userId) });
  } catch (error) {
    respondToMeError(response, request, error);
  }
});

/** Marks the given items read, or all of them when `ids` is left out. */
meRouter.post("/inbox/read", requireAuth, async (request: Request, response: Response) => {
  const userId = request.user?.id;
  if (!userId) {
    sendError(response, 401);
    return;
  }
  const parsed = markInboxReadSchema.safeParse(request.body ?? {});
  if (!parsed.success) {
    getLogger().debug({ issues: parsed.error.flatten() }, "POST /me/inbox/read: rejected — invalid request body");
    sendError(response, 400);
    return;
  }
  try {
    response.json({ message: "Marked as read.", ...(await markInboxRead(userId, parsed.data.ids)) });
  } catch (error) {
    respondToMeError(response, request, error);
  }
});
