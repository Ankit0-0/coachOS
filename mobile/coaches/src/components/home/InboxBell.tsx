import { useRouter } from 'expo-router';

import { IconButton } from '@/components/ui/icon-button';
import { useInbox } from '@/lib/inbox';
import { bellLabel } from '@/lib/inbox-list';

const BELL_ICON = { ios: 'bell', android: 'notifications', web: 'notifications' } as const;

/** Home's bell: opens the inbox, with the unread count on it. */
export function InboxBell() {
  const router = useRouter();
  const { unreadCount } = useInbox();
  return (
    <IconButton icon={BELL_ICON} label={bellLabel(unreadCount)} badge={unreadCount} onPress={() => router.push('/notifications')} />
  );
}
