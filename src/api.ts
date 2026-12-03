import type { Attempt, AttemptSummary, Bank, Question, Report, Stats } from './types';

/** Fired when the server rejects a request because the session is missing or expired. */
export const SIGNED_OUT = 'exam:signed-out';

export interface Session {
  authRequired: boolean;
  authenticated: boolean;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/session') window.dispatchEvent(new Event(SIGNED_OUT));
  if (!res.ok) throw new Error(data.error || `The server answered ${res.status}.`);
  return data as T;
}

export const api = {
  session: () => call<Session>('GET', '/session'),
  signIn: (password: string) => call<Session>('POST', '/session', { password }),
  signOut: () => call<Session>('DELETE', '/session'),
  banks: () => call<Bank[]>('GET', '/banks'),
  attempts: () => call<AttemptSummary[]>('GET', '/attempts'),
  create: (config: object) => call<{ id: number }>('POST', '/attempts', config),
  attempt: (id: number) => call<Attempt>('GET', `/attempts/${id}`),
  remove: (id: number) => call<unknown>('DELETE', `/attempts/${id}`),
  state: (id: number, patch: object) => call<AttemptSummary>('PUT', `/attempts/${id}/state`, patch),
  pause: (id: number) => call<AttemptSummary>('POST', `/attempts/${id}/pause`),
  resume: (id: number) => call<AttemptSummary>('POST', `/attempts/${id}/resume`),
  finish: (id: number) => call<AttemptSummary>('POST', `/attempts/${id}/finish`),
  check: (id: number, index: number) => call<Question>('POST', `/attempts/${id}/check`, { index }),
  report: (id: number) => call<Report>('GET', `/attempts/${id}/report`),
  stats: (bankId?: string) => call<Stats>('GET', `/stats${bankId ? `?bankId=${encodeURIComponent(bankId)}` : ''}`),
  exportUrl: (id: number, format: 'md' | 'json') => `/api/attempts/${id}/export?format=${format}`,
};

export const MODE_NAMES = {
  full: 'Full exam',
  partial: 'Partial exam',
  practice: 'Practice',
  retry: 'Review of missed questions',
} as const;

export const TYPE_NAMES = {
  single_choice: 'Single choice',
  true_false: 'True / False',
  multiple_choice: 'Multiple choice',
  matching: 'Matching',
} as const;

export function clock(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

export function duration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min ${s % 60} s`;
}

export const dateTime = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const isAnswered = (a: unknown) => Array.isArray(a) && a.some((x) => x !== null && x !== '');
