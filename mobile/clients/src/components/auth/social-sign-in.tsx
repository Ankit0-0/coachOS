import { Platform, StyleSheet, View } from 'react-native';

import { AppleSignInButton, useAppleSignInAvailable } from '@/components/auth/apple-sign-in-button';
import { GoogleSignInButton, isGoogleSignInAvailable } from '@/components/auth/google-sign-in-button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type SocialButtonProps = {
  /** What to show the person when a sign-in fails; null clears it. */
  onError: (message: string | null) => void;
};

/**
 * Google and Apple, each signing in or creating the account in one step, with
 * an "or" towards the email form on the side it sits. Renders nothing when
 * neither is set up in this build. Apple is offered on iOS and the web, not in
 * the Android app: its native module is iOS only.
 */
export function SocialSignIn({ emailIs, onError }: SocialButtonProps & { emailIs: 'above' | 'below' }) {
  const appleAvailable = useAppleSignInAvailable();
  if (!appleAvailable && !isGoogleSignInAvailable) return null;

  const apple = appleAvailable ? <AppleSignInButton onError={onError} /> : null;
  const google = isGoogleSignInAvailable ? <GoogleSignInButton onError={onError} /> : null;
  // Each platform's own account first.
  const appleFirst = Platform.OS === 'ios';

  return (
    <View style={styles.group}>
      {emailIs === 'above' ? <OrDivider /> : null}
      {appleFirst ? apple : google}
      {appleFirst ? google : apple}
      {emailIs === 'below' ? <OrDivider /> : null}
    </View>
  );
}

function OrDivider() {
  const theme = useTheme();
  return (
    <View style={styles.dividerRow}>
      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <ThemedText type="meta">or</ThemedText>
      <View style={[styles.divider, { backgroundColor: theme.border }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: Spacing.twoHalf,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  divider: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
});
