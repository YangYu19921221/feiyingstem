/**
 * 学生端「全部任务」页(/student/homework)的排法: 单词作业 + 句子 / 音标 / 复习 / 跟读 / 小卷作业放进同一张清单(2026-12-04 新设计)。
 * 纯函数、不碰网络。页面在 pages/StudentHomework.tsx。
 *
 * 口径(改之前看一下):
 * - 三个分段: 待完成(今天能做的 + 还没开放的)/ 已完成 / 没做完的(过了截止时间 + 次数用完没到目标分)。
 *   「待完成」的数字只算现在真能做的: 还没开放的当日任务 status 也是 pending,算进去孩子会以为自己漏做了(原页面就这么算)。
 * - 待完成按截止时间分组: 今天做完 / 这周做完 / 之后做完 / 不限时间 / 还没开放。组内的先后照原页面:
 *   今天布置的在前 → 进行中在待开始前 → 截止早的在前 → 新布置的在前。
 * - 叫法、颜色和首页闯关地图(components/home/questModel.ts)一致: 「小鹰老师排的」「X布置」「在家做」「今晚 24 点前」「过关线 80」。
 *   小鹰老师派的作业 teacher_name 是班主任的名字,认它要看标题开头「小鹰老师」(后端 services/autopilot.Item.title)。
 * - 后端时间: completed_at / assigned_at 是 UTC 不带 Z(用 parseUtc);deadline / available_from 是北京墙上时间(当本地解析)。
 */
import type { StudentHomeworkResponse } from '../../api/homework';
import type { StudentContentHomework } from '../../api/contentHomework';
import { parseUtc, shortBook } from '../home/questModel';

export { parseUtc, shortBook };

export type Tone = 'orange' | 'sky' | 'green' | 'navy' | 'yellow' | 'coral' | 'gray';

export interface Chip {
  text: string;
  tone?: Tone;
}

// 和 questModel.ts 的 WORD_MODE 同一套叫法(那边没导出;改名字两边一起改)
export const WORD_MODE: Record<string, { title: string; icon: string; tone: Tone }> = {
  classify: { title: '分类记忆', icon: '🧠', tone: 'orange' },
  // flashcard 路由也是分类记忆页(App.tsx),名字跟孩子点进去看到的一致
  flashcard: { title: '分类记忆', icon: '🧠', tone: 'orange' },
  spelling: { title: '拼写练习', icon: '✍️', tone: 'sky' },
  dictation: { title: '听写练习', icon: '🎧', tone: 'sky' },
  fillblank: { title: '选词填空', icon: '🧩', tone: 'green' },
  quiz: { title: '选择练习', icon: '🎯', tone: 'navy' },
  sentencefill: { title: '句子填空', icon: '🧩', tone: 'green' },
  exam: { title: '单元测试', icon: '🏁', tone: 'navy' },
  handwriting: { title: '纸笔听写', icon: '✏️', tone: 'sky' },
  'read-aloud': { title: '例句跟读', icon: '🎤', tone: 'coral' },
};

// 和 questModel.ts 的 CONTENT_KIND 同一套图标和颜色;verb 是按钮上的字,doneText 是做完了写什么
export const CONTENT_KIND: Record<string, { label: string; icon: string; tone: Tone; verb: string; doneText: string; auto: string }> = {
  sentence: { label: '句子背诵', icon: '💬', tone: 'sky', verb: '去背', doneText: '背完了', auto: '每组都过关就算完成' },
  phonetic_video: { label: '音标视频', icon: '🎬', tone: 'coral', verb: '去看', doneText: '看完了', auto: '看完自动算完成' },
  daily_review: { label: '今日复习', icon: '🔁', tone: 'green', verb: '去复习', doneText: '做完了', auto: '做完自动算完成' },
  read_aloud: { label: '例句跟读', icon: '🎤', tone: 'coral', verb: '去跟读', doneText: '读完了', auto: '读够了自动算完成' },
  phonetic_listening: { label: '音标听力', icon: '👂', tone: 'coral', verb: '去听', doneText: '做完了', auto: '每题都做完就算完成' },
  phonetic_write: { label: '写音标', icon: '🔤', tone: 'coral', verb: '去写', doneText: '写完了', auto: '这一节都写完就算完成' },
  phonetic_read: { label: '读音标', icon: '🗣️', tone: 'coral', verb: '去读', doneText: '读完了', auto: '这一节都读过就算完成' },
  paper_quiz: { label: '今日小卷', icon: '📝', tone: 'navy', verb: '去做', doneText: '做完了', auto: '做完自动算完成' },
};

