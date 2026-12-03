import { useEffect, useMemo, useState } from 'react';
import { api, clock, dateTime, MODE_NAMES } from '../api';
import { go } from '../App';
import { Spinner } from '../components/Spinner';
import type { AttemptSummary, Bank, Mode } from '../types';

const PASS_KEY = 'exam.passMark';

const MODE_HELP: Record<Mode, string> = {
  full: 'Timed, like the real certification. Explanations appear when you finish.',
  partial: 'Half the questions, taken from the hardest half of the bank, in half the time.',
  practice: 'No clock. Check each answer and read its explanation right away.',
  retry: 'Only questions you missed or were not sure about in earlier attempts.',
};

export default function Home() {
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [open, setOpen] = useState<AttemptSummary[]>([]);
  const [bankId, setBankId] = useState('');
  const [mode, setMode] = useState<Mode>('full');
  const [count, setCount] = useState(70);
  const [minutes, setMinutes] = useState(110);
  const [practiceCount, setPracticeCount] = useState(20);
  const [cats, setCats] = useState<string[]>([]);
  const [passMark, setPassMark] = useState(() => Number(localStorage.getItem(PASS_KEY)) || 70);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    Promise.all([api.banks(), api.attempts()])
      .then(([b, a]) => {
        setBanks(b);
        setOpen(a.filter((x) => x.status !== 'finished'));
        setBankId((cur) => cur || b.find((x) => !x.errors.length)?.id || '');
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const bank = banks?.find((b) => b.id === bankId);
  useEffect(() => setCats([]), [bankId]);

  const maxFull = bank ? Math.min(80, bank.total) : 80;
  const minFull = bank ? Math.min(60, bank.total) : 60;
  const fullCount = Math.min(Math.max(count, minFull), maxFull);
  const practicePool = useMemo(() => {
    if (!bank) return 0;
    return cats.length ? bank.categories.filter((c) => cats.includes(c.name)).reduce((s, c) => s + c.count, 0) : bank.total;
  }, [bank, cats]);

  async function start() {
    if (!bank) return;
    setBusy(true);
    setError('');
    localStorage.setItem(PASS_KEY, String(passMark));
    try {
      const { id } = await api.create({
        bankId: bank.id,
        mode,
        passMark,
        minutes,
        count: mode === 'practice' ? Math.min(practiceCount, practicePool) : mode === 'retry' ? bank.toReview : fullCount,
        categories: mode === 'practice' ? cats : undefined,
      });
      go(`#/exam/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function discard(id: number) {
    if (!window.confirm('Discard this attempt? Its answers will be deleted.')) return;
    await api.remove(id);
    load();
  }

  if (!banks) return error ? <p className="notice error-text" role="alert">{error}</p> : <Spinner page label="Loading question banks…" />;

  const busyLabel = mode === 'practice' ? 'Preparing practice…' : mode === 'retry' ? 'Preparing review…' : 'Preparing exam…';
  const startLabel = mode === 'practice' ? 'Start practice' : mode === 'retry' ? 'Start review' : 'Start exam';
  const canStart = bank && !bank.errors.length && !(mode === 'retry' && bank.toReview === 0) && !busy;

  return (
    <div className="stack-lg">
      {open.length > 0 && (
        <section>
          <h2>Continue where you left off</h2>
          <ul className="rows">
            {open.map((a) => (
              <li key={a.id} className="row">
                <div>
                  <strong>{MODE_NAMES[a.mode]}</strong>
                  <span className="muted"> on {a.bankTitle}</span>
                  <div className="muted small">
                    Started {dateTime(a.createdAt)}. {a.answered} of {a.total} answered
                    {a.timed && `, ${clock(a.timeLimitSec - a.elapsedSec)} left on the clock`}.
                  </div>
                </div>
                <div className="row-actions">
                  <button className="btn ghost" onClick={() => discard(a.id)}>Discard</button>
                  <button className="btn primary" onClick={() => go(`#/exam/${a.id}`)}>Continue</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h1>Set up an exam</h1>

        <h3 id="bank-label">Question bank</h3>
        {banks.length === 0 && (
          <p className="notice">No question banks found. Add a JSON file to the <code>question-bank</code> folder and reload.</p>
        )}
        <div className="choices" role="radiogroup" aria-labelledby="bank-label">
          {banks.map((b) => (
            <label key={b.id} className={`choice ${b.id === bankId ? 'on' : ''} ${b.errors.length ? 'disabled' : ''}`}>
              <input type="radio" name="bank" checked={b.id === bankId} disabled={b.errors.length > 0} onChange={() => setBankId(b.id)} />
              <span className="bubble" aria-hidden="true" />
              <span>
                <strong>{b.title}</strong>
                {b.errors.length ? (
                  <span className="small error-text">
                    {b.file} cannot be used: {b.errors[0]}
                    {b.errors.length > 1 && ` (and ${b.errors.length - 1} more; run "npm run validate")`}
                  </span>
                ) : (
                  <span className="muted small">
                    {b.total} questions in {b.categories.length} categories
                    {b.toReview > 0 && `, ${b.toReview} to review`}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>

        <h3 id="mode-label">Mode</h3>
        <div className="choices cols" role="radiogroup" aria-labelledby="mode-label">
          {(Object.keys(MODE_NAMES) as Mode[]).map((m) => (
            <label key={m} className={`choice ${m === mode ? 'on' : ''}`}>
              <input type="radio" name="mode" checked={m === mode} onChange={() => setMode(m)} />
              <span className="bubble" aria-hidden="true" />
              <span>
                <strong>{MODE_NAMES[m]}</strong>
                <span className="muted small">{MODE_HELP[m]}</span>
              </span>
            </label>
          ))}
        </div>

        {bank && !bank.errors.length && (
          <div className="settings">
            {(mode === 'full' || mode === 'partial') && (
              <>
                <label className="field">
                  <span>Questions in the full exam: <strong>{fullCount}</strong></span>
                  <input type="range" min={minFull} max={maxFull} value={fullCount} disabled={minFull === maxFull} onChange={(e) => setCount(+e.target.value)} />
                </label>
                <label className="field">
                  <span>Time for the full exam: <strong>{minutes} min</strong></span>
                  <input type="range" min={100} max={120} step={5} value={minutes} onChange={(e) => setMinutes(+e.target.value)} />
                </label>
                {mode === 'partial' && (
                  <p className="notice">
                    This partial exam has <strong>{Math.round(fullCount / 2)} questions</strong> and <strong>{Math.round(minutes / 2)} minutes</strong>.
                    Questions you missed before count as harder.
                  </p>
                )}
              </>
            )}
            {mode === 'practice' && (
              <>
                <fieldset className="field">
                  <legend>Categories (none selected means all)</legend>
                  <div className="checks">
                    {bank.categories.map((c) => (
                      <label key={c.name}>
                        <input
                          type="checkbox"
                          checked={cats.includes(c.name)}
                          onChange={(e) => setCats(e.target.checked ? [...cats, c.name] : cats.filter((x) => x !== c.name))}
                        />
                        {c.name} <span className="muted">({c.count})</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="field">
                  <span>Questions: <strong>{Math.min(practiceCount, practicePool)}</strong> of {practicePool} available</span>
                  <input type="range" min={1} max={practicePool} value={Math.min(practiceCount, practicePool)} onChange={(e) => setPracticeCount(+e.target.value)} />
                </label>
              </>
            )}
            {mode === 'retry' && (
              <p className="notice">
                {bank.toReview > 0
                  ? `${bank.toReview} questions are waiting: the ones you last answered wrong, left blank, or marked "Not sure". A question leaves this list when you answer it correctly and sure.`
                  : 'Nothing to review yet. Finish an exam on this bank first.'}
              </p>
            )}
            <label className="field inline">
              <span>Pass mark</span>
              <input type="number" min={1} max={100} value={passMark} onChange={(e) => setPassMark(Math.min(100, Math.max(1, +e.target.value || 1)))} />
              <span>%</span>
            </label>
          </div>
        )}

        {error && <p className="notice error-text" role="alert">{error}</p>}
        <button className="btn primary big" disabled={!canStart} onClick={start}>
          {busy ? <Spinner label={busyLabel} /> : startLabel}
        </button>
      </section>
    </div>
  );
}
