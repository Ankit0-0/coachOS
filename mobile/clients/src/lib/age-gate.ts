/** Where a session belongs: signed out, waiting on the 18+ confirmation, or in the app. */
export type Gate = 'auth' | 'confirm-age' | 'app';

export const CONFIRM_AGE_PATH = '/confirm-age';

export function gateFor(user: { ageConfirmed?: boolean } | null): Gate {
  if (!user) return 'auth';
  // Only an explicit false: a server from before the age check sends nothing.
  return user.ageConfirmed === false ? 'confirm-age' : 'app';
}

function isAuthPath(pathname: string): boolean {
  return pathname === '/auth' || pathname.startsWith('/auth/');
}

/** Where to send someone on `pathname`, or null when they are already in the right place. */
export function redirectFor(gate: Gate, pathname: string): '/auth' | '/confirm-age' | '/' | null {
  const onConfirm = pathname === CONFIRM_AGE_PATH;
  if (gate === 'auth') return isAuthPath(pathname) ? null : '/auth';
  if (gate === 'confirm-age') return onConfirm ? null : CONFIRM_AGE_PATH;
  return isAuthPath(pathname) || onConfirm ? '/' : null;
}
