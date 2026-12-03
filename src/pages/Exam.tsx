import { useCallback, useEffect, useRef, useState } from 'react';
import { api, clock, isAnswered, MODE_NAMES } from '../api';
import { go, ThemeToggle } from '../App';
import { Explanation, QuestionCard } from '../components/QuestionCard';
import { Spinner } from '../components/Spinner';
import type { Answer, Attempt, AttemptSummary, Confidence, Question } from '../types';

const TICK_MS = 10_000;

export default function Exam({ id }: { id: number }) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [index, setIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState('');

  const indexRef = useRef(0);
  indexRef.current = index;
  const lastMark = useRef(Date.now()); // start of the time not yet reported for the current question
  const base = useRef({ sec: 0, at: Date.now() }); // exam clock as last confirmed by the server
  const leaving = useRef(false);

  const status = attempt?.status;
  const running = status === 'in_progress';

  const sync = useCallback(
    (s: AttemptSummary) => {
      base.current = { sec: s.elapsedSec, at: Date.now() };
      setElapsed(s.elapsedSec);
      if (s.status === 'finished') {
        leaving.current = true;
        go(`#/report/${id}`);
      } else setAttempt((a) => (a && a.status !== s.status ? { ...a, status: s.status } : a));
    },
    [id],
  );

  useEffect(() => {
    api
      .attempt(id)
      .then((a) => {
        if (a.status === 'finished') return go(`#/report/${id}`);
        setAttempt(a);
        setIndex(Math.min(a.currentIndex, a.total - 1));
        base.current = { sec: a.elapsedSec, at: Date.now() };
        setElapsed(a.elapsedSec);
        lastMark.current = Date.now();
      })
      .catch((e) => setError(e.message));
  }, [id]);

  /** Reports the time spent on a question since the last report, plus any change to it. */
  const send = useCallback(
    async (patch: object = {}, idx = indexRef.current) => {
      const now = Date.now();
      const dt = (now - lastMark.current) / 1000;
      lastMark.current = now;
      try {
        sync(await api.state(id, { index: idx, dt, ...patch }));
        setError('');
      } catch {
        setError('Could not save. Check that the simulator is still running; your next change will retry.');
      }
    },
    [id, sync],
  );

  const finish = useCallback(async () => {
    if (leaving.current) return;
    leaving.current = true;
    setConfirming(false);
    setFinishing(true);
    await send();
    try {
      await api.finish(id);
      go(`#/report/${id}`);
    } catch (e) {
      leaving.current = false;
      setFinishing(false);
      setError((e as Error).message);
    }
  }, [id, send]);

  // Clock display (1 s) and keep-alive signal to the server (10 s).
  useEffect(() => {
    if (!running) return;
    const second = setInterval(() => setElapsed(base.current.sec + (Date.now() - base.current.at) / 1000), 1000);
    const tick = setInterval(() => send(), TICK_MS);
    return () => {
      clearInterval(second);
      clearInterval(tick);
    };
  }, [running, send]);

  const limit = attempt?.timeLimitSec ?? 0;
  const remaining = limit - elapsed;
  useEffect(() => {
    if (running && limit > 0 && remaining <= 0) finish();
  }, [running, limit, remaining, finish]);

  const patchQuestion = (idx: number, patch: Partial<Question>) =>
    setAttempt((a) => a && { ...a, questions: a.questions.map((q) => (q.index === idx ? { ...q, ...patch } : q)) });

  const q = attempt?.questions[index];

  const answer = (a: Answer) => {
    patchQuestion(index, { answer: a });
    send({ answer: a });
  };
  const toggleFlag = useCallback(() => {
    if (!q) return;
    patchQuestion(q.index, { flagged: !q.flagged });
    send({ flagged: !q.flagged });
  }, [q, send]);
  const setConfidence = (c: Confidence) => {
    if (!q) return;
    const next = q.confidence === c ? null : c;
    patchQuestion(q.index, { confidence: next });
    send({ confidence: next });
  };
  const goTo = useCallback(
    (i: number) => {
      if (!attempt || i < 0 || i >= attempt.total || i === indexRef.current) return;
      send();
      setIndex(i);
    },
    [attempt, send],
  );
  const pause = useCallback(async () => {
    await send();
    try {
      sync(await api.pause(id));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id, send, sync]);
  const resume = async () => {
    try {
      const s = await api.resume(id);
      lastMark.current = Date.now();
      sync(s);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const check = async () => {
    if (!q) return;
    await send();
    try {
      patchQuestion(q.index, await api.check(id, q.index));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // Keyboard: arrows move, 1-9 pick an option, M marks, P pauses.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!running || confirming || finishing || !q || e.ctrlKey || e.metaKey || e.altKey) return;
      if (['SELECT', 'TEXTAREA'].includes(t.tagName) || (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text')) return;
      if (e.key === 'ArrowRight') goTo(q.index + 1);
      else if (e.key === 'ArrowLeft') goTo(q.index - 1);
      else if (e.key.toLowerCase() === 'm') toggleFlag();
      else if (e.key.toLowerCase() === 'p') pause();
      else if (/^[1-9]$/.test(e.key) && q.options && !q.revealed) {
        const o = q.options[Number(e.key) - 1];
        if (!o) return;
        if (q.type !== 'multiple_choice') return answer([o.id]);
        const set = new Set(q.answer ?? []);
        if (set.has(o.id)) set.delete(o.id);
        else set.add(o.id);
        answer(q.options.map((x) => x.id).filter((x) => set.has(x)));
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!attempt || !q) {
    return (
      <main className="page">
        {error ? (
          <>
            <p className="notice error-text" role="alert">{error}</p>
            <a href="#/">Back to exams</a>
          </>
        ) : (
          <Spinner page label="Loading your questions…" />
        )}
      </main>
    );
  }

  const answeredCount = attempt.questions.filter((x) => isAnswered(x.answer)).length;
  const flaggedCount = attempt.questions.filter((x) => x.flagged).length;
  const unanswered = attempt.total - answeredCount;
  const low = attempt.timed && remaining <= 300;
  const last = index === attempt.total - 1;
  const finishLabel = attempt.immediate ? 'Finish and see report' : 'Finish exam';

  if (finishing) {
    return (
      <main className="busy-screen">
        <Spinner page label={attempt.immediate ? 'Preparing your report…' : 'Grading your exam…'} />
      </main>
    );
  }

  if (status === 'paused') {
    return (
      <main className="pause-screen">
        <div>
          <h1>Exam paused</h1>
          <p>
            {attempt.timed
              ? `The clock is stopped with ${clock(remaining)} left.`
              : 'Your answers are saved.'}{' '}
            {answeredCount} of {attempt.total} questions answered.
          </p>
          <p className="muted">Questions stay hidden during the break. You can close this window and come back later.</p>
          <div className="row-actions center">
            <a className="btn ghost" href="#/">Leave for now</a>
            <button className="btn primary big" onClick={resume} autoFocus>Resume exam</button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="exam">
      <header className="exam-bar">
        <div className="exam-title">
          <strong>{MODE_NAMES[attempt.mode]}</strong>
          <span className="muted">{attempt.bankTitle}</span>
        </div>
        <div className={`timer ${low ? 'low' : ''}`} role="timer" aria-label={attempt.timed ? 'Time left' : 'Time spent'}>
          <span className="timer-label">{attempt.timed ? 'Time left' : 'Time spent'}</span>
          {clock(attempt.timed ? remaining : elapsed)}
        </div>
        <div className="row-actions">
          <ThemeToggle />
          <button className="btn ghost" onClick={pause} title="Shortcut: P">Take a break</button>
          <button className="btn primary" onClick={() => setConfirming(true)}>{finishLabel}</button>
        </div>
      </header>

      {error && <p className="notice error-text banner" role="alert">{error}</p>}

      <div className="exam-body">
        <main className="sheet">
          <div className="sheet-head">
            <h1>Question {index + 1} <span className="muted">of {attempt.total}</span></h1>
            <span className="chip">{q.category}</span>
          </div>

          <QuestionCard q={q} onAnswer={answer} />

          {q.revealed && (
            <>
              <p className={`verdict ${q.isCorrect ? 'ok' : 'ko'}`} role="status">
                {q.isCorrect ? 'Correct.' : isAnswered(q.answer) ? 'Not correct.' : 'Not answered.'}
              </p>
              <Explanation q={q} />
            </>
          )}

          <div className="sheet-tools">
            <div className="segmented" role="group" aria-label="How sure are you?">
              <button type="button" aria-pressed={q.confidence === 'sure'} disabled={q.revealed} onClick={() => setConfidence('sure')}>Sure</button>
              <button type="button" aria-pressed={q.confidence === 'unsure'} disabled={q.revealed} onClick={() => setConfidence('unsure')}>Not sure</button>
            </div>
            <button type="button" className={`btn ghost flag ${q.flagged ? 'on' : ''}`} aria-pressed={q.flagged} onClick={toggleFlag} title="Shortcut: M">
              {q.flagged ? 'Marked for review' : 'Mark for review'}
            </button>
          </div>

          <div className="sheet-nav">
            <button className="btn" disabled={index === 0} onClick={() => goTo(index - 1)}>Previous</button>
            {attempt.immediate && !q.revealed && (
              <button className="btn primary" disabled={!isAnswered(q.answer)} onClick={check}>Check answer</button>
            )}
            {last ? (
              <button className="btn" onClick={() => setConfirming(true)}>{finishLabel}</button>
            ) : (
              <button className={`btn ${attempt.immediate && !q.revealed ? '' : 'primary'}`} onClick={() => goTo(index + 1)}>Next</button>
            )}
          </div>
        </main>

        <aside className="answer-sheet" aria-label="Question navigator">
          <p className="small">
            <strong>{answeredCount}</strong> of {attempt.total} answered
            {flaggedCount > 0 && <>, <strong>{flaggedCount}</strong> marked</>}
          </p>
          <ol className="grid">
            {attempt.questions.map((x) => {
              const cls = [
                isAnswered(x.answer) ? 'answered' : '',
                x.flagged ? 'flagged' : '',
                x.revealed ? (x.isCorrect ? 'ok' : 'ko') : '',
              ].join(' ');
              const label = `Question ${x.index + 1}, ${isAnswered(x.answer) ? 'answered' : 'not answered'}${x.flagged ? ', marked for review' : ''}`;
              return (
                <li key={x.index}>
                  <button className={cls} aria-current={x.index === index ? 'true' : undefined} aria-label={label} onClick={() => goTo(x.index)}>
                    {x.index + 1}
                  </button>
                </li>
              );
            })}
          </ol>
          <ul className="legend small">
            <li><span className="dot answered" /> Answered</li>
            <li><span className="dot" /> Not answered</li>
            <li><span className="dot flagged" /> Marked for review</li>
          </ul>
          <p className="muted small keys">Keys: ← → move, 1–9 choose, M mark, P pause.</p>
        </aside>
      </div>

      {confirming && (
        <div className="modal-back" onClick={() => setConfirming(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="finish-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="finish-title">{finishLabel}?</h2>
            <p>
              {unanswered > 0
                ? `${unanswered} ${unanswered === 1 ? 'question is' : 'questions are'} not answered and will count as wrong.`
                : 'Every question is answered.'}
              {flaggedCount > 0 && ` ${flaggedCount} ${flaggedCount === 1 ? 'is' : 'are'} still marked for review.`}
              {attempt.timed && remaining > 0 && ` You have ${clock(remaining)} left.`}
            </p>
            <p className="muted">You cannot change answers after finishing.</p>
            <div className="row-actions end">
              <button className="btn" onClick={() => setConfirming(false)} autoFocus>Keep working</button>
              <button className="btn primary" onClick={finish}>{finishLabel}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
