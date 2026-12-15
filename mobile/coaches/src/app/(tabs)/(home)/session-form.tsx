import { useLocalSearchParams } from 'expo-router';

import { RequireApproval } from '@/components/require-approval';
import { SessionFormScreen } from '@/pages/session-form';

/** New session, edit a session, or (with `original`) move one occurrence of a weekly class. */
export default function SessionFormRoute() {
  const { id, on, original } = useLocalSearchParams<{ id?: string; on?: string; original?: string }>();
  return (
    <RequireApproval>
      <SessionFormScreen sessionId={id} on={on} original={original} />
    </RequireApproval>
  );
}
