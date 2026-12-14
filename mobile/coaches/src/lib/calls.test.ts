import { describe, expect, it } from 'vitest';

import {
  clockLabel,
  dayOptions,
  durationOptions,
  endDateOptions,
  googleCalendarUrl,
  minuteOfTime,
  timeOfMinute,
  timeSlots,
  withOption,
} from '@/lib/calls';

// Tests run with TZ=Asia/Kolkata (vitest.config.mts): local times below are IST.

describe('clockLabel', () => {
  it('reads as a 12-hour clock', () => {
    expect(clockLabel(8, 0)).toBe('8:00 am');
    expect(clockLabel(0, 30)).toBe('12:30 am');
    expect(clockLabel(12, 0)).toBe('12:00 pm');
    expect(clockLabel(22, 30)).toBe('10:30 pm');
  });
});

describe('timeSlots', () => {
  it('offers every half hour from 5:00 am to 10:30 pm on a later day', () => {
    const slots = timeSlots('2026-12-14', new Date(2026, 11, 12, 9, 0));
    expect(slots).toHaveLength(36);
    expect(slots[0]).toEqual({ value: '05:00', label: '5:00 am' });
    expect(slots.at(-1)).toEqual({ value: '22:30', label: '10:30 pm' });
  });

  it('offers only the slots still ahead today', () => {
    const slots = timeSlots('2026-12-12', new Date(2026, 11, 12, 9, 10));
    expect(slots[0]?.value).toBe('09:30');
  });
});

describe('dayOptions', () => {
  it('starts at today and names today and tomorrow', () => {
    const days = dayOptions(new Date(2026, 11, 12, 9, 0), 4);
    expect(days.map((day) => day.label)).toEqual(['Today', 'Tomorrow', 'Mon 14 Dec', 'Tue 15 Dec']);
    expect(days[0]?.value).toBe('2026-12-12');
  });

  it('drops today once its last slot has gone', () => {
    const days = dayOptions(new Date(2026, 11, 12, 22, 45), 2);
    expect(days.map((day) => day.label)).toEqual(['Tomorrow']);
  });
});

describe('minuteOfTime and timeOfMinute', () => {
  it('convert between a time slot and minutes from midnight', () => {
    expect(minuteOfTime('08:00')).toBe(480);
    expect(minuteOfTime('22:30')).toBe(1350);
    expect(timeOfMinute(480)).toBe('08:00');
    expect(timeOfMinute(5)).toBe('00:05');
  });
});

describe('withOption', () => {
  it('adds the current choice only when the list lacks it', () => {
    const options = [{ value: '08:00', label: '8:00 am' }];
    expect(withOption(options, '08:00', 'x')).toBe(options);
    expect(withOption(options, '08:15', '8:15 am').map((option) => option.value)).toEqual(['08:15', '08:00']);
  });
});

describe('durationOptions', () => {
  it('offers 30, 45, 60 and 90 minutes', () => {
    expect(durationOptions.map((option) => option.label)).toEqual(['30 min', '45 min', '1 hour', '1.5 hours']);
  });
});

describe('endDateOptions', () => {
  it('starts open-ended, then ends after whole weeks', () => {
    const options = endDateOptions('2026-12-14', 2);
    expect(options).toEqual([
      { value: '', label: 'No end date' },
      { value: '2026-12-20', label: 'Sun 20 Dec (1 week)' },
      { value: '2026-12-27', label: 'Sun 27 Dec (2 weeks)' },
    ]);
  });
});

describe('googleCalendarUrl', () => {
  it('fills in the title, UTC start and end, details and guest', () => {
    const url = new URL(
      googleCalendarUrl({
        title: 'Coaching call with Riya',
        startsAt: '2026-12-13T02:30:00.000Z',
        durationMinutes: 30,
        details: 'Booked in CoachFolio.',
        guestEmail: 'riya@example.com',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(url.searchParams.get('action')).toBe('TEMPLATE');
    expect(url.searchParams.get('text')).toBe('Coaching call with Riya');
    expect(url.searchParams.get('dates')).toBe('20261213T023000Z/20261213T030000Z');
    expect(url.searchParams.get('details')).toBe('Booked in CoachFolio.');
    expect(url.searchParams.get('add')).toBe('riya@example.com');
  });

  it('leaves out what it was not given', () => {
    const url = new URL(googleCalendarUrl({ title: 'Call', startsAt: '2026-12-13T02:30:00.000Z', durationMinutes: 45 }));
    expect(url.searchParams.get('dates')).toBe('20261213T023000Z/20261213T031500Z');
    expect(url.searchParams.has('add')).toBe(false);
    expect(url.searchParams.has('details')).toBe(false);
  });
});
