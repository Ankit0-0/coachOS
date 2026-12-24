import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { signOutOfGoogle } from '@/components/auth/google-sign-in-button';
import { accountApi, ApiError, authApi, fetchCurrentUser, type AuthPayload, type AuthUser } from '@/lib/api';
import { withPending } from '@/lib/async-task';
import { unregisterPushNotifications } from '@/lib/push-notifications';
import { cancelAllReminders } from '@/lib/reminders';
import { clearAccessToken, loadAccessToken, saveAccessToken } from '@/lib/token-storage';

export interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  isSignedIn: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signInWithGoogle: (idToken: string) => Promise<void>;
  signInWithApple: (identityToken: string, name?: string, authorizationCode?: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Deletes the account and all of its data on the server, then signs out. */
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** This app only serves coaches — a client's token is valid but 403s on every screen here. */
const APP_ROLE = 'COACH';
const WRONG_ROLE_MESSAGE = 'That’s a client account. Sign in with a coach account, or use the CoachFolio Client app.';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore the session on app start: read the stored token and validate it
  // against the backend so a stale/expired token never leaves a "ghost" session.
  useEffect(() => {
    let active = true;

    void withPending(
      // Starts true already; only a still-mounted provider clears it.
      (pending) => {
        if (active) setIsLoading(pending);
      },
      async () => {
        try {
          const token = await loadAccessToken();
          if (!token) {
            setUser(null);
            return;
          }
          const currentUser = await fetchCurrentUser();
          if (currentUser.role !== APP_ROLE) {
            // Valid token, wrong app. Drop it rather than restoring a session
            // that would 403 on every screen.
            await clearAccessToken();
            if (active) setUser(null);
            return;
          }
          if (active) setUser(currentUser);
        } catch (error) {
          // Token missing, expired or backend unreachable → clear local session.
          if (error instanceof ApiError && error.status === 0) {
            // Backend is down. Keep the token so the user isn't logged out on a
            // transient network failure, but there is no user to render yet.
            if (active) setUser(null);
          } else {
            await clearAccessToken();
            if (active) setUser(null);
          }
        }
      },
    );

    return () => {
      active = false;
    };
  }, []);

  /** Only keep a session that belongs to this app's role. */
  const acceptSession = useCallback(async (payload: AuthPayload) => {
    if (payload.user.role !== APP_ROLE) {
      await clearAccessToken();
      throw new Error(WRONG_ROLE_MESSAGE);
    }
    await saveAccessToken(payload.accessToken);
    setUser(payload.user);
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      await acceptSession(await authApi.signIn({ email, password }));
    },
    [acceptSession],
  );

  const signUp = useCallback(
    async (email: string, password: string, name: string) => {
      await acceptSession(await authApi.signUp({ name, email, password }));
    },
    [acceptSession],
  );

  const signInWithGoogle = useCallback(
    async (idToken: string) => {
      await acceptSession(await authApi.signInWithGoogle(idToken));
    },
    [acceptSession],
  );

  const signInWithApple = useCallback(
    async (identityToken: string, name?: string, authorizationCode?: string) => {
      await acceptSession(await authApi.signInWithApple(identityToken, name, authorizationCode));
    },
    [acceptSession],
  );

  /** Everything this device holds for the session: pushes, reminders, the Google account, the token. */
  const endSession = useCallback(async () => {
    setUser(null);
    await cancelAllReminders().catch(() => undefined);
    await signOutOfGoogle();
    await clearAccessToken();
  }, []);

  const signOut = useCallback(async () => {
    // First, while the token still works: the backend has to hear which device left.
    await unregisterPushNotifications();
    await endSession();
  }, [endSession]);

  const deleteAccount = useCallback(async () => {
    // Throws on failure, leaving the session as it was so the person can retry.
    await accountApi.delete();
    // The server has already dropped this device's push token with the account.
    await endSession();
  }, [endSession]);

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      isLoading,
      isSignedIn: user !== null,
      signIn,
      signUp,
      signInWithGoogle,
      signInWithApple,
      signOut,
      deleteAccount,
    }),
    [user, isLoading, signIn, signUp, signInWithGoogle, signInWithApple, signOut, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
