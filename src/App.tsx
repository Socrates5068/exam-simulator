import { useEffect, useState } from 'react';
import { api, SIGNED_OUT } from './api';
import { Spinner } from './components/Spinner';
import SignIn from './pages/SignIn';
import Home from './pages/Home';
import Exam from './pages/Exam';
import ReportPage from './pages/Report';
import History from './pages/History';

export const go = (hash: string) => {
  window.location.hash = hash;
};

/** Switches between light and dark; the choice is remembered. Starts from the system preference. */
export function ThemeToggle() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="btn ghost"
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem('exam.theme', next);
        } catch {
          /* the choice just won't be remembered */
        }
        setTheme(next);
      }}
    >
      {next === 'dark' ? 'Dark mode' : 'Light mode'}
    </button>
  );
}

export default function App() {
  const [hash, setHash] = useState(window.location.hash);
  const [auth, setAuth] = useState<'checking' | 'in' | 'out'>('checking');
  const [authRequired, setAuthRequired] = useState(false);

  useEffect(() => {
    api
      .session()
      .then((s) => {
        setAuthRequired(s.authRequired);
        setAuth(s.authenticated ? 'in' : 'out');
      })
      .catch(() => setAuth('in')); // pages show their own error if the server is down
    const onSignedOut = () => setAuth('out');
    window.addEventListener(SIGNED_OUT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT, onSignedOut);
  }, []);
  useEffect(() => {
    const on = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const [, page, arg] = hash.split('/');
  const id = Number(arg);

  if (auth === 'checking') {
    return (
      <main className="page">
        <Spinner page label="Loading…" />
      </main>
    );
  }
  if (auth === 'out') {
    return (
      <SignIn
        onSignedIn={() => {
          setAuthRequired(true);
          setAuth('in');
        }}
      />
    );
  }

  if (page === 'exam' && id) return <Exam key={id} id={id} />;

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true" />
          Exam Simulator
        </a>
        <nav>
          <a href="#/" aria-current={!page || page === '' ? 'page' : undefined}>Exams</a>
          <a href="#/history" aria-current={page === 'history' ? 'page' : undefined}>History</a>
          <ThemeToggle />
          {authRequired && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => api.signOut().finally(() => setAuth('out'))}
            >
              Sign out
            </button>
          )}
        </nav>
      </header>
      <main className="page">
        {page === 'report' && id ? <ReportPage key={id} id={id} /> : page === 'history' ? <History /> : <Home />}
      </main>
    </>
  );
}
