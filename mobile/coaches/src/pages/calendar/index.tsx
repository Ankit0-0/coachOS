import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { ListRow } from '@coachos/theme';

import { MonthNavigator } from '@/components/client-detail/MonthNavigator';
import { DetailHeader } from '@/components/detail-header';
import { ScheduleMonthGrid } from '@/components/schedule/ScheduleMonthGrid';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CLOSE_ICON, IconButton } from '@/components/ui/icon-button';
import { Chip } from '@/components/ui/pill';
import { Section } from '@/components/ui/section';
import { Radii, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useRefresh } from '@/hooks/use-refresh';
import { useDesktopLayout, useTheme } from '@/hooks/use-theme';
import { sessionApi, type CoachSession, type SessionOccurrence } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { clockLabel, googleCalendarUrl } from '@/lib/calls';
import { confirmDestructive } from '@/lib/confirm';
import { addDays, formatDateKey, monthRange } from '@/lib/dates';
import {
  attendeeLabel,
  groupByDate,
  relativeDayLabel,
  timeRangeLabel,
  weekdaySetLabel,
  whenLabel,
} from '@/lib/sessions';

const ADD_TO_GOOGLE_ICON = { ios: 'calendar.badge.plus', android: 'calendar_add_on', web: 'calendar_add_on' } as const;

type FormParams = { id?: string; on: string; original?: string };

function openForm(params: FormParams) {
  router.push({ pathname: '/session-form', params });
}

/**
 * The coach's calendar: a month of one-off calls and weekly classes. Tapping
 * a day lists its sessions; tapping one edits it, and a weekly one first asks
 * whether to change just that day or the whole series.
 */
