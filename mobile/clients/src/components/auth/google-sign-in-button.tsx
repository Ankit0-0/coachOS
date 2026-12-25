import type * as GoogleSignInModule from '@react-native-google-signin/google-signin';
import { useState } from 'react';
import { Platform, TurboModuleRegistry } from 'react-native';

import { GoogleButtonFace } from '@/components/auth/google-button-face';
import type { SocialButtonProps } from '@/components/auth/social-sign-in';
import { useAuth } from '@/contexts/auth';
import { describeError } from '@/lib/api-errors';
import { withPending } from '@/lib/async-task';

/*
  Native Google Sign-In (iOS and Android). The web build uses
  google-sign-in-button.web.tsx instead.

  The id token is minted for the *web* client ID (webClientId), which is what
  the backend verifies against — so EXPO_PUBLIC_GOOGLE_CLIENT_ID is needed on
  every platform. iOS additionally needs its own client ID, whose reversed form
  app.config.ts registers as a URL scheme. Android needs no client ID in the
  app, but Google Cloud must have an Android OAuth client for this package name
  and the signing certificate's SHA-1 (from `eas credentials`), or sign-in
  fails with DEVELOPER_ERROR.
*/

/*
  Loaded only when this build has the native module. Expo Go doesn't, and the
  package looks the module up as soon as it is imported, so a plain import
  crashed the app on start there. Without it the button is hidden.
*/
const google: typeof GoogleSignInModule | null = TurboModuleRegistry.get('RNGoogleSignin')
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('@react-native-google-signin/google-signin') as typeof GoogleSignInModule)
  : null;

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? '';
const IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() ?? '';

function missingSetting(): string | null {
  if (!WEB_CLIENT_ID) return 'EXPO_PUBLIC_GOOGLE_CLIENT_ID';
  if (Platform.OS === 'ios' && !IOS_CLIENT_ID) return 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID';
  return null;
}

const FAILED_MESSAGE = 'Google sign-in didn’t go through. Please try again.';

/** A store build without the setting simply has no Google button; a development build says what to add. */
export const isGoogleSignInAvailable = __DEV__ || (google !== null && missingSetting() === null);

let isConfigured = false;
function configureOnce(GoogleSignin: typeof GoogleSignInModule.GoogleSignin) {
  if (isConfigured) return;
  GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, ...(IOS_CLIENT_ID ? { iosClientId: IOS_CLIENT_ID } : {}) });
  isConfigured = true;
}

/** Forgets the Google account on this device, so the next sign-in offers the account picker again. */
export async function signOutOfGoogle(): Promise<void> {
  if (!isConfigured || !google) return;
  try {
    await google.GoogleSignin.signOut();
  } catch {
    // Not signed in with Google on this device: nothing to forget.
  }
}

export function GoogleSignInButton({ onError }: SocialButtonProps) {
  const { signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  const missing = missingSetting();

  if (!google) {
    return (
      <GoogleButtonFace
        onPress={() => onError('Expo Go doesn’t include Google sign-in. Try it in a build from EAS.')}
      />
    );
  }

  if (missing) {
    return (
      <GoogleButtonFace onPress={() => onError(`Google sign-in isn’t set up. Add ${missing} to this app’s .env.`)} />
    );
  }

  const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } = google;

  const handlePress = () => {
    onError(null);
    configureOnce(GoogleSignin);
    return withPending(setBusy, async () => {
      try {
        if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        const response = await GoogleSignin.signIn();
        if (!isSuccessResponse(response)) return; // They closed the account picker.
        const idToken = response.data.idToken;
        if (!idToken) {
          onError(FAILED_MESSAGE);
          return;
        }
        await signInWithGoogle(idToken);
      } catch (error) {
        if (isErrorWithCode(error)) {
          if (error.code === statusCodes.SIGN_IN_CANCELLED || error.code === statusCodes.IN_PROGRESS) return;
          if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
            onError('Google Play services is missing or out of date on this device.');
            return;
          }
          // Google's own message (DEVELOPER_ERROR and the like) isn't written for people.
          onError(FAILED_MESSAGE);
          return;
        }
        onError(describeError(error));
      }
    });
  };

  return <GoogleButtonFace busy={busy} onPress={() => void handlePress()} />;
}
