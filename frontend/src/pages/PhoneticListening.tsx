/**
 * 音标听力 —— 学生端(2026-11-03)
 *
 * 纸书《听力练习本》那一页搬进 App: 每题听一个词,按老师写的提示(「3—4 尾2」)写出**单词和音标**,
 * 两个都对才算这题对。用户 11-03 选的: App 里听音打字 / 默认系统读、老师可换录音 / 单词和音标都写。
 *
 * 两种模式(用户「听力可以一页 9 个单词或者 20 个单词吗 你设计下两种模式」),顶上切换,按账号记住:
 *   卡片 · 一页 9 个: 三列三行,点哪张就读哪张、往哪张里填;填好一张判一张,判完当场翻出答案再读一遍,
 *     光标跳到下一张没做的 —— 和「卡片写音标」同一种做法
 *   整页 · 一页 20 个: 像练习本那一页,一行一题(电脑上两列);写完整页一起交,错的再改一次再交。
 *     「连着读」像老师报听写: 按顺序每个词读两遍、停几秒给孩子写
 * 判分两种模式同一套(服务端 /check 和 /check-page 共用 _grade_and_record): 单词和音标都对才算对,
 * 第一遍错只说哪里错、**不给答案**;第二遍单词对了就锁住,音标辅音回填只填元音;做对 / 第二遍判完 / 看答案才给答案。
 * 答案只在服务端,这一页拿不到单词(读音按题目 id 拉,网址里没有单词)。
 *
 * 2026-12 改版(折纸课桌,原型 .impeccable/mocks/student-redesign/screens/modules/phonetic-listening.html): 只换样子和交互,
 * 判分、读音、两种模式、连着读都和原来同一份代码。外框和「卡片写音标」同一套(eh-pp-,phonetic-practice.css),
 * 这一页自己的卡片 / 行在 phonetics.css(eh-pn-l)。✕ 和 Esc 先问一句再退;交卷没写完、换模式这两处原来用浏览器的确认框,改成底部弹层。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import useStudyTimeReporter from '../hooks/useStudyTimeReporter';
import IpaKeyboard from '../components/phonetics/IpaKeyboard';
import AnswerSlots from '../components/phonetics/AnswerSlots';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import { PpExitSheet, PpIpa, PpLoading, PpStageTop, type PpStep } from '../components/phonetics/ppParts';
import { isControl, keepFocusOff } from '../components/phonetics/ppUtils';
import '../styles/pages/phonetic-practice.css';
import '../styles/pages/phonetics.css';
import {
  checkListening, checkListeningPage, fetchAuthedAudio, getListeningSet, listeningAudioUrl,
  type ListeningCheckResult, type ListeningItemQ, type ListeningSetQ,
} from '../api/phoneticListening';
import { getErrorMessage } from '../utils/errorMessage';

type Mode = 'cards' | 'page';
/** 一页几题。改了要重新量: 卡片三列三行、整页 20 行,键盘和主按钮都要留在一屏里 */
const PAGE_SIZE: Record<Mode, number> = { cards: 9, page: 20 };
const MODE_LABEL: Record<Mode, string> = { cards: '一页 9 个', page: '一页 20 个' };

type Phase = 'loading' | 'error' | 'play' | 'summary';

/** 一题的作答状态。todo = 在填,judged = 第一遍错了等「改错的再交」,done = 结束(答案已揭示) */
interface ItemState {
  item: ListeningItemQ;
  /** 在整套里是第几题(1 起),和练习本上的 ①②③ 对得上 */
  no: number;
  pass: number;
  word: string;
  wordLocked: boolean;
  slots: (string | null)[];
  editable: number[];
  cursor: number;
  result: ListeningCheckResult | null;
  status: 'todo' | 'judged' | 'done';
  startTs: number;
}

interface Outcome {
  id: number; firstTry: boolean; correct: boolean; word: string;
  /** 下面三个只给结算页看(答案的音标、意思、孩子写的单词) */
  tokens?: string[]; meaning?: string | null; wrote?: string;
}

function newState(it: ListeningItemQ, no: number): ItemState {
  const stress = new Set(it.stress_at ?? []);
  const editable = Array.from({ length: it.slot_count }, (_, i) => i).filter(i => !stress.has(i));
  return {
    item: it, no, pass: 1, word: '', wordLocked: false,
    slots: Array.from({ length: it.slot_count }, (_, i) => (stress.has(i) ? 'ˈ' : null)),
    editable, cursor: editable[0] ?? -1, result: null, status: 'todo', startTs: Date.now(),
  };
}

/** 第二遍: 单词对了锁住(写错的留着让孩子改,不清空);音标辅音回填,只填元音格 */
function retryState(st: ItemState): ItemState {
  const r = st.result;
  if (!r) return st;
  const blanks = r.next_blanks ?? [];
  return {
    ...st, pass: 2, wordLocked: r.word_ok, slots: [...(r.prefill ?? st.slots)], editable: blanks,
    cursor: blanks[0] ?? -1, result: null, status: 'todo', startTs: Date.now(),
  };
}

const slotsLeft = (st: ItemState) => st.editable.filter(i => st.slots[i] == null).length;
const wordMissing = (st: ItemState) => !st.wordLocked && !st.word.trim();
const isReady = (st: ItemState) => !wordMissing(st) && slotsLeft(st) === 0;

