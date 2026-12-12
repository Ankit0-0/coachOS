import type { AttentionReason, CoachInvite } from '@/lib/api';
import { daysBetween } from '@/lib/dates';

/** How the client's page names each reason behind the roster's red dot. */
const ATTENTION_LABELS: Record<AttentionReason, string> = {
  PAYMENT_TO_CONFIRM: 'Confirm payment',
  EXPIRED: 'Subscription expired',
  PAYMENT_OVERDUE: 'Payment overdue',
  QUIET: 'Gone quiet',
  NO_PLAN: 'No plan',
  RENEWAL_DUE: 'Renewal due',
};

/**
 * Why a client gets the red dot, most pressing first (the API's order);
 * empty when all is well. A cancelled subscription isn't an API reason, but
 * still worth a look.
 */
export function attentionLabels(
  reasons: readonly AttentionReason[],
  subscriptionStatus: CoachInvite['subscriptionStatus'] = null,
): string[] {
  const labels = reasons.map((reason) => ATTENTION_LABELS[reason]);
  if (subscriptionStatus === 'CANCELLED') labels.push('Subscription cancelled');
  return labels;
}

/** "Checked in today", "… yesterday", "… 4 days ago", or "No check-ins yet". */
export function lastCheckInLabel(lastCheckInDate: string | null, today: string): string {
  if (!lastCheckInDate) return 'No check-ins yet';
  const days = daysBetween(lastCheckInDate, today);
  if (days <= 0) return 'Checked in today';
  if (days === 1) return 'Checked in yesterday';
  return `Checked in ${days} days ago`;
}

/** Clients who need the coach first, everyone else after; otherwise the order the API gave. */
export function sortByAttention(clients: readonly CoachInvite[]): CoachInvite[] {
  return clients
    .map((client, index) => ({ client, index }))
    .sort((a, b) => Number(b.client.attention.length > 0) - Number(a.client.attention.length > 0) || a.index - b.index)
    .map(({ client }) => client);
}

/** How many clients have at least one reason. */
export function attentionCount(clients: readonly CoachInvite[]): number {
  return clients.filter((client) => client.attention.length > 0).length;
}
