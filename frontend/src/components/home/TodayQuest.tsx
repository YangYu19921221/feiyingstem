/**
 * 学生首页最上面「今天的闯关地图」(2026-12-04,方案 B)。
 *
 * 今天要做的事画成一条路(排法见 ./questModel.ts),宠物站在现在该做的那一格;点哪格,旁边 / 下面的卡片就换成哪件,
 * 卡片上一个大按钮直接去做。做完一件回到首页,宠物从刚做完的那格跳到下一格;都做完了跳到宝箱,宝箱打开。
 * 签到就在地图上签(签到那一格),签完小鹰老师派的任务一格一格出现。
 *
 * 交互约定(改之前看一下):
 * - 电脑上 ← → 换格子、回车去做(焦点在输入框里不接管;按住不放不连跳);手机上点格子。
 * - 手机上地图比窗口高,自动滚到选中的那一格;手指能上下拖着看。
 * - 动画只在「刚做完回来」那一次演(按天记在本机),减少动态效果时一律不演。
 * - 防误触: 换格子后 350ms 内点大按钮不算(和分类学习那套 isAccidentalTap 同口径)。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getMyHomework, startHomework, type StudentHomeworkResponse } from '../../api/homework';
import { getMyContentHomework, type StudentContentHomework } from '../../api/contentHomework';
import { autopilotApi, type StudentToday } from '../../api/autopilot';
import { getDailyReview, type DailyReview } from '../../api/dailyReview';
import { getQuizStatus, type QuizStatus } from '../../api/paperBank';
import { getTodayReport, type TodayReportData } from '../../api/todayReport';
import { getMyCoins, getMyCoinsToday, getWordKingRace, type MyCoinsToday, type WordKingRace } from '../../api/coins';
import { coachApi, type MyCoachNote } from '../../api/coach';
import type { TutorStatus } from '../../api/tutor';
import { getMyPet } from '../../api/pet';
import { getPetImage } from '../../config/petSpecies';
import { startReviewSession } from '../../utils/startReview';
import { checkInToday, getTodayCheckin, isNeedCheckin, NEED_CHECKIN_TIP, type CheckinState } from '../../utils/checkin';
import { getErrorMessage } from '../../utils/errorMessage';
import { toast } from '../Toast';
import BookJacket from '../book/BookJacket';
import TodayReportDialog from '../report/TodayReportDialog';
import {
  buildQuest, layoutSlots, SLOTS_TALL, CHEST_TALL, SLOTS_WIDE, CHEST_WIDE,
  type QuestNode, type QuestView, type Pt,
} from './questModel';
import './todayQuest.css';
import { greetArt } from '../../utils/ehArt';

interface Props {
  name: string;
  userId: number | null;
  streakDays?: number;
  tutorStatus: TutorStatus | null;
  unresolvedMistakes?: number;
  resumeBook?: { id: number; name: string } | null;
  /** 作业列表拿到了: 首页下面「我的作业」那格的数字用它,不用再取一遍 */
  onHomework?: (list: StudentHomeworkResponse[]) => void;
}

const TAP_GUARD_MS = 350;

function greeting(d: Date): string {
  const h = d.getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 13) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

