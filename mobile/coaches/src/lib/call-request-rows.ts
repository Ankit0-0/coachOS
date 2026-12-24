import type { CallRequestStatus, CoachCallRequest } from '@/lib/api';
import { addDays, shortDateLabel, weekdayLabel } from '@/lib/dates';

/** Clients ask for a call up to this many days ahead, so Home looks this far. */
export const CALL_REQUEST_DAYS_AHEAD = 5;

/** "Tue 30 Dec". */
export function callDayLabel(date: string): string {
  return `${weekdayLabel(date)} ${shortDateLabel(date)}`;
}

const STATUS_LABELS: Record<CallRequestStatus, string> = {
  PENDING: 'Pending',
  CONFIRMED: 'Confirmed',
  DECLINED: 'Declined',
  DONE: 'Done',
  CANCELLED: 'Cancelled',
};

export function callStatusLabel(status: CallRequestStatus): string {
  return STATUS_LABELS[status];
}

/** Home's window: today through the furthest day a client can pick. */
export function homeCallWindow(today: string): { from: string; to: string } {
  return { from: today, to: addDays(today, CALL_REQUEST_DAYS_AHEAD) };
}

function bySoonest(a: CoachCallRequest, b: CoachCallRequest): number {
  return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
}

/** Pending and confirmed calls from today on, soonest first. */
export function upcomingCallRequests(requests: CoachCallRequest[], today: string): CoachCallRequest[] {
  return requests
    .filter((request) => (request.status === 'PENDING' || request.status === 'CONFIRMED') && request.date >= today)
    .sort(bySoonest);
}

/** What a coach can do with a request now: the server allows the same moves. */
export function callActions(request: Pick<CoachCallRequest, 'status' | 'date'>, today: string) {
  return {
    confirm: request.status === 'PENDING',
    decline: request.status === 'PENDING' || request.status === 'CONFIRMED',
    markDone: request.status === 'CONFIRMED' && request.date <= today,
  };
}

/** The calendar shows these; a declined call is gone from the coach's day. */
function onCalendar(request: CoachCallRequest): boolean {
  return request.status === 'PENDING' || request.status === 'CONFIRMED' || request.status === 'DONE';
}

/** Days with a call, for the month grid's second dot. */
export function callDays(requests: CoachCallRequest[]): Set<string> {
  return new Set(requests.filter(onCalendar).map((request) => request.date));
}

/** One day's calls, soonest asked first. */
export function callsOn(requests: CoachCallRequest[], date: string): CoachCallRequest[] {
  return requests.filter((request) => onCalendar(request) && request.date === date).sort(bySoonest);
}

/** Replaces one request with the server's copy. */
export function replaceCallRequest(requests: CoachCallRequest[], updated: CoachCallRequest): CoachCallRequest[] {
  return requests.map((request) => (request.id === updated.id ? updated : request));
}

/** "4.6 from 12 ratings", "4.0 from 1 rating", or "No ratings yet". */
export function ratingRowLabel(average: number | null, count: number): string {
  if (average === null || count === 0) return 'No ratings yet';
  return `${average.toFixed(1)} from ${count} ${count === 1 ? 'rating' : 'ratings'}`;
}
