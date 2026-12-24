import { getLogger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.config.js";
import type { Notification } from "./service.js";

export const INBOX_PAGE_SIZE = 30;
export const INBOX_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Even for users with no push token. Never throws: a lost copy must not stop the push. */
export async function keepInInbox(userIds: string[], notification: Notification): Promise<void> {
  try {
    await prisma.inboxItem.createMany({
      data: userIds.map((userId) => ({
        userId,
        title: notification.title,
        body: notification.body,
        url: notification.url ?? null,
      })),
    });
  } catch (error) {
    getLogger().error({ err: error, count: userIds.length }, "keepInInbox: could not store inbox items");
  }
}

function serializeInboxItem(row: { id: string; title: string; body: string; url: string | null; createdAt: Date; readAt: Date | null }) {
  return { id: row.id, title: row.title, body: row.body, url: row.url, createdAt: row.createdAt, readAt: row.readAt };
}

export async function unreadInboxCount(userId: string): Promise<number> {
  return prisma.inboxItem.count({ where: { userId, readAt: null } });
}

/** Newest first, a page at a time; `before` is the last item's createdAt. */
export async function listInbox(userId: string, before?: Date) {
  const rows = await prisma.inboxItem.findMany({
    where: { userId, ...(before ? { createdAt: { lt: before } } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: INBOX_PAGE_SIZE + 1,
  });
  return {
    items: rows.slice(0, INBOX_PAGE_SIZE).map(serializeInboxItem),
    hasMore: rows.length > INBOX_PAGE_SIZE,
    unreadCount: await unreadInboxCount(userId),
  };
}

/** The given items, or all of them. Only ever the caller's own. */
export async function markInboxRead(userId: string, ids?: string[]) {
  const { count } = await prisma.inboxItem.updateMany({
    where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  getLogger().debug({ userId, marked: count }, "markInboxRead: items marked read");
  return { marked: count, unreadCount: await unreadInboxCount(userId) };
}

/** Deletes items older than the retention period. Returns how many went. */
export async function pruneInbox(now: Date = new Date()): Promise<number> {
  const { count } = await prisma.inboxItem.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - INBOX_RETENTION_DAYS * DAY_MS) } },
  });
  if (count > 0) getLogger().info({ count }, "pruneInbox: old inbox items deleted");
  return count;
}
