import { describe, expect, it } from 'vitest';

import type { InboxItem } from '@/lib/api';
import { bellLabel, inboxRoute, inboxTimeLabel, markItemsRead, mergeInboxItems, nextPageCursor } from '@/lib/inbox-list';

function item(id: string, createdAt: string, readAt: string | null = null): InboxItem {
  return { id, title: 'Title', body: 'Body', url: null, createdAt, readAt };
}

describe('inbox list', () => {
  it('merges pages newest first without repeats', () => {
    const first = [item('b', '2026-12-24T10:00:00.000Z'), item('a', '2026-12-24T09:00:00.000Z')];
    const next = [item('a', '2026-12-24T09:00:00.000Z', '2026-12-24T11:00:00.000Z'), item('z', '2026-12-23T09:00:00.000Z')];
    const merged = mergeInboxItems(first, next);
    expect(merged.map((row) => row.id)).toEqual(['b', 'a', 'z']);
    expect(merged[1]!.readAt).toBe('2026-12-24T11:00:00.000Z');
    expect(nextPageCursor(merged)).toBe('2026-12-23T09:00:00.000Z');
    expect(nextPageCursor([])).toBeUndefined();
  });

  it('marks the given items, or all, read', () => {
    const rows = [item('a', '2026-12-24T10:00:00.000Z'), item('b', '2026-12-24T09:00:00.000Z', '2026-12-24T09:30:00.000Z')];
    const at = '2026-12-24T12:00:00.000Z';
    expect(markItemsRead(rows, ['a'], at).map((row) => row.readAt)).toEqual([at, '2026-12-24T09:30:00.000Z']);
    expect(markItemsRead(rows, 'all', at).map((row) => row.readAt)).toEqual([at, '2026-12-24T09:30:00.000Z']);
    expect(markItemsRead(rows, [], at)[0]!.readAt).toBeNull();
  });

  it('says how long ago', () => {
    const now = new Date(2026, 11, 24, 15, 0);
    expect(inboxTimeLabel(new Date(2026, 11, 24, 14, 59, 40).toISOString(), now)).toBe('Just now');
    expect(inboxTimeLabel(new Date(2026, 11, 24, 14, 55).toISOString(), now)).toBe('5 min ago');
    expect(inboxTimeLabel(new Date(2026, 11, 24, 9, 0).toISOString(), now)).toBe('6 h ago');
    expect(inboxTimeLabel(new Date(2026, 11, 23, 22, 0).toISOString(), now)).toBe('Yesterday');
    expect(inboxTimeLabel(new Date(2026, 9, 12, 8, 0).toISOString(), now)).toBe('12 Oct');
    expect(inboxTimeLabel(new Date(2025, 9, 12, 8, 0).toISOString(), now)).toBe('12 Oct 2025');
  });

  it('opens only the app’s own routes', () => {
    expect(inboxRoute('/calendar?date=2026-12-30')).toBe('/calendar?date=2026-12-30');
    expect(inboxRoute('https://example.com')).toBeNull();
    expect(inboxRoute('//example.com')).toBeNull();
    expect(inboxRoute(null)).toBeNull();
  });

  it('labels the bell', () => {
    expect(bellLabel(0)).toBe('Notifications');
    expect(bellLabel(3)).toBe('Notifications, 3 unread');
  });
});
