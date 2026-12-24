/**
 * Human copy for failed API requests.
 *
 * The backend answers a failure with a bare status code and no body (see
 * backend/AGENTS.md), so the words a person reads have to come from here. The
 * same status means different things on different endpoints — a 401 from the
 * login form is a wrong password, a 401 anywhere else is an expired session —
 * so the copy is chosen by the request as well as by the status.
 *
 * Nothing here ever shows a status code. The status and payload are logged
 * where the request fails (lib/api.ts), which is where debugging should look.
 */

export const CONNECTION_MESSAGE =
  'Unable to reach the server. Check your connection and confirm the backend is running.';

export const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

/** A 403 from an AI feature: the person hasn't allowed AI (Profile, or the consent sheet). */
export const AI_CONSENT_MESSAGE = 'Turn on AI features in Profile to use this.';

/** Which kind of request failed, as far as the copy is concerned. */
export type ApiErrorContext =
  | 'login'
  | 'signup'
  | 'forgotPassword'
  | 'resetPassword'
  | 'googleSignIn'
  | 'appleSignIn'
  | 'createSession'
  /** Editing, ending, or cancelling or moving one occurrence. */
  | 'editSession'
  | 'deleteSession'
  | 'planImport'
  | 'mealEstimate'
  /** A client asking a coach for an intro call. */
  | 'callRequest'
  | 'cancelCallRequest'
  /** A coach confirming, declining or marking a call done. */
  | 'answerCallRequest'
  | 'review'
  /** Any request made while signed in. */
  | 'session';

const CONTEXT_BY_ENDPOINT: Record<string, ApiErrorContext> = {
  'POST /auth/login': 'login',
  'POST /auth/register': 'signup',
  'POST /auth/forgot-password': 'forgotPassword',
  'POST /auth/reset-password': 'resetPassword',
  'POST /auth/google': 'googleSignIn',
  'POST /auth/apple': 'appleSignIn',
  'POST /coach/sessions': 'createSession',
  'POST /coach/plan-imports': 'planImport',
  'POST /client/nutrition/estimate': 'mealEstimate',
  'POST /client/call-requests': 'callRequest',
};

/** Endpoints with an id in the path. */
const CONTEXT_BY_PATTERN: [RegExp, ApiErrorContext][] = [
  [/^PATCH \/coach\/sessions\/[^/]+(\/occurrences\/[^/]+)?$/, 'editSession'],
  [/^POST \/coach\/sessions\/[^/]+\/(end|occurrences\/[^/]+\/cancel)$/, 'editSession'],
  [/^DELETE \/coach\/sessions\/[^/]+$/, 'deleteSession'],
  [/^DELETE \/client\/call-requests\/[^/]+$/, 'cancelCallRequest'],
  [/^PATCH \/coach\/call-requests\/[^/]+$/, 'answerCallRequest'],
  [/^PUT \/client\/coaches\/[^/]+\/review$/, 'review'],
];

export function contextForRequest(method: string, path: string): ApiErrorContext {
  const request = `${method.toUpperCase()} ${path.split('?')[0]}`;
  return (
    CONTEXT_BY_ENDPOINT[request] ?? CONTEXT_BY_PATTERN.find(([pattern]) => pattern.test(request))?.[1] ?? 'session'
  );
}

const SESSION_NOT_APPROVED = 'Your account is still awaiting approval. You can schedule sessions once an admin approves it.';
const SESSION_GONE = 'This session no longer exists. Pull down to refresh your calendar.';
/** The app checks every 409 case first, so one means something changed meanwhile. */
const CALL_REQUEST_CHANGED = 'This call request changed in the meantime. Pull down to refresh.';

