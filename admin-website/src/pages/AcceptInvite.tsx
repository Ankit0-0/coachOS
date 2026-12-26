import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { ApiError, adminInviteApi } from '../lib/api';
import { useAuth } from '../lib/auth';

const MIN_PASSWORD_LENGTH = 8;
const BAD_LINK = 'This invite link has expired or was already used. Ask for a new one.';

function tokenFrom(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('token') || null;
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'This email address already has an account, so the invite can’t be used.';
    if (error.status === 429) return 'Too many attempts. Wait a few minutes and try again.';
    if (error.status === 0) return error.message;
  }
  return 'Something went wrong. Please try again.';
}

/** Where an invite link lands: the invited admin chooses a password and is signed in. */
export function AcceptInvite() {
  const { user, isLoading, signOut, startSession } = useAuth();
  const navigate = useNavigate();
  const { hash } = useLocation();

  const [token, setToken] = useState(() => tokenFrom(hash));
  const [invite, setInvite] = useState<{ name: string; email: string } | null>(null);
  const [isBadLink, setIsBadLink] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAccepted, setIsAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep the token in memory only: out of the address bar, history and screenshots.
  // Runs again if another invite link is pasted into the same tab.
  useEffect(() => {
    const found = tokenFrom(hash);
    if (!found) return;
    setToken(found);
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [hash]);

  const canLookUp = !isLoading && !user;
  const lookUp = useCallback(() => {
    if (!token || !canLookUp) return;
    let active = true;
    setInvite(null);
    setIsBadLink(false);
    setError(null);
    adminInviteApi
      .lookup(token)
      .then((found) => {
        if (active) setInvite(found);
      })
      .catch((caught) => {
        if (!active) return;
        if (caught instanceof ApiError && caught.status === 404) setIsBadLink(true);
        else setError(messageFor(caught));
      });
    return () => {
      active = false;
    };
  }, [token, canLookUp]);

  useEffect(lookUp, [lookUp]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmation) {
      setError('The two passwords don’t match.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      const session = await adminInviteApi.accept(token, password);
      setIsAccepted(true);
      startSession(session);
      navigate('/coaches', { replace: true });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) setIsBadLink(true);
      else setError(messageFor(caught));
    } finally {
      setIsSubmitting(false);
    }
  };

  let content;
  if (isLoading || isAccepted) {
    content = <p className="muted">Loading…</p>;
  } else if (!token || isBadLink) {
    content = (
      <div className="notice" role="alert">
        {BAD_LINK}
      </div>
    );
  } else if (user) {
    content = (
      <>
        <p>You’re already signed in as {user.email}. Sign out first to accept this invite.</p>
        <div className="buttonRow" style={{ marginTop: 'var(--s3)' }}>
          <button type="button" className="button buttonPrimary" onClick={signOut}>
            Sign out
          </button>
          <button type="button" className="button" onClick={() => navigate('/coaches', { replace: true })}>
            Stay signed in
          </button>
        </div>
      </>
    );
  } else if (!invite) {
    content = error ? (
      <>
        <div className="notice" role="alert">
          {error}
        </div>
        <button type="button" className="button" onClick={lookUp}>
          Try again
        </button>
      </>
    ) : (
      <p className="muted">Checking your invite…</p>
    );
  } else {
    content = (
      <>
        <p style={{ marginBottom: 'var(--s4)' }}>
          This invite is for {invite.name} ({invite.email}). Choose a password to create your admin account.
        </p>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
          {/* Lets a password manager save the new password under the right address. */}
          <input type="email" autoComplete="username" value={invite.email} readOnly hidden />
          <div className="field">
            <label className="label" htmlFor="new-password">
              Password
            </label>
            <input
              id="new-password"
              className="input"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={isSubmitting}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="confirm-password">
              Confirm password
            </label>
            <input
              id="confirm-password"
              className="input"
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              disabled={isSubmitting}
            />
          </div>

          {error ? (
            <div className="notice" role="alert">
              {error}
            </div>
          ) : null}

          <button type="submit" className="button buttonPrimary" disabled={isSubmitting}>
            {isSubmitting ? 'Creating account…' : 'Create account'}
          </button>
        </form>
      </>
    );
  }

  return (
    <div style={{ maxWidth: 360, margin: '0 auto', padding: 'var(--s6) var(--s4)' }}>
      <div style={{ marginBottom: 'var(--s4)' }}>
        <p className="label" style={{ marginBottom: 'var(--s2)' }}>
          CoachFolio Admin
        </p>
        <h1>Accept your invite</h1>
      </div>
      {content}
    </div>
  );
}
