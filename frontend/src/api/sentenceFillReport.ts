/**
 * 填句学情 API(2026-11-29)。数从 backend/app/services/sentencefill_report.py 出,页面不另算
 */
import api from './client';
import { submitReliably } from './submitQueue';

export type ReportDays = 7 | 30 | 90 | 0;
export type ErrorCode = 'form' | 'spelling' | 'other_word' | 'far' | 'blank';
export type UnitStatus = 'done' | 'doing' | 'todo';

export interface FillSummary {
  id: number;
  has_data: boolean;
  answers: number;
  first_right: number;
  rate: number | null;
  enough: boolean;
  gave_up: number;
  form_errors: number;
  active_days: number;
  minutes: number;
  last_at: string | null;
  units_eligible: number;
  units_done: number;
  units_doing: number;
  units_todo: number;
  completion: number | null;
  wrong_words: number;
  still_wrong: number;
  retry_fixed: number;
  retry_revealed: number;
  top_error: { code: ErrorCode; label: string; times: number } | null;
  attention: boolean;
  reasons: string[];
}

export interface ErrorType {
  code: ErrorCode;
  label: string;
  desc: string;
  how: string;
  times: number;
  examples?: { word: string; expected: string; wrote: string }[];
}

export interface FillWord {
  word_id: number;
  word: string;
  expected: string;
  sentence: string | null;
  translation: string | null;
  meaning: string | null;
  unit: string | null;
  book: string | null;
  tries: number;
  wrong: number;
  wrote: string;
  error_code: ErrorCode;
  error_label: string;
  later_right: boolean;
  last_at: string | null;
  retry_fixed: number;
  retry_revealed: number;
}

export interface FillUnit {
  unit_id: number;
  unit: string;
  unit_number: number | null;
  book: string;
  status: UnitStatus;
  answers: number;
  first_right: number;
  last_at: string | null;
  completed_at: string | null;
}

export interface FillReport {
  student?: { id: number; name: string };
  days: number;
  since_retry: string;
  summary: FillSummary;
  error_types: ErrorType[];
  form_kinds: { kind: string; label: string; times: number; words: string[] }[];
  base_form: number;
  spelling_patterns: { expect: string; got: string; times: number; words: string[] }[];
  words: FillWord[];
  words_total: number;
  units: FillUnit[];
  daily: { day: string; n: number; right: number }[];
  advice: string[];
  has_data: boolean;
}

export type ClassStatus = 'all' | 'attention' | 'not_started' | 'ok';

export interface ClassFillReport {
  days: number;
  class_id: number | null;
  classes: { id: number; name: string; students: number }[];
  summary: {
    students: number; tried: number; answers: number; first_right: number; rate: number | null; attention: number;
    units_eligible: number; units_done: number; retry_fixed: number; retry_revealed: number; gave_up: number;
  };
  error_types: ErrorType[];
  form_kinds: { kind: string; label: string; times: number }[];
  hard_words: {
    word_id: number; word: string; expected: string; sentence: string | null; translation: string | null; unit: string | null;
    students_wrong: number; students_tried: number; names: string[]; fixed_later: number;
    error_code: ErrorCode; error_label: string; wrote: { wrote: string; times: number }[];
  }[];
  units: { unit_id: number; unit: string; unit_number: number | null; book: string; studied: number; done: number;
    doing: number; answers: number; first_right: number }[];
  class_total: number;
  counts: Record<ClassStatus, number>;
  total: number;
  page: number;
  pages: number;
  page_size: number;
  students: (FillSummary & { name: string })[];
}

export const studentFillReport = (id: number, days: ReportDays): Promise<FillReport> =>
  api.get(`/teacher/sentencefill-report/students/${id}`, { params: { days } });

export const classFillReport = (p: {
  days: ReportDays; class_id?: number | null; q?: string; status?: ClassStatus; page?: number; page_size?: number;
}): Promise<ClassFillReport> =>
  api.get('/teacher/sentencefill-report/class', {
    params: { ...p, class_id: p.class_id ?? undefined, q: p.q?.trim() || undefined },
  });

/** 学生端: 第一次写错之后,看了提示自己改对了 / 还是看了答案(只给老师的学情用) */
export const reportFillRetry = (d: { word_id: number; unit_id?: number; fixed: boolean; second_answer?: string }) =>
  submitReliably('/student/sentencefill/retry', d);

export const DAYS_OPTIONS: { v: ReportDays; label: string }[] = [
  { v: 7, label: '近 7 天' }, { v: 30, label: '近 30 天' }, { v: 90, label: '近 90 天' }, { v: 0, label: '全部' },
];

export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

/** 五种写错的颜色(老师页和全班页同一套) */
export const ERROR_TONE: Record<ErrorCode, string> = {
  form: 'bg-violet-50 text-violet-800 ring-violet-200',
  spelling: 'bg-amber-50 text-amber-800 ring-amber-200',
  other_word: 'bg-sky-50 text-sky-800 ring-sky-200',
  far: 'bg-rose-50 text-rose-700 ring-rose-200',
  blank: 'bg-slate-100 text-slate-700 ring-slate-300',
};

export const UNIT_STATUS: Record<UnitStatus, { text: string; tone: string }> = {
  done: { text: '做完了', tone: 'bg-emerald-100 text-emerald-700' },
  doing: { text: '做了没做完', tone: 'bg-amber-100 text-amber-800' },
  todo: { text: '还没做', tone: 'bg-rose-100 text-rose-700' },
};

export const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
