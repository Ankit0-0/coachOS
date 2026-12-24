import { describe, expect, it } from 'vitest';

import type { CoachCallRequest } from '@/lib/api';
import {
  callActions,
  callDayLabel,
  callDays,
  callsOn,
  homeCallWindow,
  ratingRowLabel,
  replaceCallRequest,
  upcomingCallRequests,
} from '@/lib/call-request-rows';

function request(overrides: Partial<CoachCallRequest>): CoachCallRequest {
  return {
    id: 'r1',
    client: { id: 'c1', name: 'Priya Sharma', avatarUrl: null },
    date: '2026-12-30',
    message: 'Help me lose weight',
    phone: '+919876543210',
    status: 'PENDING',
    createdAt: '2026-12-24T10:00:00.000Z',
    respondedAt: null,
    ...overrides,
  };
}

describe('call request rows', () => {
  it('labels the day and looks five days ahead', () => {
    expect(callDayLabel('2026-12-30')).toBe('Wed 30 Dec');
    expect(homeCallWindow('2026-12-29')).toEqual({ from: '2026-12-29', to: '2027-01-03' });
  });

  it('lists open calls from today, soonest first', () => {
    const list = [
      request({ id: 'later', date: '2026-12-30' }),
      request({ id: 'confirmed', date: '2026-12-25', status: 'CONFIRMED' }),
      request({ id: 'past', date: '2026-12-23' }),
      request({ id: 'declined', date: '2026-12-26', status: 'DECLINED' }),
      request({ id: 'done', date: '2026-12-24', status: 'DONE' }),
    ];
    expect(upcomingCallRequests(list, '2026-12-24').map((item) => item.id)).toEqual(['confirmed', 'later']);
  });

  it('offers only the moves the server allows', () => {
    expect(callActions({ status: 'PENDING', date: '2026-12-24' }, '2026-12-24')).toEqual({ confirm: true, decline: true, markDone: false });
    expect(callActions({ status: 'CONFIRMED', date: '2026-12-25' }, '2026-12-24')).toEqual({ confirm: false, decline: true, markDone: false });
    expect(callActions({ status: 'CONFIRMED', date: '2026-12-24' }, '2026-12-24').markDone).toBe(true);
    expect(callActions({ status: 'DONE', date: '2026-12-20' }, '2026-12-24')).toEqual({ confirm: false, decline: false, markDone: false });
  });

  it('puts pending, confirmed and done calls on the calendar', () => {
    const list = [
      request({ id: 'a', date: '2026-12-26' }),
      request({ id: 'b', date: '2026-12-27', status: 'DECLINED' }),
      request({ id: 'c', date: '2026-12-26', status: 'DONE', createdAt: '2026-12-20T10:00:00.000Z' }),
    ];
    expect([...callDays(list)]).toEqual(['2026-12-26']);
    expect(callsOn(list, '2026-12-26').map((item) => item.id)).toEqual(['c', 'a']);
    expect(callsOn(list, '2026-12-27')).toEqual([]);
  });

  it('swaps in the updated request', () => {
    const list = [request({ id: 'a' }), request({ id: 'b' })];
    expect(replaceCallRequest(list, request({ id: 'b', status: 'CONFIRMED' })).map((item) => item.status)).toEqual(['PENDING', 'CONFIRMED']);
  });

  it('summarises the coach’s own rating', () => {
    expect(ratingRowLabel(4.6, 12)).toBe('4.6 from 12 ratings');
    expect(ratingRowLabel(4, 1)).toBe('4.0 from 1 rating');
    expect(ratingRowLabel(null, 0)).toBe('No ratings yet');
  });
});
