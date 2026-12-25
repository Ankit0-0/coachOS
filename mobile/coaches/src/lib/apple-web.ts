/**
 * What Sign in with Apple JS hands back in the browser, read into words and
 * values the app can use. The button itself is
 * components/auth/apple-sign-in-button.web.tsx.
 */

/** The part of Apple's response the app reads. */
export interface AppleWebResponse {
  authorization?: { code?: string; id_token?: string; state?: string };
  /** Sent on the person's first sign-in only. */
  user?: { name?: { firstName?: string; lastName?: string } };
}

export interface AppleCredential {
  identityToken: string;
  /** Apple's one-time gift on the first sign-in; the token never carries it. */
  name?: string;
  /** Lets the server revoke Apple access when the account is deleted. */
  authorizationCode?: string;
  /** Web only: Apple won't exchange a web code without the URI it was issued for. */
  redirectUri?: string;
}

/** Null when the response isn't an answer to this request, or carries no token. */
export function appleCredentialFrom(
  response: AppleWebResponse,
  request: { state: string; redirectUri: string },
): AppleCredential | null {
  const { id_token: identityToken, code, state } = response.authorization ?? {};
  if (!identityToken || state !== request.state) return null;
  const name = [response.user?.name?.firstName, response.user?.name?.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return {
    identityToken,
    ...(name ? { name } : {}),
    ...(code ? { authorizationCode: code, redirectUri: request.redirectUri } : {}),
  };
}

/** Closing Apple's window, or going back to the app from it, is not an error. */
const CANCELLED = ['popup_closed_by_user', 'user_cancelled_authorize', 'user_trigger_new_signin_flow'];

/** Copy for a failed Apple popup; null when the person simply closed it. Apple rejects with `{ error }`. */
export function appleWebErrorMessage(error: unknown): string | null {
  const code = typeof error === 'object' && error !== null && 'error' in error ? String(error.error) : '';
  if (CANCELLED.includes(code)) return null;
  if (code === 'popup_blocked_by_browser') {
    return 'Your browser blocked the Apple window. Allow pop-ups for this site and try again.';
  }
  return 'Apple sign-in didn’t go through. Please try again.';
}
