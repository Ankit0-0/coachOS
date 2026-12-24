import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { ClientsSection } from '@/components/home/ClientsSection';
import { InboxBell } from '@/components/home/InboxBell';
import { RequestsSection } from '@/components/home/RequestsSection';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { IconButton } from '@/components/ui/icon-button';
import { Spacing } from '@/constants/theme';
import { useRefresh, type RefreshHandle } from '@/hooks/use-refresh';
import { useDesktopLayout } from '@/hooks/use-theme';
import { useInbox } from '@/lib/inbox';

const CALENDAR_ICON = { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' } as const;

export function HomeScreen() {
  const requests = useRef<RefreshHandle>(null);
  const roster = useRef<RefreshHandle>(null);
  const { refresh: refreshInbox } = useInbox();
  // Each section loads on its own; the spinner clears once all are done.
  const { isRefreshing, refresh } = useRefresh(
    () => requests.current?.reload(),
    () => roster.current?.reload(),
    refreshInbox,
  );

  useFocusEffect(
    useCallback(() => {
      void refreshInbox();
    }, [refreshInbox]),
  );
  const isDesktop = useDesktopLayout();

  // Accepting a request reloads the roster so the new client shows at once.
  const requestsSection = <RequestsSection ref={requests} onAccepted={() => void roster.current?.reload()} />;

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh} wide>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <ThemedText type="display">Clients</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Everyone you coach, and anyone you&apos;ve invited who hasn&apos;t replied yet.
          </ThemedText>
        </View>
        <View style={styles.headerActions}>
          <InboxBell />
          <IconButton icon={CALENDAR_ICON} label="Calendar: your classes and calls" onPress={() => router.push('/calendar')} />
        </View>
      </View>

      {/* Desktop: requests sit beside the roster, above the invite form. */}
      {isDesktop ? null : requestsSection}

      <ClientsSection ref={roster} aside={isDesktop ? requestsSection : null} />
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    paddingTop: Spacing.two,
  },
  headerCopy: {
    flex: 1,
    gap: Spacing.one,
  },
  headerActions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
});