/** The copy for one status on one kind of request. Every status gets words; none gets its number. */
export function messageForStatus(status: number, context: ApiErrorContext): string {
  if (status === 0) return CONNECTION_MESSAGE;

  switch (context) {
    case 'login':
      // One message for an unknown email and a wrong password alike. Saying
      // which would let anyone test whether an address has an account — the
      // thing forgot-password is careful never to reveal.
      if (status === 400 || status === 401) return 'Invalid email or password.';
      break;
    case 'signup':
      // Specific on purpose: the person is claiming this address themselves.
      if (status === 409) return 'An account with this email already exists. Try signing in instead.';
      if (status === 400) return 'Check your details: a valid email address and a password of at least 8 characters.';
      break;
    case 'forgotPassword':
      if (status === 400) return 'Enter a valid email address.';
      break;
    case 'resetPassword':
      // The server gives one status for a wrong, expired, or used code.
      if (status === 400 || status === 401) return 'That code is invalid or has expired. Request a new one.';
      break;
    case 'googleSignIn':
      if (status === 401) return 'Google sign-in didn’t go through. Please try again.';
      if (status === 503) return 'Google sign-in isn’t available right now. Use your email and password instead.';
      break;
    case 'appleSignIn':
      if (status === 401) return 'Apple sign-in didn’t go through. Please try again.';
      if (status === 503) return 'Apple sign-in isn’t available right now. Use your email and password instead.';
      break;
    case 'createSession':
    case 'editSession':
      if (status === 400) return 'Check the details: a title, a time that hasn’t passed, and at least one day for a weekly session.';
      if (status === 403) return 'You can only add clients you coach right now.';
      if (status === 404) return SESSION_GONE;
      if (status === 409) return 'That time clashes with another of your sessions. Pick a different slot.';
      if (status === 423) return SESSION_NOT_APPROVED;
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
    case 'deleteSession':
      if (status === 404) return SESSION_GONE;
      if (status === 409) return 'This session has already started, so it can’t be deleted. End the series instead to keep its history.';
      if (status === 423) return SESSION_NOT_APPROVED;
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
    case 'planImport':
      // Every one of these leaves the builder open to fill in by hand.
      if (status === 400) {
        return 'That file couldn’t be read. Use a PDF, a photo, an Excel sheet (.xlsx) or a CSV under 10 MB, or fill the plan in by hand.';
      }
      if (status === 403) return AI_CONSENT_MESSAGE;
      if (status === 404) return 'Your file didn’t finish uploading. Try it again, or fill the plan in by hand.';
      if (status === 422) return 'We couldn’t find a plan in that file. You can fill it in by hand.';
      if (status === 423) return 'Your account is waiting for approval, so you can’t import plans yet.';
      if (status === 503) return 'Reading files isn’t available right now. You can fill the plan in by hand.';
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
    case 'mealEstimate':
      if (status === 403) return AI_CONSENT_MESSAGE;
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
    case 'callRequest':
      if (status === 400) return 'Pick one of the next 5 days, write at least 10 characters, and enter a 10-digit mobile number.';
      if (status === 404) return 'This coach is no longer listed.';
      if (status === 409) return 'This changed since you opened the profile. Pull down to refresh.';
      if (status === 429) return 'You’ve sent a lot of call requests. Try again in an hour.';
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
    case 'cancelCallRequest':
      if (status === 404 || status === 409) return CALL_REQUEST_CHANGED;
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
    case 'answerCallRequest':
      if (status === 404 || status === 409) return CALL_REQUEST_CHANGED;
      if (status === 423) return 'Your account is still awaiting approval. You can answer call requests once an admin approves it.';
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
    case 'review':
      if (status === 400) return 'Pick from 1 to 5 stars, and keep your comment under 500 characters.';
      if (status === 403) return 'You can rate a coach once they’ve coached you for a week.';
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
    case 'session':
      if (status === 401) return 'Your session has expired. Please sign in again.';
      break;
  }

  if (status === 400) return 'Some of those details aren’t valid. Check them and try again.';
  if (status === 403) return 'You don’t have permission to do that.';
  if (status === 429) return 'Too many attempts. Please wait a moment and try again.';
  if (status >= 500) return 'Something went wrong on our end. Please try again.';
  return GENERIC_MESSAGE;
}

/**
 * What to show for anything a screen caught. API failures already carry their
 * copy (lib/api.ts builds it); an error thrown on purpose elsewhere in the app
 * keeps its own message; anything else gets the generic line.
 */
export function describeError(error: unknown): string {
  return error instanceof Error && error.message ? error.message : GENERIC_MESSAGE;
}
