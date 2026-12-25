import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type TextInput } from 'react-native';

import { FormError } from '@/components/auth/form-error';
import { SocialSignIn } from '@/components/auth/social-sign-in';
import { LegalLinks } from '@/components/legal-links';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Chip } from '@/components/ui/pill';
import { Button } from '@/components/ui/button';
import { KeyboardForm } from '@/components/ui/keyboard-form';
import { PasswordInput } from '@/components/ui/password-input';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { describeError } from '@/lib/api-errors';
import { TextField } from '@coachos/theme';

export default function SignInScreen() {
  const router = useRouter();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const passwordRef = useRef<TextInput>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSignIn = async () => {
    if (!email || !password) {
      setFormError('Enter your email and password to sign in.');
      return;
    }

    try {
      setIsLoading(true);
      setFormError(null);
      await signIn(email.trim().toLowerCase(), password);
      // The root layout watches isSignedIn and redirects to the app tabs.
    } catch (error) {
      setFormError(describeError(error));
    }
    setIsLoading(false);
  };

  return (
    <ThemedView style={styles.screen}>
      <KeyboardForm contentContainerStyle={styles.container}>
        <View style={styles.top}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12} style={styles.back}>
            <ThemedText type="linkPrimary">Back</ThemedText>
          </Pressable>

          <View style={styles.header}>
            <Chip label="Client app" tone="terracotta" />
            <ThemedText type="display">Sign in</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Welcome back.
            </ThemedText>
          </View>

          <View style={styles.form}>
            <View style={styles.field}>
              <ThemedText type="label" themeColor="textSecondary">
                Email
              </ThemedText>
              <TextField
                placeholder="you@example.com"
                value={email}
                onChangeText={setEmail}
                editable={!isLoading}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
            </View>

            <View style={styles.field}>
              <ThemedText type="label" themeColor="textSecondary">
                Password
              </ThemedText>
              <PasswordInput
                ref={passwordRef}
                placeholder="Your password"
                value={password}
                onChangeText={setPassword}
                editable={!isLoading}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={() => void handleSignIn()}
              />
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/auth/forgot-password')}
              hitSlop={12}
              style={styles.forgot}>
              <ThemedText type="linkPrimary">Forgot password?</ThemedText>
            </Pressable>
          </View>
        </View>

        <View style={styles.actions}>
          <FormError message={formError} />

          <Button label="Sign in" onPress={handleSignIn} loading={isLoading} fullWidth />

          <SocialSignIn emailIs="above" onError={setFormError} />

          <LegalLinks prefix="By continuing, you agree to our" />

          <View style={styles.prompt}>
            <ThemedText type="small" themeColor="textSecondary">
              Don&apos;t have an account?
            </ThemedText>
            <Pressable accessibilityRole="button" onPress={() => router.push('/auth/signup')} hitSlop={12}>
              <ThemedText type="linkPrimary">Create one</ThemedText>
            </Pressable>
          </View>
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
    justifyContent: 'space-between',
    gap: Spacing.four,
    padding: Spacing.four,
    paddingTop: Spacing.five,
    paddingBottom: Spacing.five,
  },
  top: {
    gap: Spacing.four,
  },
  back: {
    alignSelf: 'flex-start',
  },
  header: {
    gap: Spacing.one,
  },
  form: {
    gap: Spacing.three,
  },
  field: {
    gap: Spacing.one,
  },
  forgot: {
    alignSelf: 'flex-end',
  },
  actions: {
    gap: Spacing.three,
  },
  prompt: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
