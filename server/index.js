// Local and Docker server: the API from core.js plus the built frontend (dist/).
// Data goes to SQLite in DATA_DIR, or to Postgres when DATABASE_URL is set.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './core.js';
import { openDatabase } from './db.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const BANK_DIR = process.env.BANK_DIR || path.join(ROOT, 'question-bank');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DIST = path.join(ROOT, 'dist');

const db = await openDatabase({ dataDir: DATA_DIR });
const handleApi = createApp({ db, bankDir: BANK_DIR, password: process.env.APP_PASSWORD || '' });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

function serveStatic(res, pathname) {
  let file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(503, { 'Content-Type': 'text/plain' });
    return res.end('Frontend not built. Run "npm run build" first.');
  }
  const cache = file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
  fs.createReadStream(file).pipe(res);
}

http
  .createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname.startsWith('/api/')) return handleApi(req, res);
    serveStatic(res, pathname);
  })
  .listen(PORT, () => {
    console.log(`Exam simulator running on http://localhost:${PORT}`);
    console.log(`Question banks: ${BANK_DIR}`);
    console.log(`Database: ${db.engine === 'postgres' ? 'Postgres (DATABASE_URL)' : path.join(DATA_DIR, 'exam.db')}`);
    if (process.env.APP_PASSWORD) console.log('Access password: enabled');
  });
