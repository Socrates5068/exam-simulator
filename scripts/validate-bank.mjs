#!/usr/bin/env node
// Checks question banks before loading them into the simulator.
// Usage: node scripts/validate-bank.mjs [file.json ...]   (default: every file in question-bank/)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBank } from '../server/banks.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'question-bank');
const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f));

let failed = false;
for (const file of files) {
  let result;
  let count = 0;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    count = Array.isArray(data.questions) ? data.questions.length : 0;
    result = validateBank(data);
  } catch (e) {
    result = { errors: [`Not valid JSON: ${e.message}`], warnings: [] };
  }
  const ok = result.errors.length === 0;
  failed ||= !ok;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${path.basename(file)} (${count} questions)`);
  for (const e of result.errors) console.log(`  error:   ${e}`);
  for (const w of result.warnings) console.log(`  warning: ${w}`);
}
process.exit(failed ? 1 : 0);
