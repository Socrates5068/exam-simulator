import { useEffect, useMemo, useState } from 'react';
import { api, clock, dateTime, duration, isAnswered, MODE_NAMES, TYPE_NAMES } from '../api';
import { Explanation, LangToggle, QuestionCard } from '../components/QuestionCard';
import { Spinner } from '../components/Spinner';
import type { Group, Report } from '../types';

/** Horizontal bars with the value written out and a line at the pass mark. */
export function Bars({ groups, passMark, label }: { groups: Group[]; passMark: number; label?: (g: Group) => string }) {
  return (
    <ul className="bars">
      {groups.map((g) => (
        <li key={g.name}>
          <span className="bar-name">{label ? label(g) : g.name}</span>
          <span className="bar-track" aria-hidden="true">
            <span className={`bar-fill ${g.pct >= passMark ? 'ok' : 'ko'}`} style={{ width: `${g.pct}%` }} />
            <span className="bar-mark" style={{ left: `${passMark}%` }} />
          </span>
          <span className="bar-value">
            <strong>{Math.round(g.pct)}%</strong> <span className="muted">{g.correct}/{g.total}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

type Filter = 'missed' | 'unsure' | 'flagged' | 'all';

export default function ReportPage({ id }: { id: number }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('missed');

  useEffect(() => {
    api.report(id).then(setReport).catch((e) => setError(e.message));
  }, [id]);

  const counts = useMemo(() => {
    const qs = report?.questions ?? [];
    return {
      missed: qs.filter((q) => !q.isCorrect).length,
      unsure: qs.filter((q) => q.confidence === 'unsure').length,
      flagged: qs.filter((q) => q.flagged).length,
      all: qs.length,
    };
  }, [report]);

  if (!report) {
    return (
      error ? (
        <>
          <p className="notice error-text" role="alert">{error}</p>
          <a href="#/">Back to exams</a>
        </>
      ) : (
        <Spinner page label="Preparing your report…" />
      )
    );
  }

  const a = report.attempt;
  const c = report.confidence;
  const shown = report.questions.filter((q) =>
    filter === 'missed' ? !q.isCorrect : filter === 'unsure' ? q.confidence === 'unsure' : filter === 'flagged' ? q.flagged : true,
  );
  const filters: [Filter, string][] = [
    ['missed', 'Missed'],
    ['unsure', 'Not sure'],
    ['flagged', 'Marked'],
    ['all', 'All'],
  ];
  const toStudy = report.questions.filter((q) => !q.isCorrect || q.confidence === 'unsure').length;

  return (
    <div className="stack-lg">
      <section className={`result ${a.passed ? 'ok' : 'ko'}`}>
        <p className="muted">
          {MODE_NAMES[a.mode]} on {a.bankTitle}, {dateTime(a.finishedAt!)}
        </p>
        <h1>
          {Math.round(a.scorePct!)}% <span>{a.passed ? 'Passed' : 'Not passed'}</span>
        </h1>
        <p>
          {a.correct} of {a.total} correct. The pass mark is {a.passMark}%.
          {a.timedOut && ' Time ran out before you finished.'}
        </p>
        <dl className="facts">
          <div><dt>Wrong</dt><dd>{a.wrong}</dd></div>
          <div><dt>Not answered</dt><dd>{a.unanswered}</dd></div>
          <div><dt>Time used</dt><dd>{clock(a.elapsedSec)}{a.timeLimitSec > 0 && <span className="muted"> of {clock(a.timeLimitSec)}</span>}</dd></div>
          <div><dt>Average per question</dt><dd>{duration(a.avgTimeSec)}</dd></div>
          <div><dt>Answers changed</dt><dd>{a.changedAnswers}</dd></div>
        </dl>
      </section>

      <section className="export">
        <div>
          <h2>Take this to your study plan</h2>
          <p className="muted">
            {toStudy > 0
              ? `Export the ${toStudy} questions you missed or were not sure about, with your answers, the explanations and these statistics.`
              : 'Nothing to study from this attempt: every answer was right and sure.'}
          </p>
        </div>
        <div className="row-actions">
          <a className="btn primary" href={api.exportUrl(id, 'md')} download>Export as Markdown</a>
          <a className="btn" href={api.exportUrl(id, 'json')} download>Export as JSON</a>
        </div>
      </section>

      <section>
        <h2>By category</h2>
        <p className="muted small">Weakest first. The line marks the pass mark.</p>
        <Bars groups={report.byCategory} passMark={a.passMark} />
      </section>

      <div className="two-col">
        <section>
          <h2>By difficulty</h2>
          <Bars groups={report.byDifficulty} passMark={a.passMark} label={(g) => `Level ${g.name}`} />
        </section>
        <section>
          <h2>By question type</h2>
          <Bars groups={report.byType} passMark={a.passMark} label={(g) => TYPE_NAMES[g.name as keyof typeof TYPE_NAMES]} />
        </section>
      </div>

      <div className="two-col">
        <section>
          <h2>Confidence</h2>
          {c.unrated === a.total ? (
            <p className="muted">You did not rate any answer. Use "Sure" and "Not sure" during the exam to spot lucky guesses and misconceptions.</p>
          ) : (
            <table className="table">
              <thead>
                <tr><th></th><th>Correct</th><th>Wrong</th></tr>
              </thead>
              <tbody>
                <tr><th>Sure</th><td>{c.sureCorrect}</td><td className={c.sureWrong ? 'ko-text' : ''}>{c.sureWrong} {c.sureWrong > 0 && <span className="small">misconceptions</span>}</td></tr>
                <tr><th>Not sure</th><td className={c.unsureCorrect ? 'warn-text' : ''}>{c.unsureCorrect} {c.unsureCorrect > 0 && <span className="small">lucky guesses</span>}</td><td>{c.unsureWrong}</td></tr>
              </tbody>
            </table>
          )}
        </section>
        <section>
          <h2>Slowest questions</h2>
          <ol className="plain">
            {report.slowest.map((i) => {
              const q = report.questions[i];
              return (
                <li key={i}>
                  <a href={`#q${i + 1}`} onClick={() => setFilter('all')}>Question {i + 1}</a>
                  <span className="muted"> {duration(q.timeSec)}, {q.isCorrect ? 'correct' : 'missed'}, {q.category}</span>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      <section>
        <div className="review-head">
          <h2>Review</h2>
          <div className="segmented" role="group" aria-label="Questions to show">
            {filters.map(([f, name]) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {name} ({counts[f]})
              </button>
            ))}
          </div>
          <LangToggle />
        </div>
        {shown.length === 0 && <p className="muted">No questions in this group.</p>}
        {shown.map((q) => (
          <article key={q.index} id={`q${q.index + 1}`} className="review-item">
            <header>
              <h3>Question {q.index + 1}</h3>
              <span className={`tag ${q.isCorrect ? 'ok' : 'ko'}`}>{q.isCorrect ? 'Correct' : isAnswered(q.answer) ? 'Wrong' : 'Not answered'}</span>
              <span className="muted small">
                {q.category}, level {q.difficulty}, {duration(q.timeSec)}
                {q.confidence && `, ${q.confidence === 'sure' ? 'sure' : 'not sure'}`}
                {q.flagged && ', marked'}
              </span>
            </header>
            <QuestionCard q={q} />
            <Explanation q={q} />
          </article>
        ))}
      </section>
    </div>
  );
}
