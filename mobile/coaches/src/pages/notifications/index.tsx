import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { DetailHeader } from '@/components/detail-header';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card, InsetPanel, Row } from '@/components/ui/card';
import { Radii, Spacing } from '@/constants/theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useTheme } from '@/hooks/use-theme';
import { inboxApi, type InboxItem, type InboxPage } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { useInbox } from '@/lib/inbox';
import { inboxRoute, inboxTimeLabel, markItemsRead, mergeInboxItems, nextPageCursor } from '@/lib/inbox-list';

async function fetchPage(before?: string): Promise<InboxPage | { error: string }> {
  try {
    return await inboxApi.list(before);
  } catch (caught) {
    return { error: describeError(caught) };
  }
}

async function sendRead(ids?: string[]): Promise<number | null> {
  try {
    return (await inboxApi.markRead(ids)).unreadCount;
  } catch {
    // Still unread on the server; the next load shows it again.
    return null;
  }
}

/** Every push, kept for 90 days: newest first, 30 at a time. */
export function NotificationsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { setUnreadCount } = useInbox();
  const [items, setItems] = useState<InboxItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const page = await fetchPage();
    setIsLoading(false);
    if ('error' in page) {
      setLoadError(page.error);
      return;
    }
    setLoadError(null);
    setItems(page.items);
    setHasMore(page.hasMore);
    setUnreadCount(page.unreadCount);
  }, [setUnreadCount]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const { isRefreshing, refresh } = useRefresh(load);

  const loadMore = async () => {
    setIsLoadingMore(true);
    const page = await fetchPage(nextPageCursor(items));
    setIsLoadingMore(false);
    if ('error' in page) {
      setLoadError(page.error);
      return;
    }
    setItems((current) => mergeInboxItems(current, page.items));
    setHasMore(page.hasMore);
    setUnreadCount(page.unreadCount);
  };

  const markRead = async (ids: string[] | 'all') => {
    setItems((current) => markItemsRead(current, ids, new Date().toISOString()));
    const count = await sendRead(ids === 'all' ? undefined : ids);
    if (count !== null) setUnreadCount(count);
  };

  const open = (item: InboxItem) => {
    if (item.readAt === null) void markRead([item.id]);
    const route = inboxRoute(item.url);
    if (route) router.push(route as Href);
  };

  const now = new Date();
  const hasUnread = items.some((item) => item.readAt === null);

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
      <DetailHeader title="Notifications" subtitle="Updates from the last 90 days" />

      {isLoading ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : loadError && items.length === 0 ? (
        <Card style={styles.stateCard}>
          <ThemedText type="smallBold">Couldn&apos;t load notifications</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {loadError}
          </ThemedText>
          <Button label="Try again" variant="secondary" onPress={() => void load()} />
        </Card>
      ) : items.length === 0 ? (
        <Card style={styles.stateCard}>
          <ThemedText type="smallBold">Nothing yet</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Requests, calls and updates from your clients show up here.
          </ThemedText>
        </Card>
      ) : (
        <View style={styles.list}>
          {hasUnread ? (
            <View style={styles.markAll}>
              <Button label="Mark all read" variant="ghost" size="sm" onPress={() => void markRead('all')} />
            </View>
          ) : null}

          {loadError ? (
            <View style={[styles.errorBanner, { backgroundColor: theme.dangerSoft }]}>
              <ThemedText type="small" themeColor="danger">
                {loadError}
              </ThemedText>
            </View>
          ) : null}

          <Card style={styles.listCard}>
            <InsetPanel>
              {items.map((item) => {
                const unread = item.readAt === null;
                const time = inboxTimeLabel(item.createdAt, now);
                return (
                  <Row
                    key={item.id}
                    onPress={() => open(item)}
                    chevron={inboxRoute(item.url) !== null}
                    accessibilityLabel={`${unread ? 'Unread. ' : ''}${item.title}. ${item.body}. ${time}`}>
                    <View style={styles.row}>
                      {/* Always laid out, so read and unread rows line up. */}
                      <View style={[styles.dot, unread && { backgroundColor: theme.countBadge }]} />
                      <View style={styles.rowCopy}>
                        <ThemedText type={unread ? 'smallBold' : 'small'} themeColor="textPrimary">
                          {item.title}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          {item.body}
                        </ThemedText>
                        <ThemedText type="meta" themeColor="textMuted">
                          {time}
                        </ThemedText>
                      </View>
                    </View>
                  </Row>
                );
              })}
            </InsetPanel>
          </Card>

          {hasMore ? (
            <Button label="Load more" variant="secondary" onPress={() => void loadMore()} loading={isLoadingMore} fullWidth />
          ) : null}
        </View>
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: Spacing.three,
  },
  markAll: {
    alignItems: 'flex-end',
  },
  listCard: {
    gap: Spacing.two,
  },
  stateCard: {
    gap: Spacing.two,
  },
  errorBanner: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.twoHalf,
  },
  dot: {
    width: Spacing.two,
    height: Spacing.two,
    borderRadius: Radii.pill,
    marginTop: Spacing.one,
  },
  rowCopy: {
    flex: 1,
    gap: Spacing.half,
  },
});
