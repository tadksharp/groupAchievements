// Invite page: where a friend lands from a group-challenge invite link (/invite#<token>).
// The token is in the URL fragment, which the browser never sends to a server; it reaches the API in a POST body.
// Signed out: sign-in options. Signed in: a preview of the challenge and a Join button.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { isInviteToken, savePendingInvite, takePendingInvite } from '../lib/pendingInvite.js';

const INVALID_MESSAGE = 'This invite link is no longer valid';

export default function Invite() {
  const { user, loading, loginDemo, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // useLocation re-renders on a hash change, so a new link pasted into the same tab is picked up.
  const token = location.hash.slice(1);
  const tokenOk = isInviteToken(token);

  // preview: { status: 'loading' | 'ready' | 'error', data, message }
  const [preview, setPreview] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0); // "Try again" adds one, which runs the preview effect again
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState(null);

  const signedIn = Boolean(user);

  useEffect(() => {
    if (!signedIn || !tokenOk) return undefined;
    let ignore = false; // set when the token changes or the page unmounts, so a late answer is dropped
    setPreview({ status: 'loading' });
    setJoinError(null);
    api('/invites/preview', { method: 'POST', body: { token } })
      .then((data) => {
        if (!ignore) setPreview({ status: 'ready', data });
      })
      .catch((err) => {
        if (ignore) return;
        if (err.status === 401) refresh(); // session expired: user becomes null and the sign-in view shows
        setPreview({ status: 'error', message: err.message, httpStatus: err.status });
      });
    return () => {
      ignore = true;
    };
  }, [signedIn, tokenOk, token, refresh, attempt]);

  async function handleJoin() {
    setJoining(true);
    setJoinError(null);
    try {
      const { challengeId } = await api('/invites/accept', { method: 'POST', body: { token } });
      navigate(`/challenges/${challengeId}?tab=members`);
    } catch (err) {
      if (err.status === 401) refresh();
      setJoinError(err.message);
      setJoining(false);
    }
  }

  async function handleDemo() {
    setDemoBusy(true);
    setDemoError(null);
    try {
      await loginDemo();
      takePendingInvite(); // nothing should be left to bounce back here later; the page now shows its signed-in view
    } catch (err) {
      setDemoError(err.message);
    }
    setDemoBusy(false);
  }

  if (loading) return <p role="status">Loading…</p>;

  if (!tokenOk) {
    return (
      <section>
        <h1 className="page-title">Invite link</h1>
        <p className="error" role="alert">{INVALID_MESSAGE}</p>
        <p><Link to={signedIn ? '/challenges' : '/'}>{signedIn ? 'Browse challenges' : 'Go to the home page'}</Link></p>
      </section>
    );
  }

  if (!signedIn) {
    return (
      <section>
        <h1 className="page-title">You have been invited to a challenge</h1>
        <div className="card invite-card">
          <p>Sign in to join.</p>
          <div className="button-row">
            {/* A plain link: OpenID sends the whole browser to Steam. The token is stored first so Layout can bring us back. */}
            <a className="button" href="/api/auth/steam" onClick={() => savePendingInvite(token)}>Sign in with Steam</a>
            <button type="button" className="secondary" onClick={handleDemo} disabled={demoBusy}>
              Try the demo account
            </button>
          </div>
          {demoError && <p className="error" role="alert">{demoError}</p>}
        </div>
      </section>
    );
  }

  if (preview.status === 'loading') return <p role="status">Loading invite…</p>;

  if (preview.status === 'error') {
    return (
      <section>
        <h1 className="page-title">Invite link</h1>
        <p className="error" role="alert">{preview.message}</p>
        {/* 404 means the link is dead for good and 401 means the sign-in view takes over; anything else may work on a retry. */}
        {preview.httpStatus !== 404 && preview.httpStatus !== 401 && (
          <p><button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>
        )}
        <p><Link to="/challenges">Browse challenges</Link></p>
      </section>
    );
  }

  const { challenge, alreadyJoined } = preview.data;
  const challengePath = `/challenges/${challenge.id}?tab=members`;

  return (
    <section>
      <h1 className="page-title">You have been invited to a challenge</h1>
      <div className="card invite-card">
        <h2 className="invite-challenge-name">{challenge.name}</h2>
        <p className="muted">by {challenge.creatorName}</p>
        {challenge.quote && <p className="invite-quote">{challenge.quote}</p>}
        <p className="muted">
          {challenge.itemCount} {challenge.itemCount === 1 ? 'achievement' : 'achievements'} · {challenge.participantCount} joined
        </p>
        {alreadyJoined ? (
          <>
            <p>You are already a member.</p>
            <div className="button-row">
              <Link className="button" to={challengePath}>Open challenge</Link>
            </div>
          </>
        ) : (
          <>
            <p className="muted">Members can see your name and progress.</p>
            <div className="button-row">
              <button type="button" onClick={handleJoin} disabled={joining}>
                {joining ? 'Joining…' : 'Join challenge'}
              </button>
            </div>
            {joinError && <p className="error" role="alert">{joinError}</p>}
          </>
        )}
      </div>
    </section>
  );
}
