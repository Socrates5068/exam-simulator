import { useEffect, useState } from 'react';
import { api, clock, dateTime, MODE_NAMES } from '../api';
import { Spinner } from '../components/Spinner';
import type { AttemptSummary, Bank, Stats } from '../types';
import { Bars } from './Report';

/** Score of each timed exam in order, with the pass mark of the latest one as a reference line. */
function Trend({ attempts }: { attempts: AttemptSummary[] }) {
  const W = 640, H = 200, L = 36, R = 44, T = 14, B = 26;
  const x = (i: number) => (attempts.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (attempts.length - 1));
  const y = (p: number) => T + ((100 - p) * (H - T - B)) / 100;
  const pass = attempts[attempts.length - 1].passMark;
  return (
    <svg className="trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Scores of ${attempts.length} timed exams: ${attempts.map((a) => Math.round(a.scorePct!) + '%').join(', ')}. Pass mark ${pass}%.`}>
      {[0, 50, 100].map((p) => (
        <g key={p}>
          <line x1={L} x2={W - R} y1={y(p)} y2={y(p)} className="grid-line" />
          <text x={L - 8} y={y(p) + 4} textAnchor="end">{p}%</text>
        </g>
      ))}
      <line x1={L} x2={W - R} y1={y(pass)} y2={y(pass)} className="pass-line" />
      <text x={W - R + 6} y={y(pass) + 4}>Pass</text>
      <polyline points={attempts.map((a, i) => `${x(i)},${y(a.scorePct!)}`).join(' ')} className="trend-line" />
      {attempts.map((a, i) => (
        <g key={a.id}>
          <circle cx={x(i)} cy={y(a.scorePct!)} r={5} className={a.passed ? 'pt ok' : 'pt ko'}>
            <title>{`${dateTime(a.finishedAt!)}: ${a.scorePct}%`}</title>
          </circle>
          {(attempts.length <= 12 || i === attempts.length - 1) && (
            <text x={x(i)} y={y(a.scorePct!) - 10} textAnchor="middle" className="pt-label">{Math.round(a.scorePct!)}</text>
          )}
          <text x={x(i)} y={H - 8} textAnchor="middle">{attempts.length <= 20 || i % 5 === 0 ? i + 1 : ''}</text>
        </g>
      ))}
    </svg>
  );
}

export default function History() {
  const [banks, setBanks] = useState<Bank[]>([]);
  const [bankId, setBankId] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');

  const load = (b: string) => api.stats(b || undefined).then(setStats).catch((e) => setError(e.message));
  useEffect(() => {
    api.banks().then(setBanks).catch(() => {});
  }, []);
  useEffect(() => {
    load(bankId);
  }, [bankId]);

  async function remove(id: number) {
    if (!window.confirm('Delete this attempt from your history?')) return;
    await api.remove(id);
    load(bankId);
  }

  if (!stats) return error ? <p className="notice error-text" role="alert">{error}</p> : <Spinner page label="Loading history…" />;

  const timed = stats.attempts.filter((a) => a.timed);
  const best = timed.length ? Math.max(...timed.map((a) => a.scorePct!)) : null;
  const passMark = stats.attempts.length ? stats.attempts[stats.attempts.length - 1].passMark : 70;

  return (
    <div className="stack-lg">
      <div className="review-head">
        <h1>History</h1>
        <label className="field inline">
          <span>Question bank</span>
          <select value={bankId} onChange={(e) => setBankId(e.target.value)}>
            <option value="">All banks</option>
            {banks.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
          </select>
        </label>
      </div>

      {stats.attempts.length === 0 ? (
        <p className="notice">No finished attempts yet. <a href="#/">Set up an exam</a> and your results will be kept here.</p>
      ) : (
        <>
          <section>
            <h2>Exam scores over time</h2>
            {timed.length === 0 ? (
              <p className="muted">Only practice so far. Full and partial exams are plotted here.</p>
            ) : (
              <>
                <p className="muted small">
                  {timed.length} timed {timed.length === 1 ? 'exam' : 'exams'}, {timed.filter((a) => a.passed).length} passed, best score {Math.round(best!)}%.
                </p>
                <Trend attempts={timed} />
              </>
            )}
          </section>

          <div className="two-col">
            <section>
              <h2>Accuracy by category, all attempts</h2>
              <p className="muted small">Weakest first.</p>
              <Bars groups={stats.categories} passMark={passMark} />
            </section>
            <section>
              <h2>Most missed questions</h2>
              {stats.missed.length === 0 ? (
                <p className="muted">No missed questions.</p>
              ) : (
                <ol className="plain missed">
                  {stats.missed.map((m) => (
                    <li key={m.bankId + m.qid}>
                      <span>{m.question.split('\n')[0]}</span>
                      <span className="muted small">Missed {m.wrong} of {m.seen} times, {m.category}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <section>
            <h2>Attempts</h2>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Date</th><th>Bank</th><th>Mode</th><th>Score</th><th>Result</th><th>Time</th><th><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {[...stats.attempts].reverse().map((a) => (
                    <tr key={a.id}>
                      <td>{dateTime(a.finishedAt!)}</td>
                      <td>{a.bankTitle}</td>
                      <td>{MODE_NAMES[a.mode]}</td>
                      <td><strong>{Math.round(a.scorePct!)}%</strong> <span className="muted">{a.correct}/{a.total}</span></td>
                      <td><span className={`tag ${a.passed ? 'ok' : 'ko'}`}>{a.passed ? 'Passed' : 'Not passed'}</span></td>
                      <td>{clock(a.elapsedSec)}</td>
                      <td>
                        <div className="row-actions end nowrap">
                          <a className="btn small" href={`#/report/${a.id}`}>Open report</a>
                          <button className="btn ghost small" onClick={() => remove(a.id)}>Delete</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
