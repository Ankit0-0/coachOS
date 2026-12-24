import { describe, expect, it } from 'vitest';

import { canShowUpi } from '@/lib/upi';

describe('canShowUpi', () => {
  it('shows the UPI ID on Android and the web', () => {
    expect(canShowUpi('android', 'coach@upi')).toBe(true);
    expect(canShowUpi('web', 'coach@upi')).toBe(true);
  });

  it('never shows it on iOS (App Store 3.1.3(d))', () => {
    expect(canShowUpi('ios', 'coach@upi')).toBe(false);
  });

  it('shows nothing when the coach has no UPI ID', () => {
    expect(canShowUpi('android', null)).toBe(false);
    expect(canShowUpi('web', '')).toBe(false);
    expect(canShowUpi('android', undefined)).toBe(false);
  });
});
