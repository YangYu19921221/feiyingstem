/**
 * 学生首页「今天的闯关地图」: 把今天要做的事排成一条路(2026-12-04,用户选了方案 B)。
 *
 * 这里只做一件事: 把几个接口的原始数据排成「路上的格子」,纯函数、不碰网络,方便测。
 * 口径(改之前先看这几条):
 * - 路上的格子 = 签到 + 老师 / 小鹰老师布置的、今天能做的单词作业和句子 / 音标 / 复习作业
 *   + 今天那一份每日复习(老师没把它布置成作业时也放上来: 复习是每天都该做的)。
 *   终点宝箱 = 路上的都做完了。
 * - 小鹰老师的「再来一份」(加练)、今日小卷、摸底这些不算今天的任务,放在宝箱后面的「还想多练」里。
 * - 还没开放的(明天的当日任务)不进路,只在下面写一句「明天还有几件」。
 * - 过期的(overdue)不进路: 点了也开不了。次数用完没过关的(failed)算这一格走过了,写「次数用完」。
 * - 「今天做完的」按完成时间判(后端时间是 UTC、不带 Z)。
 * - 现在该做的那一格 = 路上第一个没做的;没签到时一定是签到那一格(签到才能做作业)。
 */
import type { StudentHomeworkResponse } from '../../api/homework';
import type { StudentContentHomework } from '../../api/contentHomework';
import type { StudentToday } from '../../api/autopilot';
import type { DailyReview } from '../../api/dailyReview';
import type { QuizStatus } from '../../api/paperBank';

export type Tone = 'orange' | 'sky' | 'green' | 'navy' | 'yellow' | 'coral' | 'gray';

export type QuestAction =
  | { type: 'checkin' }
  | { type: 'homework'; assignmentId: number; mode?: string }
  | { type: 'content'; route: string; state?: Record<string, unknown> }
  | { type: 'review' }
  | { type: 'route'; route: string }
  | { type: 'extra' };

export interface QuestNode {
  key: string;
  kind: 'checkin' | 'wait' | 'word' | 'content' | 'review' | 'quiz' | 'catchup' | 'extra' | 'book';
  icon: string;
  /** 路上那一格下面的小字(短) */
  label: string;
  /** 卡片标题 */
  title: string;
  sub: string;
  chips: string[];
  tone: Tone;
  done: boolean;
  /** 做完了写什么: 92 分 / 做完了 / 08:12 签好了 / 次数用完 */
  doneText?: string;
  /** 次数用完没过关: 走过了但不是绿的 */
  failed?: boolean;
  action?: QuestAction;
  /** 卡片大按钮上的字(没写就按状态写) */
  cta?: string;
  /** 书名(卡片上画书封) */
  bookName?: string;
  /** 完成时间(排序用,毫秒) */
  doneAt?: number;
}

export interface QuestInput {
  checkin: { checked_in: boolean; checkin_time: string | null } | null;
  homework: StudentHomeworkResponse[] | null;
  content: StudentContentHomework[] | null;
  autopilot: StudentToday | null;
  dailyReview: DailyReview | null;
  quiz: QuizStatus | null;
  /** 正在学、没学完的一本(今天没有任务时给「接着学」) */
  resumeBook?: { id: number; name: string } | null;
  now?: Date;
}

export interface QuestView {
  road: QuestNode[];
  /** 宝箱后面「还想多练」 */
  bonus: QuestNode[];
  /** 明天(以后)才开放的 */
  later: { title: string; when: string }[];
  /** 路上第一个没做的;都做完了是 -1 */
  nowIndex: number;
  /** 路上除了签到还有没有事(没有 = 今天没布置) */
  hasTasks: boolean;
  allDone: boolean;
  /** 还剩几格到宝箱 */
  left: number;
  checkedIn: boolean;
  /** 自动班还没签到: 签到那一刻小鹰老师才排 */
  waitingCheckin: boolean;
}

