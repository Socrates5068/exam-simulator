// Exam simulator API. Runtime-neutral: the local server (server/index.js) and the
// Vercel function (api/index.js) both call createApp() and pass it Node's req/res.
import crypto from 'node:crypto';
import { loadBanks } from './banks.js';

// A gap longer than this between two signals from the browser means the tab was
// closed or asleep: that time is not charged to the exam clock.
const AWAY_MS = 90_000;
const SESSION_COOKIE = 'exam_session';
const SESSION_DAYS = 30;

const MODES = {
  full: { timed: true, immediate: false },
  partial: { timed: true, immediate: false },
  practice: { timed: false, immediate: true },
  retry: { timed: false, immediate: true },
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

// ---------- helpers ----------

const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round1 = (n) => Math.round(n * 10) / 10;
const pct = (part, whole) => (whole ? round1((part / whole) * 100) : 0);
const placeholders = (n) => Array(n).fill('?').join(', ');

// "All of the above"-style options stay at the end when shuffling.
const PINNED = /^(all|none|both|neither)\b|\bof the above\b/i;
// Options that point at other options by letter: keep the original order.
const LETTER_REF = /\b(options?|answers?) [a-f]\b|\b[a-f] (and|&|or) [a-f]\b/i;

/** How a question's answers were laid out, to compare one attempt with the next. */
const layoutOf = (snap) =>
  (snap.type === 'matching' ? [...snap.lefts, '|', ...snap.rights] : snap.options.map((o) => o.id)).join('\u0001');

function shuffledSnapshot(q) {
  const base = {
    qid: String(q.id), category: q.category, type: q.type, difficulty: q.difficulty ?? 3,
    question: q.question, explanation_en: q.explanation_en, explanation_es: q.explanation_es,
  };
  if (q.type === 'matching') {
    const pairs = shuffle(q.pairs);
    return {
      ...base,
      lefts: pairs.map((p) => p.left),
      correctRights: pairs.map((p) => p.right),
      rights: shuffle([...new Set(pairs.map((p) => p.right))]),
    };
  }
  let options = q.options.map((o) => ({ id: String(o.id), text: o.text }));
  if (q.type !== 'true_false' && !options.some((o) => LETTER_REF.test(o.text))) {
    options = [...shuffle(options.filter((o) => !PINNED.test(o.text))), ...options.filter((o) => PINNED.test(o.text))];
  }
  return { ...base, options, correct: q.correct_answers.map(String), selectCount: q.correct_answers.length };
}

/**
 * Frozen copy of a bank question as it will be shown in one attempt. Answers are
 * shuffled, and reshuffled if they come out in the same order as last time.
 */
function snapshot(q, previousLayout) {
  let snap = shuffledSnapshot(q);
  for (let i = 0; i < 20 && previousLayout && layoutOf(snap) === previousLayout; i++) snap = shuffledSnapshot(q);
  return snap;
}

const isAnswered = (a) => Array.isArray(a) && a.some((x) => x !== null && x !== undefined && x !== '');

function grade(s, a) {
  if (!isAnswered(a)) return 0;
  if (s.type === 'matching') return s.correctRights.every((r, i) => a[i] === r) ? 1 : 0;
  const picked = new Set(a);
  return picked.size === s.correct.length && s.correct.every((c) => picked.has(c)) ? 1 : 0;
}

const needsReview = (h) => Boolean(h) && (h.lastOk === 0 || h.lastConf === 'unsure');

/** Random sample of n questions keeping each category's share of the bank. */
function stratified(questions, n) {
  if (n >= questions.length) return shuffle(questions);
  const groups = new Map();
  for (const q of questions) groups.set(q.category, [...(groups.get(q.category) || []), q]);
  const quotas = [...groups].map(([cat, list]) => {
    const exact = (n * list.length) / questions.length;
    return { cat, list: shuffle(list), take: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = n - quotas.reduce((s, g) => s + g.take, 0);
  for (const g of [...quotas].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    if (g.take < g.list.length) {
      g.take++;
      left--;
    }
  }
  return shuffle(quotas.flatMap((g) => g.list.slice(0, g.take)));
}

function summary(att) {
  return {
    id: att.id, bankId: att.bank_id, bankTitle: att.bank_title, mode: att.mode, status: att.status,
    timed: MODES[att.mode].timed, immediate: MODES[att.mode].immediate,
    createdAt: att.created_at, finishedAt: att.finished_at,
    timeLimitSec: att.time_limit_sec,
    elapsedSec: Math.round(att.time_limit_sec > 0 ? Math.min(att.elapsed_sec, att.time_limit_sec) : att.elapsed_sec),
    passMark: att.pass_mark, total: att.total, correct: att.correct_count, scorePct: att.score_pct,
    passed: att.status === 'finished' ? att.score_pct >= att.pass_mark : null,
    timedOut: Boolean(att.timed_out), currentIndex: att.current_idx,
  };
}

/** Questions as the browser may see them: answers and explanations only once revealed. */
function questionViews(att, rows) {
  const snaps = JSON.parse(att.questions_json);
  return rows.map((r) => {
    const s = snaps[r.idx];
    const revealed = att.status === 'finished' || Boolean(r.checked);
    const view = {
      index: r.idx, qid: s.qid, category: s.category, type: s.type, difficulty: s.difficulty, question: s.question,
      options: s.options, selectCount: s.selectCount, lefts: s.lefts, rights: s.rights,
      answer: r.answer_json ? JSON.parse(r.answer_json) : null,
      flagged: Boolean(r.flagged), confidence: r.confidence, checked: Boolean(r.checked),
      timeSec: Math.round(r.time_sec), changes: r.changes, revealed,
    };
    if (revealed) {
      Object.assign(view, {
        isCorrect: Boolean(r.is_correct), correct: s.correct, correctRights: s.correctRights,
        explanation_en: s.explanation_en, explanation_es: s.explanation_es,
      });
    }
    return view;
  });
}

function groupBy(questions, keyOf, order) {
  const map = new Map();
  for (const q of questions) {
    const key = keyOf(q);
    const g = map.get(key) || { name: key, total: 0, correct: 0, time: 0 };
    g.total++;
    g.correct += q.isCorrect ? 1 : 0;
    g.time += q.timeSec;
    map.set(key, g);
  }
  const list = [...map.values()].map((g) => ({
    name: g.name, total: g.total, correct: g.correct, pct: pct(g.correct, g.total), avgTimeSec: Math.round(g.time / g.total),
  }));
  return order ? list.sort(order) : list;
}

const LETTERS = 'ABCDEFGHIJ';
const TYPE_NAMES = { single_choice: 'Single choice', true_false: 'True / False', multiple_choice: 'Multiple choice', matching: 'Matching' };
const MODE_NAMES = { full: 'Full exam', partial: 'Partial exam', practice: 'Practice', retry: 'Review of missed questions' };
const mmss = (sec) => `${Math.floor(sec / 60)}m ${String(Math.round(sec % 60)).padStart(2, '0')}s`;

/** Questions worth studying: wrong, unanswered, or right without being sure. */
function studyItems(report) {
  return report.questions.filter((q) => !q.isCorrect || q.confidence === 'unsure').map((q) => {
    const item = {
      number: q.index + 1, questionId: q.qid, category: q.category, type: q.type, difficulty: q.difficulty,
      result: q.isCorrect ? 'correct_but_unsure' : isAnswered(q.answer) ? 'wrong' : 'unanswered',
      confidence: q.confidence, timeSec: q.timeSec, answerChanges: q.changes, question: q.question,
      explanation_en: q.explanation_en, explanation_es: q.explanation_es,
    };
    if (q.type === 'matching') {
      item.pairs = q.lefts.map((left, i) => ({ left, yourAnswer: q.answer?.[i] ?? null, correctAnswer: q.correctRights[i] }));
    } else {
      const picked = new Set(q.answer || []);
      item.options = q.options.map((o, i) => ({
        letter: LETTERS[i], text: o.text, correct: q.correct.includes(o.id), selected: picked.has(o.id),
      }));
    }
    return item;
  });
}

function exportJson(report) {
  const a = report.attempt;
  return {
    exportedAt: new Date().toISOString(),
    attempt: {
      id: a.id, bank: a.bankTitle, mode: a.mode, date: new Date(a.finishedAt).toISOString(),
      scorePct: a.scorePct, passMark: a.passMark, passed: a.passed, total: a.total, correct: a.correct,
      wrong: a.wrong, unanswered: a.unanswered, timeUsedSec: a.elapsedSec, timeLimitSec: a.timeLimitSec,
    },
    byCategory: report.byCategory, byDifficulty: report.byDifficulty, confidence: report.confidence,
    questionsToStudy: studyItems(report),
  };
}

function exportMarkdown(report) {
  const a = report.attempt;
  const items = studyItems(report);
  const out = [
    `# Exam attempt #${a.id}: questions to study`, '',
    `- Question bank: ${a.bankTitle}`,
    `- Mode: ${MODE_NAMES[a.mode]}`,
    `- Date: ${new Date(a.finishedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    `- Score: ${a.scorePct}% (${a.correct} of ${a.total} correct), pass mark ${a.passMark}%, ${a.passed ? 'PASSED' : 'NOT PASSED'}`,
    `- Wrong: ${a.wrong}, unanswered: ${a.unanswered}`,
    `- Time used: ${mmss(a.elapsedSec)}${a.timeLimitSec ? ` of ${mmss(a.timeLimitSec)}` : ''}${a.timedOut ? ' (time ran out)' : ''}`,
    '', '## Results by category', '', '| Category | Correct | Total | Score | Avg. time |', '|---|---|---|---|---|',
    ...report.byCategory.map((c) => `| ${c.name} | ${c.correct} | ${c.total} | ${c.pct}% | ${mmss(c.avgTimeSec)} |`),
    '', '## Results by difficulty (1 = easiest, 5 = hardest)', '', '| Difficulty | Correct | Total | Score |', '|---|---|---|---|',
    ...report.byDifficulty.map((c) => `| ${c.name} | ${c.correct} | ${c.total} | ${c.pct}% |`),
    '', '## Confidence', '',
    `- Sure and wrong (possible misconceptions): ${report.confidence.sureWrong}`,
    `- Not sure but right (possible lucky guesses): ${report.confidence.unsureCorrect}`,
    `- Not sure and wrong: ${report.confidence.unsureWrong}`,
    '', `## Questions to study (${items.length})`, '',
  ];
  const label = { wrong: 'Wrong', unanswered: 'Not answered', correct_but_unsure: 'Correct, but not sure' };
  for (const it of items) {
    out.push(`### Question ${it.number}: ${label[it.result]}`, '',
      `- Category: ${it.category}`, `- Type: ${TYPE_NAMES[it.type]}, difficulty ${it.difficulty}/5`,
      `- Time spent: ${mmss(it.timeSec)}${it.confidence ? `, confidence: ${it.confidence === 'sure' ? 'sure' : 'not sure'}` : ''}${it.answerChanges ? `, answer changed ${it.answerChanges} time(s)` : ''}`,
      '', it.question.includes('\n') ? '```\n' + it.question + '\n```' : it.question, '');
    if (it.pairs) {
      for (const p of it.pairs) out.push(`- ${p.left}`, `  - My answer: ${p.yourAnswer ?? '(none)'}`, `  - Correct: ${p.correctAnswer}`);
    } else {
      for (const o of it.options) out.push(`- ${o.letter}. ${o.text}${o.correct ? ' **(correct)**' : ''}${o.selected ? ' **(my answer)**' : ''}`);
    }
    out.push('', `**Explanation (EN):** ${it.explanation_en}`, '', `**Explicación (ES):** ${it.explanation_es}`, '');
  }
  if (!items.length) out.push('No missed or unsure questions in this attempt.', '');
  return out.join('\n');
}

// ---------- access password ----------

/** Session token derived from the password: changing APP_PASSWORD signs everyone out. */
const sessionToken = (password) =>
  crypto.createHmac('sha256', password).update('exam-simulator-session-v1').digest('base64url');

function sameSecret(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function sessionCookie(req, value, maxAgeSec) {
  const secure = req.headers['x-forwarded-proto'] === 'https' || process.env.VERCEL ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

// ---------- body ----------

async function readBody(req) {
  // Vercel's Node runtime may have parsed the body already.
  if (req.body !== undefined) {
    const b = req.body;
    if (b === null || b === '') return {};
    if (typeof b === 'string') return JSON.parse(b);
    if (Buffer.isBuffer(b)) return b.length ? JSON.parse(b.toString('utf8')) : {};
    return b;
  }
  const raw = await new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) reject(new HttpError(413, 'Request too large.'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
  return raw ? JSON.parse(raw) : {};
}

async function body(req) {
  try {
    return await readBody(req);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'Invalid JSON.');
  }
}

// ---------- app ----------

/**
 * @param {object} options
 * @param {Promise<object>|object} options.db  storage adapter from db.js
 * @param {string} options.bankDir             folder with the question bank JSON files
 * @param {string} [options.password]          when set, every API call needs a session
 */
export function createApp({ db: dbOrPromise, bankDir, password }) {
  let db = null;
  const getDb = async () => {
    try {
      db ??= await dbOrPromise;
      return db;
    } catch (e) {
      console.error(e);
      throw new HttpError(503, `The database is not available: ${e.message}`);
    }
  };

  // ----- data access -----

  async function questionHistory(bankId) {
    const rows = await db.all(
      `SELECT t.bank_id AS bank_id, a.question_id AS qid, a.is_correct AS ok, a.confidence AS conf
       FROM answers a JOIN attempts t ON t.id = a.attempt_id
       WHERE t.status = 'finished' AND a.is_correct IS NOT NULL ${bankId ? 'AND t.bank_id = ?' : ''}
       ORDER BY t.finished_at, a.idx`,
      bankId ? [bankId] : [],
    );
    const byBank = new Map();
    for (const r of rows) {
      const map = byBank.get(r.bank_id) || new Map();
      const h = map.get(r.qid) || { seen: 0, wrong: 0, lastOk: 1, lastConf: null };
      h.seen++;
      if (!r.ok) h.wrong++;
      h.lastOk = r.ok;
      h.lastConf = r.conf;
      map.set(r.qid, h);
      byBank.set(r.bank_id, map);
    }
    return bankId ? byBank.get(bankId) || new Map() : byBank;
  }

  /** Layout each question had the last time it appeared in an attempt of this bank. */
  async function lastLayouts(bankId) {
    const map = new Map();
    const rows = await db.all('SELECT questions_json FROM attempts WHERE bank_id = ? ORDER BY id DESC LIMIT 10', [bankId]);
    for (const row of rows) {
      for (const snap of JSON.parse(row.questions_json)) if (!map.has(snap.qid)) map.set(snap.qid, layoutOf(snap));
    }
    return map;
  }

  function getBank(id) {
    const bank = loadBanks(bankDir).find((b) => b.id === id);
    if (!bank) fail(404, 'Question bank not found.');
    if (bank.errors.length) fail(400, 'This question bank has errors and cannot be used.');
    return bank;
  }

  const getAttempt = async (id) => (await db.get('SELECT * FROM attempts WHERE id = ?', [id])) || fail(404, 'Attempt not found.');
  const getAnswers = (id) => db.all('SELECT * FROM answers WHERE attempt_id = ? ORDER BY idx', [id]);
  const getAnswer = async (id, idx) =>
    (await db.get('SELECT * FROM answers WHERE attempt_id = ? AND idx = ?', [id, idx])) || fail(400, 'Unknown question.');

  async function createAttempt(input) {
    const bank = getBank(String(input.bankId));
    const mode = MODES[input.mode] ? input.mode : fail(400, 'Unknown exam mode.');
    const size = bank.questions.length;
    let count = clamp(Math.round(Number(input.count) || 70), 1, size);
    let minutes = clamp(Math.round(Number(input.minutes) || 110), 1, 600);
    const passMark = clamp(Math.round(Number(input.passMark) || 70), 1, 100);
    const [history, previous] = await Promise.all([questionHistory(bank.id), lastLayouts(bank.id)]);
    let picked;

    if (mode === 'full') {
      picked = stratified(bank.questions, count);
    } else if (mode === 'partial') {
      // Half the questions, drawn from the harder half of the bank, in half the time.
      // Difficulty = the bank's rating plus how often the question was missed before.
      const rated = shuffle(bank.questions).map((q) => {
        const h = history.get(String(q.id));
        return { q, score: q.difficulty + (h ? (2 * h.wrong) / h.seen : 0) };
      }).sort((a, b) => b.score - a.score);
      count = Math.max(1, Math.round(count / 2));
      minutes = Math.max(1, Math.round(minutes / 2));
      const pool = rated.slice(0, Math.max(count, Math.ceil(size / 2))).map((r) => r.q);
      picked = shuffle(pool).slice(0, count);
    } else if (mode === 'practice') {
      const cats = Array.isArray(input.categories) && input.categories.length ? new Set(input.categories) : null;
      const pool = cats ? bank.questions.filter((q) => cats.has(q.category)) : bank.questions;
      if (!pool.length) fail(400, 'No questions in the selected categories.');
      picked = shuffle(pool).slice(0, count);
    } else {
      const pool = bank.questions.filter((q) => needsReview(history.get(String(q.id))));
      if (!pool.length) fail(400, 'There are no missed questions to review in this bank yet.');
      picked = shuffle(pool).slice(0, count);
    }

    const snaps = picked.map((q) => snapshot(q, previous.get(String(q.id))));
    const now = Date.now();
    const [{ id }] = await db.all(
      `INSERT INTO attempts (bank_id, bank_title, mode, created_at, time_limit_sec, last_seen, pass_mark, total, questions_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [bank.id, bank.title, mode, now, MODES[mode].timed ? minutes * 60 : 0, now, passMark, snaps.length, JSON.stringify(snaps)],
    );
    try {
      await db.all(
        `INSERT INTO answers (attempt_id, idx, question_id, category, type, difficulty) VALUES ${snaps.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`,
        snaps.flatMap((s, i) => [id, i, s.qid, s.category, s.type, s.difficulty]),
      );
    } catch (e) {
      await db.all('DELETE FROM attempts WHERE id = ?', [id]).catch(() => {});
      throw e;
    }
    return { id };
  }

  async function finishAttempt(id, timedOut = false) {
    const att = await getAttempt(id);
    if (att.status === 'finished') return att;
    const snaps = JSON.parse(att.questions_json);
    const rows = await getAnswers(id);
    const right = rows
      .filter((row) => grade(snaps[row.idx], row.answer_json ? JSON.parse(row.answer_json) : null))
      .map((row) => row.idx);
    await db.batch([
      right.length
        ? [`UPDATE answers SET is_correct = CASE WHEN idx IN (${placeholders(right.length)}) THEN 1 ELSE 0 END WHERE attempt_id = ?`, [...right, id]]
        : ['UPDATE answers SET is_correct = 0 WHERE attempt_id = ?', [id]],
      [`UPDATE attempts SET status = 'finished', finished_at = ?, last_seen = NULL, correct_count = ?, score_pct = ?, timed_out = ?,
          elapsed_sec = CASE WHEN time_limit_sec > 0 AND elapsed_sec > time_limit_sec THEN time_limit_sec ELSE elapsed_sec END
        WHERE id = ? AND status <> 'finished'`,
        [Date.now(), right.length, pct(right.length, att.total), timedOut ? 1 : 0, id]],
    ]);
    return getAttempt(id);
  }

  /**
   * Charges the time since the last signal to the exam clock, in one atomic UPDATE so two
   * requests arriving together cannot count the same seconds twice. Ends the exam when time is up.
   */
  async function touch(id, currentIdx = null) {
    const now = Date.now();
    const [att] = await db.all(
      `UPDATE attempts SET
         elapsed_sec = elapsed_sec + CASE WHEN last_seen IS NOT NULL AND ? - last_seen > 0 AND ? - last_seen <= ? THEN (? - last_seen) / 1000.0 ELSE 0 END,
         last_seen = ?,
         current_idx = COALESCE(?, current_idx)
       WHERE id = ? AND status = 'in_progress'
       RETURNING *`,
      [now, now, AWAY_MS, now, now, currentIdx, id],
    );
    if (!att) return getAttempt(id); // paused, finished or missing
    if (att.time_limit_sec > 0 && att.elapsed_sec >= att.time_limit_sec) return finishAttempt(id, true);
    return att;
  }

  async function saveState(id, input) {
    const idx = Number(input.index);
    if (!Number.isInteger(idx)) fail(400, 'Unknown question.');
    const att = await touch(id);
    if (att.status !== 'in_progress') return summary(att);
    const row = await getAnswer(id, idx);
    const sets = [];
    const args = [];
    if ('flagged' in input) {
      sets.push('flagged = ?');
      args.push(input.flagged ? 1 : 0);
    }
    if (!row.checked) {
      const dt = clamp(Number(input.dt) || 0, 0, 120);
      if (dt) {
        sets.push('time_sec = time_sec + ?');
        args.push(dt);
      }
      if ('answer' in input) {
        if (input.answer !== null && !Array.isArray(input.answer)) fail(400, 'Invalid answer.');
        const next = isAnswered(input.answer) ? JSON.stringify(input.answer) : null;
        sets.push('answer_json = ?', 'changes = changes + ?');
        args.push(next, row.answer_json && row.answer_json !== next ? 1 : 0);
      }
      if ('confidence' in input) {
        sets.push('confidence = ?');
        args.push(['sure', 'unsure'].includes(input.confidence) ? input.confidence : null);
      }
    }
    const statements = [['UPDATE attempts SET current_idx = ? WHERE id = ?', [idx, id]]];
    if (sets.length) statements.push([`UPDATE answers SET ${sets.join(', ')} WHERE attempt_id = ? AND idx = ?`, [...args, id, idx]]);
    await db.batch(statements);
    return summary({ ...att, current_idx: idx });
  }

  async function checkAnswer(id, idx) {
    const att = await touch(id);
    if (!MODES[att.mode].immediate) fail(400, 'Answers are revealed at the end in this mode.');
    if (att.status === 'in_progress') {
      const row = await getAnswer(id, idx);
      const snap = JSON.parse(att.questions_json)[idx];
      const ok = grade(snap, row.answer_json ? JSON.parse(row.answer_json) : null);
      await db.all('UPDATE answers SET is_correct = ?, checked = 1 WHERE attempt_id = ? AND idx = ?', [ok, id, idx]);
    }
    const [fresh, rows] = await Promise.all([getAttempt(id), getAnswers(id)]);
    return questionViews(fresh, rows)[idx];
  }

  async function buildReport(id) {
    const att = await getAttempt(id);
    if (att.status !== 'finished') fail(409, 'This attempt is not finished yet.');
    const questions = questionViews(att, await getAnswers(id));
    const answered = questions.filter((q) => isAnswered(q.answer));
    const conf = { sureCorrect: 0, sureWrong: 0, unsureCorrect: 0, unsureWrong: 0, unrated: 0 };
    for (const q of questions) {
      if (!q.confidence) conf.unrated++;
      else conf[q.confidence + (q.isCorrect ? 'Correct' : 'Wrong')]++;
    }
    const s = summary(att);
    return {
      attempt: {
        ...s,
        wrong: answered.length - att.correct_count,
        unanswered: questions.length - answered.length,
        avgTimeSec: Math.round(s.elapsedSec / Math.max(1, questions.length)),
        flagged: questions.filter((q) => q.flagged).length,
        changedAnswers: questions.filter((q) => q.changes > 0).length,
      },
      byCategory: groupBy(questions, (q) => q.category, (a, b) => a.pct - b.pct),
      byType: groupBy(questions, (q) => q.type),
      byDifficulty: groupBy(questions, (q) => q.difficulty, (a, b) => a.name - b.name),
      confidence: conf,
      slowest: [...questions].sort((a, b) => b.timeSec - a.timeSec).slice(0, 5).map((q) => q.index),
      questions,
    };
  }

  async function listBanks() {
    const banks = loadBanks(bankDir);
    const history = await questionHistory(null);
    return banks.map((b) => {
      const cats = new Map();
      for (const q of b.questions) cats.set(q.category, (cats.get(q.category) || 0) + 1);
      const h = history.get(b.id) || new Map();
      return {
        id: b.id, file: b.file, title: b.title, level: b.level, total: b.questions.length,
        categories: [...cats].map(([name, count]) => ({ name, count })),
        errors: b.errors.slice(0, 20), warnings: b.warnings.slice(0, 20),
        toReview: b.questions.filter((q) => needsReview(h.get(String(q.id)))).length,
      };
    });
  }

  async function buildStats(bankId) {
    const where = bankId ? 'AND t.bank_id = ?' : '';
    const args = bankId ? [bankId] : [];
    const [attemptRows, catRows, missedRows] = await Promise.all([
      db.all(`SELECT * FROM attempts t WHERE t.status = 'finished' ${where} ORDER BY t.finished_at`, args),
      db.all(
        `SELECT a.category AS name, CAST(COUNT(*) AS INTEGER) AS total, CAST(COALESCE(SUM(a.is_correct), 0) AS INTEGER) AS correct
         FROM answers a JOIN attempts t ON t.id = a.attempt_id
         WHERE t.status = 'finished' ${where} GROUP BY a.category`,
        args,
      ),
      db.all(
        `SELECT t.bank_id AS "bankId", a.question_id AS qid, MIN(a.category) AS category,
                CAST(COUNT(*) AS INTEGER) AS seen,
                CAST(COUNT(*) - COALESCE(SUM(a.is_correct), 0) AS INTEGER) AS wrong
         FROM answers a JOIN attempts t ON t.id = a.attempt_id
         WHERE t.status = 'finished' ${where}
         GROUP BY t.bank_id, a.question_id
         HAVING COUNT(*) - COALESCE(SUM(a.is_correct), 0) > 0
         ORDER BY wrong DESC, seen DESC LIMIT 15`,
        args,
      ),
    ]);
    const banks = loadBanks(bankDir);
    return {
      attempts: attemptRows.map(summary),
      categories: catRows.map((c) => ({ ...c, pct: pct(c.correct, c.total) })).sort((a, b) => a.pct - b.pct),
      missed: missedRows.map((m) => ({
        ...m,
        question: banks.find((b) => b.id === m.bankId)?.questions.find((q) => String(q.id) === m.qid)?.question ?? `Question ${m.qid}`,
      })),
    };
  }

  async function listAttempts() {
    const rows = await db.all(
      `SELECT t.*, (SELECT CAST(COUNT(*) AS INTEGER) FROM answers a WHERE a.attempt_id = t.id AND a.answer_json IS NOT NULL) AS answered
       FROM attempts t ORDER BY t.id DESC`,
    );
    return rows.map((a) => ({ ...summary(a), answered: a.answered }));
  }

  // ----- routing -----

  const authorized = (req) => !password || sameSecret(readCookie(req, SESSION_COOKIE) || '', sessionToken(password));

  async function route(req, url) {
    const m = req.method;
    const p = url.pathname.replace(/\/+$/, '');
    let r;

    if (p === '/api/session') {
      if (m === 'GET') return { authRequired: Boolean(password), authenticated: authorized(req) };
      if (m === 'POST') {
        if (!password) return { authRequired: false, authenticated: true };
        const input = await body(req);
        if (!sameSecret(input.password || '', password)) {
          await new Promise((res) => setTimeout(res, 800)); // slow down guessing
          fail(401, 'Wrong password.');
        }
        return { cookie: sessionCookie(req, sessionToken(password), SESSION_DAYS * 86400), json: { authRequired: true, authenticated: true } };
      }
      if (m === 'DELETE') return { cookie: sessionCookie(req, '', 0), json: { authRequired: Boolean(password), authenticated: false } };
    }

    if (!authorized(req)) fail(401, 'Sign in to continue.');
    await getDb();

    if (m === 'GET' && p === '/api/banks') return listBanks();
    if (m === 'GET' && p === '/api/stats') return buildStats(url.searchParams.get('bankId'));
    if (m === 'GET' && p === '/api/attempts') return listAttempts();
    if (m === 'POST' && p === '/api/attempts') return createAttempt(await body(req));
    if ((r = p.match(/^\/api\/attempts\/(\d+)$/))) {
      const id = Number(r[1]);
      if (m === 'GET') {
        const att = await touch(id);
        return { ...summary(att), questions: questionViews(att, await getAnswers(id)) };
      }
      if (m === 'DELETE') {
        await getAttempt(id);
        await db.batch([
          ['DELETE FROM answers WHERE attempt_id = ?', [id]],
          ['DELETE FROM attempts WHERE id = ?', [id]],
        ]);
        return { deleted: true };
      }
    }
    if ((r = p.match(/^\/api\/attempts\/(\d+)\/(state|pause|resume|finish|check|report|export)$/))) {
      const id = Number(r[1]);
      const action = r[2];
      if (m === 'PUT' && action === 'state') return saveState(id, await body(req));
      if (m === 'POST' && action === 'pause') {
        await touch(id);
        await db.all("UPDATE attempts SET status = 'paused', last_seen = NULL WHERE id = ? AND status = 'in_progress'", [id]);
        return summary(await getAttempt(id));
      }
      if (m === 'POST' && action === 'resume') {
        await db.all("UPDATE attempts SET status = 'in_progress', last_seen = ? WHERE id = ? AND status = 'paused'", [Date.now(), id]);
        return summary(await getAttempt(id));
      }
      if (m === 'POST' && action === 'finish') {
        await touch(id);
        return summary(await finishAttempt(id));
      }
      if (m === 'POST' && action === 'check') return checkAnswer(id, Number((await body(req)).index));
      if (m === 'GET' && action === 'report') return buildReport(id);
      if (m === 'GET' && action === 'export') {
        const report = await buildReport(id);
        const md = url.searchParams.get('format') !== 'json';
        return {
          download: `exam-attempt-${id}-to-study.${md ? 'md' : 'json'}`,
          type: md ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8',
          body: md ? exportMarkdown(report) : JSON.stringify(exportJson(report), null, 2),
        };
      }
    }
    fail(404, 'Not found.');
  }

  /** Node-style handler: (req, res). */
  return async function handleApi(req, res) {
    const url = new URL(req.url, 'http://localhost');
    try {
      const result = await route(req, url);
      if (result && result.download) {
        res.writeHead(200, { 'Content-Type': result.type, 'Content-Disposition': `attachment; filename="${result.download}"`, 'Cache-Control': 'no-store' });
        return res.end(result.body);
      }
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
      let payload = result;
      if (result && result.cookie) {
        headers['Set-Cookie'] = result.cookie;
        payload = result.json;
      }
      res.writeHead(200, headers);
      res.end(JSON.stringify(payload));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: status === 500 ? 'Unexpected server error.' : e.message }));
    }
  };
}
