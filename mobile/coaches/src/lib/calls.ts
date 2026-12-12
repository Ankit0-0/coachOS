import { addDays, formatDateKey, parseDateKey, shortDateLabel } from '@/lib/dates';

/** How far ahead the day picker reaches. */
export const BOOKING_DAYS = 60;

/** Bookable start times: every half hour from 5:00 am to 10:30 pm. */
const FIRST_SLOT = 5 * 60;
const LAST_SLOT = 22 * 60 + 30;
const SLOT_STEP = 30;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export type Option = { value: string; label: string };

/** "8:00 am", "12:30 pm". */
export function clockLabel(hour: number, minute: number): string {
  const suffix = hour < 12 ? 'am' : 'pm';
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${String(minute).padStart(2, '0')} ${suffix}`;
}

/** Start times a call can be booked at on `dateKey`; on today, only the ones still ahead. */
export function timeSlots(dateKey: string, now: Date): Option[] {
  const isToday = dateKey === formatDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const slots: Option[] = [];
  for (let minutes = FIRST_SLOT; minutes <= LAST_SLOT; minutes += SLOT_STEP) {
    if (isToday && minutes <= nowMinutes) continue;
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    slots.push({ value: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, label: clockLabel(hour, minute) });
  }
  return slots;
}

/** "Today", "Tomorrow", else "Sun 14 Dec". */
function dayLabel(dateKey: string, today: string): string {
  if (dateKey === today) return 'Today';
  if (dateKey === addDays(today, 1)) return 'Tomorrow';
  return `${WEEKDAYS[parseDateKey(dateKey).getDay()]} ${shortDateLabel(dateKey)}`;
}

/** Days a call can be booked on, from today; today drops out once its last slot has passed. */
export function dayOptions(now: Date, count: number = BOOKING_DAYS): Option[] {
  const today = formatDateKey(now);
  const days: Option[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    const dateKey = addDays(today, offset);
    if (offset === 0 && timeSlots(dateKey, now).length === 0) continue;
    days.push({ value: dateKey, label: dayLabel(dateKey, today) });
  }
  return days;
}

/** The instant a local day and "HH:MM" stand for, as an ISO string for the API. */
export function startsAtFor(dateKey: string, time: string): string {
  const date = parseDateKey(dateKey);
  const [hour, minute] = time.split(':').map(Number);
  date.setHours(hour ?? 0, minute ?? 0, 0, 0);
  return date.toISOString();
}

/** "Today, 8:00 am", "Tomorrow, 6:30 pm", "Sun 14 Dec, 8:00 am", in the device's time. */
export function callWhenLabel(startsAt: string, now: Date): string {
  const start = new Date(startsAt);
  return `${dayLabel(formatDateKey(start), formatDateKey(now))}, ${clockLabel(start.getHours(), start.getMinutes())}`;
}

/** 20261214T023000Z: Google Calendar's form for a UTC instant. */
function googleInstant(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/**
 * Google Calendar's new-event page, filled in. The coach taps Save there;
 * CoachFolio never signs in to Google. A guest gets Google's invite email
 * if the coach keeps them.
 */
export function googleCalendarUrl(input: {
  title: string;
  startsAt: string;
  durationMinutes: number;
  details?: string;
  guestEmail?: string;
}): string {
  const start = new Date(input.startsAt);
  const end = new Date(start.getTime() + input.durationMinutes * 60 * 1000);
  const params: [string, string][] = [
    ['action', 'TEMPLATE'],
    ['text', input.title],
  ];
  if (input.details) params.push(['details', input.details]);
  if (input.guestEmail) params.push(['add', input.guestEmail]);
  const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  // Start/end with a bare slash, as Google documents it; both halves are digits and letters only.
  return `https://calendar.google.com/calendar/render?${query}&dates=${googleInstant(start)}/${googleInstant(end)}`;
}
