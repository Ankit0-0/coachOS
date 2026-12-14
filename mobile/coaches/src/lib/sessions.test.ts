import { describe, expect, it } from 'vitest';

import {
  attendeeLabel,
  dayDots,
  deviceTimeZone,
  groupByDate,
  nextOccurrence,
  nextSessionLabel,
  relativeDayLabel,
  timeRangeLabel,
  weekdaySetLabel,
  whenLabel,
} from '@/lib/sessions';

// Tests run with TZ=Asia/Kolkata (vitest.config.mts): 02:30Z is 8:00 am.

describe('deviceTimeZone', () => {
  it('reads the zone the device is set to', () => {
    // ICU may give IST's older name; both are valid IANA zones.
    expect(['Asia/Kolkata', 'Asia/Calcutta']).toContain(deviceTimeZone());
  });
});

describe('groupByDate', () => {
  it('groups by the local date each occurrence starts on, soonest first', () => {
    const groups = groupByDate([
      { id: 'b', startsAt: '2026-12-15T12:30:00.000Z' },
      { id: 'a', startsAt: '2026-12-15T02:30:00.000Z' },
      // 00:15 IST on the 16th, though still the 15th in UTC.
      { id: 'c', startsAt: '2026-12-15T18:45:00.000Z' },
    ]);
    expect(Object.keys(groups).sort()).toEqual(['2026-12-15', '2026-12-16']);
    expect(groups['2026-12-15']?.map((occurrence) => occurrence.id)).toEqual(['a', 'b']);
    expect(groups['2026-12-16']?.map((occurrence) => occurrence.id)).toEqual(['c']);
  });
});

describe('timeRangeLabel', () => {
  it('names the half of the day once when it does not change', () => {
    expect(timeRangeLabel('2026-12-15T02:30:00.000Z', '2026-12-15T03:30:00.000Z')).toBe('8:00 – 9:00 am');
    expect(timeRangeLabel('2026-12-15T12:30:00.000Z', '2026-12-15T13:15:00.000Z')).toBe('6:00 – 6:45 pm');
  });

  it('names both halves across noon', () => {
    expect(timeRangeLabel('2026-12-15T06:00:00.000Z', '2026-12-15T07:00:00.000Z')).toBe('11:30 am – 12:30 pm');
  });
});

describe('attendeeLabel', () => {
  it('lists first names and counts the rest', () => {
    expect(attendeeLabel(['Rahul Sharma'])).toBe('Rahul');
    expect(attendeeLabel(['Rahul Sharma', 'Priya Nair'])).toBe('Rahul, Priya');
    expect(attendeeLabel(['Rahul', 'Priya', 'Asha', 'Vikram'])).toBe('Rahul, Priya +2');
    expect(attendeeLabel([])).toBe('No clients');
  });
});

describe('weekdaySetLabel', () => {
  it('collapses runs of three or more days', () => {
    expect(weekdaySetLabel([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(weekdaySetLabel([5, 3, 1])).toBe('Mon, Wed, Fri');
    expect(weekdaySetLabel([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(weekdaySetLabel([1, 2, 3, 5])).toBe('Mon–Wed, Fri');
    expect(weekdaySetLabel([1, 2])).toBe('Mon, Tue');
  });

  it('reads the week from Monday, so a weekend run ends on Sunday', () => {
    expect(weekdaySetLabel([5, 6, 0])).toBe('Fri–Sun');
    expect(weekdaySetLabel([6, 0])).toBe('Sat, Sun');
  });
});

describe('dayDots', () => {
  it('draws up to three dots and counts the rest', () => {
    expect(dayDots(0)).toEqual({ dots: 0, more: 0 });
    expect(dayDots(3)).toEqual({ dots: 3, more: 0 });
    expect(dayDots(5)).toEqual({ dots: 3, more: 2 });
  });
});

describe('relativeDayLabel and whenLabel', () => {
  it('names today and tomorrow, then the date', () => {
    expect(relativeDayLabel('2026-12-14', '2026-12-14')).toBe('Today');
    expect(relativeDayLabel('2026-12-15', '2026-12-14')).toBe('Tomorrow');
    expect(relativeDayLabel('2026-12-20', '2026-12-14')).toBe('Sun 20 Dec');
  });

  it('adds the local start time', () => {
    expect(whenLabel('2026-12-15T02:30:00.000Z', new Date(2026, 11, 14, 9, 0))).toBe('Tomorrow, 8:00 am');
  });
});

describe('nextOccurrence and nextSessionLabel', () => {
  const at = (startsAt: string, endsAt: string, title: string) => ({ startsAt, endsAt, session: { title } });

  it('picks the one under way or the soonest ahead, and nothing once all are over', () => {
    const now = new Date('2026-12-15T02:45:00.000Z');
    const running = at('2026-12-15T02:30:00.000Z', '2026-12-15T03:30:00.000Z', 'Morning strength');
    const later = at('2026-12-16T02:30:00.000Z', '2026-12-16T03:30:00.000Z', 'Mobility');
    const over = at('2026-12-14T02:30:00.000Z', '2026-12-14T03:30:00.000Z', 'Done');
    expect(nextOccurrence([later, over, running], now)).toBe(running);
    expect(nextOccurrence([over], now)).toBeNull();
  });

  it('reads as when, then what', () => {
    const occurrence = at('2026-12-15T02:30:00.000Z', '2026-12-15T03:30:00.000Z', 'Morning strength');
    expect(nextSessionLabel(occurrence, new Date(2026, 11, 14, 20, 0))).toBe('Tomorrow, 8:00 am — Morning strength');
  });
});
