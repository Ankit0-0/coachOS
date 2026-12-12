import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useImperativeHandle, useState, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ClientListItem } from '@/components/clients/ClientListItem';
import { SubscriptionPeriodPicker } from '@/components/subscription-period-picker';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card, InsetPanel } from '@/components/ui/card';
import { Chip } from '@/components/ui/pill';
import { Section } from '@/components/ui/section';
import { Radii, Spacing } from '@/constants/theme';
import type { RefreshHandle } from '@/hooks/use-refresh';
import { useDesktopLayout, useTheme } from '@/hooks/use-theme';
import { coachInviteApi, type CoachInvite } from '@/lib/api';
import { attentionCount, sortByAttention } from '@/lib/roster';
import { defaultPeriod, type PeriodDraft, periodError, periodInput } from '@/lib/subscription-period';
import { TextField } from '@coachos/theme';

const PREVIEW_COUNT = 4;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

type ClientsSectionProps = {
  ref?: Ref<RefreshHandle>;
  /** Desktop: shown above the invite form, in the column beside the roster. */
  aside?: ReactNode;
};

/** `ref.reload()` reloads the roster, e.g. on pull-to-refresh or after accepting a request. */
export function ClientsSection({ ref, aside }: ClientsSectionProps) {
  const theme = useTheme();
  const isDesktop = useDesktopLayout();
  const router = useRouter();
  const [clients, setClients] = useState<CoachInvite[]>([]);
  const [pending, setPending] = useState<CoachInvite[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [email, setEmail] = useState('');
  /** The first subscription period; null is open-ended, with no subscription record. */
  const [period, setPeriod] = useState<PeriodDraft>(() => defaultPeriod());
  /** Bumped per sent invite, so the picker starts fresh (and leaves custom dates). */
  const [sentCount, setSentCount] = useState(0);
  const [isSending, setIsSending] = useState(false);
  // Inline rather than Alert, which is a no-op on React Native Web — routed
  // through Alert, none of these messages appeared in a browser at all.
  const [formError, setFormError] = useState<string | null>(null);
  /** The pending invite being withdrawn, so its button can show progress. */
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const loadInvites = useCallback(async () => {
    try {
      const [accepted, pendingInvites] = await Promise.all([
        coachInviteApi.list('ACCEPTED'),
        coachInviteApi.list('PENDING'),
      ]);
      setClients(sortByAttention(accepted));
      setPending(pendingInvites);
    } catch {
      // As before: keep the roster on screen.
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Lets the screen's pull-to-refresh wait for the roster to finish loading.
  useImperativeHandle(ref, () => ({ reload: loadInvites }), [loadInvites]);

  useFocusEffect(
    useCallback(() => {
      void loadInvites();
    }, [loadInvites]),
  );

  const handleInvite = async () => {
    const trimmed = email.trim();
    if (!trimmed) {
      setFormError('Add the email address your client signs in with.');
      return;
    }
    // The picker shows why; don't send what the API would refuse.
    if (periodError(period)) return;

    try {
      setIsSending(true);
      setFormError(null);
      await coachInviteApi.create(trimmed, periodInput(period));
      setEmail('');
      setPeriod(defaultPeriod());
      setSentCount((count) => count + 1);
      void loadInvites();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setIsSending(false);
    }
  };

  const handleCancelInvite = async (invite: CoachInvite) => {
    setCancellingId(invite.id);
    setFormError(null);
    try {
      await coachInviteApi.cancel(invite.id);
      setPending((current) => current.filter((entry) => entry.id !== invite.id));
    } catch (error) {
      setFormError(errorMessage(error));
      // Accepted or declined meanwhile: the reload shows where it stands.
      void loadInvites();
    } finally {
      setCancellingId(null);
    }
  };

  // Clients who need the coach come first, so the preview shows them.
  const preview = clients.slice(0, PREVIEW_COUNT);
  const hasMore = clients.length > PREVIEW_COUNT;
  const needAttention = attentionCount(clients);

  return (
    <View style={[styles.container, isDesktop && styles.columns]}>
      <View style={isDesktop && styles.column}>
        <Section
          title="Roster"
          trailing={
            clients.length > 0 ? (
              <View style={styles.trailing}>
                {needAttention > 0 ? <Chip label={`${needAttention} need attention`} tone="warning" /> : null}
                <Chip label={`${clients.length}`} tone="terracotta" />
              </View>
            ) : undefined
          }
          {...(hasMore ? { actionLabel: 'View all', onActionPress: () => router.push('/clients') } : {})}>
          {isLoading ? (
            <ActivityIndicator color={theme.textSecondary} />
          ) : preview.length === 0 ? (
            <Card style={styles.emptyCard}>
              <ThemedText type="heading">No clients yet</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Invite someone below and they&apos;ll appear here once they accept.
              </ThemedText>
            </Card>
          ) : (
            <Card style={styles.listCard}>
              <InsetPanel>
                {preview.map((invite) => (
                  <ClientListItem
                    key={invite.id}
                    clientId={invite.clientId ?? invite.client?.id ?? ''}
                    name={invite.client?.name ?? invite.clientEmail}
                    email={invite.client?.email ?? invite.clientEmail}
                    avatarUrl={invite.client?.avatarUrl}
                    subscriptionStatus={invite.subscriptionStatus}
                    lastCheckInDate={invite.lastCheckInDate}
                    attention={invite.attention}
                  />
                ))}
              </InsetPanel>
            </Card>
          )}
        </Section>
      </View>

      <View style={[styles.container, isDesktop && styles.column]}>
        {aside}
        <Section title="Invite a client">
          <Card style={styles.inviteCard}>
            <View style={styles.inviteRow}>
              <TextField
                style={styles.emailInput}
                accessibilityLabel="Client email"
                placeholder="client@example.com"
                value={email}
                onChangeText={setEmail}
                editable={!isSending}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Button label="Send" onPress={handleInvite} loading={isSending} />
            </View>

            <SubscriptionPeriodPicker key={sentCount} value={period} onChange={setPeriod} disabled={isSending} />

            {formError ? (
              <View style={[styles.errorBanner, { backgroundColor: theme.dangerSoft }]}>
                <ThemedText type="small" themeColor="danger">
                  {formError}
                </ThemedText>
              </View>
            ) : null}

            {pending.length > 0 ? (
              <View style={[styles.pending, { borderTopColor: theme.border }]}>
                <ThemedText type="meta">Waiting for a reply</ThemedText>
                {pending.map((invite) => (
                  <View key={invite.id} style={styles.pendingRow}>
                    <ThemedText type="small" numberOfLines={1} style={styles.pendingEmail}>
                      {invite.clientEmail}
                    </ThemedText>
                    <Button
                      label="Cancel"
                      variant="ghost"
                      size="sm"
                      accessibilityLabel={`Cancel the invite to ${invite.clientEmail}`}
                      loading={cancellingId === invite.id}
                      disabled={cancellingId !== null}
                      onPress={() => void handleCancelInvite(invite)}
                    />
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
        </Section>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  errorBanner: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
  emptyCard: {
    gap: Spacing.one,
  },
  listCard: {
    padding: Spacing.twoHalf,
  },
  inviteCard: {
    gap: Spacing.twoHalf,
  },
  emailInput: {
    flex: 1,
  },
  container: {
    gap: Spacing.four,
  },
  columns: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  column: {
    flex: 1,
  },
  inviteRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
  },
  pending: {
    borderTopWidth: 1,
    paddingTop: Spacing.twoHalf,
    gap: Spacing.one,
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  pendingEmail: {
    flex: 1,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
});
