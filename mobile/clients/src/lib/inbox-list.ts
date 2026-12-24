import type { InboxItem } from '@/lib/api';

/** Newest first; a repeated id keeps the newer copy. */
export function mergeInboxItems(existing: InboxItem[], incoming: InboxItem[]): InboxItem[] {
  const byId = new Map(existing.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/** The given items, or all, read as of `readAt`; ones already read keep their time. */
export function markItemsRead(items: InboxItem[], ids: string[] | 'all', readAt: string): InboxItem[] {
  return items.map((item) =>
    item.readAt === null && (ids === 'all' || ids.includes(item.id)) ? { ...item, readAt } : item,
  );
}

/** Where the next page starts: the oldest item shown. */
export function nextPageCursor(items: InboxItem[]): string | undefined {
  return items.length > 0 ? items[items.length - 1]!.createdAt : undefined;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MINUTE_MS = 60 * 1000;

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", or "12 Oct". */
export function inboxTimeLabel(createdAt: string, now: Date): string {
  const at = new Date(createdAt);
  if (Number.isNaN(at.getTime())) return '';
  const minutes = Math.floor((now.getTime() - at.getTime()) / MINUTE_MS);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (sameDay(at, now)) return `${Math.floor(minutes / 60)} h ago`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(at, yesterday)) return 'Yesterday';
  const label = `${at.getDate()} ${SHORT_MONTHS[at.getMonth()]}`;
  return at.getFullYear() === now.getFullYear() ? label : `${label} ${at.getFullYear()}`;
}

/** Only the app's own routes: a notification is not a way to open anything else. */
export function inboxRoute(url: string | null): string | null {
  return url !== null && url.startsWith('/') && !url.startsWith('//') ? url : null;
}

/** For the bell: "Notifications, 3 unread". */
export function bellLabel(unreadCount: number): string {
  return unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications';
}
