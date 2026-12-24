import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AgeCheckbox } from '@/components/auth/age-checkbox';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui/button';
import { KeyboardForm } from '@/components/ui/keyboard-form';
import { Radii, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { meApi, type AuthUser } from '@/lib/api';
import { describeError } from '@/lib/api-errors';

const UNDER_18_MESSAGE = 'Sorry, CoachFolio is only for people 18 and over.';

async function confirmAge(): Promise<{ user: AuthUser } | { error: string }> {
  try {
    return { user: await meApi.confirmAge() };
  } catch (caught) {
    return { error: describeError(caught) };
  }
}

/** For accounts made without the sign-up checkbox: Google, Apple, and those from before it. */
export function ConfirmAgeScreen() {
  const theme = useTheme();
  const { setUser, signOut } = useAuth();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleContinue = async () => {
    setBusy(true);
    setError(null);
    const result = await confirmAge();
    if ('user' in result) {
      // The root layout moves them into the app.
      setUser(result.user);
      return;
    }
    setError(result.error);
    setBusy(false);
  };

  return (
    <ThemedView style={styles.screen}>
      <KeyboardForm contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <ThemedText type="display">Confirm your age</ThemedText>
          <ThemedText themeColor="textSecondary">CoachFolio is for adults. Please confirm you’re 18 or older.</ThemedText>
        </View>

        <View style={styles.actions}>
          <AgeCheckbox checked={checked} onChange={setChecked} disabled={busy} />
          {error ? (
            <View style={[styles.errorBanner, { backgroundColor: theme.dangerSoft }]}>
              <ThemedText type="small" themeColor="danger">
                {error}
              </ThemedText>
            </View>
          ) : null}
          <Button label="Continue" onPress={() => void handleContinue()} loading={busy} disabled={!checked} fullWidth />
          <Button
            label="I’m under 18"
            variant="ghost"
            onPress={() => void signOut(UNDER_18_MESSAGE)}
            disabled={busy}
            fullWidth
          />
        </View>
      </KeyboardForm>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'space-between',
    padding: Spacing.four,
    paddingTop: Spacing.six,
    paddingBottom: Spacing.five,
  },
  header: {
    gap: Spacing.three,
    paddingTop: Spacing.five,
  },
  actions: {
    gap: Spacing.three,
  },
  errorBanner: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
});
