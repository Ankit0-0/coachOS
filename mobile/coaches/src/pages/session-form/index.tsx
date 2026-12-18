import { router, useFocusEffect } from 'expo-router';
import { type SymbolView } from 'expo-symbols';
import { useCallback, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Checkbox, SegmentedControl, Select, TextField } from '@coachos/theme';

import { DetailHeader } from '@/components/detail-header';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/pill';
import { Section } from '@/components/ui/section';
import { HitTarget, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  coachInviteApi,
  sessionApi,
  type CoachSession,
  type SessionInput,
  type SessionOccurrence,
  type SessionRecurrence,
} from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import {
  NO_END_DATE,
  clockLabel,
  dayOptions,
  durationOptions,
  endDateOptions,
  minuteOfTime,
  timeOfMinute,
  timeSlots,
  withOption,
  type Option,
} from '@/lib/calls';
import { confirmDestructive } from '@/lib/confirm';
import { addDays, formatDateKey, parseDateKey, shortDateLabel } from '@/lib/dates';
import { deviceTimeZone, weekdaySetLabel, whenLabel } from '@/lib/sessions';

const RECURRENCE_OPTIONS = [
  { value: 'NONE', label: 'One-off' },
  { value: 'WEEKLY', label: 'Repeats weekly' },
] as const;

const PICKED_ICON: ComponentProps<typeof SymbolView>['name'] = { ios: 'checkmark', android: 'check', web: 'check' };

/** Monday first, as the week reads. */
const WEEKDAY_TOGGLES = [
  { day: 1, short: 'Mon', long: 'Monday' },
  { day: 2, short: 'Tue', long: 'Tuesday' },
  { day: 3, short: 'Wed', long: 'Wednesday' },
  { day: 4, short: 'Thu', long: 'Thursday' },
  { day: 5, short: 'Fri', long: 'Friday' },
  { day: 6, short: 'Sat', long: 'Saturday' },
  { day: 0, short: 'Sun', long: 'Sunday' },
];

/** The usual hour for a session; the first open slot when it has passed. */
const DEFAULT_TIME = '08:00';
const DEFAULT_DURATION = '60';

type SessionFormProps = {
  /** Absent for a new session. */
  sessionId?: string | undefined;
  /** A date the session covers (where it was tapped), or the day to start a new one on. */
  on?: string | undefined;
  /** Set to move just the occurrence the rule put on this date. */
  original?: string | undefined;
};

function timeLabel(time: string): string {
  const minute = minuteOfTime(time);
  return clockLabel(Math.floor(minute / 60), minute % 60);
}

function localTimeOf(instant: string): string {
  const date = new Date(instant);
  return timeOfMinute(date.getHours() * 60 + date.getMinutes());
}

function dayOrToday(on: string | undefined): string {
  return on ?? formatDateKey(new Date());
}

/** The session being edited and, when moving one date, that occurrence. */
function findInList(
  data: Awaited<ReturnType<typeof sessionApi.list>>,
  sessionId: string,
  original: string | undefined,
): { session: CoachSession | null; occurrence: SessionOccurrence | null } {
  const session = data.sessions.find((entry) => entry.id === sessionId) ?? null;
  const occurrence = original
    ? (data.occurrences.find((entry) => entry.sessionId === sessionId && entry.originalDate === original) ?? null)
    : null;
  return { session, occurrence };
}

/**
 * Creates or edits a session (a one-off call or a weekly class), or moves one
 * occurrence of a weekly class.
 */
