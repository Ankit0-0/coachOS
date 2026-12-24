import { Callout } from '@coachos/theme';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui/button';
import { KeyboardForm } from '@/components/ui/keyboard-form';
import { Chip } from '@/components/ui/pill';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';

export default function AuthScreen() {
  const router = useRouter();
  // Left by the last sign-out, e.g. "only for people 18 and over".
  const { notice, clearNotice } = useAuth();

  const go = (path: '/auth/signin' | '/auth/signup') => {
    clearNotice();
    router.push(path);
  };

  return (
    <ThemedView style={styles.screen}>
      <KeyboardForm contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Chip label="Coach app" tone="green" />
          <ThemedText type="title" style={styles.headline}>
            CoachFolio
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            Your roster, your plans, and how every client is actually doing — in one place.
          </ThemedText>
        </View>

        <View style={styles.actions}>
          {notice ? <Callout>{notice}</Callout> : null}
          <Button label="Sign in" onPress={() => go('/auth/signin')} fullWidth />
          <Button label="Create an account" variant="secondary" onPress={() => go('/auth/signup')} fullWidth />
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
  headline: {
    marginTop: Spacing.one,
  },
  actions: {
    gap: Spacing.two,
  },
});
