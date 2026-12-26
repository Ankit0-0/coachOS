import { useState, type FormEvent } from 'react';

import { ApiError, authApi } from '../lib/api';

const MIN_PASSWORD_LENGTH = 8;

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'That code is wrong or has expired. Check it, or ask for a new one.';
    if (error.status === 429) return 'Too many attempts. Wait a few minutes and try again.';
    if (error.status === 0) return error.message;
  }
  return 'Something went wrong. Please try again.';
}

type Props = {
  initialEmail: string;
  onBack: () => void;
  onDone: (email: string) => void;
};

/** Two steps: ask for a code by email, then set a new password with it. */
export function ForgotPassword({ initialEmail, onBack, onDone }: Props) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (action: () => Promise<void>) => {
    try {
      setIsSubmitting(true);
      setError(null);
      await action();
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmail = async (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) {
      setError('Enter your email.');
      return;
    }
    await submit(async () => {
      await authApi.forgotPassword(address);
      setEmail(address);
      setStep('code');
    });
  };

  const handleReset = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim()) {
      setError('Enter the code from the email.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for the new password.`);
      return;
    }
    await submit(async () => {
      await authApi.resetPassword({ email, code: code.trim(), newPassword: password });
      onDone(email);
    });
  };

  return (
    <div style={{ maxWidth: 360, margin: '0 auto', padding: 'var(--s6) var(--s4)' }}>
      <div style={{ marginBottom: 'var(--s5)' }}>
        <p className="label" style={{ marginBottom: 'var(--s2)' }}>
          CoachFolio Admin
        </p>
        <h1>Reset password</h1>
        <p style={{ marginTop: 'var(--s2)' }}>
          {step === 'email'
            ? 'We’ll email you a code to set a new password.'
            : `If ${email} has an account, a code is on its way. It expires in 15 minutes.`}
        </p>
      </div>

      <form
        onSubmit={step === 'email' ? handleEmail : handleReset}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
        {step === 'email' ? (
          <div className="field">
            <label className="label" htmlFor="reset-email">
              Email
            </label>
            <input
              id="reset-email"
              className="input"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={isSubmitting}
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label className="label" htmlFor="reset-code">
                Code
              </label>
              <input
                id="reset-code"
                className="input"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                disabled={isSubmitting}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="reset-password">
                New password
              </label>
              <input
                id="reset-password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={isSubmitting}
              />
            </div>
          </>
        )}

        {error ? (
          <div className="notice" role="alert">
            {error}
          </div>
        ) : null}

        <button type="submit" className="button buttonPrimary" disabled={isSubmitting}>
          {step === 'email' ? (isSubmitting ? 'Sending…' : 'Send code') : isSubmitting ? 'Saving…' : 'Change password'}
        </button>
        {step === 'code' ? (
          <button
            type="button"
            className="rowLink"
            disabled={isSubmitting}
            onClick={() => {
              setCode('');
              setError(null);
              setStep('email');
            }}>
            Ask for a new code
          </button>
        ) : null}
        <button type="button" className="rowLink" disabled={isSubmitting} onClick={onBack}>
          Back to sign in
        </button>
      </form>
    </div>
  );
}
