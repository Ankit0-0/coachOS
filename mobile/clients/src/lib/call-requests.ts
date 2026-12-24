import type { CallRequestStatus, ClientCallRequest, OpenCallRequest } from '@/lib/api';
import { addDays, parseDateKey, shortDateLabel, weekdayLabel } from '@/lib/dates';
import { formatPhone, parsePhone } from '@/lib/phone';

/** A call can be asked for tomorrow through this many days ahead (the server's rule too). */
export const CALL_DAYS_AHEAD = 5;
export const CALL_MESSAGE_MIN = 10;
export const CALL_MESSAGE_MAX = 500;
/** Open requests a client may have at once, across coaches. */
export const MAX_OPEN_CALL_REQUESTS = 3;

/** Quick chips that add their words to the message. */
export const CALL_TOPICS = ['Lose weight', 'Build muscle', 'Diet plan', 'Get fitter', 'Something else'] as const;

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export type CallDayOption = { key: string; weekday: string; day: string };

/** Tomorrow through five days ahead: "Tue" over "30 Dec". */
export function callDayOptions(today: string): CallDayOption[] {
  return Array.from({ length: CALL_DAYS_AHEAD }, (_, index) => {
    const key = addDays(today, index + 1);
    return { key, weekday: weekdayLabel(key), day: shortDateLabel(key) };
  });
}

/** "Tue 30 Dec". */
export function callDayLabel(key: string): string {
  return Number.isNaN(parseDateKey(key).getTime()) ? key : `${weekdayLabel(key)} ${shortDateLabel(key)}`;
}

/** Adds a topic's words to the message, once. */
export function addTopic(message: string, topic: string): string {
  const trimmed = message.trimEnd();
  if (trimmed === '') return topic;
  if (trimmed.toLowerCase().includes(topic.toLowerCase())) return message;
  return /[.!?,]$/.test(trimmed) ? `${trimmed} ${topic}` : `${trimmed}. ${topic}`;
}

export function isCallMessageValid(message: string): boolean {
  const length = message.trim().length;
  return length >= CALL_MESSAGE_MIN && length <= CALL_MESSAGE_MAX;
}

/** "+919876543210" for an Indian mobile number however it was typed, or null. */
export function callPhone(input: string): string | null {
  const parsed = parsePhone(input);
  return parsed.status === 'valid' && /^91[6-9]\d{9}$/.test(parsed.digits) ? `+${parsed.digits}` : null;
}

/** The profile's number for the form, when it's one the request can use. */
export function callPhoneFromProfile(stored: string | null | undefined): string {
  const formatted = formatPhone(stored);
  return formatted !== null && callPhone(formatted) !== null ? formatted : '';
}

export function canSendCallRequest(input: { day: string | null; message: string; phone: string }): boolean {
  return input.day !== null && isCallMessageValid(input.message) && callPhone(input.phone) !== null;
}

const OPEN: CallRequestStatus[] = ['PENDING', 'CONFIRMED'];

/** Pending or confirmed calls still ahead, soonest first. */
export function openCallRequests(requests: ClientCallRequest[], today: string): ClientCallRequest[] {
  return requests
    .filter((request) => OPEN.includes(request.status) && request.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** "Waiting" or "Confirmed", for a call still ahead. */
export function callStatusLabel(status: CallRequestStatus): string {
  return status === 'CONFIRMED' ? 'Confirmed' : 'Waiting';
}

/** The coach page's status card. */
export function openCallLine(call: OpenCallRequest, coachName: string): string {
  const first = firstName(coachName);
  const day = callDayLabel(call.date);
  return call.status === 'CONFIRMED'
    ? `Confirmed: ${first} will call you on ${day}.`
    : `Call requested for ${day}. Waiting for ${first} to confirm.`;
}

/** Takes a topic's words back out, with the separator that joined them. */
export function removeTopic(message: string, topic: string): string {
  const index = message.toLowerCase().indexOf(topic.toLowerCase());
  if (index === -1) return message;
  const before = message.slice(0, index).replace(/[.,]?\s*$/, '');
  const after = message.slice(index + topic.length).replace(/^[.,]?\s*/, '');
  if (!before) return after;
  if (!after) return before;
  return `${before}. ${after}`;
}

export function hasTopic(message: string, topic: string): boolean {
  return message.toLowerCase().includes(topic.toLowerCase());
}

export function toggleTopic(message: string, topic: string): string {
  return hasTopic(message, topic) ? removeTopic(message, topic) : addTopic(message, topic);
}

/** After sending: "Request sent. Asha will confirm or call you on Tue 30 Dec." */
export function callSentLine(coachName: string, date: string): string {
  return `Request sent. ${firstName(coachName)} will confirm or call you on ${callDayLabel(date)}.`;
}
