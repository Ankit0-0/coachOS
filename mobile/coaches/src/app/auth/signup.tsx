import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type TextInput } from 'react-native';

import { AgeCheckbox } from '@/components/auth/age-checkbox';
import { FormError } from '@/components/auth/form-error';
import { SocialSignIn } from '@/components/auth/social-sign-in';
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

export default function SignUpScreen() {
  const router = useRouter();
  const { signUp } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSignUp = async () => {
    if (!name || !email || !password || !confirmPassword) {
      setFormError('Fill in every field to create your account.');
      return;
    }

    if (password.length < 8) {
      setFormError('Use at least 8 characters for your password.');
      return;
    }

    if (password !== confirmPassword) {
      setFormError('Those passwords do not match.');
      return;
    }

    // The button is off until it is ticked; the keyboard's Go key isn't.
    if (!ageConfirmed) {
      setFormError('Tick the box to confirm you’re 18 or older.');
      return;
    }

    try {
      setIsLoading(true);
      setFormError(null);
      await signUp(email.trim().toLowerCase(), password, name.trim(), true);
      // The root layout watches isSignedIn and redirects to the app tabs.
    } catch (error) {
      setFormError(describeError(error));
    }
    setIsLoading(false);
  };

  return (
    <ThemedView style={styles.container}>
      <KeyboardForm contentContainerStyle={styles.content}>
        {/* One row for Back and the app chip: the form has to fit a 375×667 screen. */}
        <View style={styles.topRow}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
            <ThemedText type="linkPrimary">Back</ThemedText>
          </Pressable>
          <Chip label="Coach app" tone="green" />
        </View>

        <View style={styles.header}>
          <ThemedText type="display">Create account</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Set up your coach profile — you can invite clients right after.
          </ThemedText>
        </View>

        <View style={styles.form}>
          <View style={styles.field}>
            <ThemedText type="label" themeColor="textSecondary">
              Full name
            </ThemedText>
            <TextField
              placeholder="How clients will see you"
              value={name}
              onChangeText={setName}
              editable={!isLoading}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => emailRef.current?.focus()}
            />
          </View>

          <View style={styles.field}>
            <ThemedText type="label" themeColor="textSecondary">
              Email
            </ThemedText>
            <TextField
              ref={emailRef}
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
              placeholder="At least 8 characters"
              value={password}
              onChangeText={setPassword}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => confirmRef.current?.focus()}
              editable={!isLoading}
              autoComplete="new-password"
              textContentType="newPassword"
            />
          </View>

          <View style={styles.field}>
            <ThemedText type="label" themeColor="textSecondary">
              Confirm password
            </ThemedText>
            <PasswordInput
              ref={confirmRef}
              placeholder="Repeat your password"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              returnKeyType="go"
              onSubmitEditing={() => void handleSignUp()}
              editable={!isLoading}
              autoComplete="new-password"
              textContentType="newPassword"
            />
          </View>
        </View>

        <View style={styles.actions}>
          <FormError message={formError} />

          <AgeCheckbox checked={ageConfirmed} onChange={setAgeConfirmed} disabled={isLoading} />

          <Button label="Create account" onPress={handleSignUp} loading={isLoading} disabled={!ageConfirmed} fullWidth />

          <SocialSignIn emailIs="above" onError={setFormError} />

          <View style={styles.prompt}>
            <ThemedText type="small" themeColor="textSecondary">
              Already have an account?
            </ThemedText>
            <Pressable accessibilityRole="button" onPress={() => router.push('/auth/signin')} hitSlop={12}>
              <ThemedText type="linkPrimary">Sign in</ThemedText>
            </Pressable>
          </View>
        </View>
      </KeyboardForm>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  // Tight on purpose so the submit button clears a 3-button navigation bar on
  // a 375×667 screen; KeyboardForm adds the safe-area insets on top.
  content: {
    flexGrow: 1,
    padding: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.threeHalf,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  header: {
    gap: Spacing.one,
  },
  form: {
    gap: Spacing.twoHalf,
  },
  field: {
    gap: Spacing.one,
  },
  actions: {
    gap: Spacing.twoHalf,
    marginTop: 'auto',
  },
  prompt: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
