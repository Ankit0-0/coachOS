import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { Row } from '@/components/ui/card';
import { Spacing } from '@/constants/theme';
import type { AttentionReason } from '@/lib/api';
import { formatDateKey } from '@/lib/dates';
import { attentionLabels, lastCheckInLabel } from '@/lib/roster';

type ClientListItemProps = {
  clientId: string;
  name: string;
  email: string;
  /** A signed URL for the client's photo; initials show when it's null or missing. */
  avatarUrl?: string | null;
  /**
   * Null for an open-ended relationship, which is not a lapse and shows
   * nothing. A cancelled one earns the red dot.
   */
  subscriptionStatus?: 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | null;
  /** The last day they ticked anything off; null if never. */
  lastCheckInDate?: string | null;
  /** Why they may need the coach; any reason shows a red dot, and the client's page names them. */
  attention?: readonly AttentionReason[];
};

/** One client in the roster: avatar (red dot when they need a look), name and last check-in. */
export function ClientListItem({
  clientId,
  name,
  email,
  avatarUrl = null,
  subscriptionStatus = null,
  lastCheckInDate = null,
  attention = [],
}: ClientListItemProps) {
  const router = useRouter();
  const needsAttention = attentionLabels(attention, subscriptionStatus).length > 0;

  return (
    <Row
      accessibilityLabel={needsAttention ? `Open ${name}, needs attention` : `Open ${name}`}
      onPress={() => router.push({ pathname: '/clients/[id]', params: { id: clientId, name, email } })}>
      <Avatar name={name} size="row" imageUrl={avatarUrl} tone="warm" dot={needsAttention} />
      <View style={styles.copy}>
        <ThemedText type="heading" numberOfLines={1}>
          {name}
        </ThemedText>
        <ThemedText type="meta" numberOfLines={1}>
          {lastCheckInLabel(lastCheckInDate, formatDateKey(new Date()))}
        </ThemedText>
      </View>
    </Row>
  );
}

const styles = StyleSheet.create({
  copy: {
    flex: 1,
    gap: Spacing.half,
  },
});
