import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';

import { DetailHeader } from '@/components/detail-header';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { FieldRow } from '@/components/ui/field-row';
import { Spacing } from '@/constants/theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useTheme } from '@/hooks/use-theme';
import { coachClientApi, type ClientProfile } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { shortDateLabel } from '@/lib/dates';
import { formatPhone } from '@/lib/phone';

const DIET_LABELS = { VEGETARIAN: 'Vegetarian', NON_VEGETARIAN: 'Non-vegetarian' } as const;

/** What the client told you about themselves, and where their weight stands. */
export function ClientProfileScreen({ clientId, name }: { clientId: string; name: string }) {
  const theme = useTheme();
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setProfile(await coachClientApi.getProfile(clientId));
      setError(null);
    } catch (caught) {
      setError(describeError(caught));
    }
  }, [clientId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const { isRefreshing, refresh } = useRefresh(load);

  const summary = profile?.weightSummary ?? null;

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
      <DetailHeader title="Profile and goals" subtitle={name} />

      {profile ? (
        <Card padded={false} style={styles.fieldCard}>
          <FieldRow label="Phone" value={formatPhone(profile.phone)} />
          <FieldRow label="Height" value={profile.heightCm != null ? `${profile.heightCm} cm` : null} />
          <FieldRow label="Diet" value={profile.dietPreference ? DIET_LABELS[profile.dietPreference] : null} />
          <FieldRow
            label="Latest weight"
            value={summary ? `${summary.latest.weightKg} kg (${shortDateLabel(summary.latest.date)})` : null}
          />
          <FieldRow label="7-day average" value={summary ? `${summary.sevenDayAverageKg} kg` : null} />
          <FieldRow label="Starting weight" value={profile.weightKg != null ? `${profile.weightKg} kg` : null} />
          <FieldRow label="Goals" value={profile.goals} stacked divider={false} />
        </Card>
      ) : error ? (
        <ThemedText type="small" themeColor="danger">
          {error}
        </ThemedText>
      ) : (
        <ActivityIndicator color={theme.textSecondary} />
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  fieldCard: {
    paddingHorizontal: Spacing.three,
  },
});
