// Storage for attempts and answers. The same SQL runs on two engines:
//   - Postgres (Neon) when DATABASE_URL is set: used on Vercel.
//   - SQLite (built into Node) otherwise: used locally and in Docker.
// SQL is written with ? placeholders; the Postgres adapter turns them into $1, $2...
// Numbers stay numbers in both engines: timestamps are DOUBLE PRECISION in Postgres
// and aggregates are wrapped in CAST(... AS INTEGER), because Postgres returns
// BIGINT values as strings.
import fs from 'node:fs';
import path from 'node:path';

const SQLITE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bank_id TEXT NOT NULL, bank_title TEXT NOT NULL, mode TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'in_progress',
    created_at INTEGER NOT NULL, finished_at INTEGER,
    time_limit_sec INTEGER NOT NULL DEFAULT 0,
    elapsed_sec REAL NOT NULL DEFAULT 0, last_seen INTEGER,
    pass_mark INTEGER NOT NULL DEFAULT 70,
    total INTEGER NOT NULL, correct_count INTEGER, score_pct REAL,
    current_idx INTEGER NOT NULL DEFAULT 0, timed_out INTEGER NOT NULL DEFAULT 0,
    questions_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS answers (
    attempt_id INTEGER NOT NULL, idx INTEGER NOT NULL,
    question_id TEXT NOT NULL, category TEXT NOT NULL, type TEXT NOT NULL, difficulty INTEGER NOT NULL,
    answer_json TEXT, is_correct INTEGER, checked INTEGER NOT NULL DEFAULT 0,
    flagged INTEGER NOT NULL DEFAULT 0, confidence TEXT,
    time_sec REAL NOT NULL DEFAULT 0, changes INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (attempt_id, idx)
  );
`;

const POSTGRES_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS attempts (
    id SERIAL PRIMARY KEY,
    bank_id TEXT NOT NULL, bank_title TEXT NOT NULL, mode TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'in_progress',
    created_at DOUBLE PRECISION NOT NULL, finished_at DOUBLE PRECISION,
    time_limit_sec INTEGER NOT NULL DEFAULT 0,
    elapsed_sec DOUBLE PRECISION NOT NULL DEFAULT 0, last_seen DOUBLE PRECISION,
    pass_mark INTEGER NOT NULL DEFAULT 70,
    total INTEGER NOT NULL, correct_count INTEGER, score_pct DOUBLE PRECISION,
    current_idx INTEGER NOT NULL DEFAULT 0, timed_out INTEGER NOT NULL DEFAULT 0,
    questions_json TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS answers (
    attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE, idx INTEGER NOT NULL,
    question_id TEXT NOT NULL, category TEXT NOT NULL, type TEXT NOT NULL, difficulty INTEGER NOT NULL,
    answer_json TEXT, is_correct INTEGER, checked INTEGER NOT NULL DEFAULT 0,
    flagged INTEGER NOT NULL DEFAULT 0, confidence TEXT,
    time_sec DOUBLE PRECISION NOT NULL DEFAULT 0, changes INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (attempt_id, idx)
  )`,
  'CREATE INDEX IF NOT EXISTS attempts_bank_status ON attempts (bank_id, status)',
];

/** Turns ? placeholders into $1, $2... (the SQL in this app never has ? inside a string literal). */
export function toPostgres(sql) {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

const clean = (params = []) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p));

/**
 * Postgres adapter over a minimal client:
 *   query(text, params) -> rows
 *   batch([[text, params], ...]) -> runs all statements in one transaction
 */
export function postgresAdapter(client) {
  let ready = null;
  const init = () => {
    ready ??= client.batch(POSTGRES_SCHEMA.map((s) => [s, []])).catch((e) => {
      ready = null; // retry on the next request instead of failing forever
      throw e;
    });
    return ready;
  };
  const adapter = {
    engine: 'postgres',
    async all(sql, params) {
      await init();
      return client.query(toPostgres(sql), clean(params));
    },
    async get(sql, params) {
      return (await adapter.all(sql, params))[0];
    },
    async batch(statements) {
      await init();
      return client.batch(statements.map(([s, p]) => [toPostgres(s), clean(p)]));
    },
  };
  return adapter;
}

/** SQLite adapter (node:sqlite, synchronous under the hood). */
export function sqliteAdapter(DatabaseSync, file) {
  const db = new DatabaseSync(file);
  db.exec(SQLITE_SCHEMA);
  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) cache.set(sql, (s = db.prepare(sql)));
    return s;
  };
  const adapter = {
    engine: 'sqlite',
    async all(sql, params) {
      return stmt(sql).all(...clean(params));
    },
    async get(sql, params) {
      return (await adapter.all(sql, params))[0];
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const out = statements.map(([s, p]) => stmt(s).all(...clean(p)));
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return adapter;
}

/** Picks the engine from the environment. */
export async function openDatabase({ dataDir }) {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(url);
    return postgresAdapter({
      query: (text, params) => sql.query(text, params),
      batch: (list) => sql.transaction(list.map(([text, params]) => sql.query(text, params))),
    });
  }
  if (process.env.VERCEL) {
    throw new Error('DATABASE_URL is not set. Connect a Neon database to this Vercel project (see DEPLOY.md).');
  }
  const { DatabaseSync } = await import('node:sqlite');
  fs.mkdirSync(dataDir, { recursive: true });
  return sqliteAdapter(DatabaseSync, path.join(dataDir, 'exam.db'));
}