const WORD_MODE: Record<string, { label: string; title: string; icon: string; tone: Tone }> = {
  classify: { label: '分类记忆', title: '分类记忆', icon: '🧠', tone: 'orange' },
  // flashcard 路由也是分类记忆页(App.tsx),名字跟孩子点进去看到的一致
  flashcard: { label: '分类记忆', title: '分类记忆', icon: '🧠', tone: 'orange' },
  spelling: { label: '拼写', title: '拼写练习', icon: '✍️', tone: 'sky' },
  dictation: { label: '听写', title: '听写练习', icon: '🎧', tone: 'sky' },
  fillblank: { label: '选词填空', title: '选词填空', icon: '🧩', tone: 'green' },
  quiz: { label: '选择题', title: '选择练习', icon: '🎯', tone: 'navy' },
  sentencefill: { label: '句子填空', title: '句子填空', icon: '🧩', tone: 'green' },
  exam: { label: '单元测', title: '单元测试', icon: '🏁', tone: 'navy' },
  handwriting: { label: '纸笔听写', title: '纸笔听写', icon: '✏️', tone: 'sky' },
  'read-aloud': { label: '跟读', title: '例句跟读', icon: '🎤', tone: 'coral' },
};

const CONTENT_KIND: Record<string, { label: string; icon: string; tone: Tone }> = {
  sentence: { label: '句子背诵', icon: '💬', tone: 'sky' },
  phonetic_video: { label: '音标视频', icon: '🎬', tone: 'coral' },
  daily_review: { label: '今日复习', icon: '🔁', tone: 'green' },
  read_aloud: { label: '跟读', icon: '🎤', tone: 'coral' },
  phonetic_listening: { label: '音标听力', icon: '👂', tone: 'coral' },
  phonetic_write: { label: '写音标', icon: '🔤', tone: 'coral' },
  phonetic_read: { label: '读音标', icon: '🗣️', tone: 'coral' },
  paper_quiz: { label: '今日小卷', icon: '📝', tone: 'navy' },
};

