import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_WEIGHT_RANGE, WEIGHT_RANGES, weightRangeDates } from '@/lib/weight-range';

beforeEach(() => {
  // 11:30 IST on 15 Sep 2026.
  vi.useFakeTimers({ now: new Date('2026-09-15T06:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('weightRangeDates', () => {
  it.each([
    { key: 'week', from: '2026-09-09' },
    { key: 'month', from: '2026-08-16' },
    { key: 'quarter', from: '2026-06-16' },
    { key: 'year', from: '2025-09-16' },
  ] as const)('$key runs from $from to today', ({ key, from }) => {
    expect(weightRangeDates(key)).toEqual({ from, to: '2026-09-15' });
  });

  it.each(['week', 'month', 'quarter', 'year'] as const)('%s ignores a viewed month', (key) => {
    expect(weightRangeDates(key, { year: 2024, month: 1 })).toEqual(weightRangeDates(key));
  });

  it.each([
    { viewed: { year: 2026, month: 7 }, from: '2026-08-01', to: '2026-08-31' },
    { viewed: { year: 2026, month: 1 }, from: '2026-02-01', to: '2026-02-28' },
    { viewed: { year: 2028, month: 1 }, from: '2028-02-01', to: '2028-02-29' },
    { viewed: { year: 2025, month: 11 }, from: '2025-12-01', to: '2025-12-31' },
  ])('month-by-month covers the whole of $from to $to', ({ viewed, from, to }) => {
    expect(weightRangeDates('month-by-month', viewed)).toEqual({ from, to });
  });

  it('month-by-month without a month is this month, past today', () => {
    expect(weightRangeDates('month-by-month')).toEqual({ from: '2026-09-01', to: '2026-09-30' });
  });

  it('has a range for every option the selector offers, including the default', () => {
    for (const range of WEIGHT_RANGES) expect(() => weightRangeDates(range.key)).not.toThrow();
    expect(WEIGHT_RANGES.map((range) => range.key)).toContain(DEFAULT_WEIGHT_RANGE);
  });
});
