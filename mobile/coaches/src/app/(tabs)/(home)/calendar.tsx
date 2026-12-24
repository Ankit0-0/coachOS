import { useLocalSearchParams } from 'expo-router';

import { RequireApproval } from '@/components/require-approval';
import { CalendarScreen } from '@/pages/calendar';

export default function CalendarRoute() {
  // `?date=YYYY-MM-DD` from a call request push: open on that day. Keyed, so a second push remounts.
  const { date } = useLocalSearchParams<{ date?: string }>();
  return (
    <RequireApproval>
      <CalendarScreen key={date ?? 'today'} initialDate={date} />
    </RequireApproval>
  );
}
