import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/contexts/auth';
import { inboxApi } from '@/lib/api';

type InboxContextValue = {
  /** Unread notifications, for the bell. */
  unreadCount: number;
  /** Asks the server again; never rejects. */
  refresh: () => Promise<void>;
  /** After the inbox screen marks items read, from the server's answer. */
  setUnreadCount: (count: number) => void;
};

const InboxContext = createContext<InboxContextValue>({
  unreadCount: 0,
  refresh: async () => {},
  setUnreadCount: () => {},
});

async function fetchUnreadCount(): Promise<number | null> {
  try {
    return await inboxApi.unreadCount();
  } catch {
    // The badge is secondary: keep the last count.
    return null;
  }
}

/** A count belongs to the account it was fetched for, so a new sign-in never shows the last one's. */
type OwnedCount = { userId: string; count: number };

/**
 * The unread count for the bell. Refreshed on sign-in, whenever the app comes
 * back to the foreground, and by whoever knows something new arrived (Home on
 * focus, the push bridge when a notification lands while the app is open).
 */
export function InboxProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [owned, setOwned] = useState<OwnedCount | null>(null);

  const setUnreadCount = useCallback(
    (count: number) => {
      if (userId) setOwned({ userId, count });
    },
    [userId],
  );

  const refresh = useCallback(async () => {
    if (!userId) return;
    const count = await fetchUnreadCount();
    if (count !== null) setOwned({ userId, count });
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const update = () => {
      void fetchUnreadCount().then((count) => {
        if (active && count !== null) setOwned({ userId, count });
      });
    };
    update();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [userId]);

  const unreadCount = owned && owned.userId === userId ? owned.count : 0;
  return createElement(InboxContext.Provider, { value: { unreadCount, refresh, setUnreadCount } }, children);
}

export function useInbox(): InboxContextValue {
  return useContext(InboxContext);
}
