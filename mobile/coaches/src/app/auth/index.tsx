import { Callout } from '@coachos/theme';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FormError } from '@/components/auth/form-error';
import { SocialSignIn } from '@/components/auth/social-sign-in';
import { LegalLinks } from '@/components/legal-links';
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
  const [error, setError] = useState<string | null>(null);

  const go = (path: '/auth/signin' | '/auth/signup') => {
    clearNotice();
    setError(null);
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
          <FormError message={error} />

          <SocialSignIn emailIs="below" onError={setError} />
          <Button label="Sign up with email" onPress={() => go('/auth/signup')} fullWidth />

          <View style={styles.prompt}>
            <ThemedText type="small" themeColor="textSecondary">
              Already have an account?
            </ThemedText>
            <Pressable accessibilityRole="button" onPress={() => go('/auth/signin')} hitSlop={12}>
              <ThemedText type="linkPrimary">Sign in</ThemedText>
            </Pressable>
          </View>

          <LegalLinks prefix="By continuing, you agree to our" />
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
    gap: Spacing.four,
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
    gap: Spacing.twoHalf,
  },
  prompt: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.one,
  },
});
