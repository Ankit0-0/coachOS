import { currentMonthRange, lastMonthsRange, lastNDaysRange, monthRange, type CalendarMonth } from '@/lib/dates';

export type WeightRangeKey = 'week' | 'month' | 'quarter' | 'year' | 'month-by-month';

export const WEIGHT_RANGES: { key: WeightRangeKey; label: string }[] = [
  { key: 'week', label: '1 week' },
  { key: 'month', label: '1 month' },
  { key: 'quarter', label: '3 months' },
  { key: 'year', label: '1 year' },
  { key: 'month-by-month', label: 'By month' },
];

export const DEFAULT_WEIGHT_RANGE: WeightRangeKey = 'month';

/**
 * The calendar dates a range covers. Most end today; `month-by-month` is the
 * whole of `viewedMonth` (this month when omitted).
 */
export function weightRangeDates(key: WeightRangeKey, viewedMonth?: CalendarMonth): { from: string; to: string } {
  switch (key) {
    case 'week':
      return lastNDaysRange(7);
    case 'month':
      return lastMonthsRange(1);
    case 'quarter':
      return lastMonthsRange(3);
    case 'year':
      return lastMonthsRange(12);
    case 'month-by-month': {
      const { from, to } = viewedMonth ? monthRange(viewedMonth.year, viewedMonth.month) : currentMonthRange();
      return { from, to };
    }
  }
}
