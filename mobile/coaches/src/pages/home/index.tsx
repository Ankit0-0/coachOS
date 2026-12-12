import { router } from 'expo-router';
import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { ClientsSection } from '@/components/home/ClientsSection';
import { RequestsSection } from '@/components/home/RequestsSection';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { IconButton } from '@/components/ui/icon-button';
import { Spacing } from '@/constants/theme';
import { useRefresh, type RefreshHandle } from '@/hooks/use-refresh';
import { useDesktopLayout } from '@/hooks/use-theme';

const CALENDAR_ICON = { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' } as const;

export function HomeScreen() {
  const requests = useRef<RefreshHandle>(null);
  const roster = useRef<RefreshHandle>(null);
  // Both sections load independently; the spinner clears once both are done.
  const { isRefreshing, refresh } = useRefresh(
    () => requests.current?.reload(),
    () => roster.current?.reload(),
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
        <IconButton icon={CALENDAR_ICON} label="Calendar: book a call with a client" onPress={() => router.push('/calendar')} />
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
});
