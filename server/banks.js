// Loads and validates question banks (*.json) from the bank directory.
import fs from 'node:fs';
import path from 'node:path';

export const TYPES = ['single_choice', 'true_false', 'multiple_choice', 'matching'];

const isText = (v) => typeof v === 'string' && v.trim().length > 0;

/** Returns { errors, warnings }. A bank with errors is not offered for exams. */
export function validateBank(data) {
  const errors = [];
  const warnings = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { errors: ['The file must contain a JSON object with "metadata" and "questions".'], warnings };
  }
  if (!isText(data.metadata?.title)) errors.push('metadata.title is missing.');
  if (!Array.isArray(data.questions) || data.questions.length === 0) {
    errors.push('"questions" must be a non-empty array.');
    return { errors, warnings };
  }
  const seen = new Set();
  data.questions.forEach((q, i) => {
    const at = `Question ${q?.id ?? `at position ${i + 1}`}`;
    if (!q || typeof q !== 'object') return errors.push(`${at}: not an object.`);
    if (q.id === undefined || q.id === null) errors.push(`${at}: "id" is missing.`);
    else if (seen.has(q.id)) errors.push(`${at}: duplicated id.`);
    seen.add(q.id);
    if (!isText(q.category)) errors.push(`${at}: "category" is missing.`);
    if (!isText(q.question)) errors.push(`${at}: "question" is missing.`);
    if (!isText(q.explanation_en)) errors.push(`${at}: "explanation_en" is missing.`);
    if (!isText(q.explanation_es)) errors.push(`${at}: "explanation_es" is missing.`);
    if (q.difficulty === undefined) warnings.push(`${at}: no "difficulty" (1-5); 3 is assumed.`);
    else if (!Number.isInteger(q.difficulty) || q.difficulty < 1 || q.difficulty > 5)
      errors.push(`${at}: "difficulty" must be an integer from 1 to 5.`);
    if (q.needs_review) warnings.push(`${at}: marked "needs_review".`);
    if (!TYPES.includes(q.type)) return errors.push(`${at}: unknown type "${q.type}". Use ${TYPES.join(', ')}.`);

    if (q.type === 'matching') {
      if (!Array.isArray(q.pairs) || q.pairs.length < 2) return errors.push(`${at}: "pairs" needs at least 2 items.`);
      const lefts = new Set();
      for (const p of q.pairs) {
        if (!isText(p?.left) || !isText(p?.right)) errors.push(`${at}: every pair needs "left" and "right".`);
        else if (lefts.has(p.left)) errors.push(`${at}: repeated "left" value "${p.left}".`);
        lefts.add(p?.left);
      }
      return;
    }
    if (!Array.isArray(q.options) || q.options.length < 2) return errors.push(`${at}: "options" needs at least 2 items.`);
    const ids = new Set();
    for (const o of q.options) {
      if (!isText(String(o?.id ?? '')) || !isText(o?.text)) errors.push(`${at}: every option needs "id" and "text".`);
      else if (ids.has(o.id)) errors.push(`${at}: repeated option id "${o.id}".`);
      ids.add(o?.id);
    }
    const ca = q.correct_answers;
    if (!Array.isArray(ca) || ca.length === 0) return errors.push(`${at}: "correct_answers" is missing.`);
    for (const c of ca) if (!ids.has(c)) errors.push(`${at}: correct answer "${c}" is not one of the options.`);
    if (new Set(ca).size !== ca.length) errors.push(`${at}: "correct_answers" has repeated values.`);
    if (q.type !== 'multiple_choice' && ca.length !== 1) errors.push(`${at}: ${q.type} needs exactly one correct answer.`);
    if (q.type === 'multiple_choice' && ca.length < 2) warnings.push(`${at}: multiple_choice with a single correct answer.`);
    if (q.select_count !== undefined && q.select_count !== ca.length)
      errors.push(`${at}: "select_count" (${q.select_count}) does not match the number of correct answers (${ca.length}).`);
  });
  return { errors, warnings };
}

const cache = new Map(); // file -> { mtimeMs, bank }

export function loadBanks(dir) {
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.json')).sort();
  } catch {
    return [];
  }
  return files.map((file) => {
    const full = path.join(dir, file);
    const { mtimeMs } = fs.statSync(full);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) return hit.bank;
    const id = file.replace(/\.json$/i, '');
    let bank;
    try {
      const data = JSON.parse(fs.readFileSync(full, 'utf8').replace(/^﻿/, ''));
      const { errors, warnings } = validateBank(data);
      const questions = errors.length ? [] : data.questions.map((q) => ({ ...q, difficulty: q.difficulty ?? 3 }));
      bank = { id, file, title: data.metadata?.title || id, level: data.metadata?.difficulty || null, errors, warnings, questions };
    } catch (e) {
      bank = { id, file, title: id, level: null, errors: [`Not valid JSON: ${e.message}`], warnings: [], questions: [] };
    }
    cache.set(file, { mtimeMs, bank });
    return bank;
  });
}