/** 后端的 UTC 时间不带 Z,补上再解析 */
export function parseUtc(s: string | null | undefined): Date | null {
  if (!s) return null;
  const t = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 北京墙上时间(不带时区)当本地时间解析(和作业页一样的口径) */
function parseLocal(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function whenText(d: Date | null, now: Date): string {
  if (!d) return '以后开放';
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((that.getTime() - day0.getTime()) / 86400000);
  if (diff <= 0) return `今天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 开放`;
  if (diff === 1) return '明天开放';
  if (diff === 2) return '后天开放';
  return `${d.getMonth() + 1}月${d.getDate()}日开放`;
}

/** 书名太长时去掉「人教版」「(含短语)」这类,只留能认出是哪本的部分 */
export function shortBook(name: string): string {
  const s = name.replace(/[（(][^)）]*[)）]/g, '').replace(/^人教版/, '').trim();
  return s.length > 10 ? `${s.slice(0, 10)}…` : s || name;
}

function isTutorName(name: string | null | undefined): boolean {
  return !!name && name.includes('小鹰老师');
}

export function buildQuest(input: QuestInput): QuestView {
  const now = input.now ?? new Date();
  const ap = input.autopilot;
  const checkedIn = input.checkin ? input.checkin.checked_in : true;   // 取不到当签过了(不挡孩子)
  const waitingCheckin = !!(ap && !ap.active && ap.waiting_checkin && !checkedIn);

  const apItems = [...(ap?.items || []), ...(ap?.gap_items || [])];
  const apExtraIds = new Set((ap?.extra_items || []).map((x) => x.assignment_id).filter(Boolean) as number[]);
  const apOrder = new Map<number, number>();
  apItems.forEach((x, i) => { if (!x.is_content && x.assignment_id) apOrder.set(x.assignment_id, i); });
  const apInfo = new Map<number, (typeof apItems)[number]>();
  apItems.forEach((x) => { if (!x.is_content && x.assignment_id) apInfo.set(x.assignment_id, x); });
  const apReviewAt = apItems.findIndex((x) => x.kind === 'review');

  const done: QuestNode[] = [];
  const todo: { node: QuestNode; rank: number }[] = [];
  const bonus: QuestNode[] = [];
  const later: { title: string; when: string }[] = [];

  // ---- 单词作业 ----
  for (const h of input.homework || []) {
    const mode = WORD_MODE[h.learning_mode] || { label: h.learning_mode, title: h.learning_mode, icon: '📘', tone: 'orange' as Tone };
    const fromAp = apInfo.get(h.id);
    const tutor = !!fromAp || isTutorName(h.teacher_name);
    const group = h.group_index ? ` · 第 ${h.group_index} 组` : '';
    const chips: string[] = [];
    if (fromAp && (fromAp.batch ?? 0) < 0) chips.push('补以前没学牢的');
    else if (tutor) chips.push('小鹰老师排的');
    else chips.push(`${h.teacher_name || '老师'}布置`);
    if (fromAp && fromAp.kind === 'round') chips.push(`第 ${fromAp.round} 轮`);
    if (fromAp && fromAp.kind === 'new') chips.push('新词');
    chips.push(ap?.pass_line && tutor ? `过关线 ${ap.pass_line}` : `目标 ${h.target_score} 分`);
    if (h.location_type === 'home') chips.push('在家做');
    if (h.is_contest) chips.push('🏆 比赛');
    const node: QuestNode = {
      key: `w${h.id}`,
      kind: 'word',
      icon: mode.icon,
      label: mode.label,
      title: mode.title,
      sub: `${shortBook(h.book_name)} · ${h.unit_name}${group}`,
      chips,
      tone: mode.tone,
      done: false,
      action: { type: 'homework', assignmentId: h.id, mode: h.learning_mode },
      bookName: h.book_name,
    };
    if (apExtraIds.has(h.id)) {
      // 加练: 不算今天的任务,放宝箱后面
      const doneAt = parseUtc(h.completed_at);
      bonus.push({ ...node, key: `x${h.id}`, chips: ['加练 · 不算今天的任务', ...chips.slice(1)],
        done: h.status === 'completed', doneText: h.status === 'completed' ? `${Math.round(h.best_score)} 分` : undefined,
        doneAt: doneAt?.getTime() });
      continue;
    }
    if (h.is_locked) {
      later.push({ title: `${mode.title} · ${h.unit_name}`, when: whenText(parseLocal(h.available_from), now) });
      continue;
    }
    if (h.status === 'completed' || h.status === 'graded') {
      const at = parseUtc(h.completed_at);
      if (at && sameDay(at, now)) {
        done.push({ ...node, done: true, doneText: `${Math.round(h.best_score)} 分`, doneAt: at.getTime() });
      }
      continue;
    }
    if (h.status === 'failed') {
      const at = parseUtc(h.assigned_at);
      if (at && sameDay(at, now)) {
        done.push({ ...node, done: true, failed: true, doneText: '次数用完', doneAt: (parseUtc(h.started_at) ?? at).getTime() });
      }
      continue;
    }
    if (h.status === 'overdue') continue;
    // 当日任务的截止是「第二天 0 点」(= 当天 24 点): 往回退一分钟再判是哪一天
    const dl = parseLocal(h.deadline);
    const deadline = dl ? new Date(dl.getTime() - 60_000) : null;
    if (deadline && sameDay(deadline, now)) node.chips.push('今晚 24 点前');
    else if (deadline && deadline.getTime() - now.getTime() < 2 * 86400000) node.chips.push(`${deadline.getMonth() + 1}月${deadline.getDate()}日前`);
    if (h.status === 'in_progress' && h.attempts_count > 0) node.chips.push(`做过 ${h.attempts_count} 次,最好 ${Math.round(h.best_score)} 分`);
    const assigned = parseUtc(h.assigned_at);
    const rank = apOrder.has(h.id) ? apOrder.get(h.id)!
      : 100 + (assigned && sameDay(assigned, now) ? 0 : 500) + (assigned ? assigned.getTime() / 1e13 : 0);
    todo.push({ node, rank });
  }

  // ---- 句子 / 音标 / 复习 / 跟读 / 小卷作业 ----
  let reviewOnRoad = false;
  let quizOnRoad = false;
  for (const c of input.content || []) {
    const k = CONTENT_KIND[c.kind] || { label: c.kind_label, icon: '📘', tone: 'orange' as Tone };
    // 小鹰老师派的句子 / 复习作业 teacher_name 是班主任,认它要看标题开头「小鹰老师 · 」(后端 services/autopilot.Item.title)
    const tutor = isTutorName(c.teacher_name) || (c.title || '').startsWith('小鹰老师 · ');
    const node: QuestNode = {
      key: `c${c.id}`,
      kind: c.kind === 'daily_review' ? 'review' : 'content',
      icon: k.icon,
      label: k.label,
      title: c.kind === 'daily_review' ? '今日复习' : c.kind_label,
      sub: c.kind === 'daily_review'
        ? (input.dailyReview && input.dailyReview.total > 0
          ? `今天这一份 ${input.dailyReview.total} 个快忘的词${input.dailyReview.done > 0 ? `,已经复习了 ${input.dailyReview.done} 个` : ''}`
          : '今天到期的旧词,先复习不容易忘')
        : c.target_name,
      chips: [tutor ? '小鹰老师排的' : `${c.teacher_name || '老师'}布置`],
      tone: k.tone,
      done: false,
      action: c.kind === 'daily_review' ? { type: 'review' }
        : c.kind === 'phonetic_video' ? { type: 'content', route: c.route, state: { openVideoId: c.target_id } }
          : { type: 'content', route: c.route, state: { fromContentHomework: c.homework_id } },
    };
    if (c.status === 'locked') {
      later.push({ title: `${c.kind_label} · ${c.target_name}`, when: whenText(parseLocal(c.available_from), now) });
      continue;
    }
    if (c.status === 'completed') {
      const at = parseUtc(c.completed_at);
      if (at && sameDay(at, now)) {
        done.push({ ...node, done: true, doneText: '做完了', doneAt: at.getTime() });
        if (c.kind === 'daily_review') reviewOnRoad = true;
        if (c.kind === 'paper_quiz') quizOnRoad = true;
      }
      continue;
    }
    if (c.status === 'overdue') continue;
    if (c.kind === 'daily_review') reviewOnRoad = true;
    if (c.kind === 'paper_quiz') quizOnRoad = true;
    const from = parseLocal(c.available_from);
    const rank = c.kind === 'daily_review' && apReviewAt >= 0 ? apReviewAt + 0.5
      : 100 + (from && sameDay(from, now) ? 0 : 500) + (from ? from.getTime() / 1e13 : 0);
    todo.push({ node, rank });
  }

  // ---- 每日复习: 老师没布置成作业,也是每天该做的 ----
  const dr = input.dailyReview;
  if (!reviewOnRoad && dr && dr.total > 0) {
    const node: QuestNode = {
      key: 'review',
      kind: 'review',
      icon: '🔁',
      label: '今日复习',
      title: '今日复习',
      sub: dr.completed ? `今天这一份 ${dr.total} 个都复习完了`
        : `今天这一份 ${dr.total} 个快忘的词${dr.done > 0 ? `,已经复习了 ${dr.done} 个` : ''}`,
      chips: ['每天一份', `还剩 ${dr.remaining} 个`],
      tone: 'green',
      done: dr.completed,
      doneText: dr.completed ? '做完了' : undefined,
      action: { type: 'review' },
    };
    if (dr.completed) done.push({ ...node, chips: ['每天一份'], doneAt: now.getTime() - 1 });
    else todo.push({ node, rank: 900 });
  }

  done.sort((a, b) => (a.doneAt ?? 0) - (b.doneAt ?? 0));
  todo.sort((a, b) => a.rank - b.rank);

  // ---- 签到那一格 ----
  const checkinTime = input.checkin?.checkin_time || '';
  const checkinNode: QuestNode = checkedIn
    ? { key: 'checkin', kind: 'checkin', icon: '👋', label: '签到', title: '签到', sub: checkinTime ? `${checkinTime} 签好了` : '今天签好了',
      chips: [], tone: 'green', done: true, doneText: checkinTime ? `${checkinTime} 签好了` : '签好了' }
    : { key: 'checkin', kind: 'checkin', icon: '👋', label: '签到', title: '先签个到',
      sub: waitingCheckin ? '签了到,小鹰老师马上给你排好今天要学的' : '签了到老师就看得到你来了,签到后才能做作业',
      chips: [], tone: 'orange', done: false, action: { type: 'checkin' }, cta: '签到,出发' };

  const road: QuestNode[] = [checkinNode, ...done, ...todo.map((t) => t.node)];
  if (waitingCheckin && todo.length === 0 && done.length === 0) {
    road.push({ key: 'wait', kind: 'wait', icon: '✨', label: '等你签到', title: '小鹰老师正等着排',
      sub: '签到那一刻,今天要学的会一格一格出现在路上', chips: [], tone: 'gray', done: false });
  }

  // ---- 宝箱后面: 还想多练 ----
  if (ap?.extra_open && (ap.extra_left ?? 0) > 0) {
    bonus.push({ key: 'extra', kind: 'extra', icon: '➕', label: '再来一份', title: '还想学,再来一份',
      sub: `小鹰老师再给你排一份,今天还能加 ${ap.extra_left} 份`, chips: ['不算今天的任务', '不发金币'], tone: 'orange',
      done: false, action: { type: 'extra' }, cta: '再来一份' });
  }
  const q = input.quiz;
  if (q?.enabled && !quizOnRoad) {
    const t = q.today;
    bonus.push({ key: 'quiz', kind: 'quiz', icon: '📝', label: '今日小卷', title: '今日小卷',
      sub: t?.status === 'done' ? `今天的做完了,对了 ${t.right}/${t.total}` : t ? `做到 ${t.answered}/${t.total},接着做` : '从真题里挑你容易错的点,每天一小份',
      chips: ['不算今天的作业'], tone: 'navy', done: t?.status === 'done', doneText: t?.status === 'done' ? `对 ${t.right}/${t.total}` : undefined,
      action: { type: 'route', route: '/student/paper-quiz' }, cta: t ? '接着做' : '去做小卷' });
  }
  const diag = ap?.catchup?.diagnosis;
  if (diag && (diag.status === 'pending' || diag.status === 'doing')) {
    bonus.push({ key: 'catchup', kind: 'catchup', icon: '🔍', label: '摸摸底', title: '小鹰老师想先摸摸底',
      sub: '看看你哪些词已经会了,会的不用再背,只补不会的(大约 5 分钟)', chips: ['不算今天的作业'], tone: 'sky',
      done: false, action: { type: 'route', route: '/student/catchup' }, cta: diag.status === 'doing' ? '接着测' : '开始摸底' });
  }
  const hasTasks = road.some((n) => n.kind !== 'checkin');
  if (!hasTasks && input.resumeBook) {
    bonus.unshift({ key: 'book', kind: 'book', icon: '📖', label: '接着学', title: `接着学「${shortBook(input.resumeBook.name)}」`,
      sub: '今天老师没布置任务,接着上次的单元往下学', chips: ['自己学'], tone: 'orange', done: false,
      action: { type: 'route', route: `/student/books/${input.resumeBook.id}/units` }, cta: '接着学', bookName: input.resumeBook.name });
  }

  const nowIndex = road.findIndex((n) => !n.done && n.kind !== 'wait');
  const left = road.filter((n) => !n.done).length;
  return {
    road,
    bonus,
    later,
    nowIndex: !checkedIn ? 0 : nowIndex,
    hasTasks,
    allDone: hasTasks && left === 0,
    left,
    checkedIn,
    waitingCheckin,
  };
}

/** 路上每一格的位置: 地图上画好的几块空地(百分比);格子比空地多时沿着小路均匀插 */
export type Pt = [number, number];

// 量自 public/quest-map/map-m.webp(竖)/ map-w.webp(横),换图要重量
export const SLOTS_TALL: Pt[] = [[41.6, 89.6], [66, 77.1], [52.7, 64.6], [35.2, 51.7], [71.9, 44.3], [43.4, 29.8], [55.1, 17.6]];
export const CHEST_TALL: Pt = [50.4, 6.6];
export const SLOTS_WIDE: Pt[] = [[6.9, 82.2], [21.7, 72.5], [42.1, 71.2], [58.3, 64], [75.4, 63], [85.4, 52.8]];
export const CHEST_WIDE: Pt = [92, 38.5];

function catmull(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const t2 = t * t, t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

/**
 * n 个格子放在哪: n 不超过空地数时挑均匀散开的几块空地(第一块和最后一块一定用上,
 * 最后一格离宝箱最近);多了就沿着穿过这几块空地的曲线等距插(aspect = 宽/高,算距离用)。
 */
export function layoutSlots(n: number, slots: Pt[], chest: Pt, aspect: number): Pt[] {
  if (n <= 0) return [];
  if (n === 1) return [slots[0]];
  if (n <= slots.length) {
    return Array.from({ length: n }, (_, i) => slots[Math.round((i * (slots.length - 1)) / (n - 1))]);
  }
  // 沿曲线取样: 从第一块空地到宝箱前面一点
  const pts: Pt[] = [slots[0], ...slots, chest, chest];
  const samples: Pt[] = [];
  for (let s = 1; s < pts.length - 2; s++) {
    for (let k = 0; k < 24; k++) samples.push(catmull(pts[s - 1], pts[s], pts[s + 1], pts[s + 2], k / 24));
  }
  samples.push(chest);
  const dist = (a: Pt, b: Pt) => Math.hypot((a[0] - b[0]) * aspect, a[1] - b[1]);
  const acc = [0];
  for (let i = 1; i < samples.length; i++) acc.push(acc[i - 1] + dist(samples[i - 1], samples[i]));
  const end = acc[acc.length - 1] * 0.9;   // 留一段给宝箱
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const target = (end * i) / (n - 1);
    let j = acc.findIndex((v) => v >= target);
    if (j <= 0) j = 1;
    const r = (target - acc[j - 1]) / Math.max(1e-6, acc[j] - acc[j - 1]);
    out.push([samples[j - 1][0] + (samples[j][0] - samples[j - 1][0]) * r, samples[j - 1][1] + (samples[j][1] - samples[j - 1][1]) * r]);
  }
  return out;
}
