import { useEffect, useState } from 'react';
import type { Answer, Question } from '../types';

const LETTERS = 'ABCDEFGHIJ';

/** Plain question text: blank lines split paragraphs, multi-line blocks are code, `x` is inline code. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((block, i) =>
        block.includes('\n') ? (
          <pre key={i} className="code">{block}</pre>
        ) : (
          <p key={i}>
            {block.split('`').map((part, j) => (j % 2 ? <code key={j}>{part}</code> : part))}
          </p>
        ),
      )}
    </>
  );
}

type Lang = 'en' | 'es';
const LANG_KEY = 'exam.explanationLang';
const LANG_EVENT = 'exam:lang';

/** Explanation language, shared by every explanation on the page and remembered. English by default. */
export function useExplanationLang(): [Lang, (l: Lang) => void] {
  const read = (): Lang => (localStorage.getItem(LANG_KEY) === 'es' ? 'es' : 'en');
  const [lang, setLang] = useState<Lang>(read);
  useEffect(() => {
    const sync = () => setLang(read());
    window.addEventListener(LANG_EVENT, sync);
    return () => window.removeEventListener(LANG_EVENT, sync);
  }, []);
  return [
    lang,
    (l) => {
      localStorage.setItem(LANG_KEY, l);
      window.dispatchEvent(new Event(LANG_EVENT));
    },
  ];
}

export function LangToggle() {
  const [lang, setLang] = useExplanationLang();
  return (
    <div className="segmented small" role="group" aria-label="Explanation language">
      <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
      <button type="button" aria-pressed={lang === 'es'} onClick={() => setLang('es')}>Español</button>
    </div>
  );
}

export function Explanation({ q }: { q: Question }) {
  const [lang] = useExplanationLang();
  return (
    <div className="explanation" lang={lang}>
      <div className="explanation-head">
        <strong>{lang === 'en' ? 'Explanation' : 'Explicación'}</strong>
        <LangToggle />
      </div>
      <p>{lang === 'en' ? q.explanation_en : q.explanation_es}</p>
    </div>
  );
}

interface Props {
  q: Question;
  onAnswer?: (a: Answer) => void;
}

/** Question text plus its answer area. Read-only (and marked) once the question is revealed. */
export function QuestionCard({ q, onAnswer }: Props) {
  const locked = q.revealed || !onAnswer;
  const picked = new Set(q.answer ?? []);

  let hint = '';
  if (q.type === 'multiple_choice') {
    hint = /all that apply/i.test(q.question) ? 'Select all that apply.' : `Select ${q.selectCount} options.`;
  } else if (q.type === 'matching') hint = 'Choose the match for each item.';

  return (
    <div className="question">
      <div className="question-text">
        <RichText text={q.question} />
      </div>
      {hint && <p className="hint">{hint}</p>}

      {q.type === 'matching' ? (
        <div className="matching">
          {q.lefts!.map((left, i) => {
            const mine = q.answer?.[i] ?? '';
            const right = q.revealed ? mine === q.correctRights![i] : null;
            return (
              <div key={i} className={`match-row ${right === true ? 'is-correct' : right === false ? 'is-wrong' : ''}`}>
                <label htmlFor={`m-${q.index}-${i}`}>{left}</label>
                <div>
                  <select
                    id={`m-${q.index}-${i}`}
                    value={mine}
                    disabled={locked}
                    onChange={(e) => {
                      const next = q.lefts!.map((_, j) => (j === i ? e.target.value || null : q.answer?.[j] ?? null));
                      onAnswer?.(next);
                    }}
                  >
                    <option value="">Choose…</option>
                    {q.rights!.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  {right === true && <span className="tag ok">Correct</span>}
                  {right === false && <span className="tag ko">Correct match: {q.correctRights![i]}</span>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="options" role={q.type === 'multiple_choice' ? 'group' : 'radiogroup'}>
          {q.options!.map((o, i) => {
            const multi = q.type === 'multiple_choice';
            const on = picked.has(o.id);
            const isRight = q.revealed && q.correct!.includes(o.id);
            const cls = ['option', multi ? 'multi' : '', on ? 'on' : '', locked ? 'locked' : ''];
            if (q.revealed) cls.push(isRight ? 'is-correct' : on ? 'is-wrong' : '');
            return (
              <label key={o.id} className={cls.join(' ')}>
                <input
                  type={multi ? 'checkbox' : 'radio'}
                  name={`q-${q.index}`}
                  checked={on}
                  disabled={locked}
                  onChange={() => {
                    if (!multi) return onAnswer?.([o.id]);
                    const next = new Set(picked);
                    if (on) next.delete(o.id);
                    else next.add(o.id);
                    onAnswer?.(q.options!.map((x) => x.id).filter((id) => next.has(id)));
                  }}
                />
                <span className="bubble" aria-hidden="true">{LETTERS[i]}</span>
                <span className="option-text">
                  {o.text}
                  {q.revealed && isRight && <span className="tag ok">{on ? 'Your answer, correct' : 'Correct answer'}</span>}
                  {q.revealed && !isRight && on && <span className="tag ko">Your answer</span>}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
