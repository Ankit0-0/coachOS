import { addDays, formatDateKey, parseDateKey, shortDateLabel } from '@/lib/dates';

/** Most dots a calendar day draws; the rest show as "+n". */
export const MAX_DAY_DOTS = 3;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Monday first, the way a week reads in a label. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** The device's IANA zone, which the coach's wall-clock times are written in. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

/** The local calendar date an instant falls on. */
export function localDateKey(instant: string): string {
  return formatDateKey(new Date(instant));
}

/** Occurrences keyed by the local date they start on, each day soonest first. */
export function groupByDate<T extends { startsAt: string }>(occurrences: readonly T[]): Record<string, T[]> {
  const groups: Record<string, T[]> = {};
  const sorted = [...occurrences].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (const occurrence of sorted) {
    const key = localDateKey(occurrence.startsAt);
    groups[key] = [...(groups[key] ?? []), occurrence];
  }
  return groups;
}

function clock(instant: string): { time: string; half: 'am' | 'pm' } {
  const date = new Date(instant);
  const hour = date.getHours();
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return { time: `${twelve}:${String(date.getMinutes()).padStart(2, '0')}`, half: hour < 12 ? 'am' : 'pm' };
}

/** "8:00 am", in the device's time. */
export function startTimeLabel(startsAt: string): string {
  const { time, half } = clock(startsAt);
  return `${time} ${half}`;
}

/** "8:00 – 9:00 am"; "11:30 am – 12:30 pm" across noon. */
export function timeRangeLabel(startsAt: string, endsAt: string): string {
  const start = clock(startsAt);
  const end = clock(endsAt);
  return start.half === end.half
    ? `${start.time} – ${end.time} ${end.half}`
    : `${start.time} ${start.half} – ${end.time} ${end.half}`;
}

/** First names, the first few shown: "Rahul, Priya +2". */
export function attendeeLabel(names: readonly string[], shown: number = 2): string {
  if (names.length === 0) return 'No clients';
  const firstNames = names.slice(0, shown).map((name) => name.trim().split(/\s+/)[0] || name);
  const more = names.length - firstNames.length;
  return more > 0 ? `${firstNames.join(', ')} +${more}` : firstNames.join(', ');
}

/** "Every day", "Mon–Fri", "Mon, Wed, Fri": three or more days in a row collapse to a range. */
export function weekdaySetLabel(days: readonly number[]): string {
  const ordered = WEEK_ORDER.filter((day) => days.includes(day));
  if (ordered.length === 7) return 'Every day';

  const parts: string[] = [];
  let start = 0;
  while (start < ordered.length) {
    let end = start;
    while (
      end + 1 < ordered.length &&
      WEEK_ORDER.indexOf(ordered[end + 1] ?? -1) === WEEK_ORDER.indexOf(ordered[end] ?? -1) + 1
    ) {
      end += 1;
    }
    const run = ordered.slice(start, end + 1).map((day) => WEEKDAYS[day] ?? '');
    parts.push(...(run.length >= 3 ? [`${run[0]}–${run[run.length - 1]}`] : run));
    start = end + 1;
  }
  return parts.join(', ');
}

/** How many dots a day with `count` sessions draws, and how many more it mentions. */
export function dayDots(count: number): { dots: number; more: number } {
  return { dots: Math.min(count, MAX_DAY_DOTS), more: Math.max(0, count - MAX_DAY_DOTS) };
}

/** "Today", "Tomorrow", else "Sun 20 Dec". */
export function relativeDayLabel(dateKey: string, today: string): string {
  if (dateKey === today) return 'Today';
  if (dateKey === addDays(today, 1)) return 'Tomorrow';
  return `${WEEKDAYS[parseDateKey(dateKey).getDay()]} ${shortDateLabel(dateKey)}`;
}

/** "Tomorrow, 8:00 am", in the device's time. */
export function whenLabel(startsAt: string, now: Date): string {
  return `${relativeDayLabel(localDateKey(startsAt), formatDateKey(now))}, ${startTimeLabel(startsAt)}`;
}

/** The one under way or coming up soonest, or null. */
export function nextOccurrence<T extends { startsAt: string; endsAt: string }>(occurrences: readonly T[], now: Date): T | null {
  const nowIso = now.toISOString();
  return [...occurrences].filter((occurrence) => occurrence.endsAt > nowIso).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null;
}

/** "Tomorrow, 8:00 am — Morning strength". */
export function nextSessionLabel(occurrence: { startsAt: string; session: { title: string } }, now: Date): string {
  return `${whenLabel(occurrence.startsAt, now)} — ${occurrence.session.title}`;
}
