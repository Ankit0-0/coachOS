import { RequireApproval } from '@/components/require-approval';
import { NotificationsScreen } from '@/pages/notifications';

export default function NotificationsRoute() {
  return (
    <RequireApproval>
      <NotificationsScreen />
    </RequireApproval>
  );
}
