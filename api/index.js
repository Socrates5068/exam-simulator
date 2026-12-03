// Vercel Function: every /api/* request is rewritten here (see vercel.json).
// Data lives in Postgres (Neon) through DATABASE_URL; the question banks are bundled
// with the function through "includeFiles".
import path from 'node:path';
import { createApp } from '../server/core.js';
import { openDatabase } from '../server/db.js';

const db = openDatabase({ dataDir: '/tmp' });
db.catch(() => {}); // reported on the first request instead of crashing the function

const handleApi = createApp({
  db,
  bankDir: path.join(process.cwd(), 'question-bank'),
  password: process.env.APP_PASSWORD || '',
});

export default function handler(req, res) {
  return handleApi(req, res);
}
