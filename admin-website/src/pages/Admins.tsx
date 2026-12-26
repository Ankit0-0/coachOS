import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';

import { ApiError, adminAdminsApi, type AdminAccount, type AdminInvite, type IssuedInvite } from '../lib/api';

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function statusOf(admin: AdminAccount): string {
  if (admin.isSuperAdmin) return 'Super admin';
  return admin.deactivatedAt ? 'Deactivated' : 'Active';
}

/** `byStatus` is what each status means for the action that failed; responses carry no text. */
function messageFor(error: unknown, byStatus: Record<number, string>): string {
  if (error instanceof ApiError) {
    if (error.status === 503) return 'Invites aren’t set up on the server yet: ADMIN_APP_URL is missing.';
    if (error.status === 0) return error.message;
    const message = byStatus[error.status];
    if (message) return message;
  }
  return 'Something went wrong. Please try again.';
}

const INVITE_GONE = 'That invite was already accepted or cancelled.';

export function Admins() {
  const [admins, setAdmins] = useState<AdminAccount[] | null>(null);
  const [invites, setInvites] = useState<AdminInvite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [issued, setIssued] = useState<IssuedInvite | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const data = await adminAdminsApi.list();
    setAdmins(data.admins);
    setInvites(data.invites);
    return data;
  }, []);

  const loadPage = useCallback(() => {
    setError(null);
    load().catch(() => setError('Could not load admins.'));
  }, [load]);

  useEffect(loadPage, [loadPage]);

  /** Runs one change, then refreshes the lists whether or not it worked: a failure usually means they're stale. */
  const run = async (action: () => Promise<void>, describe: (error: unknown) => string) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(describe(caught));
    }
    await load().catch(() => setError((current) => current ?? 'Could not refresh the list.'));
    setIsBusy(false);
  };

  const handleInvite = async (event: FormEvent) => {
    event.preventDefault();
    const input = { name: name.trim(), email: email.trim().toLowerCase() };
    if (!input.name || !input.email) {
      setError('Enter a name and an email.');
      return;
    }
    // Both conflicts are a 409, so the list says which one it was.
    const hasOpenInvite = invites.some((invite) => invite.email === input.email && !invite.isExpired);
    setIssued(null);
    await run(
      async () => {
        setIssued(await adminAdminsApi.invite(input));
        setName('');
        setEmail('');
      },
      (caught) =>
        messageFor(caught, {
          400: 'Check the name and email. A name can be up to 100 characters.',
          409: hasOpenInvite
            ? 'That email already has a pending invite. Use New link below to replace it.'
            : 'That email already has a CoachFolio account or a pending invite.',
        }),
    );
  };

  const handleNewLink = (invite: AdminInvite) => {
    setIssued(null);
    return run(
      async () => setIssued(await adminAdminsApi.resendInvite(invite.id)),
      (caught) =>
        messageFor(caught, { 404: INVITE_GONE, 409: 'That email now has a CoachFolio account. Cancel this invite.' }),
    );
  };

  const handleCancel = (invite: AdminInvite) =>
    run(
      async () => {
        await adminAdminsApi.cancelInvite(invite.id);
        setIssued((current) => (current?.invite.id === invite.id ? null : current));
      },
      (caught) => messageFor(caught, { 404: INVITE_GONE }),
    );

  const handleSetActive = (admin: AdminAccount, active: boolean) => {
    setConfirmingId(null);
    return run(
      async () => {
        await (active ? adminAdminsApi.reactivate(admin.id) : adminAdminsApi.deactivate(admin.id));
      },
      (caught) =>
        messageFor(caught, {
          404: 'That admin no longer exists.',
          409: 'Super admins can’t be deactivated from the website.',
        }),
    );
  };

  return (
    <div className="page">
      <div className="pageHeader">
        <div className="pageHeaderText">
          <h1>Admins</h1>
          <p>Invite people to manage CoachFolio, or take their access away.</p>
        </div>
      </div>

      {error ? (
        <div className="notice" role="alert">
          {error}
        </div>
      ) : null}

      <section>
        <div className="sectionHeader">
          <h2>Invite an admin</h2>
        </div>
        <form onSubmit={handleInvite} className="filterBar" style={{ alignItems: 'flex-end' }}>
          <div className="field">
            <label className="label" htmlFor="invite-name">
              Name
            </label>
            <input
              id="invite-name"
              className="input"
              autoComplete="off"
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={isBusy}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="invite-email">
              Email
            </label>
            <input
              id="invite-email"
              className="input"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={isBusy}
            />
          </div>
          <button type="submit" className="button buttonPrimary" style={{ flex: 'none' }} disabled={isBusy}>
            Send invite
          </button>
        </form>
        {issued ? <InviteLink key={issued.inviteUrl} issued={issued} /> : null}
      </section>

      {admins ? (
        <>
          <section className="section">
            <div className="sectionHeader">
              <h2>Admins</h2>
            </div>
            {admins.length === 0 ? (
              <p className="empty">No admins yet.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Status</th>
                    <th>Added</th>
                    <th>Access</th>
                  </tr>
                </thead>
                <tbody>
                  {admins.map((admin) => (
                    <Fragment key={admin.id}>
                      <tr>
                        <td>{admin.name}</td>
                        <td className="secondary">{admin.email}</td>
                        <td>
                          <span className="status">{statusOf(admin)}</span>
                        </td>
                        <td className="secondary numeric">{formatDate(admin.createdAt)}</td>
                        <td>
                          {admin.isSuperAdmin ? (
                            <span className="muted">—</span>
                          ) : (
                            <button
                              type="button"
                              className="button buttonSmall"
                              disabled={isBusy || confirmingId === admin.id}
                              onClick={() =>
                                admin.deactivatedAt ? handleSetActive(admin, true) : setConfirmingId(admin.id)
                              }>
                              {admin.deactivatedAt ? 'Reactivate' : 'Deactivate'}
                            </button>
                          )}
                        </td>
                      </tr>
                      {confirmingId === admin.id ? (
                        <tr>
                          <td colSpan={5}>
                            <div className="buttonRow" style={{ justifyContent: 'flex-end' }}>
                              <span className="secondary">
                                {admin.name} will be signed out and won’t be able to sign in. You can undo this later.
                              </span>
                              <button
                                type="button"
                                className="button buttonSmall buttonPrimary"
                                disabled={isBusy}
                                onClick={() => handleSetActive(admin, false)}>
                                Deactivate
                              </button>
                              <button
                                type="button"
                                className="button buttonSmall"
                                disabled={isBusy}
                                onClick={() => setConfirmingId(null)}>
                                Keep access
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="section">
            <div className="sectionHeader">
              <h2>Pending invites</h2>
            </div>
            {invites.length === 0 ? (
              <p className="empty">No pending invites.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Expiry</th>
                    <th>Invite</th>
                  </tr>
                </thead>
                <tbody>
                  {invites.map((invite) => (
                    <tr key={invite.id}>
                      <td>{invite.name}</td>
                      <td className="secondary">{invite.email}</td>
                      <td className="secondary numeric">
                        {invite.isExpired ? 'Expired' : `Expires ${formatDateTime(invite.expiresAt)}`}
                      </td>
                      <td>
                        <div className="buttonRow" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="button buttonSmall"
                            disabled={isBusy}
                            onClick={() => handleNewLink(invite)}>
                            New link
                          </button>
                          <button
                            type="button"
                            className="button buttonSmall buttonQuiet"
                            disabled={isBusy}
                            onClick={() => handleCancel(invite)}>
                            Cancel invite
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : error ? (
        <button type="button" className="button" onClick={loadPage}>
          Try again
        </button>
      ) : (
        <p className="muted">Loading…</p>
      )}
    </div>
  );
}

/** The one time the link can be copied: the server keeps only a hash of it. */
function InviteLink({ issued }: { issued: IssuedInvite }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issued.inviteUrl);
      setCopyState('copied');
    } catch {
      // The browser refused clipboard access, so show the link to copy by hand.
      setCopyState('failed');
    }
  };

  return (
    <div className="notice" role="status">
      <p>
        {issued.emailSent
          ? `Invite sent to ${issued.invite.email}`
          : 'We couldn’t email this invite. Copy the link and send it yourself.'}
      </p>
      <div className="buttonRow" style={{ marginTop: 'var(--s2)' }}>
        <button type="button" className="button buttonSmall" onClick={copy}>
          {copyState === 'copied' ? 'Copied' : 'Copy link'}
        </button>
        <span className="muted">This link works once and expires in 48 hours. It won’t be shown again.</span>
      </div>
      {copyState === 'failed' ? (
        <input
          className="input"
          style={{ marginTop: 'var(--s2)' }}
          aria-label="Invite link"
          readOnly
          value={issued.inviteUrl}
          onFocus={(event) => event.target.select()}
        />
      ) : null}
    </div>
  );
}
