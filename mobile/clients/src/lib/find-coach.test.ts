import { describe, expect, it } from 'vitest';

import type { ClientCallRequest, ClientInvite, CoachRequest } from '@/lib/api';
import { homeActivity, welcomeLine } from '@/lib/find-coach';

const invite = {
  id: 'i1',
  coachId: 'c1',
  coach: { id: 'c1', name: 'Asha Rao', email: 'asha@example.com' },
  status: 'PENDING',
} as ClientInvite;

const request = { id: 'r1', coachId: 'c2', coach: { id: 'c2', name: 'Vikram Sethi' }, status: 'PENDING' } as CoachRequest;

function call(overrides: Partial<ClientCallRequest>): ClientCallRequest {
  return {
    id: 'k1',
    coachId: 'c3',
    coach: { id: 'c3', name: 'Neha Iyer' },
    date: '2026-12-30',
    message: 'Help with a diet plan',
    phone: '+919876543210',
    status: 'PENDING',
    createdAt: '2026-12-24T10:00:00.000Z',
    respondedAt: null,
    ...overrides,
  };
}

describe('homeActivity', () => {
  it('lists invites, then requests, then calls still ahead', () => {
    const items = homeActivity(
      [invite],
      [request],
      [call({}), call({ id: 'k2', status: 'CONFIRMED', date: '2026-12-26' }), call({ id: 'old', date: '2026-12-20' })],
      '2026-12-24',
    );
    expect(items.map((item) => item.text)).toEqual([
      'Asha Rao invited you',
      'Request sent to Vikram Sethi. Waiting for them to accept.',
      'Call with Neha Iyer · Sat 26 Dec · Confirmed',
      'Call with Neha Iyer · Wed 30 Dec · Waiting',
    ]);
    expect(items.map((item) => item.route)).toEqual(['/my-coach', '/coaches/c2', '/coaches/c3', '/coaches/c3']);
  });

  it('leaves out declined, done and cancelled calls', () => {
    const calls = (['DECLINED', 'DONE', 'CANCELLED'] as const).map((status) => call({ id: status, status }));
    expect(homeActivity([], [], calls, '2026-12-24')).toEqual([]);
  });
});

describe('welcomeLine', () => {
  it('uses the first name only', () => {
    expect(welcomeLine('Priya Sharma')).toBe('Welcome, Priya');
    expect(welcomeLine('')).toBe('Welcome');
    expect(welcomeLine(undefined)).toBe('Welcome');
  });
});
