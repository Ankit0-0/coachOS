import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CALL_ICON } from '@/components/ui/icon-button';
import { Pill } from '@/components/ui/pill';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { callRequestApi, type CoachCallRequest } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { startCall } from '@/lib/call';
import { callActions, callDayLabel, callStatusLabel } from '@/lib/call-request-rows';
import { confirmDestructive } from '@/lib/confirm';
import { formatPhone } from '@/lib/phone';

type Move = 'CONFIRMED' | 'DECLINED' | 'DONE';

async function move(id: string, status: Move): Promise<{ request: CoachCallRequest } | { error: string }> {
  try {
    return { request: await callRequestApi.update(id, status) };
  } catch (caught) {
    return { error: describeError(caught) };
  }
}

type CallRequestCardProps = {
  request: CoachCallRequest;
  today: string;
  /** The server's copy after a move, so the list updates in place. */
  onChanged: (request: CoachCallRequest) => void;
};

/** One intro call a client asked for: who, which day, why, and what to do about it. */
export function CallRequestCard({ request, today, onChanged }: CallRequestCardProps) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<Move | null>(null);
  const [error, setError] = useState<string | null>(null);
  const actions = callActions(request, today);
  const day = callDayLabel(request.date);
  const phone = formatPhone(request.phone);
  const first = request.client.name.trim().split(/\s+/)[0] || request.client.name;

  const respond = async (status: Move) => {
    if (status === 'DECLINED') {
      const confirmed = await confirmDestructive({
        title: 'Decline this call?',
        message: `${first} will be told you can’t take a call on ${day}.`,
        confirmLabel: 'Decline',
      });
      if (!confirmed) return;
    }
    setBusy(status);
    setError(null);
    const result = await move(request.id, status);
    setBusy(null);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    onChanged(result.request);
  };

  const call = async () => {
    setError(null);
    const result = await startCall(request.phone);
    if (result.status === 'error') setError(result.message);
  };

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Avatar name={request.client.name} size="row" tone="warm" imageUrl={request.client.avatarUrl} />
        <View style={styles.who}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {request.client.name}
          </ThemedText>
          <ThemedText type="meta">Intro call · {day}</ThemedText>
        </View>
        <Pill label={callStatusLabel(request.status)} tone={request.status === 'CONFIRMED' ? 'success' : 'neutral'} />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Show less of the message' : 'Show the whole message'}
        aria-expanded={expanded}
        onPress={() => setExpanded(!expanded)}
        style={[styles.message, { backgroundColor: theme.surfaceInset }]}>
        <ThemedText type="small" numberOfLines={expanded ? undefined : 2}>
          {request.message}
        </ThemedText>
      </Pressable>

      {/* No dialler on a desktop browser: the number itself is the way to call. */}
      {Platform.OS === 'web' && phone ? (
        <ThemedText type="small" themeColor="textSecondary" selectable>
          {phone}
        </ThemedText>
      ) : null}

      {error ? (
        <View style={[styles.error, { backgroundColor: theme.dangerSoft }]}>
          <ThemedText type="small" themeColor="danger">
            {error}
          </ThemedText>
        </View>
      ) : null}

      <View style={styles.actions}>
        <View style={styles.actionRow}>
          <View style={styles.action}>
            <Button
              label="Call"
              variant="secondary"
              icon={CALL_ICON}
              accessibilityLabel={`Call ${request.client.name}`}
              onPress={() => void call()}
              disabled={busy !== null}
              fullWidth
            />
          </View>
          {actions.decline ? (
            <View style={styles.action}>
              <Button
                label="Decline"
                variant="secondary"
                onPress={() => void respond('DECLINED')}
                loading={busy === 'DECLINED'}
                disabled={busy !== null}
                fullWidth
              />
            </View>
          ) : null}
        </View>
        {actions.confirm ? (
          <Button
            label="Confirm"
            onPress={() => void respond('CONFIRMED')}
            loading={busy === 'CONFIRMED'}
            disabled={busy !== null}
            fullWidth
          />
        ) : null}
        {actions.markDone ? (
          <Button
            label="Mark done"
            onPress={() => void respond('DONE')}
            loading={busy === 'DONE'}
            disabled={busy !== null}
            fullWidth
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
  },
  who: {
    flex: 1,
    gap: Spacing.half,
  },
  message: {
    borderRadius: Radii.md,
    padding: Spacing.twoHalf,
  },
  error: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
  actions: {
    gap: Spacing.two,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  action: {
    flexGrow: 1,
    flexBasis: 0,
  },
});