const TUTOR = '小鹰老师';

/** 北京墙上时间(不带时区)当本地时间解析(和原作业页一样) */
export function parseLocal(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function day0(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** that 比 now 晚几天(按日历日算,今天 = 0) */
export function dayDiff(that: Date, now: Date): number {
  return Math.round((day0(that) - day0(now)) / 86400000);
}

const pad = (n: number) => String(n).padStart(2, '0');
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

/** 「今天 07:55」「昨天 19:40」「12月1日 19:40」 */
export function whenText(d: Date | null, now = new Date()): string {
  if (!d) return '';
  const diff = dayDiff(d, now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (diff === 0) return `今天 ${hm}`;
  if (diff === -1) return `昨天 ${hm}`;
  if (diff === -2) return `前天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

/** 截止时间怎么说: 当天 24 点(= 第二天 0 点)写「今晚 24 点前」,和地图一样 */
export function deadlineText(dl: Date, now: Date): string {
  const midnight = dl.getHours() === 0 && dl.getMinutes() === 0;
  // 0 点截止的往回退一分钟再看是哪一天(当日任务的截止是第二天 0 点)
  const end = midnight ? new Date(dl.getTime() - 60_000) : dl;
  const diff = dayDiff(end, now);
  const at = midnight ? '24 点' : `${pad(dl.getHours())}:${pad(dl.getMinutes())}`;
  if (diff === 0) return midnight ? '今晚 24 点前' : `今天 ${at} 前`;
  if (diff === 1) return `明天 ${at} 前`;
  if (diff === 2) return `后天 ${at} 前`;
  if (diff > 0 && diff <= daysToSunday(now)) return `周${WEEK[end.getDay()]} ${at} 前`;
  return `${end.getMonth() + 1}月${end.getDate()}日 ${at} 前`;
}

/** 还剩多久(原页面的倒计时) */
export function leftText(dl: Date, now: Date): string {
  const ms = dl.getTime() - now.getTime();
  if (ms <= 0) return '到时间了';
  const min = Math.floor(ms / 60000);
  if (min < 60) return `还剩 ${Math.max(1, min)} 分钟`;
  const h = Math.floor(min / 60);
  if (h < 24) return `还剩 ${h} 小时`;
  const d = Math.floor(h / 24);
  const rest = h % 24;
  return rest > 0 ? `还剩 ${d} 天 ${rest} 小时` : `还剩 ${d} 天`;
}

function daysToSunday(now: Date): number {
  return (7 - now.getDay()) % 7;
}

/** 秒数 → 「18分32秒」;拆成数和单位,单位用小一号的字 */
export function timeParts(seconds: number): Array<[string, string]> {
  const s = Math.max(0, Math.round(seconds || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return [[String(r), '秒']];
  return r > 0 ? [[String(m), '分'], [String(r), '秒']] : [[String(m), '分']];
}

export function timeText(seconds: number): string {
  return timeParts(seconds).map(([n, u]) => `${n}${u}`).join('');
}

/** 小鹰老师派的作业的标题: 「小鹰老师 · 补漏 · Unit 3 第2组 · 第1轮」;不是就返回 null */
export function parseTutorTitle(title: string): { kind: 'normal' | 'gap' | 'extra' | 'review'; where: string; tail: string } | null {
  const parts = (title || '').split(' · ').map((x) => x.trim());
  if (parts[0] !== TUTOR) return null;
  let i = 1;
  let kind: 'normal' | 'gap' | 'extra' | 'review' = 'normal';
  if (parts[1] === '补漏') { kind = 'gap'; i = 2; } else if (parts[1] === '加练') { kind = 'extra'; i = 2; }
  if (parts.length === 2 && /复习/.test(parts[1])) kind = 'review';
  return { kind, where: parts[i] || '', tail: parts[i + 1] || '' };
}

export type Bucket = 'todo' | 'locked' | 'done' | 'missed';
export type GroupKey = 'today' | 'week' | 'later' | 'nodl';

export const GROUP_TITLE: Record<GroupKey, string> = {
  today: '今天做完',
  week: '这周做完',
  later: '之后做完',
  nodl: '不限时间',
};

export interface TaskItem {
  key: string;
  type: 'word' | 'content';
  hw?: StudentHomeworkResponse;
  ct?: StudentContentHomework;
  title: string;
  meta: string;
  icon: string;
  tone: Tone;
  chips: Chip[];
  /** 老师布置时写的话(作业说明),原样显示 */
  note?: { who: string; text: string } | null;
  bucket: Bucket;
  group?: GroupKey;
  deadline: Date | null;
  /** 开放那天(还没开放的写「明天」「12月8日(周一)」) */
  openDay?: string;
  openAt?: Date | null;
  doneAt?: Date | null;
  /** 小鹰老师排的(过关线这个叫法只给它) */
  tutor: boolean;
  /** 之前布置、还没做完 */
  old: boolean;
  /** 没做完的原因 */
  missed?: 'overdue' | 'failed';
  /** 排序用 */
  assignedToday: boolean;
  statusRank: number;
  assignedAt: number;
}

function oldChip(assigned: Date | null, now: Date): Chip | null {
  if (!assigned) return null;
  const diff = dayDiff(assigned, now);
  if (diff >= 0) return null;
  const when = diff === -1 ? '昨天' : diff === -2 ? '前天' : `${assigned.getMonth() + 1}月${assigned.getDate()}日`;
  return { text: `${when}布置的,还没做完`, tone: 'orange' };
}

function groupOf(deadline: Date | null, now: Date): GroupKey {
  if (!deadline) return 'nodl';
  const midnight = deadline.getHours() === 0 && deadline.getMinutes() === 0;
  const end = midnight ? new Date(deadline.getTime() - 60_000) : deadline;
  const diff = dayDiff(end, now);
  if (diff <= 0) return 'today';
  if (diff <= daysToSunday(now)) return 'week';
  return 'later';
}

function wordItem(h: StudentHomeworkResponse, now: Date, openDay: (s?: string | null) => string): TaskItem {
  const mode = WORD_MODE[h.learning_mode] || { title: h.learning_mode, icon: '📘', tone: 'orange' as Tone };
  const tt = parseTutorTitle(h.title);
  const tutor = !!tt || (h.teacher_name || '').includes(TUTOR);
  const group = h.group_index ? ` · 第 ${h.group_index} 组` : '';
  const book = shortBook(h.book_name);

  let title: string;
  let meta: string;
  if (tt) {
    title = `${mode.title} · ${tt.where || `${h.unit_name}${group}`}`;
    meta = book;
  } else {
    title = h.title || `${mode.title} · ${h.unit_name}${group}`;
    const parts = [mode.title, book];
    if (!title.includes(h.unit_name)) parts.push(`${h.unit_name}${group}`);
    meta = parts.join(' · ');
  }

  const chips: Chip[] = [];
  if (tt?.kind === 'gap') chips.push({ text: '补以前没学牢的', tone: 'sky' });
  else if (tt?.kind === 'extra') chips.push({ text: '加练 · 不算今天的任务' });
  else if (tutor) chips.push({ text: '小鹰老师排的', tone: 'orange' });
  else chips.push({ text: `${h.teacher_name || '老师'}布置` });
  if (tt && /^第\s*\d+\s*轮$/.test(tt.tail)) chips.push({ text: tt.tail.replace(/第\s*(\d+)\s*轮/, '第 $1 轮') });
  else if (tt?.tail === '新词') chips.push({ text: '新词' });

  const locked = !!h.is_locked;
  const deadline = parseLocal(h.deadline);
  const assigned = parseLocal(h.available_from) ?? parseUtc(h.assigned_at);
  const isDone = h.status === 'completed' || h.status === 'graded';
  const missed = h.status === 'overdue' ? 'overdue' : h.status === 'failed' ? 'failed' : undefined;
  const bucket: Bucket = locked ? 'locked' : isDone ? 'done' : missed ? 'missed' : 'todo';
  const old = bucket === 'todo' && (h.status === 'pending' || h.status === 'in_progress') && !!assigned && dayDiff(assigned, now) < 0;

  // 还没做过的不画「目标 / 最好 / 尝试 / 用时」那一排(都是 0),目标分写进标签(和地图同一个叫法)
  if ((bucket === 'todo' || bucket === 'locked') && h.attempts_count === 0) {
    chips.push({ text: tutor ? `过关线 ${h.target_score}` : `目标 ${h.target_score} 分` });
  }
  if (bucket === 'todo' && deadline) {
    const g = groupOf(deadline, now);
    chips.push(g === 'today'
      ? { text: deadlineText(deadline, now), tone: 'orange' }
      : { text: `${deadlineText(deadline, now)} · ${leftText(deadline, now)}`, tone: deadline.getTime() - now.getTime() < 3 * 86400000 ? 'orange' : undefined });
  }
  if (old) { const c = oldChip(assigned, now); if (c) chips.push(c); }
  if (bucket === 'locked') chips.push({ text: `🔒 ${openDay(h.available_from)}开放` });
  if (bucket === 'done' && h.best_score >= h.target_score) chips.push({ text: '达标了', tone: 'green' });
  if (bucket === 'missed') {
    chips.push(missed === 'overdue'
      ? { text: '过了截止时间', tone: 'coral' }
      : { text: `${h.max_attempts} 次都用完了,没到${tutor ? '过关线' : '目标分'}`, tone: 'yellow' });
  }
  if (h.location_type === 'home') chips.push({ text: '🏠 在家做 · 不发金币' });
  if (h.is_contest) chips.push({ text: '🏆 比赛:只算这里的词', tone: 'yellow' });
  if (h.entry_mode === 'homework_only') chips.push({ text: '🔒 只能从这里进入', tone: 'navy' });

  const rank: Record<string, number> = { in_progress: 1, pending: 2, overdue: 3, completed: 4, failed: 5 };
  return {
    key: `w${h.id}`,
    type: 'word',
    hw: h,
    title,
    meta,
    icon: mode.icon,
    tone: mode.tone,
    chips,
    note: h.description && h.description.trim() ? { who: tutor ? TUTOR : (h.teacher_name || '老师'), text: h.description.trim() } : null,
    bucket,
    group: bucket === 'todo' ? groupOf(deadline, now) : undefined,
    deadline,
    openDay: locked ? openDay(h.available_from) : undefined,
    openAt: parseLocal(h.available_from),
    doneAt: isDone ? parseUtc(h.completed_at) : null,
    tutor,
    old,
    missed,
    assignedToday: !!assigned && dayDiff(assigned, now) === 0,
    statusRank: rank[h.status] ?? 999,
    assignedAt: assigned?.getTime() ?? 0,
  };
}

function contentItem(c: StudentContentHomework, now: Date, openDay: (s?: string | null) => string): TaskItem {
  const k = CONTENT_KIND[c.kind] || { label: c.kind_label, icon: '📘', tone: 'orange' as Tone, verb: '去完成', doneText: '做完了', auto: '学完自动算完成' };
  const tt = parseTutorTitle(c.title);
  const tutor = !!tt || (c.teacher_name || '').includes(TUTOR);
  let title: string;
  let meta: string;
  if (tt) {
    title = k.label;
    meta = c.target_name;
  } else {
    title = c.title || `${c.kind_label} · ${c.target_name}`;
    meta = title.includes(c.target_name) ? c.kind_label : `${c.kind_label} · ${c.target_name}`;
  }
  const chips: Chip[] = [{ text: tutor ? '小鹰老师排的' : `${c.teacher_name || '老师'}布置`, tone: tutor ? 'orange' : undefined }];
  const deadline = parseLocal(c.deadline);
  const from = parseLocal(c.available_from);
  const bucket: Bucket = c.status === 'locked' ? 'locked' : c.status === 'completed' ? 'done' : c.status === 'overdue' ? 'missed' : 'todo';
  const old = bucket === 'todo' && !!from && dayDiff(from, now) < 0;
  if (bucket === 'todo' && deadline) {
    const g = groupOf(deadline, now);
    chips.push(g === 'today'
      ? { text: deadlineText(deadline, now), tone: 'orange' }
      : { text: `${deadlineText(deadline, now)} · ${leftText(deadline, now)}`, tone: deadline.getTime() - now.getTime() < 3 * 86400000 ? 'orange' : undefined });
  }
  if (old) { const ch = oldChip(from, now); if (ch) chips.push(ch); }
  if (bucket === 'locked') chips.push({ text: `🔒 ${openDay(c.available_from)}开放` });
  if (bucket === 'missed') chips.push({ text: '过了截止时间', tone: 'coral' });
  return {
    key: `c${c.id}`,
    type: 'content',
    ct: c,
    title,
    meta,
    icon: k.icon,
    tone: k.tone,
    chips,
    note: c.description && c.description.trim() ? { who: tutor ? TUTOR : (c.teacher_name || '老师'), text: c.description.trim() } : null,
    bucket,
    group: bucket === 'todo' ? groupOf(deadline, now) : undefined,
    deadline,
    openDay: bucket === 'locked' ? openDay(c.available_from) : undefined,
    openAt: from,
    doneAt: bucket === 'done' ? parseUtc(c.completed_at) : null,
    tutor,
    old,
    missed: bucket === 'missed' ? 'overdue' : undefined,
    assignedToday: !!from && dayDiff(from, now) === 0,
    statusRank: 2,
    assignedAt: from?.getTime() ?? 0,
  };
}

/** 原页面的排序: 今天布置的在前 → 进行中在待开始前 → 截止早的在前(有截止的在前)→ 新布置的在前 */
function byPriority(a: TaskItem, b: TaskItem): number {
  if (a.assignedToday !== b.assignedToday) return a.assignedToday ? -1 : 1;
  if (a.statusRank !== b.statusRank) return a.statusRank - b.statusRank;
  if (a.deadline && b.deadline) {
    const d = a.deadline.getTime() - b.deadline.getTime();
    if (d !== 0) return d;
  } else if (a.deadline && !b.deadline) return -1;
  else if (!a.deadline && b.deadline) return 1;
  return b.assignedAt - a.assignedAt;
}

export interface TaskView {
  groups: { key: GroupKey; items: TaskItem[] }[];
  locked: TaskItem[];
  done: TaskItem[];
  missed: TaskItem[];
  /** 现在真能做的(不含还没开放的) */
  todoCount: number;
  todayCount: number;
  oldCount: number;
  doneToday: number;
  /** 今天要做完的那几件里最早的截止时间(组标题旁边的倒计时) */
  todayDeadline: Date | null;
}

export function buildTasks(
  homework: StudentHomeworkResponse[],
  content: StudentContentHomework[] | null,
  now = new Date(),
  openDay: (s?: string | null) => string = () => '',
): TaskView {
  const all = [
    ...homework.map((h) => wordItem(h, now, openDay)),
    ...(content || []).map((c) => contentItem(c, now, openDay)),
  ];
  const todo = all.filter((t) => t.bucket === 'todo').sort(byPriority);
  const order: GroupKey[] = ['today', 'week', 'later', 'nodl'];
  const groups = order
    .map((key) => ({ key, items: todo.filter((t) => t.group === key) }))
    .filter((g) => g.items.length > 0);
  const locked = all.filter((t) => t.bucket === 'locked')
    .sort((a, b) => (a.openAt?.getTime() ?? 0) - (b.openAt?.getTime() ?? 0));
  const done = all.filter((t) => t.bucket === 'done')
    .sort((a, b) => (b.doneAt?.getTime() ?? 0) - (a.doneAt?.getTime() ?? 0));
  const missed = all.filter((t) => t.bucket === 'missed')
    .sort((a, b) => (b.deadline?.getTime() ?? b.assignedAt) - (a.deadline?.getTime() ?? a.assignedAt));
  const today = groups.find((g) => g.key === 'today')?.items ?? [];
  const todayDeadline = today.reduce<Date | null>((m, t) => (t.deadline && (!m || t.deadline < m) ? t.deadline : m), null);
  return {
    groups,
    locked,
    done,
    missed,
    todoCount: todo.length,
    todayCount: today.length,
    oldCount: todo.filter((t) => t.old).length,
    doneToday: done.filter((t) => t.doneAt && dayDiff(t.doneAt, now) === 0).length,
    todayDeadline,
  };
}
