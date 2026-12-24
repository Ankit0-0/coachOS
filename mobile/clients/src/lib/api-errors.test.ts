import { describe, expect, it } from 'vitest';

import {
  AI_CONSENT_MESSAGE,
  CONNECTION_MESSAGE,
  GENERIC_MESSAGE,
  contextForRequest,
  describeError,
  messageForStatus,
  type ApiErrorContext,
} from '@/lib/api-errors';

const CONTEXTS: ApiErrorContext[] = [
  'login',
  'signup',
  'forgotPassword',
  'resetPassword',
  'googleSignIn',
  'appleSignIn',
  'createSession',
  'editSession',
  'deleteSession',
  'planImport',
  'mealEstimate',
  'callRequest',
  'cancelCallRequest',
  'answerCallRequest',
  'review',
  'session',
];

describe('contextForRequest', () => {
  it('recognises the login endpoint regardless of method case and query', () => {
    expect(contextForRequest('post', '/auth/login?next=home')).toBe('login');
  });

  it('treats anything else as a signed-in request', () => {
    expect(contextForRequest('GET', '/client/invites')).toBe('session');
  });
});

describe('messageForStatus', () => {
  it('maps a 401 on login to the invalid-credentials copy', () => {
    expect(messageForStatus(401, contextForRequest('POST', '/auth/login'))).toBe('Invalid email or password.');
  });

  it('maps a 401 elsewhere to an expired session', () => {
    expect(messageForStatus(401, 'session')).toBe('Your session has expired. Please sign in again.');
  });

  it('reports no connection for status 0', () => {
    expect(messageForStatus(0, 'login')).toBe(CONNECTION_MESSAGE);
  });

  it('recognises the session endpoints, ids and all', () => {
    expect(contextForRequest('POST', '/coach/sessions')).toBe('createSession');
    expect(contextForRequest('PATCH', '/coach/sessions/abc')).toBe('editSession');
    expect(contextForRequest('POST', '/coach/sessions/abc/end')).toBe('editSession');
    expect(contextForRequest('POST', '/coach/sessions/abc/occurrences/2026-12-15/cancel')).toBe('editSession');
    expect(contextForRequest('PATCH', '/coach/sessions/abc/occurrences/2026-12-15')).toBe('editSession');
    expect(contextForRequest('DELETE', '/coach/sessions/abc')).toBe('deleteSession');
    expect(contextForRequest('GET', '/coach/sessions?from=2026-12-01&to=2026-12-31')).toBe('session');
  });

  it('says why saving a session failed: a clash, approval, or the details', () => {
    for (const context of ['createSession', 'editSession'] as const) {
      expect(messageForStatus(409, context)).toBe('That time clashes with another of your sessions. Pick a different slot.');
      expect(messageForStatus(423, context)).toContain('awaiting approval');
      expect(messageForStatus(403, context)).toBe('You can only add clients you coach right now.');
      expect(messageForStatus(400, context)).toContain('a time that hasn’t passed');
      expect(messageForStatus(401, context)).toBe('Your session has expired. Please sign in again.');
    }
  });

  it('explains that a session with history is ended, not deleted', () => {
    expect(messageForStatus(409, 'deleteSession')).toContain('End the series instead');
    expect(messageForStatus(423, 'deleteSession')).toContain('awaiting approval');
  });

  it('points a coach back to the manual path when a plan import fails', () => {
    const context = contextForRequest('POST', '/coach/plan-imports');
    expect(context).toBe('planImport');
    for (const status of [400, 404, 422, 503]) {
      expect(messageForStatus(status, context), String(status)).toMatch(/by hand|again/);
    }
    expect(messageForStatus(423, context)).toContain('waiting for approval');
  });

  it('asks for AI consent when an AI feature answers 403', () => {
    expect(messageForStatus(403, contextForRequest('POST', '/coach/plan-imports'))).toBe(AI_CONSENT_MESSAGE);
    expect(contextForRequest('POST', '/client/nutrition/estimate')).toBe('mealEstimate');
    expect(messageForStatus(403, 'mealEstimate')).toBe(AI_CONSENT_MESSAGE);
    expect(messageForStatus(403, 'session')).not.toBe(AI_CONSENT_MESSAGE);
  });

  it('recognises the call request and rating endpoints', () => {
    expect(contextForRequest('POST', '/client/call-requests')).toBe('callRequest');
    expect(contextForRequest('DELETE', '/client/call-requests/abc')).toBe('cancelCallRequest');
    expect(contextForRequest('PATCH', '/coach/call-requests/abc')).toBe('answerCallRequest');
    expect(contextForRequest('PUT', '/client/coaches/abc/review')).toBe('review');
    expect(contextForRequest('GET', '/client/coaches/abc/review')).toBe('session');
    expect(messageForStatus(403, 'review')).toContain('a week');
    expect(messageForStatus(423, 'answerCallRequest')).toContain('approv');
  });

  it('falls back to the generic line for an unmapped status', () => {
    expect(messageForStatus(418, 'session')).toBe(GENERIC_MESSAGE);
  });

  it('never puts a status code in user-facing text', () => {
    for (const context of CONTEXTS) {
      for (const status of [0, 302, 400, 401, 403, 404, 409, 418, 422, 423, 429, 500, 503, 599]) {
        const message = messageForStatus(status, context);
        expect(message, `${status} / ${context}`).not.toContain(String(status));
        expect(message.trim()).not.toBe('');
      }
    }
  });
});

describe('describeError', () => {
  it('keeps an Error message and falls back for anything else', () => {
    expect(describeError(new Error('Plan not found.'))).toBe('Plan not found.');
    expect(describeError('boom')).toBe(GENERIC_MESSAGE);
    expect(describeError(new Error(''))).toBe(GENERIC_MESSAGE);
  });
});
