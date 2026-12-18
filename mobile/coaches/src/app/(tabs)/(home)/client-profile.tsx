import { useLocalSearchParams } from 'expo-router';

import { RequireApproval } from '@/components/require-approval';
import { ClientProfileScreen } from '@/pages/client-profile';

export default function ClientProfileRoute() {
  const { clientId, name } = useLocalSearchParams<{ clientId: string; name: string }>();
  return (
    <RequireApproval>
      <ClientProfileScreen clientId={clientId} name={name} />
    </RequireApproval>
  );
}
