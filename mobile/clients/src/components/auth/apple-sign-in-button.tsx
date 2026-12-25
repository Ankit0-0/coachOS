import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import type { SocialButtonProps } from '@/components/auth/social-sign-in';
import { Radii } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useAppearance, useTheme } from '@/hooks/use-theme';
import { describeError } from '@/lib/api-errors';
import type { AppleCredential } from '@/lib/apple-web';
import { withPending } from '@/lib/async-task';

/*
  Sign in with Apple on iOS; the web build uses apple-sign-in-button.web.tsx.
  App Store rule 4.8: an app that offers Google
  sign-in must also offer this. Apple's own button is required (its look is
  part of Apple's guidelines), so it is not a themed Button.
*/

const BUTTON_HEIGHT = 48;
const FAILED_MESSAGE = 'Apple sign-in didn’t go through. Please try again.';

/** Raised by the native module, whose own message isn't written for people. */
function isAppleError(error: unknown, code?: string): boolean {
  const actual = error instanceof Error && 'code' in error ? String(error.code) : '';
  return code ? actual === code : actual.startsWith('ERR_');
}

/** What the server needs, or null when Apple returned no token. */
function credentialFrom(credential: AppleAuthentication.AppleAuthenticationCredential): AppleCredential | null {
  if (!credential.identityToken) return null;
  const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ');
  return {
    identityToken: credential.identityToken,
    ...(name ? { name } : {}),
    ...(credential.authorizationCode ? { authorizationCode: credential.authorizationCode } : {}),
  };
}

export function useAppleSignInAvailable(): boolean {
  const [isAvailable, setIsAvailable] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let active = true;
    AppleAuthentication.isAvailableAsync()
      .then((available) => {
        if (active) setIsAvailable(available);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  return isAvailable;
}

export function AppleSignInButton({ onError }: SocialButtonProps) {
  const theme = useTheme();
  const { scheme } = useAppearance();
  const { signInWithApple } = useAuth();
  const [busy, setBusy] = useState(false);

  const handlePress = () => {
    onError(null);
    return withPending(setBusy, async () => {
      try {
        const response = await AppleAuthentication.signInAsync({
          requestedScopes: [
            AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
            AppleAuthentication.AppleAuthenticationScope.EMAIL,
          ],
        });
        const credential = credentialFrom(response);
        if (!credential) {
          onError(FAILED_MESSAGE);
          return;
        }
        await signInWithApple(credential);
      } catch (error) {
        // Closing Apple's sheet is not an error.
        if (isAppleError(error, 'ERR_REQUEST_CANCELED')) return;
        onError(isAppleError(error) ? FAILED_MESSAGE : describeError(error));
      }
    });
  };

  if (busy) {
    return (
      <View style={[styles.busy, { borderColor: theme.border }]}>
        <ActivityIndicator color={theme.textSecondary} size="small" />
      </View>
    );
  }

  return (
    <AppleAuthentication.AppleAuthenticationButton
      buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={
        scheme === 'dark'
          ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
          : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
      }
      cornerRadius={Radii.md}
      style={styles.button}
      onPress={() => void handlePress()}
    />
  );
}

const styles = StyleSheet.create({
  button: {
    width: '100%',
    height: BUTTON_HEIGHT,
  },
  busy: {
    height: BUTTON_HEIGHT,
    borderWidth: 1,
    borderRadius: Radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
