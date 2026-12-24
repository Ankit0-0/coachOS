import { describe, expect, it } from 'vitest';

import { gateFor, redirectFor } from '@/lib/age-gate';

describe('gateFor', () => {
  it('sends a signed-out visitor to sign in', () => {
    expect(gateFor(null)).toBe('auth');
  });

  it('holds an unconfirmed account at the age check', () => {
    expect(gateFor({ ageConfirmed: false })).toBe('confirm-age');
  });

  it('lets a confirmed account in, and one from a server that does not ask', () => {
    expect(gateFor({ ageConfirmed: true })).toBe('app');
    expect(gateFor({})).toBe('app');
  });
});

describe('redirectFor', () => {
  it('keeps a signed-out visitor on the auth screens', () => {
    expect(redirectFor('auth', '/auth/signup')).toBeNull();
    expect(redirectFor('auth', '/')).toBe('/auth');
    expect(redirectFor('auth', '/confirm-age')).toBe('/auth');
  });

  it('keeps an unconfirmed account on the age check, wherever it starts', () => {
    expect(redirectFor('confirm-age', '/confirm-age')).toBeNull();
    expect(redirectFor('confirm-age', '/auth/signin')).toBe('/confirm-age');
    expect(redirectFor('confirm-age', '/profile')).toBe('/confirm-age');
  });

  it('moves a confirmed account off the auth screens and the age check', () => {
    expect(redirectFor('app', '/auth')).toBe('/');
    expect(redirectFor('app', '/confirm-age')).toBe('/');
    expect(redirectFor('app', '/profile')).toBeNull();
  });
});
