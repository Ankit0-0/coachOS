import { describe, expect, it } from 'vitest';

import { appleCredentialFrom, appleWebErrorMessage } from './apple-web';

const request = { state: 'state-1', redirectUri: 'https://app.example.com/auth' };

describe('appleCredentialFrom', () => {
  it('reads the token, the code with its redirect URI, and the first sign-in’s name', () => {
    expect(
      appleCredentialFrom(
        {
          authorization: { id_token: 'token', code: 'code', state: 'state-1' },
          user: { name: { firstName: 'Asha', lastName: 'Rao' } },
        },
        request,
      ),
    ).toEqual({ identityToken: 'token', name: 'Asha Rao', authorizationCode: 'code', redirectUri: request.redirectUri });
  });

  it('leaves out what later sign-ins don’t carry', () => {
    expect(appleCredentialFrom({ authorization: { id_token: 'token', state: 'state-1' } }, request)).toEqual({
      identityToken: 'token',
    });
  });

  it('drops a blank name rather than sending spaces', () => {
    const response = { authorization: { id_token: 'token', state: 'state-1' }, user: { name: { firstName: ' ' } } };
    expect(appleCredentialFrom(response, request)).toEqual({ identityToken: 'token' });
  });

  it('refuses an answer to a different request, or one with no token', () => {
    expect(appleCredentialFrom({ authorization: { id_token: 'token', state: 'other' } }, request)).toBeNull();
    expect(appleCredentialFrom({ authorization: { state: 'state-1' } }, request)).toBeNull();
    expect(appleCredentialFrom({}, request)).toBeNull();
  });
});

describe('appleWebErrorMessage', () => {
  it('says nothing when the person closed the window', () => {
    expect(appleWebErrorMessage({ error: 'popup_closed_by_user' })).toBeNull();
    expect(appleWebErrorMessage({ error: 'user_cancelled_authorize' })).toBeNull();
  });

  it('explains a blocked pop-up', () => {
    expect(appleWebErrorMessage({ error: 'popup_blocked_by_browser' })).toContain('Allow pop-ups');
  });

  it('never shows Apple’s own error code', () => {
    for (const error of [{ error: 'invalid_client' }, new Error('boom'), undefined, null, 'text']) {
      expect(appleWebErrorMessage(error)).toBe('Apple sign-in didn’t go through. Please try again.');
    }
  });
});