/** 慢慢滚到 to(先等 delay 毫秒);孩子自己一碰就停下,不跟他抢。返回取消函数 */
function panScroll(el: HTMLElement, to: number, ms: number, delay: number): () => void {
  let raf = 0;
  let stopped = false;
  const stop = () => { stopped = true; cancelAnimationFrame(raf); };
  const opts: AddEventListenerOptions = { passive: true, once: true };
  el.addEventListener('pointerdown', stop, opts);
  el.addEventListener('wheel', stop, opts);
  el.addEventListener('touchstart', stop, opts);
  const timer = window.setTimeout(() => {
    const from = el.scrollTop;
    const t0 = performance.now();
    const step = (now: number) => {
      if (stopped) return;
      const k = Math.min(1, (now - t0) / ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      el.scrollTop = from + (to - from) * e;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }, delay);
  return () => {
    stop();
    window.clearTimeout(timer);
    el.removeEventListener('pointerdown', stop);
    el.removeEventListener('wheel', stop);
    el.removeEventListener('touchstart', stop);
  };
}

function useMedia(q: string): boolean {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setOn(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [q]);
  return on;
}

function dayKey(d = new Date()): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

export default function TodayQuest({ name, userId, streakDays = 0, tutorStatus, unresolvedMistakes = 0, resumeBook, onHomework }: Props) {
  const navigate = useNavigate();
  const wide = useMedia('(min-width: 700px)');
  const reduce = useMedia('(prefers-reduced-motion: reduce)');

  const [checkin, setCheckin] = useState<CheckinState | null>(null);
  const [homework, setHomework] = useState<StudentHomeworkResponse[] | null>(null);
  const [content, setContent] = useState<StudentContentHomework[] | null>(null);
  const [autopilot, setAutopilot] = useState<StudentToday | null>(null);
  const [dailyReview, setDailyReview] = useState<DailyReview | null>(null);
  const [quiz, setQuiz] = useState<QuizStatus | null>(null);
  const [coinsToday, setCoinsToday] = useState<MyCoinsToday | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [race, setRace] = useState<WordKingRace | null>(null);
  const [note, setNote] = useState<MyCoachNote | null>(null);
  const [report, setReport] = useState<TodayReportData | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const onHomeworkRef = useRef(onHomework);
  onHomeworkRef.current = onHomework;

  const { data: pet } = useQuery({ queryKey: ['myPet'], queryFn: getMyPet, staleTime: 60_000 });
  const petImg = pet ? getPetImage(pet.species, pet.evolution_stage) : '/eagle-original-cutout-v3.png';

  const seq = useRef(0);
  const load = useCallback(async (afterCheckin = false) => {
    const my = ++seq.current;
    // 自动班签到那一刻才派: 签完先等小鹰老师排好,再取作业列表,不然路上是空的
    const apP = autopilotApi.today().catch(() => null);
    if (afterCheckin) await apP;
    const [ck, hw, ct, ap, dr, qz, ctd] = await Promise.allSettled([
      getTodayCheckin(), getMyHomework(), getMyContentHomework(), apP, getDailyReview(), getQuizStatus(), getMyCoinsToday(),
    ]);
    if (my !== seq.current) return;
    let hwList = hw.status === 'fulfilled' ? hw.value : null;
    const apv = ap.status === 'fulfilled' ? ap.value : null;
    // 小鹰老师刚派的作业还没出现在作业列表里(两个请求同时发的): 再取一次
    if (hwList && apv?.items?.some((x) => !x.is_content && x.assignment_id && !hwList!.some((h) => h.id === x.assignment_id))) {
      try { hwList = await getMyHomework(); } catch { /* 用旧的 */ }
      if (my !== seq.current) return;
    }
    if (ck.status === 'fulfilled') setCheckin(ck.value);
    setHomework(hwList);
    if (hwList) onHomeworkRef.current?.(hwList);
    setContent(ct.status === 'fulfilled' ? ct.value : []);
    setAutopilot(apv);
    setDailyReview(dr.status === 'fulfilled' ? dr.value : null);
    setQuiz(qz.status === 'fulfilled' ? qz.value : null);
    setCoinsToday(ctd.status === 'fulfilled' ? ctd.value : null);
    setLoadError(hw.status === 'rejected' && ck.status === 'rejected');
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
    getMyCoins(1, 1).then((r) => setBalance(r.balance)).catch(() => {});
    getWordKingRace().then(setRace).catch(() => {});
    coachApi.mine().then((r) => setNote(r.note)).catch(() => {});
    const onVisible = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', onVisible);
    // 老师布置了作业,孩子开着首页也能看到(和原来首页一样 60 秒一次)
    const t = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.clearInterval(t); };
  }, [load]);

  const view: QuestView = useMemo(() => buildQuest({
    checkin, homework, content, autopilot, dailyReview, quiz, resumeBook: resumeBook ?? null,
  }), [checkin, homework, content, autopilot, dailyReview, quiz, resumeBook]);

  useEffect(() => {
    if (view.allDone) getTodayReport().then(setReport).catch(() => setReport(null));
  }, [view.allDone]);

  // ---- 选中哪一格: -1 = 宝箱;默认现在该做的那一格 ----
  const [sel, setSel] = useState<number | null>(null);
  const userPicked = useRef(false);
  const lastSwitch = useRef(0);
  const chestShown = view.hasTasks;
  const current = sel === null ? (view.nowIndex >= 0 ? view.nowIndex : (chestShown ? -1 : 0)) : sel;
  // 数据变了(签到 / 做完回来)而孩子没手动挑过: 跟着现在该做的那一格走
  useEffect(() => {
    if (!userPicked.current) setSel(null);
  }, [view.nowIndex, view.road.length]);
  useEffect(() => {
    if (sel !== null && sel >= view.road.length) setSel(null);
  }, [sel, view.road.length]);

  const choose = useCallback((i: number) => {
    userPicked.current = true;
    lastSwitch.current = performance.now();
    setSel(i);
  }, []);

  // ---- 宠物站哪: 刚做完回来时从做完的那格跳过来 ----
  const [petAt, setPetAt] = useState<number | null>(null);   // null = 跟着 nowIndex
  const [hopKey, setHopKey] = useState(0);
  const [stamped, setStamped] = useState<Set<string>>(new Set());
  const animatedFor = useRef('');
  const hopTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearInterval(hopTimer.current), []);
  useEffect(() => {
    if (!loaded || !userId) return;
    const doneKeys = view.road.filter((n) => n.done).map((n) => n.key);
    const storeKey = `hq_seen_${userId}_${dayKey()}`;
    let seen: string[] | null = null;
    try { seen = JSON.parse(localStorage.getItem(storeKey) || 'null'); } catch { seen = null; }
    const sig = doneKeys.join(',');
    if (animatedFor.current === sig) return;
    animatedFor.current = sig;
    try { localStorage.setItem(storeKey, JSON.stringify(doneKeys)); } catch { /* 存不下就不演 */ }
    if (seen === null || reduce) return;    // 今天第一次打开: 不演,直接站好
    const fresh = doneKeys.filter((k) => !seen!.includes(k));
    if (fresh.length === 0) return;
    setStamped(new Set(fresh));
    const firstFresh = view.road.findIndex((n) => n.key === fresh[0]);
    const target = view.nowIndex >= 0 ? view.nowIndex : -1;
    // 一格一格跳: 从刚做完的那格开始,到现在该做的(或宝箱)
    const path: number[] = [];
    const end = target < 0 ? view.road.length : target;
    for (let i = Math.max(0, firstFresh); i <= end; i++) path.push(i >= view.road.length ? -1 : i);
    let k = 0;
    setPetAt(path[0]);
    // 计时器挂在 ref 上: 60 秒一次的刷新会让这个 effect 重跑,不能半路把宠物停在中间
    window.clearInterval(hopTimer.current);
    hopTimer.current = window.setInterval(() => {
      k += 1;
      if (k >= path.length) { window.clearInterval(hopTimer.current); setPetAt(null); return; }
      setPetAt(path[k]);
      setHopKey((x) => x + 1);
    }, 520);
  }, [loaded, userId, view.road, view.nowIndex, reduce]);

  // ---- 格子位置 ----
  const n = view.road.length;
  const pts: Pt[] = useMemo(
    () => (wide ? layoutSlots(n, SLOTS_WIDE, CHEST_WIDE, 1.5) : layoutSlots(n, SLOTS_TALL, CHEST_TALL, 2 / 3)),
    [n, wide],
  );
  const chestPt = wide ? CHEST_WIDE : CHEST_TALL;
  const petIndex = petAt !== null ? petAt : (view.nowIndex >= 0 ? view.nowIndex : (chestShown ? -1 : 0));
  const petPt = petIndex < 0 ? chestPt : pts[Math.min(petIndex, pts.length - 1)] || pts[0];

  // 手机: 竖地图比窗口高,窗口滚到选中的那一格。
  // 每天第一次打开先停在宝箱那头,再慢慢摇到现在这一格: 孩子一眼看到整条路有几格、终点在哪
  const winRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const panDone = useRef(false);
  useEffect(() => {
    const win = winRef.current;
    if (wide || !win || !mapRef.current || !loaded) return;
    const p = current < 0 ? chestPt : pts[current];
    if (!p) return;
    const y = Math.max(0, (p[1] / 100) * mapRef.current.clientHeight - win.clientHeight / 2);
    if (!panDone.current) {
      panDone.current = true;
      const key = `hq_pan_${userId}_${dayKey()}`;
      let first = false;
      try { first = !localStorage.getItem(key); localStorage.setItem(key, '1'); } catch { first = false; }
      if (first && !reduce && y > 40) {
        win.scrollTop = 0;
        return panScroll(win, y, 1300, 650);
      }
    }
    win.scrollTo({ top: y, behavior: userPicked.current && !reduce ? 'smooth' : 'auto' });
  }, [current, pts, wide, chestPt, reduce, loaded, userId]);

  // 手机: 上面还有几格没露出来(只有一格露在窗口里时,孩子会以为今天就这一件)
  const [above, setAbove] = useState<{ count: number; chest: boolean }>({ count: 0, chest: false });
  const measureAbove = useCallback(() => {
    const win = winRef.current, map = mapRef.current;
    if (wide || !win || !map) { setAbove((a) => (a.count || a.chest ? { count: 0, chest: false } : a)); return; }
    const edge = win.scrollTop + 26;
    const h = map.clientHeight;
    const count = view.road.filter((t, i) => !t.done && pts[i] && (pts[i][1] / 100) * h < edge).length;
    const chest = chestShown && (chestPt[1] / 100) * h < edge;
    setAbove((a) => (a.count === count && a.chest === chest ? a : { count, chest }));
  }, [wide, view.road, pts, chestPt, chestShown]);
  useEffect(() => {
    measureAbove();
    window.addEventListener('resize', measureAbove);
    return () => window.removeEventListener('resize', measureAbove);
  }, [measureAbove, loaded]);

  // ---- 去做 ----
  const doCheckin = useCallback(async (): Promise<boolean> => {
    try {
      await checkInToday();
      setCheckin((c) => ({ checked_in: true, checkin_time: c?.checkin_time || new Date().toTimeString().slice(0, 5) }));
      userPicked.current = false;
      await load(true);
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e, '签到没成功,稍后再试'));
      return false;
    }
  }, [load]);

  const run = useCallback(async (node: QuestNode) => {
    const a = node.action;
    if (!a || busy) return;
    if (performance.now() - lastSwitch.current < TAP_GUARD_MS) return;
    setBusy(node.key);
    try {
      if (a.type === 'checkin') { await doCheckin(); return; }
      // 签到才能做作业: 没签就先签,签上了接着开(和原来的「签到并开始」一样)
      if (!view.checkedIn && (a.type === 'homework' || a.type === 'content' || a.type === 'extra')) {
        if (!(await doCheckin())) return;
      }
      if (a.type === 'homework') {
        const r = await startHomework(a.assignmentId);
        navigate(`/student/units/${r.unit_id}/${r.learning_mode}`, {
          state: { fromHomework: true, assignmentId: a.assignmentId, groupIndex: r.group_index ?? null },
        });
      } else if (a.type === 'content') {
        navigate(a.route, a.state ? { state: a.state } : undefined);
      } else if (a.type === 'review') {
        const dr = await getDailyReview(true);
        if (!dr.words || dr.words.length === 0) { toast.info('今天这一份已经复习完了'); void load(); return; }
        startReviewSession(dr.words, navigate);
      } else if (a.type === 'route') {
        navigate(a.route);
      } else if (a.type === 'extra') {
        await autopilotApi.extra();
        toast.success('小鹰老师又给你排了一份,这份不算今天的任务');
        userPicked.current = false;
        await load();
      }
    } catch (e) {
      if (isNeedCheckin(e)) {
        toast.info(NEED_CHECKIN_TIP);
        void load();
      } else {
        toast.error(getErrorMessage(e, '打不开这一件,稍后再试'));
      }
    } finally {
      setBusy(null);
    }
  }, [busy, doCheckin, load, navigate, view.checkedIn]);

  const selected: QuestNode | null = current >= 0 ? view.road[current] ?? null : null;

  // ---- 键盘: ← → 换格子,回车去做 ----
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.closest('input, textarea, select, [contenteditable="true"]') || t.closest('[role="dialog"]'))) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    const last = chestShown ? -1 : n - 1;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      choose(current < 0 ? -1 : current + 1 >= n ? last : current + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      choose(current < 0 ? n - 1 : Math.max(0, current - 1));
    } else if (e.key === 'Enter') {
      // 焦点在地图格子上 / 页面空白处 = 去做选中的那件;焦点在别的按钮上让那个按钮自己处理
      const onMapNode = !!t && !!t.closest('.hq-node, .hq-chest');
      if (!onMapNode && t && t !== document.body && t.closest('button, a, [tabindex]')) return;
      if (selected && !selected.done && selected.action) { e.preventDefault(); void run(selected); }
      else if (current < 0 && view.allDone && report?.all_done) { e.preventDefault(); setShowReport(true); }
      else if (onMapNode) e.preventDefault();
    }
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);

  // ---- 标题 ----
  const title = !view.checkedIn ? '先签个到,出发!'
    : !view.hasTasks ? '今天老师没布置任务'
      : view.allDone ? '今天到宝箱啦!'
        : `今天还剩 ${view.left} 格到宝箱`;
  const coinLine = (() => {
    const c = coinsToday;
    if (!c || !c.auto_coin || c.tasks_total === 0) return '';
    if (c.task_coin_earned) return `金币 +${c.task_reward} 已到账`;
    // 都做完了金币却没到(补做的 / 在家做的不发,见金币规则): 不再许诺 +1
    if (c.tasks_all_done || view.allDone) return '';
    // 在家做的不进金币分母,路上又标着「在家做」: 有这种格子时说清是电教室那几件
    const atHome = view.road.some((t) => t.chips.includes('在家做'));
    return `${atHome ? '电教室的' : '今天的'} ${c.tasks_total} 件做完,金币 +${c.task_reward}`;
  })();
  const subtitle = !view.checkedIn
    ? (view.waitingCheckin ? '签了到,小鹰老师马上把今天要学的排在路上' : '签到后才能做作业,老师也看得到你来了')
    : !view.hasTasks ? '可以先复习、做做小卷,或者接着学书'
      : view.allDone ? (coinLine || '今天要做的都做完了')
        : [coinLine, view.later.length ? `明天还有 ${view.later.length} 件` : ''].filter(Boolean).join(' · ') || '点路上任意一格,看看是什么';

  const now = new Date();

  // ---- 卡片 ----
  const pickCard = () => {
    if (current < 0) {
      const earned = coinsToday?.task_coin_earned;
      return (
        <div className="hq-pick-in" key="chest">
          <div className="hq-pick-top">
            <span className="hq-ico yellow" aria-hidden>{view.allDone ? '🎉' : '🎁'}</span>
            <div className="hq-grow">
              <p className="hq-tt">{view.allDone ? '今天到宝箱啦!' : '终点: 宝箱'}</p>
              <p className="hq-ss">
                {view.allDone
                  ? (earned ? `金币 +${coinsToday?.task_reward ?? 1} 已经到账,` : '') + '把今天学了什么发给爸爸妈妈看看'
                  : `路上还有 ${view.left} 格,走完就能打开${coinLine ? ` · ${coinLine}` : ''}`}
              </p>
            </div>
          </div>
          {view.allDone && report?.all_done ? (
            <button type="button" className="hq-btn green hq-go" onClick={() => setShowReport(true)}>
              生成今日学习报告 <kbd className="hq-kbd" aria-hidden>↵</kbd>
            </button>
          ) : view.allDone ? (
            <p className="hq-tip">老师布置的都过关了才能生成今日学习报告</p>
          ) : (
            <button type="button" className="hq-btn ghost hq-go" onClick={() => choose(view.nowIndex >= 0 ? view.nowIndex : 0)}>
              先去做第 {Math.max(1, view.nowIndex + 1)} 格
            </button>
          )}
          {view.allDone && view.bonus.some((b) => b.kind === 'extra') && (
            <button type="button" className="hq-btn text" onClick={() => { const x = view.bonus.find((b) => b.kind === 'extra'); if (x) void run(x); }}>
              还想学,再来一份
            </button>
          )}
        </div>
      );
    }
    const t = selected;
    if (!t) return null;
    const isNow = current === view.nowIndex;
    const tag = t.done ? (t.doneText || '做完了') : t.kind === 'wait' ? '签到后出现' : isNow ? '现在做这一件' : `第 ${current + 1} 格`;
    const btnText = t.done ? null
      : t.kind === 'wait' ? null
        : t.cta || (isNow ? '去做这一件' : '先做这一件');
    return (
      <div className="hq-pick-in" key={t.key}>
        <div className="hq-pick-top">
          {t.bookName ? (
            <span className="hq-jacket" aria-hidden><BookJacket book={{ id: 0, name: t.bookName }} variant="mini" /></span>
          ) : (
            <span className={`hq-ico ${t.done ? (t.failed ? 'gray' : 'green') : t.tone}`} aria-hidden>{t.done && !t.failed ? '✅' : t.icon}</span>
          )}
          <div className="hq-grow">
            <p className="hq-tt">{t.title} <span className={`hq-tag ${t.done ? (t.failed ? 'fail' : 'done') : isNow ? 'now' : 'todo'}`}>{tag}</span></p>
            <p className="hq-ss">{t.sub}</p>
          </div>
        </div>
        {t.chips.length > 0 && <div className="hq-chips">{t.chips.map((c) => <span key={c}>{c}</span>)}</div>}
        {btnText ? (
          <button type="button" className={`hq-btn ${isNow ? 'primary' : 'ghost'} hq-go`} disabled={busy !== null} onClick={() => { void run(t); }}>
            {busy === t.key ? '打开中…' : (!view.checkedIn && t.kind !== 'checkin' ? `签到并${btnText.replace(/^先|^去/, '')}` : btnText)}
            {busy !== t.key && <kbd className="hq-kbd" aria-hidden>↵</kbd>}
          </button>
        ) : t.done && t.kind === 'word' && !t.failed && t.action ? (
          <button type="button" className="hq-btn text" onClick={() => { void run(t); }}>再做一遍</button>
        ) : t.done && view.nowIndex >= 0 ? (
          <button type="button" className="hq-btn ghost hq-go" onClick={() => choose(view.nowIndex)}>去现在这一格</button>
        ) : null}
      </div>
    );
  };

  const nodeAria = (t: QuestNode, i: number) =>
    `第 ${i + 1} 格,${t.label}${t.done ? (t.failed ? ',次数用完了' : ',做完了') : i === view.nowIndex ? ',现在做这一件' : ''}`;

  return (
    <section className="hq-root" aria-label="今天的闯关地图">
      <header className="hq-hello">
        <img className="hq-greetart" src={`/eh/art/${greetArt(now, { noTaskToday: loaded && view.checkedIn && !view.hasTasks && !view.waitingCheckin })}.webp`} alt="" />
        <div className="hq-grow">
          <p className="hq-hi">{greeting(now)},{name}</p>
          <p className="hq-meta">
            {streakDays > 0 ? <>已经连着学了 <b>{streakDays}</b> 天</> : '今天也一起进步'}
          </p>
        </div>
        <a className="hq-coin" href="#my-coins" aria-label={`我的金币${balance !== null ? ` ${balance} 枚` : ''}`}>
          <span className="hq-coin-dot" aria-hidden />
          <b>{balance ?? '—'}</b>
        </a>
      </header>

      <div className="hq-titlerow">
        <h1 className="hq-h1">{title}</h1>
        <p className="hq-sub">{subtitle}</p>
      </div>

      {loadError && (
        <div className="hq-error" role="alert">
          今天的任务没取到(网络慢或服务器忙)。<button type="button" onClick={() => { void load(); }}>再试一次</button>
        </div>
      )}

      <div className="hq-layout">
        <div className="hq-main">
          <div className="hq-winbox">
          <div className={`hq-win ${wide ? 'wide' : 'tall'}`} ref={winRef} onScroll={measureAbove}>
            <div className={`hq-map ${wide ? 'wide' : 'tall'}`} ref={mapRef}>
              {wide && (
                <div className="hq-sky">
                  <h2 className="hq-h1">{title}</h2>
                  <p>{subtitle}</p>
                </div>
              )}
              {!loaded && <div className="hq-loading" aria-live="polite">在把今天的路铺好…</div>}
              {loaded && view.road.map((t, i) => {
                const p = pts[i];
                if (!p) return null;
                const cls = ['hq-node', t.done ? (t.failed ? 'fail' : 'done') : t.kind === 'wait' ? 'wait' : i === view.nowIndex ? 'now' : 'todo',
                  current === i ? 'sel' : '', stamped.has(t.key) ? 'stamp' : ''].filter(Boolean).join(' ');
                return (
                  <button key={t.key} type="button" className={cls} style={{ left: `${p[0]}%`, top: `${p[1]}%` }}
                    aria-label={nodeAria(t, i)} aria-pressed={current === i} onClick={() => choose(i)}>
                    <span className="hq-node-face" aria-hidden>{t.done ? (t.failed ? '✕' : '✓') : t.icon}</span>
                    <span className="hq-lab" aria-hidden>{t.label}</span>
                  </button>
                );
              })}
              {loaded && chestShown && (
                <button type="button" className={`hq-chest ${view.allDone ? 'open' : ''} ${current < 0 ? 'sel' : ''}`}
                  style={{ left: `${chestPt[0]}%`, top: `${chestPt[1]}%` }}
                  aria-label={view.allDone ? '宝箱打开了' : `终点宝箱,还剩 ${view.left} 格`} aria-pressed={current < 0}
                  onClick={() => choose(-1)}>
                  {view.allDone && <span className="hq-burst" aria-hidden />}
                  <span className="hq-lab gold" aria-hidden>{view.allDone ? '打开了!' : '宝箱'}</span>
                </button>
              )}
              {loaded && petPt && (
                <div className={`hq-pet ${petPt[0] < 22 ? 'r' : ''}`} style={{ left: `${petPt[0]}%`, top: `${petPt[1]}%` }} aria-hidden>
                  <img key={hopKey} className={hopKey ? 'hop' : ''} src={petImg} alt="" draggable={false} />
                  <span className="hq-say">
                    {view.allDone ? '到啦!' : !view.checkedIn ? '出发吗?' : stamped.size ? '又前进一格!' : view.hasTasks ? '一起做这件!' : '想练点什么?'}
                  </span>
                </div>
              )}
            </div>
          </div>
          {loaded && (above.count > 0 || above.chest) && (
            <button type="button" className="hq-above"
              onClick={() => winRef.current?.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })}>
              <span aria-hidden>↑</span>
              {above.count > 0 ? `上面还有 ${above.count} 格${above.chest ? ' · 宝箱' : ''}` : '上面是宝箱'}
            </button>
          )}
          </div>
          {wide && <p className="hq-hint">点路上任意一格看看是什么 · 电脑上按 ← → 换,回车开始</p>}

          {(view.bonus.length > 0 || view.later.length > 0) && (
            <div className="hq-bonus">
              {view.bonus.length > 0 && <p className="hq-bonus-h">{view.hasTasks ? '还想多练(不算今天的任务)' : '今天可以练这些'}</p>}
              <div className="hq-bonus-row">
                {view.bonus.map((b) => (
                  <button key={b.key} type="button" className={`hq-bonus-card ${b.done ? 'done' : ''}`} disabled={busy !== null || (b.done && b.kind !== 'quiz')}
                    onClick={() => { lastSwitch.current = 0; void run(b); }}>
                    <span className={`hq-ico sm ${b.done ? 'green' : b.tone}`} aria-hidden>{b.done ? '✅' : b.icon}</span>
                    <span className="hq-grow">
                      <b>{b.title}</b>
                      <small>{b.sub}</small>
                    </span>
                    <span className="hq-bonus-go" aria-hidden>{b.done ? (b.doneText || '做完了') : '›'}</span>
                  </button>
                ))}
              </div>
              {view.later.length > 0 && (
                <p className="hq-later">
                  🔒 {view.later.slice(0, 2).map((l) => `${l.title}(${l.when})`).join('、')}
                  {view.later.length > 2 ? ` 等 ${view.later.length} 件` : ''}
                </p>
              )}
            </div>
          )}
        </div>

        <aside className="hq-side">
          <article className="hq-card hq-pick" aria-live="polite">{loaded ? pickCard() : <div className="hq-skel" />}</article>

          {note && (
            <div className="hq-card hq-note">
              <p className="hq-note-who">💬 {note.author_name} {note.is_today ? '今天' : `${new Date(`${note.date}T00:00:00`).getMonth() + 1}月${new Date(`${note.date}T00:00:00`).getDate()}日`}对你说</p>
              <p className="hq-note-text">{note.content}</p>
            </div>
          )}

          {tutorStatus?.enabled && (
            <>
              {tutorStatus.review && (
                <button type="button" className="hq-card hq-row"
                  onClick={() => navigate('/student/tutor', { state: { review: { id: tutorStatus.review!.note_id, topic: tutorStatus.review!.topic } } })}>
                  <span className="hq-ico sm sky" aria-hidden>⚡</span>
                  <span className="hq-grow"><b>{tutorStatus.review.since}的「{tutorStatus.review.topic}」</b><small>小鹰老师 10 秒考考你</small></span>
                  <span className="hq-chev" aria-hidden>›</span>
                </button>
              )}
              <button type="button" className="hq-card hq-row" onClick={() => navigate('/student/tutor')}>
                <img className="hq-avatar sm" src="/tutor-avatar.jpg" alt="" />
                <span className="hq-grow"><b>问小鹰老师</b><small>不会的题问它 · 还能问 {tutorStatus.left} 次</small></span>
                <span className="hq-chev" aria-hidden>›</span>
              </button>
              <button type="button" className="hq-card hq-row" onClick={() => navigate('/student/homework-check')}>
                <span className="hq-ico sm orange" aria-hidden>📸</span>
                <span className="hq-grow"><b>作业做完了?拍一页</b><small>小鹰老师逐题批改,错的先给提示</small></span>
                <span className="hq-chev" aria-hidden>›</span>
              </button>
            </>
          )}

          {race && race.in_class && race.tip && (
            <button type="button" className="hq-card hq-row" onClick={() => navigate('/student/leaderboard')}>
              <span className="hq-ico sm yellow" aria-hidden>🏆</span>
              <span className="hq-grow"><b>今天的单词王</b><small>{race.tip}</small></span>
              <span className="hq-chev" aria-hidden>›</span>
            </button>
          )}

          {unresolvedMistakes > 0 && (
            <button type="button" className="hq-card hq-row" onClick={() => navigate('/student/mistake-book')}>
              <span className="hq-ico sm coral" aria-hidden>📒</span>
              <span className="hq-grow"><b>错题本 {unresolvedMistakes} 个词还要多练</b><small>点进去一个个攻克</small></span>
              <span className="hq-chev" aria-hidden>›</span>
            </button>
          )}
        </aside>
      </div>

      {showReport && report && <TodayReportDialog data={report} onClose={() => setShowReport(false)} />}
    </section>
  );
}