export function CalendarScreen() {
  const theme = useTheme();
  const isDesktop = useDesktopLayout();
  const { user } = useAuth();
  const now = new Date();
  const today = formatDateKey(now);

  const [viewedMonth, setViewedMonth] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [selected, setSelected] = useState(today);
  const [sessions, setSessions] = useState<CoachSession[]>([]);
  const [occurrences, setOccurrences] = useState<SessionOccurrence[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // A weekly occurrence tapped: this day or the series? Inline, since Alert is a no-op on web.
  const [choosing, setChoosing] = useState<SessionOccurrence | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const month = monthRange(viewedMonth.year, viewedMonth.month);
  // A day either side: the server groups by the session's date, this screen by the device's.
  const windowFrom = addDays(month.from, -1);
  const windowTo = addDays(month.to, 1);

  const load = useCallback(async () => {
    try {
      const data = await sessionApi.list(windowFrom, windowTo);
      setSessions(data.sessions);
      setOccurrences(data.occurrences);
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
  const weeklyClasses = sessions.filter(
    (session) => session.recurrence === 'WEEKLY' && (session.cancelledAt === null || session.cancelledAt > today),
  );

  const stepMonth = (delta: number) => {
    const shifted = new Date(viewedMonth.year, viewedMonth.month + delta, 1);
    setViewedMonth({ year: shifted.getFullYear(), month: shifted.getMonth() });
    // Today when paging back to this month, else the 1st.
    const isThisMonth = shifted.getFullYear() === now.getFullYear() && shifted.getMonth() === now.getMonth();
    setSelected(isThisMonth ? today : formatDateKey(shifted));
    setChoosing(null);
  };

  const selectDay = (dateKey: string) => {
    setSelected(dateKey);
    setChoosing(null);
    setActionError(null);
  };

  const openOccurrence = (occurrence: SessionOccurrence) => {
    setActionError(null);
    if (occurrence.session.recurrence === 'WEEKLY') {
      setChoosing(occurrence);
    } else {
      openForm({ id: occurrence.sessionId, on: occurrence.date });
    }
  };

  const openInGoogle = (occurrence: SessionOccurrence) => {
    const coachName = user?.name;
    const title = coachName ? `${occurrence.session.title} with ${coachName}` : occurrence.session.title;
    const onlyGuest = occurrence.attendees.length === 1 ? occurrence.attendees[0] : undefined;
    void Linking.openURL(
      googleCalendarUrl({
        title,
        startsAt: occurrence.startsAt,
        durationMinutes: occurrence.durationMinutes,
        details: `Booked in CoachFolio. With ${attendeeLabel(occurrence.attendees.map((attendee) => attendee.name), 5)}.`,
        ...(onlyGuest ? { guestEmail: onlyGuest.email } : {}),
      }),
    );
  };

  const cancelOne = async (occurrence: SessionOccurrence) => {
    const confirmed = await confirmDestructive({
      title: 'Cancel this one?',
      message: `${occurrence.session.title}, ${whenLabel(occurrence.startsAt, new Date())}, comes off the calendar. The rest of the series stays. If you saved it in Google Calendar, delete it there too.`,
      confirmLabel: 'Cancel this one',
    });
    if (!confirmed) return;

    setIsCancelling(true);
    setActionError(null);
    try {
      await sessionApi.cancelOccurrence(occurrence.sessionId, occurrence.originalDate);
      setChoosing(null);
      await load();
    } catch (error) {
      setActionError(describeError(error));
    } finally {
      setIsCancelling(false);
    }
  };

  const errorBanner = (message: string) => (
    <View style={[styles.errorBanner, { backgroundColor: theme.dangerSoft }]}>
      <ThemedText type="small" themeColor="danger">
        {message}
      </ThemedText>
    </View>
  );

  const monthCard = (
    <Card style={styles.monthCard}>
      <MonthNavigator label={month.monthYearLabel} onPrevious={() => stepMonth(-1)} onNext={() => stepMonth(1)} />
      <ScheduleMonthGrid
        year={viewedMonth.year}
        month={viewedMonth.month}
        counts={counts}
        today={today}
        selected={selected}
        onSelect={selectDay}
      />
    </Card>
  );

  const newSessionButton = (
    <Button label="New session" icon={{ ios: 'plus', android: 'add', web: 'add' }} onPress={() => openForm({ on: selected })} fullWidth />
  );

  const choiceCard = choosing ? (
    <Card style={styles.choice}>
      <View style={styles.choiceHeader}>
        <View style={styles.choiceCopy}>
          <ThemedText type="heading">{choosing.session.title}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {whenLabel(choosing.startsAt, now)}. Change just this one, or the whole series?
          </ThemedText>
        </View>
        <IconButton icon={CLOSE_ICON} label="Close" onPress={() => setChoosing(null)} />
      </View>
      <View style={styles.choiceActions}>
        <Button
          label="Cancel this one"
          variant="danger"
          size="sm"
          loading={isCancelling}
          onPress={() => void cancelOne(choosing)}
        />
        <Button
          label="Move this one"
          variant="secondary"
          size="sm"
          onPress={() => openForm({ id: choosing.sessionId, on: choosing.date, original: choosing.originalDate })}
        />
        <Button
          label="Edit the series"
          variant="secondary"
          size="sm"
          onPress={() => openForm({ id: choosing.sessionId, on: choosing.date })}
        />
      </View>
    </Card>
  ) : null;

  const daySection = (
    <Section title={relativeDayLabel(selected, today)}>
      {actionError ? errorBanner(actionError) : null}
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
              description={`${timeRangeLabel(occurrence.startsAt, occurrence.endsAt)} · ${attendeeLabel(
                occurrence.attendees.map((attendee) => attendee.name),
              )}`}
              divider={index < dayOccurrences.length - 1}
              onPress={() => openOccurrence(occurrence)}
              trailing={occurrence.isMoved ? <Chip label="Moved" tone="neutral" /> : undefined}
              action={
                <IconButton
                  icon={ADD_TO_GOOGLE_ICON}
                  label={`Add ${occurrence.session.title} to Google Calendar`}
                  onPress={() => openInGoogle(occurrence)}
                />
              }
            />
          ))}
        </Card>
      )}
      {choiceCard}
    </Section>
  );

  const classesSection =
    weeklyClasses.length > 0 ? (
      <Section title="Weekly classes">
        <Card padded={false} style={styles.list}>
          {weeklyClasses.map((session, index) => (
            <ListRow
              key={session.id}
              label={session.title}
              description={`${weekdaySetLabel(session.daysOfWeek)}, ${clockLabel(
                Math.floor(session.startMinute / 60),
                session.startMinute % 60,
              )} · ${attendeeLabel(session.attendees.map((attendee) => attendee.name))}`}
              divider={index < weeklyClasses.length - 1}
              onPress={() => openForm({ id: session.id, on: session.startDate })}
            />
          ))}
        </Card>
      </Section>
    ) : null;

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh} wide={isDesktop}>
      <DetailHeader title="Calendar" subtitle="Your classes and calls" />

      {isLoading ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : loadError && occurrences.length === 0 ? (
        <Card style={styles.monthCard}>
          <ThemedText type="smallBold">Your calendar didn&apos;t load</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {loadError}
          </ThemedText>
          <Button label="Retry" variant="secondary" onPress={() => void load()} />
        </Card>
      ) : isDesktop ? (
        // The month beside the chosen day.
        <View style={styles.columns}>
          <View style={styles.column}>
            {monthCard}
            {newSessionButton}
          </View>
          <View style={styles.column}>
            {daySection}
            {classesSection}
          </View>
        </View>
      ) : (
        <>
          {monthCard}
          {newSessionButton}
          {daySection}
          {classesSection}
        </>
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  monthCard: {
    gap: Spacing.three,
  },
  // Clips the rows' pressed tint to the card's corners.
  list: {
    overflow: 'hidden',
  },
  choice: {
    gap: Spacing.three,
  },
  choiceHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  choiceCopy: {
    flex: 1,
    gap: Spacing.one,
  },
  choiceActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  columns: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.threeHalf,
  },
  column: {
    flex: 1,
    gap: Spacing.threeHalf,
  },
  errorBanner: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
});
