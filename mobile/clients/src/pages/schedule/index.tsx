import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { ListRow } from '@coachos/theme';

import { DetailHeader } from '@/components/detail-header';
import { MonthNavigator } from '@/components/history/MonthNavigator';
import { ScheduleMonthGrid } from '@/components/schedule/ScheduleMonthGrid';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/pill';
import { Section } from '@/components/ui/section';
import { Spacing } from '@/constants/theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useTheme } from '@/hooks/use-theme';
import { sessionApi, type SessionOccurrence } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { addDays, formatDateKey, monthRange } from '@/lib/dates';
import { groupByDate, relativeDayLabel, timeRangeLabel } from '@/lib/sessions';

/** The classes and calls the client's coach has booked with them, by month. Read-only. */
export function ScheduleScreen() {
  const theme = useTheme();
  const now = new Date();
  const today = formatDateKey(now);

  const [viewedMonth, setViewedMonth] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [selected, setSelected] = useState(today);
  const [occurrences, setOccurrences] = useState<SessionOccurrence[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const month = monthRange(viewedMonth.year, viewedMonth.month);
  // A day either side: the server places a session by the coach's date, this screen by the device's.
  const windowFrom = addDays(month.from, -1);
  const windowTo = addDays(month.to, 1);

  const load = useCallback(async () => {
    try {
      setOccurrences(await sessionApi.list(windowFrom, windowTo));
      setLoadError(null);
    } catch (error) {
      setLoadError(describeError(error));
    } finally {
      setIsLoading(false);
    }
  }, [windowFrom, windowTo]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const { isRefreshing, refresh } = useRefresh(load);

  const byDate = groupByDate(occurrences);
  const counts = Object.fromEntries(Object.entries(byDate).map(([dateKey, list]) => [dateKey, list.length]));
  const dayOccurrences = byDate[selected] ?? [];

  const stepMonth = (delta: number) => {
    const shifted = new Date(viewedMonth.year, viewedMonth.month + delta, 1);
    setViewedMonth({ year: shifted.getFullYear(), month: shifted.getMonth() });
    const isThisMonth = shifted.getFullYear() === now.getFullYear() && shifted.getMonth() === now.getMonth();
    setSelected(isThisMonth ? today : formatDateKey(shifted));
  };

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
      <DetailHeader title="Schedule" subtitle="Classes and calls your coach has booked with you" />

      {isLoading ? (
        <ActivityIndicator color={theme.textMuted} />
      ) : loadError && occurrences.length === 0 ? (
        <Card style={styles.card}>
          <ThemedText type="smallBold">Your schedule didn&apos;t load</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {loadError}
          </ThemedText>
          <Button label="Retry" variant="secondary" onPress={() => void load()} />
        </Card>
      ) : (
        <>
          <Card style={styles.card}>
            <MonthNavigator label={month.monthYearLabel} onPrevious={() => stepMonth(-1)} onNext={() => stepMonth(1)} />
            <ScheduleMonthGrid
              year={viewedMonth.year}
              month={viewedMonth.month}
              counts={counts}
              today={today}
              selected={selected}
              onSelect={setSelected}
            />
          </Card>

          <Section title={relativeDayLabel(selected, today)}>
            {dayOccurrences.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                Nothing booked this day.
              </ThemedText>
            ) : (
              <Card padded={false} style={styles.list}>
                {dayOccurrences.map((occurrence, index) => (
                  <ListRow
                    key={`${occurrence.sessionId}-${occurrence.originalDate}`}
                    label={occurrence.session.title}
                    description={`${timeRangeLabel(occurrence.startsAt, occurrence.endsAt)} · with ${occurrence.coach.name}`}
                    divider={index < dayOccurrences.length - 1}
                    trailing={occurrence.isMoved ? <Chip label="Moved" tone="neutral" /> : undefined}
                  />
                ))}
              </Card>
            )}
          </Section>
        </>
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
  },
  // Clips the rows to the card's corners.
  list: {
    overflow: 'hidden',
  },
});
