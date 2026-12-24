import { Checkbox, ChoiceChip, TextField } from '@coachos/theme';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { callRequestApi, clientProfileApi, type ClientCallRequest } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import {
  CALL_MESSAGE_MAX,
  CALL_MESSAGE_MIN,
  CALL_TOPICS,
  MAX_OPEN_CALL_REQUESTS,
  callDayOptions,
  callPhone,
  callPhoneFromProfile,
  canSendCallRequest,
  firstName,
  hasTopic,
  openCallRequests,
  toggleTopic,
} from '@/lib/call-requests';
import { todayKey } from '@/lib/dates';

type Prefill = { phone: string; hasProfilePhone: boolean; openCount: number };

/** The profile's phone, and how many calls are already open (the server allows 3). */
async function loadPrefill(): Promise<Prefill | { error: string }> {
  try {
    const [profile, requests] = await Promise.all([clientProfileApi.get(), callRequestApi.list()]);
    const phone = callPhoneFromProfile(profile.phone);
    return { phone, hasProfilePhone: phone !== '', openCount: openCallRequests(requests, todayKey()).length };
  } catch (caught) {
    return { error: describeError(caught) };
  }
}

async function sendRequest(input: Parameters<typeof callRequestApi.create>[0]): Promise<{ request: ClientCallRequest } | { error: string }> {
  try {
    return { request: await callRequestApi.create(input) };
  } catch (caught) {
    return { error: describeError(caught) };
  }
}

type ScheduleCallSheetProps = {
  coach: { id: string; name: string };
  onClose: () => void;
  onSent: (request: ClientCallRequest) => void;
};

/**
 * Pick one of the next five days, say what you want help with, share a number.
 * Render it only while open, so each opening starts blank and loads afresh.
 */
export function ScheduleCallSheet({ coach, onClose, onSent }: ScheduleCallSheetProps) {
  const theme = useTheme();
  const first = firstName(coach.name);
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [savePhone, setSavePhone] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void loadPrefill().then((result) => {
      if (!active) return;
      if ('error' in result) {
        setLoadError(result.error);
        return;
      }
      setLoadError(null);
      setPrefill(result);
      setPhone(result.phone);
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = () => {
    setLoadError(null);
    setAttempt(attempt + 1);
  };

  const days = callDayOptions(todayKey());
  const phoneInvalid = phoneTouched && phone.trim() !== '' && callPhone(phone) === null;
  const canSend = canSendCallRequest({ day, message, phone }) && !isSending;
  const messageLength = message.trim().length;

  const send = async () => {
    const normalized = callPhone(phone);
    if (!day || !normalized || !prefill) return;
    setIsSending(true);
    setError(null);
    const result = await sendRequest({
      coachId: coach.id,
      date: day,
      message: message.trim(),
      phone: normalized,
      ...(!prefill.hasProfilePhone && savePhone ? { savePhone: true } : {}),
    });
    setIsSending(false);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    onSent(result.request);
  };

  return (
    <Modal visible onClose={onClose} title={`Intro call with ${first}`}>
      {loadError ? (
        <View style={styles.section}>
          <ThemedText type="small" themeColor="danger">
            {loadError}
          </ThemedText>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </View>
      ) : !prefill ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : prefill.openCount >= MAX_OPEN_CALL_REQUESTS ? (
        <View style={styles.section}>
          <ThemedText type="small" themeColor="textSecondary">
            You already have {MAX_OPEN_CALL_REQUESTS} call requests open. Cancel one on its coach&apos;s profile, or
            wait until its day has passed, to ask {first}.
          </ThemedText>
          <Button label="Close" variant="secondary" onPress={onClose} />
        </View>
      ) : (
        <View style={styles.form}>
          <ThemedText type="small" themeColor="textSecondary">
            {first} calls you on the day you pick. They&apos;ll confirm first.
          </ThemedText>

          <View style={styles.section}>
            <ThemedText type="smallBold">Pick a day</ThemedText>
            <View accessibilityRole="radiogroup" accessibilityLabel="Day for the call" style={styles.chips}>
              {days.map((option) => (
                <ChoiceChip
                  key={option.key}
                  label={option.weekday}
                  detail={option.day}
                  accessibilityLabel={`${option.weekday} ${option.day}`}
                  selected={day === option.key}
                  onPress={() => setDay(option.key)}
                  disabled={isSending}
                />
              ))}
            </View>
          </View>

          <View style={styles.section}>
            <ThemedText type="smallBold">What do you want help with?</ThemedText>
            <View style={styles.chips}>
              {CALL_TOPICS.map((topic) => (
                <ChoiceChip
                  key={topic}
                  label={topic}
                  role="checkbox"
                  selected={hasTopic(message, topic)}
                  onPress={() => setMessage((current) => toggleTopic(current, topic).slice(0, CALL_MESSAGE_MAX))}
                  disabled={isSending}
                />
              ))}
            </View>
            <TextField
              value={message}
              onChangeText={setMessage}
              placeholder="Your goals, what you've tried, when you can train"
              accessibilityLabel="What you want help with"
              multiline
              maxLength={CALL_MESSAGE_MAX}
              editable={!isSending}
            />
            <ThemedText type="meta" style={styles.counter}>
              {messageLength < CALL_MESSAGE_MIN ? `At least ${CALL_MESSAGE_MIN} characters · ` : ''}
              {message.length}/{CALL_MESSAGE_MAX}
            </ThemedText>
          </View>

          <View style={styles.section}>
            <ThemedText type="smallBold">Your phone number</ThemedText>
            <TextField
              value={phone}
              onChangeText={setPhone}
              onBlur={() => setPhoneTouched(true)}
              placeholder="98765 43210"
              accessibilityLabel="Your phone number"
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              invalid={phoneInvalid}
              editable={!isSending}
            />
            <ThemedText type="meta" themeColor={phoneInvalid ? 'danger' : 'textMuted'}>
              {phoneInvalid ? 'Enter a 10-digit Indian mobile number.' : `Only ${first} sees this, so they can call you.`}
            </ThemedText>
            {!prefill.hasProfilePhone ? (
              <View style={styles.checkRow}>
                <Checkbox
                  checked={savePhone}
                  onPress={() => setSavePhone(!savePhone)}
                  accessibilityLabel="Save to my profile"
                  disabled={isSending}
                />
                <ThemedText type="small" themeColor="textSecondary" style={styles.checkLabel}>
                  Save to my profile
                </ThemedText>
              </View>
            ) : null}
          </View>

          {error ? (
            <View style={[styles.error, { backgroundColor: theme.dangerSoft }]}>
              <ThemedText type="small" themeColor="danger">
                {error}
              </ThemedText>
            </View>
          ) : null}

          <Button label="Send request" onPress={() => void send()} disabled={!canSend} loading={isSending} fullWidth />
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: Spacing.four,
  },
  section: {
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  counter: {
    alignSelf: 'flex-end',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
  },
  checkLabel: {
    flex: 1,
  },
  error: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
});
