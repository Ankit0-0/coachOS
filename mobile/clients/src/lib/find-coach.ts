import type { ClientCallRequest, ClientInvite, CoachRequest } from '@/lib/api';
import { callDayLabel, callStatusLabel, openCallRequests } from '@/lib/call-requests';

export type HomeActivity = {
  key: string;
  text: string;
  action: string;
  /** An app route. */
  route: string;
};

function coachRoute(coachId: string): string {
  return `/coaches/${coachId}`;
}

/** Home's "What's happening" before there's a coach: invites, then requests, then calls. */
export function homeActivity(
  invites: ClientInvite[],
  requests: CoachRequest[],
  calls: ClientCallRequest[],
  today: string,
): HomeActivity[] {
  return [
    ...invites.map((invite) => ({
      key: `invite-${invite.id}`,
      text: `${invite.coach?.name ?? 'A coach'} invited you`,
      action: 'Review',
      route: '/my-coach',
    })),
    ...requests.map((request) => ({
      key: `request-${request.id}`,
      text: `Request sent to ${request.coach?.name ?? 'a coach'}. Waiting for them to accept.`,
      action: 'View',
      route: coachRoute(request.coachId),
    })),
    ...openCallRequests(calls, today).map((call) => ({
      key: `call-${call.id}`,
      text: `Call with ${call.coach.name} · ${callDayLabel(call.date)} · ${callStatusLabel(call.status)}`,
      action: 'View',
      route: coachRoute(call.coachId),
    })),
  ];
}

/** "Welcome, Priya". */
export function welcomeLine(name: string | null | undefined): string {
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Welcome, ${first}` : 'Welcome';
}
