import { describe, expect, it } from 'vitest';

import type { ClientCallRequest } from '@/lib/api';
import {
  addTopic,
  callDayLabel,
  callDayOptions,
  callPhone,
  callPhoneFromProfile,
  callSentLine,
  canSendCallRequest,
  openCallLine,
  openCallRequests,
  removeTopic,
  toggleTopic,
} from '@/lib/call-requests';

function request(overrides: Partial<ClientCallRequest>): ClientCallRequest {
  return {
    id: 'r1',
    coachId: 'c1',
    coach: { id: 'c1', name: 'Asha Rao' },
    date: '2026-12-30',
    message: 'I want to lose weight.',
    phone: '+919876543210',
    status: 'PENDING',
    createdAt: '2026-12-24T10:00:00.000Z',
    respondedAt: null,
    ...overrides,
  };
}

describe('call requests', () => {
  it('offers tomorrow through five days ahead', () => {
    const days = callDayOptions('2026-12-29');
    expect(days.map((day) => day.key)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(days[0]).toEqual({ key: '2026-12-30', weekday: 'Wed', day: '30 Dec' });
    expect(callDayLabel('2026-12-30')).toBe('Wed 30 Dec');
  });

  it('adds a topic once, with punctuation', () => {
    expect(addTopic('', 'Lose weight')).toBe('Lose weight');
    expect(addTopic('Lose weight', 'Diet plan')).toBe('Lose weight. Diet plan');
    expect(addTopic('Hi!', 'Diet plan')).toBe('Hi! Diet plan');
    expect(addTopic('I need a diet plan', 'Diet plan')).toBe('I need a diet plan');
  });

  it('accepts only Indian mobile numbers', () => {
    expect(callPhone('98765 43210')).toBe('+919876543210');
    expect(callPhone('+91 98765-43210')).toBe('+919876543210');
    expect(callPhone('58765 43210')).toBeNull();
    expect(callPhone('+44 7911 123456')).toBeNull();
    expect(callPhone('')).toBeNull();
  });

  it('prefills the profile number only when it can be used', () => {
    expect(callPhoneFromProfile('919876543210')).toBe('+91 98765 43210');
    expect(callPhoneFromProfile('447911123456')).toBe('');
    expect(callPhoneFromProfile(null)).toBe('');
  });

  it('can send only with a day, a 10-character message and a valid phone', () => {
    const ok = { day: '2026-12-30', message: 'Lose weight please', phone: '9876543210' };
    expect(canSendCallRequest(ok)).toBe(true);
    expect(canSendCallRequest({ ...ok, day: null })).toBe(false);
    expect(canSendCallRequest({ ...ok, message: 'Hi there' })).toBe(false);
    expect(canSendCallRequest({ ...ok, message: 'x'.repeat(501) })).toBe(false);
    expect(canSendCallRequest({ ...ok, phone: '12345' })).toBe(false);
  });

  it('lists open calls still ahead, soonest first', () => {
    const list = [
      request({ id: 'later', date: '2026-12-31' }),
      request({ id: 'past', date: '2026-12-20' }),
      request({ id: 'declined', status: 'DECLINED' }),
      request({ id: 'soon', date: '2026-12-30', status: 'CONFIRMED' }),
    ];
    expect(openCallRequests(list, '2026-12-29').map((item) => item.id)).toEqual(['soon', 'later']);
  });

  it('words the status card', () => {
    expect(openCallLine({ id: 'r', date: '2026-12-30', status: 'PENDING' }, 'Asha Rao')).toBe(
      'Call requested for Wed 30 Dec. Waiting for Asha to confirm.',
    );
    expect(openCallLine({ id: 'r', date: '2026-12-30', status: 'CONFIRMED' }, 'Asha Rao')).toBe(
      'Confirmed: Asha will call you on Wed 30 Dec.',
    );
  });

  it('toggles a quick topic in and out of the message', () => {
    expect(toggleTopic('', 'Lose weight')).toBe('Lose weight');
    expect(toggleTopic('Lose weight', 'Diet plan')).toBe('Lose weight. Diet plan');
    expect(toggleTopic('Lose weight. Diet plan', 'Lose weight')).toBe('Diet plan');
    expect(toggleTopic('Lose weight. Diet plan', 'diet plan')).toBe('Lose weight');
    expect(removeTopic('A. Build muscle. B', 'Build muscle')).toBe('A. B');
    expect(removeTopic('Nothing here', 'Diet plan')).toBe('Nothing here');
  });

  it('says what happens after sending', () => {
    expect(callSentLine('Asha Rao', '2026-12-30')).toBe('Request sent. Asha will confirm or call you on Wed 30 Dec.');
  });
});