export function SessionFormScreen({ sessionId, on, original }: SessionFormProps) {
  const theme = useTheme();
  const now = new Date();
  const today = formatDateKey(now);
  const isMove = Boolean(sessionId && original);

  const [clients, setClients] = useState<Option[]>([]);
  const [session, setSession] = useState<CoachSession | null>(null);
  const [occurrence, setOccurrence] = useState<SessionOccurrence | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Each field is null until touched, so it shows what was loaded (or the default).
  const [title, setTitle] = useState<string | null>(null);
  const [recurrence, setRecurrence] = useState<SessionRecurrence | null>(null);
  const [days, setDays] = useState<number[] | null>(null);
  const [startDate, setStartDate] = useState<string | null>(null);
  const [endDate, setEndDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [duration, setDuration] = useState<string | null>(null);
  const [clientIds, setClientIds] = useState<string[] | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<'end' | 'delete' | null>(null);
  // Inline rather than Alert, which is a no-op on web.
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const invites = await coachInviteApi.list('ACCEPTED');
      setClients(
        invites
          .flatMap((invite) => {
            const id = invite.clientId ?? invite.client?.id;
            return id ? [{ value: id, label: invite.client?.name ?? invite.clientEmail }] : [];
          })
          .sort((a, b) => a.label.localeCompare(b.label)),
      );
      if (sessionId) {
        const day = dayOrToday(on);
        // A day either side: the server places it by the session's date, the app by the device's.
        const data = await sessionApi.list(addDays(day, -1), addDays(day, 1));
        const found = findInList(data, sessionId, original);
        setSession(found.session);
        setOccurrence(found.occurrence);
        if (found.session) {
          setLoadError(null);
        } else {
          setLoadError('This session no longer exists. Go back and pull down to refresh your calendar.');
        }
      } else {
        setLoadError(null);
      }
    } catch (error) {
      setLoadError(describeError(error));
    }
    setIsLoading(false);
  }, [sessionId, on, original]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // --- What the form shows: the draft, else what was loaded, else a default.
  const baseDays = dayOptions(now);
  const defaultStart = baseDays.some((option) => option.value === on) && on ? on : (baseDays[0]?.value ?? today);
  const loadedDate = isMove ? (occurrence?.date ?? original ?? today) : (session?.startDate ?? defaultStart);
  const shownDate = startDate ?? loadedDate;
  const dateChoices = withOption(baseDays, shownDate, shortDateLabel(shownDate));

  const slots = timeSlots(shownDate, now);
  const loadedTime = isMove && occurrence ? localTimeOf(occurrence.startsAt) : session ? timeOfMinute(session.startMinute) : null;
  const shownTime =
    time ??
    loadedTime ??
    slots.find((option) => option.value === DEFAULT_TIME)?.value ??
    slots[0]?.value ??
    DEFAULT_TIME;
  const timeChoices = withOption(slots, shownTime, timeLabel(shownTime));

  const shownTitle = title ?? session?.title ?? '';
  const shownRecurrence = recurrence ?? session?.recurrence ?? 'NONE';
  const shownDays = days ?? (session?.recurrence === 'WEEKLY' ? session.daysOfWeek : [parseDateKey(shownDate).getDay()]);
  const shownEnd = endDate ?? session?.endDate ?? NO_END_DATE;
  const endChoices = withOption(endDateOptions(shownDate), shownEnd, shortDateLabel(shownEnd));
  const shownDuration = duration ?? (session ? String(session.durationMinutes) : DEFAULT_DURATION);
  const durationChoices = withOption(durationOptions, shownDuration, `${shownDuration} min`);
  const shownClients =
    clientIds ?? session?.attendees.map((attendee) => attendee.id) ?? (clients.length === 1 && clients[0] ? [clients[0].value] : []);

  // Roughly: whether any occurrence has happened. The server has the final say on delete.
  const hasStarted =
    session !== null &&
    (session.startDate < today || (session.startDate === today && session.startMinute <= now.getHours() * 60 + now.getMinutes()));
  const isEnded = session?.cancelledAt != null;

  const toggleDay = (day: number) =>
    setDays(shownDays.includes(day) ? shownDays.filter((entry) => entry !== day) : [...shownDays, day]);
  const toggleClient = (id: string) =>
    setClientIds(shownClients.includes(id) ? shownClients.filter((entry) => entry !== id) : [...shownClients, id]);

  const validationError = (): string | null => {
    if (shownTitle.trim().length === 0) return 'Give the session a title, like “Morning strength”.';
    if (shownRecurrence === 'WEEKLY' && shownDays.length === 0) return 'Pick at least one day for a weekly session.';
    if (shownRecurrence === 'WEEKLY' && shownEnd !== NO_END_DATE && shownEnd < shownDate) {
      return 'The end date is before the start. Pick a later end date.';
    }
    if (shownClients.length === 0) return 'Pick at least one client.';
    return null;
  };

  const handleSave = async () => {
    setFormError(null);
    if (isMove && sessionId && original) {
      setIsSaving(true);
      try {
        await sessionApi.moveOccurrence(sessionId, original, {
          overrideDate: shownDate,
          overrideMinute: minuteOfTime(shownTime),
        });
        router.back();
      } catch (error) {
        setFormError(describeError(error));
      }
      setIsSaving(false);
      return;
    }

    const problem = validationError();
    if (problem) {
      setFormError(problem);
      return;
    }
    const input: SessionInput = {
      title: shownTitle.trim(),
      recurrence: shownRecurrence,
      daysOfWeek: shownRecurrence === 'WEEKLY' ? [...shownDays].sort((a, b) => a - b) : [],
      startDate: shownDate,
      endDate: shownRecurrence === 'WEEKLY' && shownEnd !== NO_END_DATE ? shownEnd : null,
      startMinute: minuteOfTime(shownTime),
      durationMinutes: Number(shownDuration),
      timeZone: session?.timeZone ?? deviceTimeZone(),
      clientIds: shownClients,
    };
    setIsSaving(true);
    try {
      if (session) await sessionApi.update(session.id, input);
      else await sessionApi.create(input);
      router.back();
    } catch (error) {
      setFormError(describeError(error));
    }
    setIsSaving(false);
  };

  const handleEnd = async () => {
    if (!session) return;
    const confirmed = await confirmDestructive({
      title: 'End this series?',
      message: `${session.title} stops from today, for you and your clients. Sessions that have already happened stay on the calendar.`,
      confirmLabel: 'End series',
    });
    if (!confirmed) return;
    setBusyAction('end');
    setFormError(null);
    try {
      await sessionApi.end(session.id, formatDateKey(new Date()));
      router.back();
    } catch (error) {
      setFormError(describeError(error));
    }
    setBusyAction(null);
  };

  const handleDelete = async () => {
    if (!session) return;
    const confirmed = await confirmDestructive({
      title: 'Delete this session?',
      message: `${session.title} comes off your calendar and your clients'. If you saved it in Google Calendar, delete it there too.`,
      confirmLabel: 'Delete',
    });
    if (!confirmed) return;
    setBusyAction('delete');
    setFormError(null);
    try {
      await sessionApi.remove(session.id);
      router.back();
    } catch (error) {
      setFormError(describeError(error));
    }
    setBusyAction(null);
  };

  const header = isMove ? (
    <DetailHeader
      title="Move this one"
      subtitle={occurrence ? `${occurrence.session.title}, ${whenLabel(occurrence.startsAt, now)}` : 'One day of a weekly class'}
    />
  ) : session ? (
    <DetailHeader
      title="Edit session"
      subtitle={
        session.recurrence === 'WEEKLY'
          ? `${weekdaySetLabel(session.daysOfWeek)}, ${timeLabel(timeOfMinute(session.startMinute))}`
          : 'A one-off session'
      }
    />
  ) : (
    <DetailHeader title="New session" subtitle="A one-off call or a weekly class" />
  );

  const errorBanner = (message: string) => (
    <View style={[styles.errorBanner, { backgroundColor: theme.dangerSoft }]}>
      <ThemedText type="small" themeColor="danger">
        {message}
      </ThemedText>
    </View>
  );

  if (isLoading) {
    return (
      <ScreenScaffold includeBottomTabInset>
        {header}
        <ActivityIndicator color={theme.textSecondary} />
      </ScreenScaffold>
    );
  }

  if (loadError) {
    return (
      <ScreenScaffold includeBottomTabInset>
        {header}
        <Card style={styles.card}>
          <ThemedText type="smallBold">This session didn&apos;t load</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {loadError}
          </ThemedText>
          <Button label="Retry" variant="secondary" onPress={() => void load()} />
        </Card>
      </ScreenScaffold>
    );
  }

  if (isMove) {
    return (
      <ScreenScaffold includeBottomTabInset avoidKeyboard>
        {header}
        <Card style={styles.card}>
          <Select label="Date" options={dateChoices} value={shownDate} onChange={setStartDate} accessibilityLabel="Date" />
          <Select label="Time" options={timeChoices} value={shownTime} onChange={setTime} accessibilityLabel="Time" />
          <ThemedText type="small" themeColor="textSecondary">
            Only this one moves. The rest of the series stays as it is.
          </ThemedText>
          {formError ? errorBanner(formError) : null}
          <Button label="Move" onPress={() => void handleSave()} loading={isSaving} fullWidth />
        </Card>
      </ScreenScaffold>
    );
  }

  return (
    <ScreenScaffold includeBottomTabInset avoidKeyboard>
      {header}

      <Card style={styles.card}>
        <View style={styles.field}>
          <ThemedText type="label" themeColor="textSecondary">
            Title
          </ThemedText>
          <TextField
            value={shownTitle}
            onChangeText={setTitle}
            placeholder="Morning strength"
            maxLength={80}
            accessibilityLabel="Title"
          />
        </View>

        <SegmentedControl
          options={RECURRENCE_OPTIONS}
          value={shownRecurrence}
          onChange={setRecurrence}
          accessibilityLabel="How often"
        />

        {shownRecurrence === 'WEEKLY' ? (
          <View style={styles.field}>
            <ThemedText type="label" themeColor="textSecondary">
              Days
            </ThemedText>
            <View style={styles.weekdays}>
              {WEEKDAY_TOGGLES.map((entry) => {
                const checked = shownDays.includes(entry.day);
                return (
                  <Pressable
                    key={entry.day}
                    accessibilityRole="checkbox"
                    accessibilityLabel={entry.long}
                    aria-checked={checked}
                    onPress={() => toggleDay(entry.day)}
                    style={({ pressed }) => [styles.weekday, pressed && styles.pressed]}>
                    <Chip
                      label={entry.short}
                      tone={checked ? 'green' : 'neutral'}
                      icon={checked ? PICKED_ICON : undefined}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <Select
          label={shownRecurrence === 'WEEKLY' ? 'Starts' : 'Date'}
          options={dateChoices}
          value={shownDate}
          onChange={setStartDate}
          accessibilityLabel={shownRecurrence === 'WEEKLY' ? 'Start date' : 'Date'}
        />
        {shownRecurrence === 'WEEKLY' ? (
          <Select label="Ends" options={endChoices} value={shownEnd} onChange={setEndDate} accessibilityLabel="End date" />
        ) : null}
        <Select label="Time" options={timeChoices} value={shownTime} onChange={setTime} accessibilityLabel="Start time" />
        <Select
          label="Length"
          options={durationChoices}
          value={shownDuration}
          onChange={setDuration}
          accessibilityLabel="Length"
        />
      </Card>

      <Section title="Clients">
        {clients.length === 0 ? (
          <Card style={styles.card}>
            <ThemedText type="smallBold">No clients yet</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Sessions are with clients you coach. Invite one from the Clients tab.
            </ThemedText>
          </Card>
        ) : (
          <Card padded={false} style={styles.list}>
            {clients.map((client, index) => {
              const checked = shownClients.includes(client.value);
              return (
                <Pressable
                  key={client.value}
                  accessibilityRole="checkbox"
                  accessibilityLabel={client.label}
                  aria-checked={checked}
                  onPress={() => toggleClient(client.value)}
                  style={({ pressed }) => [
                    styles.clientRow,
                    index < clients.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.border },
                    pressed && { backgroundColor: theme.surfaceInset },
                  ]}>
                  <Checkbox checked={checked} accessibilityLabel={client.label} />
                  <ThemedText type="smallBold" style={styles.clientName}>
                    {client.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </Card>
        )}
      </Section>

      {formError ? errorBanner(formError) : null}
      <Button
        label={session ? 'Save changes' : 'Create session'}
        onPress={() => void handleSave()}
        loading={isSaving}
        disabled={clients.length === 0}
        fullWidth
      />

      {session && (!hasStarted || (session.recurrence === 'WEEKLY' && !isEnded)) ? (
        <View style={styles.secondaryActions}>
          {session.recurrence === 'WEEKLY' && !isEnded && hasStarted ? (
            <Button
              label="End this series"
              variant="secondary"
              loading={busyAction === 'end'}
              onPress={() => void handleEnd()}
              fullWidth
            />
          ) : null}
          {!hasStarted ? (
            <Button
              label="Delete"
              variant="danger"
              loading={busyAction === 'delete'}
              onPress={() => void handleDelete()}
              fullWidth
            />
          ) : null}
        </View>
      ) : null}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.twoHalf,
  },
  field: {
    gap: Spacing.one,
  },
  weekdays: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: Spacing.two,
  },
  weekday: {
    minHeight: HitTarget,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  // Clips the rows' pressed tint to the card's corners.
  list: {
    overflow: 'hidden',
  },
  clientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
    minHeight: HitTarget + Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  clientName: {
    flex: 1,
  },
  secondaryActions: {
    gap: Spacing.two,
  },
  errorBanner: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
});
