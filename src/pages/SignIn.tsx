import { useState } from 'react';
import { api } from '../api';
import { Spinner } from '../components/Spinner';

export default function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError('');
    try {
      await api.signIn(password);
      onSignedIn();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="signin">
      <form onSubmit={submit}>
        <span className="brand-mark big" aria-hidden="true" />
        <h1>Exam Simulator</h1>
        <label className="field" htmlFor="password">
          <span>Access password</span>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'signin-error' : undefined}
          />
        </label>
        {error && (
          <p id="signin-error" className="error-text small" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary big" disabled={busy || !password}>
          {busy ? <Spinner label="Signing in…" /> : 'Sign in'}
        </button>
        <p className="muted small">You stay signed in on this device for 30 days.</p>
      </form>
    </main>
  );
}
