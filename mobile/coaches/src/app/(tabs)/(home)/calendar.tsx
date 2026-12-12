import { RequireApproval } from '@/components/require-approval';
import { CalendarScreen } from '@/pages/calendar';

export default function CalendarRoute() {
  return (
    <RequireApproval>
      <CalendarScreen />
    </RequireApproval>
  );
}