function perUserKey(name: string) {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return `${name}_${u?.id ?? 'anon'}`;
  } catch {
    return `${name}_anon`;
  }
}

const sleep = (ms: number) => new Promise(r => window.setTimeout(r, ms));
const blurInput = () => { (document.activeElement as HTMLElement | null)?.blur?.(); };

export default function PhoneticListening() {
  const { setId } = useParams<{ setId: string }>();
  const goBack = useGoBack('/student/phonetics/textbook');

  const [data, setData] = useState<ListeningSetQ | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>(() =>
    (localStorage.getItem(perUserKey('listening_mode')) === 'page' ? 'page' : 'cards'));
  const [round, setRound] = useState<ListeningItemQ[]>([]);
  const [page, setPage] = useState(0);
  const [states, setStates] = useState<ItemState[]>([]);
  const [active, setActive] = useState(0);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [checking, setChecking] = useState(false);
  const [playingId, setPlayingId] = useState<number | null>(null);
  const [readingIdx, setReadingIdx] = useState<number | null>(null);
  const [audioErr, setAudioErr] = useState('');
  /** ✕ / Esc: 先问一句 */
  const [asking, setAsking] = useState(false);
  /** 交卷时还有没写完的 / 做了一半换模式: 底部弹层问一句(原来是浏览器的确认框) */
  const [confirm, setConfirm] = useState<null | { kind: 'submit' } | { kind: 'mode'; mode: Mode }>(null);

  useStudyTimeReporter(phase === 'summary');

  const noOf = useMemo(() => new Map((data?.items ?? []).map((it, i) => [it.id, i + 1])), [data]);
  const N = PAGE_SIZE[mode];
  const pages = Math.max(1, Math.ceil(round.length / N));
  const st = states[active] ?? null;
  const statesRef = useRef(states);
  statesRef.current = states;

  // ---- 读音: 带登录拉成 blob 缓存,一题只拉一次 ----
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cache = useRef(new Map<number, string>());
  const readToken = useRef(0);

  const urlOf = useCallback(async (it: ListeningItemQ) => {
    let url = cache.current.get(it.id);
    if (!url) {
      url = await fetchAuthedAudio(listeningAudioUrl(it));
      cache.current.set(it.id, url);
    }
    return url;
  }, []);

  /** 放一遍,放完(或 5 秒没放完)才 resolve。连着读和单放共用 */
  const playOnce = useCallback(async (it: ListeningItemQ) => {
    setAudioErr('');
    const url = await urlOf(it);
    const a = audioRef.current ?? new Audio();
    audioRef.current = a;
    a.pause();
    a.src = url;
    a.currentTime = 0;
    setPlayingId(it.id);
    try {
      await new Promise<void>((resolve, reject) => {
        const t = window.setTimeout(resolve, 5000);
        a.onended = () => { window.clearTimeout(t); resolve(); };
        a.onerror = () => { window.clearTimeout(t); resolve(); };
        a.play().catch(e => { window.clearTimeout(t); reject(e); });
      });
    } finally {
      setPlayingId(p => (p === it.id ? null : p));
    }
  }, [urlOf]);

  const stopReading = useCallback(() => {
    readToken.current++;
    setReadingIdx(null);
  }, []);

  /** 孩子自己点喇叭: 先停掉连着读 */
  const play = useCallback((it: ListeningItemQ | null | undefined) => {
    if (!it) return;
    stopReading();
    playOnce(it).catch(e => {
      setAudioErr((e as Error)?.name === 'NotAllowedError'
        ? '点一下喇叭就能听到' : getErrorMessage(e, '读音放不出来,点一下再听'));
    });
  }, [playOnce, stopReading]);

  /** 连着读(整页): 没做完的按顺序每个读两遍,读完停 3.5 秒给孩子写 */
  const startReading = async () => {
    const token = ++readToken.current;
    const list = statesRef.current.map((s, i) => ({ s, i })).filter(x => x.s.status !== 'done');
    try {
      for (const { s, i } of list) {
        if (readToken.current !== token) return;
        setReadingIdx(i);
        rowRefs.current[i]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        for (let r = 0; r < 2; r++) {
          await playOnce(s.item);
          if (readToken.current !== token) return;
          await sleep(r === 0 ? 900 : 3500);
          if (readToken.current !== token) return;
        }
      }
    } catch (e) {
      setAudioErr(getErrorMessage(e, '读音放不出来,点一下再听'));
    } finally {
      if (readToken.current === token) setReadingIdx(null);
    }
  };

  useEffect(() => () => {
    readToken.current++;
    audioRef.current?.pause();
    cache.current.forEach(u => URL.revokeObjectURL(u));
  }, []);

  // ---- 防误跳(和卡片写音标同一口径): 主按钮同一个位置,判完那一下的余点不算 ----
  const stageAt = useRef(Date.now());
  const accidental = () => Date.now() - stageAt.current < 350;
  const mark = () => { stageAt.current = Date.now(); };

  const mountPage = useCallback((items: ListeningItemQ[], p: number, m: Mode) => {
    const size = PAGE_SIZE[m];
    const list = items.slice(p * size, (p + 1) * size);
    readToken.current++;
    setReadingIdx(null);
    setPage(p);
    setStates(list.map(it => newState(it, noOf.get(it.id) ?? 0)));
    setActive(0);
    setPhase('play');
    stageAt.current = Date.now();
    // 这一页的读音先拉下来(一个词约 6KB),点喇叭不用等
    list.forEach(it => { urlOf(it).catch(() => {}); });
  }, [noOf, urlOf]);

  useEffect(() => {
    if (!setId) return;
    let alive = true;
    getListeningSet(setId)
      .then(d => {
        if (!alive) return;
        if (!d.items.length) { setError('这套听力还没有题目。'); setPhase('error'); return; }
        setData(d);
        setRound(d.items);
      })
      .catch(e => { if (alive) { setError(getErrorMessage(e, '题目加载失败,请检查网络后重试。')); setPhase('error'); } });
    return () => { alive = false; };
  }, [setId]);

  // 题目到了(noOf 也跟着有了)再排第一页 —— 分开两步,mountPage 才拿得到题号
  const mounted = useRef(false);
  useEffect(() => {
    if (data && round.length && !mounted.current) {
      mounted.current = true;
      mountPage(round, 0, mode);
    }
  }, [data, round, mode, mountPage]);

  const update = (i: number, patch: Partial<ItemState>) =>
    setStates(prev => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  /** 换一张 / 一行。卡片模式点到别的卡就读它(点就是一次手势,浏览器放行) */
  const select = (i: number) => {
    if (i === active) return;
    setActive(i);
    if (mode === 'cards' && states[i]?.status !== 'done') play(states[i]?.item);
  };

  // 换卡 / 换行时滚进屏幕(矮屏上卡片区要滚)
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    if (readingIdx == null) rowRefs.current[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, page, readingIdx]);

  // ---- 填音标(打进当前这一题)----
  const onKey = (p: string) => {
    blurInput();   // 手机上系统键盘还开着会盖住音标键盘
    if (!st || st.status !== 'todo' || st.cursor < 0) return;
    const slots = st.slots.map((v, i) => (i === st.cursor ? p : v));
    const cursor = st.editable.find(i => i > st.cursor && slots[i] == null)
      ?? st.editable.find(i => slots[i] == null) ?? -1;
    update(active, { slots, cursor });
  };
  const onBackspace = () => {
    if (!st || st.status !== 'todo') return;
    const t = st.cursor >= 0 && st.slots[st.cursor] != null
      ? st.cursor : [...st.editable].reverse().find(i => st.slots[i] != null);
    if (t == null) return;
    update(active, { slots: st.slots.map((v, i) => (i === t ? null : v)), cursor: t });
  };

  const nextOpen = (list: ItemState[], from: number) => {
    for (let k = 1; k <= list.length; k++) {
      const j = (from + k) % list.length;
      if (list[j].status !== 'done') return j;
    }
    return -1;
  };

  const record = (s: ItemState, r: ListeningCheckResult) =>
    setOutcomes(o => [...o, { id: s.item.id, firstTry: s.pass === 1 && r.all_correct,
      correct: r.all_correct, word: r.answer?.word ?? '',
      tokens: r.answer?.phonetic_tokens, meaning: r.answer?.meaning, wrote: s.word.trim() }]);

  // ---- 卡片模式: 一张一张判 ----
  const submitCard = async (giveUp = false) => {
    if (!st || checking || st.status !== 'todo') return;
    if (!giveUp && !isReady(st)) return;
    if (accidental()) return;
    const i = active;
    const s = st;
    setChecking(true);
    try {
      const r = await checkListening({
        item_id: s.item.id, pass_number: s.pass, word: s.word, phonetic: s.slots, give_up: giveUp,
        duration_ms: Date.now() - s.startTs,
      });
      mark();
      if (r.finished) {
        const list = states.map((x, j) => (j === i ? { ...x, status: 'done' as const, result: r, cursor: -1 } : x));
        setStates(list);
        record(s, r);
        play(s.item);
        const nx = nextOpen(list, i);
        if (nx >= 0) setActive(nx);
      } else {
        update(i, { status: 'judged', result: r, cursor: -1 });
      }
    } catch (e) {
      setError(getErrorMessage(e, '判分失败,请检查网络后重试。'));
      setPhase('error');
    } finally {
      setChecking(false);
    }
  };

  const retryCard = () => {
    if (!st || st.status !== 'judged' || accidental()) return;
    update(active, retryState(st));
    mark();
  };

  const goNextOpen = () => {
    if (accidental()) return;
    const nx = nextOpen(states, active);
    if (nx >= 0) { setActive(nx); play(states[nx].item); mark(); }
  };

  // ---- 整页模式: 整页一起交 ----
  const todoRows = states.filter(s => s.status === 'todo');
  const judgedRows = states.filter(s => s.status === 'judged');
  const notFilled = todoRows.filter(s => !isReady(s)).length;

  /** sure = 孩子在「还有几题没写完」那一问里点了「就这样交」 */
  const submitPage = async (sure = false) => {
    if (checking || !todoRows.length) return;
    if (!sure && accidental()) return;
    if (notFilled && !sure) { setConfirm({ kind: 'submit' }); return; }
    setConfirm(null);
    stopReading();
    const pass = todoRows[0].pass;
    const startTs = Math.min(...todoRows.map(s => s.startTs));
    setChecking(true);
    try {
      const r = await checkListeningPage({
        set_id: Number(setId), pass_number: pass, duration_ms: Date.now() - startTs,
        answers: todoRows.map(s => ({ item_id: s.item.id, word: s.word, phonetic: s.slots })),
      });
      mark();
      const byId = new Map(r.results.map(x => [x.item_id, x]));
      // 先算好新状态再记成绩: 记成绩放进 setStates 的更新函数里,React 开发模式会跑两遍 → 每题算两次
      // (本机浏览器实测「对了 4 / 40 题」)
      const list = statesRef.current.map(s => {
        const res = byId.get(s.item.id);
        if (!res) return s;
        return { ...s, result: res, cursor: -1, status: res.finished ? 'done' as const : 'judged' as const };
      });
      list.forEach(s => { if (s.status === 'done' && byId.get(s.item.id)?.finished) record(s, s.result!); });
      setStates(list);
      setActive(0);
    } catch (e) {
      setError(getErrorMessage(e, '交卷失败,请检查网络后重试。'));
      setPhase('error');
    } finally {
      setChecking(false);
    }
  };

  const retryPage = () => {
    if (!judgedRows.length || accidental()) return;
    const list = states.map(s => (s.status === 'judged' ? retryState(s) : s));
    setStates(list);
    setActive(Math.max(0, list.findIndex(s => s.status === 'todo')));
    mark();
  };

  // ---- 翻页 / 换模式 / 再来一轮 ----
  const allDone = states.length > 0 && states.every(s => s.status === 'done');

  const nextPage = () => {
    if (accidental()) return;
    if (page + 1 < pages) mountPage(round, page + 1, mode);
    else { stopReading(); setPhase('summary'); mark(); }
  };

  const switchMode = (m: Mode, sure = false) => {
    if (m === mode) return;
    // 重音符格子一开始就印着 ˈ,不算孩子填过
    const started = outcomes.length > 0
      || states.some(s => s.status !== 'todo' || s.word || s.editable.some(i => s.slots[i] != null));
    if (started && !sure) { setConfirm({ kind: 'mode', mode: m }); return; }
    setConfirm(null);
    localStorage.setItem(perUserKey('listening_mode'), m);
    setMode(m);
    setOutcomes([]);
    mountPage(round, 0, m);
  };

  const restart = (items: ListeningItemQ[]) => {
    if (accidental()) return;
    setRound(items);
    setOutcomes([]);
    mountPage(items, 0, mode);
  };

  // ---- 主按钮(回车同一个动作)----
  const primaryAction = () => {
    if (phase === 'summary') {
      if (accidental()) return;
      const wrongIds = new Set(outcomes.filter(o => !o.correct).map(o => o.id));
      if (wrongIds.size && data) return restart(data.items.filter(i => wrongIds.has(i.id)));
      return goBack();
    }
    if (phase !== 'play') return;
    if (allDone) return nextPage();
    if (mode === 'cards') {
      if (st?.status === 'judged') return retryCard();
      if (st?.status === 'done') return goNextOpen();
      if (st && isReady(st)) void submitCard();
      return;
    }
    if (judgedRows.length) return retryPage();
    void submitPage();
  };
  const primaryRef = useRef(primaryAction);
  primaryRef.current = primaryAction;
  const backRef = useRef(onBackspace);
  backRef.current = onBackspace;
  const moveRef = useRef((d: number) => { void d; });
  moveRef.current = (d: number) => { if (states.length) select((active + d + states.length) % states.length); };
  const replayRef = useRef(() => {});
  replayRef.current = () => { if (phase === 'play' && st) play(st.item); };
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      // 弹层(退出 / 交卷 / 换模式 / 「怎么打」)开着: 键交给弹层
      if (document.querySelector('[aria-modal="true"]')) return;
      const t = e.target as HTMLElement | null;
      const inInput = t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA';
      if (e.key === 'Escape') {
        if (inInput) { t?.blur(); return; }
        if (phaseRef.current === 'play') { e.preventDefault(); setAsking(true); }
        return;
      }
      if (e.key === 'Enter') {
        // 单词框里回车 = 写完单词,收起系统键盘去点音标(不交卷)
        if (inInput) { e.preventDefault(); t?.blur(); return; }
        // 用 Tab 走到某个按钮上: 回车交给浏览器去点它
        if (isControl(t)) return;
        e.preventDefault();
        primaryRef.current();
        return;
      }
      if (inInput) return;
      if (e.key === 'Backspace') { e.preventDefault(); backRef.current(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); moveRef.current(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); moveRef.current(-1); }
      else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); replayRef.current(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // ---------------------------------------------------------------- 渲染

  const whereText = data ? `音标听力 · ${data.title}` : '音标听力';
  const unit = mode === 'cards' ? '组' : '页';

  if (phase === 'loading') {
    return <PpLoading onClose={goBack} where={whereText} kind={mode === 'cards' ? 'cards' : 'rows'} />;
  }
  if (phase === 'error') {
    // 没题是「空」不是出错;做到一半判分失败,写着的都还在,回去接着做就行(不用重开整页)
    const empty = !data && error.startsWith('这套听力还没有题目');
    const midway = !!data && states.length > 0;
    return (
      <div className="eh-root eh-stage eh-pp">
        <PpStageTop onClose={goBack} where={whereText} />
        <main className="eh-stage-body">
          {empty ? (
            <EhState
              kind="empty"
              art="/eh/art/pg-listening.webp"
              title="这套听力还没有题目"
              desc="老师还没往这一套里放词,先回目录练别的。"
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={goBack}>回目录</button>}
            />
          ) : (
            <EhState
              kind="error"
              title={midway ? '这一下没交上' : '这一页没打开'}
              desc={error}
              action={(
                <>
                  {midway ? (
                    <button type="button" className="eh-btn eh-btn-primary" onClick={() => { setError(''); setPhase('play'); mark(); }}>
                      回去再交一次
                    </button>
                  ) : (
                    <button type="button" className="eh-btn eh-btn-primary" onClick={() => window.location.reload()}>重试</button>
                  )}
                  <button type="button" className="eh-btn eh-btn-ghost" onClick={goBack}>返回</button>
                </>
              )}
            />
          )}
        </main>
      </div>
    );
  }

  if (phase === 'summary') {
    const wrong = outcomes.filter(o => !o.correct);
    const total = outcomes.length;
    const right = total - wrong.length;
    const first = outcomes.filter(o => o.firstTry).length;
    // 结算统一样子: 全对绿、对了六成以上橙、再少蓝(没过不用红)
    const tone = wrong.length === 0 ? 'great' : right >= total * 0.6 ? 'good' : 'retry';
    const itemOf = new Map((data?.items ?? []).map(it => [it.id, it]));
    return (
      <div className="eh-root eh-result eh-pp-sum eh-pn-lsum">
        <section className={`eh-result-hero eh-${tone}`}>
          {tone !== 'retry' && <div className="eh-confetti" />}
          <div className="eh-art"><img src={`/eh/art/result-phonetic-${tone}.webp`} alt="" /></div>
          <div className="eh-score" aria-label={`对了 ${right} 个,共 ${total} 个`}>{right}<small> / {total}</small></div>
          <h1 className="eh-h2 eh-mt-8">{data?.title} {wrong.length ? '做完了' : '全对了'}</h1>
          <p className="eh-t-sm eh-pn-lsum-sub">单词和音标都对才算对</p>
        </section>

        <div className="eh-body eh-pp-sumbody">
          <div className="eh-stat3">
            <div className="eh-stat"><div className="eh-v eh-c-green">{first}</div><div className="eh-k">一遍就对</div></div>
            <div className="eh-stat"><div className="eh-v eh-c-orange">{right - first}</div><div className="eh-k">改一次对</div></div>
            <div className="eh-stat"><div className="eh-v">{wrong.length}</div><div className="eh-k">还没对</div></div>
          </div>
          {wrong.length > 0 ? (
            <section className="eh-card eh-pad eh-mt-12" aria-label="还没对的">
              <h2 className="eh-h3 eh-pn-lsum-h">这 {wrong.length} 个还要再练<small>点喇叭听一遍</small></h2>
              <div className="eh-pn-lsum-list">
                {wrong.map(o => (
                  <div className="eh-pn-lsum-li" key={o.id}>
                    <div className="eh-grow">
                      <div className="eh-pn-lsum-w">
                        <b className="eh-word">{o.word}</b>
                        {o.tokens && o.tokens.length > 0 && <PpIpa tokens={o.tokens} />}
                      </div>
                      <div className="eh-pn-lsum-meta">
                        {o.meaning ? `${o.meaning} · ` : ''}{o.wrote ? `你写的 ${o.wrote}` : '没写出来'}
                      </div>
                    </div>
                    {itemOf.get(o.id) && (
                      <button type="button" className="eh-speak eh-sm" aria-label={`听 ${o.word}`} onClick={() => play(itemOf.get(o.id))}>
                        <EhIcon name="speaker" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <p className="eh-t-md eh-muted eh-center eh-mt-12" style={{ margin: '12px 0 0' }}>
              每个词都听写对了。想更熟就整套再来一遍,不然回目录练下一套。
            </p>
          )}
        </div>

        <div className="eh-stage-dock">
          {wrong.length > 0 && data ? (
            <>
              <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg"
                onClick={() => restart(data.items.filter(i => wrong.some(w => w.id === i.id)))}>
                只练没对的 {wrong.length} 个 <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
              </button>
              <div className="eh-grid-2">
                <button type="button" className="eh-btn eh-btn-ghost" onClick={() => restart(data.items)}>整套再来一遍</button>
                <button type="button" className="eh-btn eh-btn-ghost" onClick={goBack}>完成</button>
              </div>
            </>
          ) : (
            <>
              <button type="button" className="eh-btn eh-btn-green eh-block eh-lg" onClick={goBack}>
                完成 <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
              </button>
              {data && <button type="button" className="eh-btn eh-btn-ghost eh-block" onClick={() => restart(data.items)}>整套再来一遍</button>}
            </>
          )}
        </div>
      </div>
    );
  }

  const doneHere = states.filter(s => s.status === 'done').length;
  const lastPage = page + 1 >= pages;

  // 主按钮排进键盘最后一行,换字不换位置;350ms 防误跳在各个动作里
  let primary: React.ReactNode;
  if (allDone) {
    primary = (
      <button type="button" onClick={nextPage} className="eh-btn eh-btn-green eh-block">
        <span className="eh-trunc">{lastPage ? '看结果' : `下一${unit}`}</span><EhIcon name="chevron" />
      </button>
    );
  } else if (mode === 'cards') {
    if (st?.status === 'judged') {
      primary = (
        <button type="button" onClick={retryCard} className="eh-btn eh-btn-primary eh-block">
          <span className="eh-trunc">再改一次这张</span><span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
        </button>
      );
    } else if (st?.status === 'done') {
      primary = (
        <button type="button" onClick={goNextOpen} className="eh-btn eh-btn-primary eh-block">
          <span className="eh-trunc">下一个</span><span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
        </button>
      );
    } else {
      const ready = !!st && isReady(st);
      const label = !st ? '' : checking ? '在看…' : wordMissing(st) ? '先写单词' : slotsLeft(st) ? `音标还有 ${slotsLeft(st)} 格` : '看看这张对不对';
      primary = (
        <button type="button" onClick={() => submitCard()} disabled={!ready || checking} className="eh-btn eh-btn-primary eh-block">
          {checking && <span className="eh-pp-spin" aria-hidden />}
          <span className="eh-trunc">{label}</span>
          {ready && !checking && <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>}
        </button>
      );
    }
  } else if (judgedRows.length) {
    primary = (
      <button type="button" onClick={retryPage} className="eh-btn eh-btn-primary eh-block">
        <span className="eh-trunc">改错的 {judgedRows.length} 题</span><span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
      </button>
    );
  } else {
    const second = todoRows[0]?.pass === 2;
    primary = (
      <button type="button" onClick={() => void submitPage()} disabled={checking || !todoRows.length} className="eh-btn eh-btn-primary eh-block">
        {checking && <span className="eh-pp-spin" aria-hidden />}
        <span className="eh-trunc">
          {checking ? '在判…' : second ? '改好了,再交一次' : '交卷'}{!checking && notFilled ? ` · ${notFilled} 题没写` : ''}
        </span>
        {!checking && <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>}
      </button>
    );
  }

  const steps: PpStep[] = Array.from({ length: pages }, (_, i) => ({
    label: `第 ${i + 1} ${unit}`,
    state: i < page ? 'done' : i === page ? 'now' : 'todo',
    pct: i === page ? doneHere / Math.max(1, states.length) : undefined,
  }));

  // 右边「这一套 N 个」: 前几页看结果,这一页看现在的样子
  const outcomeById = new Map(outcomes.map(o => [o.id, o]));
  const mapTone = (k: number) => {
    const onPage = Math.floor(k / N) === page;
    const local = k - page * N;
    if (onPage && local === active && states[local]?.status !== 'done') return 'eh-cur';
    if (onPage && states[local]?.status === 'judged') return 'eh-no';
    const o = outcomeById.get(round[k].id);
    if (!o) return onPage && local === active ? 'eh-cur' : '';
    return o.firstTry ? 'eh-ok' : o.correct ? 'eh-mid' : 'eh-no';
  };

  const rowProps = (s: ItemState, i: number) => ({
    st: s, active: i === active, reading: i === readingIdx, playing: playingId === s.item.id,
    onSelect: () => select(i),
    onPlay: () => { setActive(i); play(s.item); },
    onWord: (w: string) => update(i, { word: w }),
    onSlot: (k: number) => { blurInput(); setActive(i); if (s.status === 'todo') update(i, { cursor: k }); },
  });
  // 外面套一层 div 挂 ref(滚进屏幕用),不把 ref 回调当 prop 传进卡片 —— 和别的 prop 混在一起 lint 会判成渲染时读 ref
  const holder = (i: number) => (el: HTMLDivElement | null) => { rowRefs.current[i] = el; };

  return (
    <div className={`eh-root eh-stage eh-pp eh-pp-fixed eh-pp-wide eh-pn-ls ${mode === 'page' ? 'is-page' : ''}`}>
      <PpStageTop
        onClose={() => setAsking(true)}
        where={`${whereText} · 第 ${page + 1} ${unit}`}
        count={`${outcomes.length}/${round.length}`}
        steps={pages > 1 ? steps : undefined}
      />

      <div className="eh-pp-wrap">
        <main className="eh-pp-main" onMouseDown={keepFocusOff}>
          <div className="eh-pn-lmode">
            <div className="eh-pill-tabs" role="group" aria-label="一页放几个">
              {(['cards', 'page'] as Mode[]).map(m => (
                <button key={m} type="button" className={mode === m ? 'eh-on' : ''} aria-pressed={mode === m} onClick={() => switchMode(m)}>
                  {MODE_LABEL[m]}
                </button>
              ))}
            </div>
            <span className={`eh-pn-lmode-t ${audioErr ? 'is-err' : ''}`} role={audioErr ? 'status' : undefined}>
              {audioErr || (mode === 'cards' ? '点哪张就读哪张,换模式从第一题重来' : '写完整页一起交,换模式从第一题重来')}
            </span>
          </div>

          {mode === 'cards' ? (
            <>
              <div className="eh-pn-lgrid">
                {states.map((s, i) => (
                  <div key={`${page}-${s.item.id}`} ref={holder(i)}><ListenCard {...rowProps(s, i)} /></div>
                ))}
              </div>
              {/* 「看答案」和主按钮隔开,手快不会点错 */}
              <div className="eh-pp-giveup">
                <button type="button" onClick={() => submitCard(true)} disabled={!st || st.status !== 'todo' || checking} className="eh-btn eh-btn-text">
                  这张不会?看答案(算没写对)
                </button>
              </div>
            </>
          ) : (
            <>
              <div className={`eh-pn-lreadall ${readingIdx != null ? 'is-on' : ''}`}>
                <EhIcon name="speaker" />
                <span className="eh-grow">
                  {readingIdx != null ? `在读第 ${states[readingIdx]?.no ?? ''} 题,每个读两遍` : '连着读: 没写的按顺序每个读两遍,中间停 3.5 秒'}
                </span>
                {readingIdx != null ? (
                  <button type="button" className="eh-btn eh-btn-ghost eh-pn-lreadbtn" onClick={stopReading}>停</button>
                ) : (
                  <button type="button" className="eh-btn eh-btn-sky eh-pn-lreadbtn" onClick={() => void startReading()}
                    disabled={allDone || !!judgedRows.length}>
                    连着读
                  </button>
                )}
              </div>
              <div className="eh-pn-lrows">
                {states.map((s, i) => (
                  <div key={`${page}-${s.item.id}`} ref={holder(i)}><ListenRow {...rowProps(s, i)} /></div>
                ))}
              </div>
            </>
          )}
        </main>

        <div className="eh-pp-rcol">
          <div className="eh-pp-dock">
            <IpaKeyboard
              skin="eh"
              onKey={onKey}
              onBackspace={onBackspace}
              onClear={() => {}}
              full={!st || st.cursor < 0}
              disabled={!st || st.status !== 'todo'}
              dense
              action={primary}
            />
          </div>

          <section className="eh-side-card eh-hide-m" aria-label="这一套的进度">
            <h3>这一套 {round.length} 个<small>这一{unit}第 {page * N + 1}—{page * N + states.length} 个</small></h3>
            <div className="eh-wordmap">
              {round.map((it, k) => <span key={it.id} className={mapTone(k)}>{noOf.get(it.id) ?? k + 1}</span>)}
            </div>
            <div className="eh-legend">
              <span><i style={{ background: 'var(--green-soft)' }} />一遍对</span>
              <span><i style={{ background: 'var(--yellow-soft)' }} />改一次对</span>
              <span><i style={{ background: 'var(--coral-soft)' }} />要再改 / 看了答案</span>
              <span><i style={{ boxShadow: 'inset 0 0 0 2px var(--orange)' }} />现在</span>
            </div>
          </section>
          <section className="eh-side-card eh-hide-m">
            <h3>键盘就能做</h3>
            <div className="eh-keys">
              <div><span className="eh-kbd">↵</span> {mode === 'cards' ? '判这一张 / 下一个' : '交卷'}(单词框里回车 = 写完单词)</div>
              <div><span className="eh-kbd">R</span> 再读一遍这个词</div>
              <div><span className="eh-kbd">←</span><span className="eh-kbd">→</span> 换一{mode === 'cards' ? '张' : '题'}</div>
              <div><span className="eh-kbd">Esc</span> 先不做了(会先问一句)</div>
            </div>
          </section>
        </div>
      </div>

      <PpExitSheet
        open={asking}
        onStay={() => setAsking(false)}
        onLeave={() => { stopReading(); goBack(); }}
        stayLabel="接着做"
        text={outcomes.length ? `判过的 ${outcomes.length} 个都记下了。退出以后再进来,要从第一题重新做。` : '退出以后再进来,要从第一题重新做。'}
      />

      <EhSheet
        open={confirm?.kind === 'submit'}
        onClose={() => setConfirm(null)}
        title={`还有 ${notFilled} 题没写完`}
        label="确认交卷"
      >
        <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>
          没写完的算错{todoRows[0]?.pass === 1 ? ',错了还能再改一次' : ''}。现在交吗?
        </p>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={() => setConfirm(null)} data-autofocus>接着写</button>
        <button type="button" className="eh-btn eh-btn-text eh-block" onClick={() => void submitPage(true)}>就这样交</button>
      </EhSheet>

      <EhSheet
        open={confirm?.kind === 'mode'}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === 'mode' ? `换成${MODE_LABEL[confirm.mode]}吗?` : ''}
        label="确认换模式"
      >
        <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>换了要从这一套第一题重新开始,做过的记录都留着。</p>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={() => setConfirm(null)} data-autofocus>不换,接着做</button>
        <button type="button" className="eh-btn eh-btn-text eh-block"
          onClick={() => { if (confirm?.kind === 'mode') switchMode(confirm.mode, true); }}>
          换,从第一题开始
        </button>
      </EhSheet>
    </div>
  );
}

interface RowProps {
  st: ItemState;
  active: boolean;
  reading: boolean;
  playing: boolean;
  onSelect: () => void;
  onPlay: () => void;
  onWord: (w: string) => void;
  onSlot: (i: number) => void;
}

function Speaker({ st, playing, onPlay }: Pick<RowProps, 'st' | 'playing' | 'onPlay'>) {
  return (
    <button type="button" onClick={e => { e.stopPropagation(); onPlay(); }} aria-label={`听第 ${st.no} 个`}
      className={`eh-pn-lsp ${playing ? 'is-playing' : ''}`}>
      <EhIcon name="speaker" />
    </button>
  );
}

function WordInput({ st, onWord, onSelect }: Pick<RowProps, 'st' | 'onWord' | 'onSelect'>) {
  const judged = st.status === 'judged';
  const tone = judged ? (st.result?.word_ok ? 'is-ok' : 'is-bad') : st.wordLocked ? 'is-ok' : '';
  return (
    <input
      value={st.word}
      onChange={e => onWord(e.target.value)}
      onFocus={onSelect}
      onClick={e => e.stopPropagation()}
      disabled={st.wordLocked || st.status !== 'todo'}
      autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" enterKeyHint="done"
      placeholder={st.wordLocked ? '单词对了' : '写单词'}
      aria-label={`第 ${st.no} 个的单词`}
      className={`eh-field eh-pn-winp ${tone}`}
    />
  );
}

/** 第一遍错了: 只说哪样错、错几格,不给答案;第二遍提醒只改元音 */
function JudgedNote({ st }: { st: ItemState }) {
  const r = st.result;
  if (st.status !== 'judged' || !r) {
    return st.pass === 2 && st.status === 'todo' ? <p className="eh-pn-lnote is-p2">第二遍 · 音标只改元音</p> : null;
  }
  return (
    <p className="eh-pn-lnote is-bad">
      {!r.word_ok && '单词错'}{!r.word_ok && !r.phonetic_ok && ' · '}{!r.phonetic_ok && `音标错 ${r.wrong_indexes.length} 格`}
    </p>
  );
}

/** 结束的一题: 单词 + 彩色音标 + 一遍对 / 第二遍对 / 答案,写错的带上自己写的 */
function AnswerShown({ st }: { st: ItemState }) {
  const a = st.result?.answer;
  if (!a) return null;
  const right = !!st.result?.all_correct;
  return (
    <div className="eh-pn-lans">
      <div className="eh-pn-lans-w eh-word">{a.word}</div>
      <span className="eh-pp-plate"><PpIpa tokens={a.phonetic_tokens} text={a.phonetic} /></span>
      <div className="eh-pn-lans-m">
        <b>{right ? (st.pass === 1 ? '一遍对' : '第二遍对') : '答案'}</b>
        {a.meaning ? ` · ${a.meaning}` : ''}
        {!right && <span className="eh-pn-lans-you"> · 你写的 {st.word.trim() || '(没写)'}</span>}
      </div>
    </div>
  );
}

const slotSize = (n: number) => (n <= 3 ? 'xs' as const : 'xxs' as const);

/** 卡片模式的一张卡(一页 9 张,三列) */
function ListenCard(p: RowProps) {
  const { st, active } = p;
  const done = st.status === 'done';
  const judged = st.status === 'judged';
  const right = !!st.result?.all_correct;
  return (
    <div
      onClick={p.onSelect}
      className={`eh-pn-lc ${done ? (right ? 'is-ok' : 'is-ans') : judged ? 'is-bad' : ''} ${active ? 'is-cur' : ''}`}
    >
      <div className="eh-pn-ltop">
        <span className="eh-pn-lno eh-num">{st.no}</span>
        <Speaker st={st} playing={p.playing} onPlay={p.onPlay} />
        <span className="eh-pn-lhint" title={st.item.hint ?? ''}>{st.item.hint}</span>
      </div>
      {done ? (
        <AnswerShown st={st} />
      ) : (
        <>
          <WordInput st={st} onWord={p.onWord} onSelect={p.onSelect} />
          <div className="eh-pn-lslots">
            <AnswerSlots skin="eh" slots={st.slots} editable={st.editable} cursor={active && st.status === 'todo' ? st.cursor : -1}
              correct={judged ? st.result?.per_slot : undefined} size={slotSize(st.slots.length)} onSlotClick={p.onSlot} />
          </div>
          <JudgedNote st={st} />
        </>
      )}
    </div>
  );
}

/** 整页模式的一行(一页 20 行,像练习本) */
function ListenRow(p: RowProps) {
  const { st, active, reading } = p;
  const done = st.status === 'done';
  const judged = st.status === 'judged';
  const right = !!st.result?.all_correct;
  return (
    <div
      onClick={p.onSelect}
      className={`eh-pn-lrow ${done ? (right ? 'is-ok' : 'is-ans') : judged ? 'is-bad' : ''} ${active && !done ? 'is-cur' : ''} ${reading ? 'is-reading' : ''}`}
    >
      <span className="eh-pn-lno eh-num">{st.no}</span>
      <Speaker st={st} playing={p.playing || reading} onPlay={p.onPlay} />
      <span className="eh-pn-lhint">{st.item.hint || <i>(没有提示)</i>}</span>
      <div className="eh-pn-linp">
        {done ? (
          <AnswerShown st={st} />
        ) : (
          <>
            <WordInput st={st} onWord={p.onWord} onSelect={p.onSelect} />
            <div className="eh-pn-lslots">
              <AnswerSlots skin="eh" slots={st.slots} editable={st.editable} cursor={active && st.status === 'todo' ? st.cursor : -1}
                correct={judged ? st.result?.per_slot : undefined} size="compact" onSlotClick={p.onSlot} />
            </div>
            <JudgedNote st={st} />
          </>
        )}
      </div>
    </div>
  );
}
