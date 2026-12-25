import { useEffect, useState } from 'react';

import { AppleButtonFace } from '@/components/auth/apple-button-face';
import type { SocialButtonProps } from '@/components/auth/social-sign-in';
import { useAuth } from '@/contexts/auth';
import { describeError } from '@/lib/api-errors';
import { appleCredentialFrom, appleWebErrorMessage, type AppleWebResponse } from '@/lib/apple-web';
import { withPending } from '@/lib/async-task';

/*
  Web build only: Apple's own script opens a popup and hands back the token.
  It needs a Services ID in EXPO_PUBLIC_APPLE_SERVICE_ID, which the backend must
  also list in APPLE_BUNDLE_IDS, and Apple must know this site's domain and the
  return URL below (docs/web-apps-deploy.md). Apple accepts https sites only, so
  it can't be tried on localhost. iOS uses apple-sign-in-button.tsx.
*/

const SERVICE_ID = process.env.EXPO_PUBLIC_APPLE_SERVICE_ID?.trim() ?? '';
const SCRIPT_URL = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';
/** Registered with Apple as a return URL. The popup only uses its origin; the path is never opened. */
const RETURN_PATH = '/auth';

interface AppleAuth {
  init(options: { clientId: string; scope: string; redirectURI: string; state: string; usePopup: true }): void;
  signIn(): Promise<AppleWebResponse>;
}

let script: Promise<AppleAuth | null> | null = null;

/** Apple's script, loaded once. Null when it can't be reached, and the next call tries again. */
function loadAppleScript(): Promise<AppleAuth | null> {
  script ??= new Promise<AppleAuth | null>((resolve) => {
    const element = document.createElement('script');
    element.src = SCRIPT_URL;
    element.async = true;
    element.onload = () => resolve((window as { AppleID?: { auth: AppleAuth } }).AppleID?.auth ?? null);
    element.onerror = () => {
      element.remove();
      script = null;
      resolve(null);
    };
    document.head.appendChild(element);
  });
  return script;
}

/** Opens Apple's popup. Rejects with Apple's `{ error }` when it is closed or blocked. */
async function askApple(apple: AppleAuth) {
  const redirectUri = `${window.location.origin}${RETURN_PATH}`;
  const state = crypto.randomUUID();
  apple.init({ clientId: SERVICE_ID, scope: 'name email', redirectURI: redirectUri, state, usePopup: true });
  return appleCredentialFrom(await apple.signIn(), { state, redirectUri });
}

export function useAppleSignInAvailable(): boolean {
  return Boolean(SERVICE_ID) || __DEV__;
}

export function AppleSignInButton({ onError }: SocialButtonProps) {
  const { signInWithApple } = useAuth();
  const [busy, setBusy] = useState(false);

  // Ready before the press: a popup opened too long after a click is blocked.
  useEffect(() => {
    if (SERVICE_ID) void loadAppleScript();
  }, []);

  const handlePress = () => {
    onError(null);
    if (!SERVICE_ID) {
      onError('Apple sign-in isn’t set up. Add EXPO_PUBLIC_APPLE_SERVICE_ID to this app’s .env.');
      return;
    }
    void withPending(setBusy, async () => {
      const apple = await loadAppleScript();
      if (!apple) {
        onError('Couldn’t reach Apple. Check your connection and try again.');
        return;
      }
      let credential: Awaited<ReturnType<typeof askApple>>;
      try {
        credential = await askApple(apple);
      } catch (error) {
        onError(appleWebErrorMessage(error));
        return;
      }
      if (!credential) {
        onError(appleWebErrorMessage(null));
        return;
      }
      try {
        await signInWithApple(credential);
      } catch (error) {
        onError(describeError(error));
      }
    });
  };

  return <AppleButtonFace busy={busy} onPress={handlePress} />;
}
