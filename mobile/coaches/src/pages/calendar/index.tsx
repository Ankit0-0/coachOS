import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { ListRow, Select } from '@coachos/theme';

import { DetailHeader } from '@/components/detail-header';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CLOSE_ICON, IconButton } from '@/components/ui/icon-button';
import { Section } from '@/components/ui/section';
import { Radii, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useRefresh } from '@/hooks/use-refresh';
import { useTheme } from '@/hooks/use-theme';
import { ApiError, callApi, coachInviteApi, type ScheduledCall } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { callWhenLabel, dayOptions, googleCalendarUrl, startsAtFor, timeSlots, type Option } from '@/lib/calls';
import { confirmDestructive } from '@/lib/confirm';
import { formatDateKey, parseDateKey } from '@/lib/dates';

const ADD_TO_GOOGLE_ICON = { ios: 'calendar.badge.plus', android: 'calendar_add_on', web: 'calendar_add_on' } as const;

/** The usual hour for a call; the first open slot when it has passed. */
const DEFAULT_TIME = '08:00';

/**
 * The coach's calendar: book a call with a client (who, which day, what
 * time), then save it to Google Calendar from a prefilled page. Lists the
 * calls still ahead, from the start of today.
 */
export function CalendarScreen() {
  const theme = useTheme();
  const { user } = useAuth();
  const [clients, setClients] = useState<Option[]>([]);
  const [calls, setCalls] = useState<ScheduledCall[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [isBooking, setIsBooking] = useState(false);
  // Inline rather than Alert, which is a no-op on web.
  const [formError, setFormError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const startOfToday = parseDateKey(formatDateKey(new Date())).toISOString();
      const [invites, rows] = await Promise.all([coachInviteApi.list('ACCEPTED'), callApi.list(startOfToday)]);
      setClients(
        invites
          .flatMap((invite) => {
            const id = invite.clientId ?? invite.client?.id;
            return id ? [{ value: id, label: invite.client?.name ?? invite.clientEmail }] : [];
          })
          .sort((a, b) => a.label.localeCompare(b.label)),
      );
      setCalls(rows);
      setLoadError(null);
    } catch (error) {
      setLoadError(describeError(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const { isRefreshing, refresh } = useRefresh(load);

  // Choices fall back to a sensible default until the coach picks, and
  // whenever a pick stops being offered (a slot passing, a client leaving).
  const now = new Date();
  const days = dayOptions(now);
  const selectedDay = days.find((option) => option.value === day)?.value ?? days[0]?.value ?? formatDateKey(now);
  const slots = timeSlots(selectedDay, now);
  const selectedTime =
    slots.find((option) => option.value === time)?.value ??
    slots.find((option) => option.value === DEFAULT_TIME)?.value ??
    slots[0]?.value ??
    DEFAULT_TIME;
  const selectedClient = clients.find((option) => option.value === clientId) ?? clients[0];

  const openInGoogle = (call: ScheduledCall) => {
    const coachName = user?.name;
    void Linking.openURL(
      googleCalendarUrl({
        title: coachName ? `Coaching call: ${coachName} and ${call.client.name}` : `Coaching call with ${call.client.name}`,
        startsAt: call.startsAt,
        durationMinutes: call.durationMinutes,
        details: 'Booked in CoachFolio.',
        guestEmail: call.client.email,
      }),
    );
  };

  const handleBook = async () => {
    if (!selectedClient) return;
    setIsBooking(true);
    setFormError(null);
    try {
      const call = await callApi.create({ clientId: selectedClient.value, startsAt: startsAtFor(selectedDay, selectedTime) });
      // ISO instants in UTC sort as strings.
      setCalls((current) => [...current, call].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
      setTime(null);
      openInGoogle(call);
    } catch (error) {
      setFormError(describeError(error));
    } finally {
      setIsBooking(false);
    }
  };

  const handleCancel = async (call: ScheduledCall) => {
    const confirmed = await confirmDestructive({
      title: 'Cancel this call?',
      message: `Your call with ${call.client.name}, ${callWhenLabel(call.startsAt, new Date())}, comes off this list. If you saved it in Google Calendar, delete it there too.`,
      confirmLabel: 'Cancel call',
    });
    if (!confirmed) return;

    setCancellingId(call.id);
    setListError(null);
    try {
      await callApi.cancel(call.id);
      setCalls((current) => current.filter((entry) => entry.id !== call.id));
    } catch (error) {
      // Already gone (another device): take it off here too.
      if (error instanceof ApiError && error.status === 404) {
        setCalls((current) => current.filter((entry) => entry.id !== call.id));
      } else {
        setListError(describeError(error));
      }
    } finally {
      setCancellingId(null);
    }
  };

  const errorBanner = (message: string) => (
    <View style={[styles.errorBanner, { backgroundColor: theme.dangerSoft }]}>
      <ThemedText type="small" themeColor="danger">
        {message}
      </ThemedText>
    </View>
  );

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh} avoidKeyboard>
      <DetailHeader title="Calendar" subtitle="Calls with your clients" />

      {isLoading ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : loadError && clients.length === 0 && calls.length === 0 ? (
        <Card style={styles.form}>
          <ThemedText type="smallBold">Your calendar didn&apos;t load</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {loadError}
          </ThemedText>
          <Button label="Retry" variant="secondary" onPress={() => void load()} />
        </Card>
      ) : (
        <>
          <Section title="Book a call">
            {selectedClient ? (
              <Card style={styles.form}>
                <Select
                  label="Client"
                  options={clients}
                  value={selectedClient.value}
                  onChange={setClientId}
                  accessibilityLabel="Client"
                />
                <Select label="Day" options={days} value={selectedDay} onChange={setDay} accessibilityLabel="Day" />
                <Select label="Time" options={slots} value={selectedTime} onChange={setTime} accessibilityLabel="Time" />
                {formError ? errorBanner(formError) : null}
                <Button label="Book call" onPress={() => void handleBook()} loading={isBooking} fullWidth />
                <ThemedText type="meta" style={styles.centered}>
                  Then save it in Google Calendar.
                </ThemedText>
              </Card>
            ) : (
              <Card style={styles.form}>
                <ThemedText type="smallBold">No clients yet</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Calls are booked with clients you coach. Invite one from the Clients tab.
                </ThemedText>
              </Card>
            )}
          </Section>

          <Section title="Upcoming">
            {listError ? errorBanner(listError) : null}
            {calls.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                No calls booked.
              </ThemedText>
            ) : (
              <Card padded={false} style={styles.list}>
                {calls.map((call, index) => (
                  <ListRow
                    key={call.id}
                    label={call.client.name}
                    description={callWhenLabel(call.startsAt, now)}
                    divider={index < calls.length - 1}
                    trailing={
                      <View style={styles.actions}>
                        <IconButton
                          icon={ADD_TO_GOOGLE_ICON}
                          label={`Add your call with ${call.client.name} to Google Calendar`}
                          onPress={() => openInGoogle(call)}
                        />
                        {cancellingId === call.id ? (
                          <View style={styles.spinner}>
                            <ActivityIndicator color={theme.textSecondary} />
                          </View>
                        ) : (
                          <IconButton
                            icon={CLOSE_ICON}
                            label={`Cancel your call with ${call.client.name}`}
                            onPress={() => void handleCancel(call)}
                          />
                        )}
                      </View>
                    }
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
  form: {
    gap: Spacing.twoHalf,
  },
  centered: {
    textAlign: 'center',
  },
  // Clips the rows' pressed tint to the card's corners.
  list: {
    overflow: 'hidden',
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  spinner: {
    width: Spacing.fiveHalf,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
});
