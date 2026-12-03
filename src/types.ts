export type Mode = 'full' | 'partial' | 'practice' | 'retry';
export type QType = 'single_choice' | 'true_false' | 'multiple_choice' | 'matching';
export type Confidence = 'sure' | 'unsure' | null;
export type Answer = (string | null)[] | null;

export interface Bank {
  id: string;
  file: string;
  title: string;
  level: string | null;
  total: number;
  categories: { name: string; count: number }[];
  errors: string[];
  warnings: string[];
  toReview: number;
}

export interface AttemptSummary {
  id: number;
  bankId: string;
  bankTitle: string;
  mode: Mode;
  status: 'in_progress' | 'paused' | 'finished';
  timed: boolean;
  immediate: boolean;
  createdAt: number;
  finishedAt: number | null;
  timeLimitSec: number;
  elapsedSec: number;
  passMark: number;
  total: number;
  correct: number | null;
  scorePct: number | null;
  passed: boolean | null;
  timedOut: boolean;
  currentIndex: number;
  answered?: number;
}

export interface Question {
  index: number;
  qid: string;
  category: string;
  type: QType;
  difficulty: number;
  question: string;
  options?: { id: string; text: string }[];
  selectCount?: number;
  lefts?: string[];
  rights?: string[];
  answer: Answer;
  flagged: boolean;
  confidence: Confidence;
  checked: boolean;
  timeSec: number;
  changes: number;
  revealed: boolean;
  isCorrect?: boolean;
  correct?: string[];
  correctRights?: string[];
  explanation_en?: string;
  explanation_es?: string;
}

export interface Attempt extends AttemptSummary {
  questions: Question[];
}

export interface Group {
  name: string | number;
  total: number;
  correct: number;
  pct: number;
  avgTimeSec?: number;
}

export interface Report {
  attempt: AttemptSummary & {
    wrong: number;
    unanswered: number;
    avgTimeSec: number;
    flagged: number;
    changedAnswers: number;
  };
  byCategory: Group[];
  byType: Group[];
  byDifficulty: Group[];
  confidence: { sureCorrect: number; sureWrong: number; unsureCorrect: number; unsureWrong: number; unrated: number };
  slowest: number[];
  questions: Question[];
}

export interface Stats {
  attempts: AttemptSummary[];
  categories: Group[];
  missed: { bankId: string; qid: string; category: string; seen: number; wrong: number; question: string }[];
}
