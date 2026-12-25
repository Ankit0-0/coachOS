import type { AuthSessionResult } from 'expo-auth-session';
import { useIdTokenAuthRequest } from 'expo-auth-session/providers/google';
import { useState } from 'react';

import { GoogleButtonFace } from '@/components/auth/google-button-face';
import type { SocialButtonProps } from '@/components/auth/social-sign-in';
import { useAuth } from '@/contexts/auth';
import { describeError } from '@/lib/api-errors';
import { withPending } from '@/lib/async-task';

/*
  Web build only: Google's OAuth popup through expo-auth-session. iOS and
  Android use native Google Sign-In (google-sign-in-button.tsx). The popup
  hands its result back from the root layout (maybeCompleteAuthSession).
  Google must list this site's origin as an authorised redirect URI, or the
  popup shows redirect_uri_mismatch (docs/web-apps-deploy.md).
*/

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? '';

const FAILED_MESSAGE = 'Google sign-in didn’t go through. Please try again.';
const BLOCKED_MESSAGE = 'Your browser blocked the Google window. Allow pop-ups for this site and try again.';

/** A store or live build without the setting has no Google button; a development build says what to add. */
export const isGoogleSignInAvailable = Boolean(WEB_CLIENT_ID) || __DEV__;

/** Nothing to forget on web: the session lives in the browser's Google cookie. */
export async function signOutOfGoogle(): Promise<void> {}

/** The token, or what to say. Closing the popup, or refusing on Google's page, needs no words. */
function readResult(result: AuthSessionResult): { idToken: string } | { message: string | null } {
  if (result.type === 'success') {
    const idToken = result.params.id_token;
    return idToken ? { idToken } : { message: FAILED_MESSAGE };
  }
  if (result.type === 'error') return { message: result.params.error === 'access_denied' ? null : FAILED_MESSAGE };
  return { message: null };
}

export function GoogleSignInButton({ onError }: SocialButtonProps) {
  if (!WEB_CLIENT_ID) {
    return (
      <GoogleButtonFace
        onPress={() => onError('Google sign-in isn’t set up. Add EXPO_PUBLIC_GOOGLE_CLIENT_ID to this app’s .env.')}
      />
    );
  }
  return <GoogleWebButton onError={onError} />;
}

function GoogleWebButton({ onError }: SocialButtonProps) {
  const { signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  // useAuthRequest would ask for response_type=token, which carries no id_token.
  const [request, , promptAsync] = useIdTokenAuthRequest({ webClientId: WEB_CLIENT_ID, selectAccount: true });

  const handlePress = () => {
    onError(null);
    void withPending(setBusy, async () => {
      let result: AuthSessionResult;
      try {
        result = await promptAsync();
      } catch {
        // Thrown only when the window couldn't open.
        onError(BLOCKED_MESSAGE);
        return;
      }
      const outcome = readResult(result);
      if (!('idToken' in outcome)) {
        onError(outcome.message);
        return;
      }
      try {
        await signInWithGoogle(outcome.idToken);
      } catch (error) {
        onError(describeError(error));
      }
    });
  };

  return <GoogleButtonFace busy={busy} disabled={!request} onPress={handlePress} />;
}
