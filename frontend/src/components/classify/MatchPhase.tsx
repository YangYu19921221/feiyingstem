/**
 * 分类记忆「连连看」(2026-12-08,用户「在分类加个中英文连连看」)
 *
 * 每组 分类 → 连连看 → 听写。左边英文、右边中文,点一个英文再点它的中文(或按住拖过去)就连上一根线。
 * 规则(分版、怎么算连对、几次连错给提示、为什么不记分)在 matchModel.ts 文件头,这里只管画和手感:
 *   - 点英文就读一遍(同一个 Edge TTS 声音);连对: 线变绿、两张卡亮一下再淡下去,位置不动(不重排,免得点错);
 *     连错: 线变红、两张卡抖一下,先点的那张还选着,接着找
 *   - 一版连完停一下写「第 N 版连完了」,接着下一版;全部连完出小结(用时 / 一次就对 / 最多连对 / 连错过的词)
 *   - 电脑上 1–6 选英文、A–F 选中文;换版 350ms 内的点击不算(上一版最后那一下会点穿)
 *   - 用时只和自己上次比(localStorage),不和同学比;切出页面、发呆提醒盖着时停表
 * 样式 styles/pages/classify-match.css(类名 eh-mm- 开头)。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import type { WordData } from '../../api/progress';
import { posMeaning, posMeaningParts } from '../../utils/wordMeaning';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { SpeakerGlyph } from './SpeakerButton';
import { StageBridge } from './DictationPhase';
import { useClassifyStage } from './stageContext';
import {
  HINT_AFTER, bestLine, buildBoards, confusedIds, formatClock, judgePair, partnerOf, type MatchBoard,
} from './matchModel';
import '../../styles/pages/classify-steps.css';
import '../../styles/pages/classify-match.css';

type Side = 'L' | 'R';
interface Pick { side: Side; id: number }
interface Line { key: number; kind: 'ok' | 'bad'; x1: number; y1: number; x2: number; y2: number }
interface Drag { side: Side; id: number; x1: number; y1: number; x2: number; y2: number; over: Pick | null }

interface MatchPhaseProps {
  words: WordData[];
  onComplete: () => void;
  playAudio: (text: string, rate?: number, wordId?: number) => Promise<boolean>;
  /** 个人最快用时存在哪个 localStorage 键(按人 + 单元 + 组);不给就不记 */
  bestKey?: string;
  /** 发呆提醒盖着时停表 */
  paused?: boolean;
}

const OK_HOLD = 620;      // 连对后两张绿着停多久再淡下去
const BAD_HOLD = 460;     // 连错的红线和抖动
const CLEAR_HOLD = 950;   // 「这一版连完了」停多久
const KEYS_R = 'abcdef';

/** 事件里取时间用(写在组件外面: 组件里直接调 performance.now 会被当成渲染时的副作用) */
function clockNow(): number {
  return performance.now();
}

function readBest(key?: string): number | null {
  if (!key) return null;
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch { return null; }
}

/** 两张卡之间那根线: 从左往右的一条 S 形软线 */
function curve(x1: number, y1: number, x2: number, y2: number, dir: 1 | -1): string {
  const k = Math.max(18, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dir * k} ${y1}, ${x2 - dir * k} ${y2}, ${x2} ${y2}`;
}

function enSizeClass(word: string): string {
  const n = word.length;
  if (n > 16) return ' is-xlong';
  if (n > 10) return ' is-long';
  return '';
}

export default function MatchPhase({ words, onComplete, playAudio, bestKey, paused = false }: MatchPhaseProps) {
  const stage = useClassifyStage();
  const [boards, setBoards] = useState<MatchBoard<WordData>[]>(() => buildBoards(words));
  const total = words.length;
  const [boardIdx, setBoardIdx] = useState(0);
  const board = boards[boardIdx];

  const [matchedL, setMatchedL] = useState<Set<number>>(() => new Set());
  const [matchedR, setMatchedR] = useState<Set<number>>(() => new Set());
  const [doneBefore, setDoneBefore] = useState(0);   // 前几版连上的对数
  const [selected, setSelected] = useState<Pick | null>(null);
  const [flash, setFlash] = useState<{ kind: 'ok' | 'bad'; l: number; r: number; key: number } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [wrongBy, setWrongBy] = useState<Map<string, number>>(() => new Map());
  const [wrongPairs, setWrongPairs] = useState<Array<[number, number]>>([]);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [clearing, setClearing] = useState(false);
  const [done, setDone] = useState(false);
  const [touched, setTouched] = useState(false);       // 碰过一张卡以后,第一张卡不再轻轻跳着招手
  const [say, setSay] = useState('');                   // 读屏念的那句
  const [sideShown, setSideShown] = useState(false);

  // 用时: 只数页面在前台、没被发呆提醒盖住的时间。毫秒记在 ref 里,秒数变了才重画
  const elapsedRef = useRef(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (done || paused) { lastTick.current = null; return; }
    const t = window.setInterval(() => {
      const now = clockNow();
      if (document.hidden) { lastTick.current = null; return; }
      if (lastTick.current != null) {
        elapsedRef.current += Math.min(1000, now - lastTick.current);
        setElapsedSec(Math.floor(elapsedRef.current / 1000));
      }
      lastTick.current = now;
    }, 250);
    return () => window.clearInterval(t);
  }, [done, paused]);

  const [best, setBest] = useState<{ prev: number | null; now: number; line: string } | null>(null);
  const [prevBest, setPrevBest] = useState<number | null>(() => readBest(bestKey));

  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  useEffect(() => { markShown(); }, [boardIdx, done, markShown]);
  // 新一版的进场动画只挂一小会儿(见 classify-match.css「新一版进场」)
  const [gen, setGen] = useState(0);                   // 「再连一次」加 1
  const enterKey = `${gen}:${boardIdx}`;
  const [enteredFor, setEnteredFor] = useState<string | null>(null);
  const entering = enteredFor !== enterKey;
  useEffect(() => {
    const t = window.setTimeout(() => setEnteredFor(enterKey), 700);
    return () => window.clearTimeout(t);
  }, [enterKey]);

  const timers = useRef<number[]>([]);
  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
  }, []);
  useEffect(() => () => { timers.current.forEach(id => window.clearTimeout(id)); }, []);

  const boardRef = useRef<HTMLDivElement>(null);
  const cardEls = useRef(new Map<string, HTMLButtonElement>());
  const setCardEl = (side: Side, id: number) => (el: HTMLButtonElement | null) => {
    const k = `${side}${id}`;
    if (el) cardEls.current.set(k, el); else cardEls.current.delete(k);
  };
  /** 卡片上挂线的那颗钉子(英文卡右边、中文卡左边),相对棋盘的坐标 */
  const pinOf = (side: Side, id: number): { x: number; y: number } | null => {
    const host = boardRef.current;
    const el = cardEls.current.get(`${side}${id}`);
    if (!host || !el) return null;
    const h = host.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: (side === 'L' ? r.right : r.left) - h.left, y: r.top + r.height / 2 - h.top };
  };

  const wordById = useMemo(() => new Map(words.map(w => [w.id, w])), [words]);
  const speak = (id: number) => {
    const w = wordById.get(id);
    if (w) playAudio(w.word, 1, w.id);
  };

  const isMatched = (side: Side, id: number) => (side === 'L' ? matchedL : matchedR).has(id);
  const boardSize = board?.left.length ?? 0;
  const matchedHere = matchedL.size;
  const matchedTotal = doneBefore + matchedHere;

  const keySeq = useRef(0);
  const finish = useCallback((ms: number) => {
    const sec = Math.max(1, Math.round(ms / 1000));
    const prev = readBest(bestKey);
    if (bestKey && (prev == null || sec < prev)) {
      try { localStorage.setItem(bestKey, String(sec)); } catch { /* 存不下就算了 */ }
    }
    setBest({ prev, now: sec, line: bestLine(prev, sec) });
    setPrevBest(prev == null ? sec : Math.min(prev, sec));
    setDone(true);
  }, [bestKey]);

  const attempt = (leftId: number, rightId: number, anchor: Pick) => {
    if (!board) return;
    const a = pinOf('L', leftId);
    const b = pinOf('R', rightId);
    keySeq.current += 1;
    const key = keySeq.current;
    const ok = judgePair(board, matchedL, matchedR, leftId, rightId);
    if (a && b) {
      const line: Line = { key, kind: ok ? 'ok' : 'bad', x1: a.x, y1: a.y, x2: b.x, y2: b.y };
      setLines(ls => [...ls, line]);
      later(() => setLines(ls => ls.filter(l => l.key !== key)), ok ? OK_HOLD + 260 : BAD_HOLD + 80);
    }
    setFlash({ kind: ok ? 'ok' : 'bad', l: leftId, r: rightId, key });
    later(() => setFlash(f => (f && f.key === key ? null : f)), ok ? OK_HOLD : BAD_HOLD);
    const lw = wordById.get(leftId);
    const rw = wordById.get(rightId);
    if (ok) {
      const nl = new Set(matchedL).add(leftId);
      const nr = new Set(matchedR).add(rightId);
      setMatchedL(nl);
      setMatchedR(nr);
      setSelected(null);
      const c = combo + 1;
      setCombo(c);
      setBestCombo(bc => Math.max(bc, c));
      setSay(`连对了: ${lw?.word ?? ''},${rw ? posMeaning(rw) : ''}`);
      if (nl.size >= board.left.length) {
        // 这一版连完: 等绿线亮完,停一下,再换下一版 / 出小结
        later(() => setClearing(true), OK_HOLD - 120);
        later(() => {
          setClearing(false);
          if (boardIdx + 1 < boards.length) {
            setDoneBefore(d => d + board.left.length);
            setMatchedL(new Set());
            setMatchedR(new Set());
            setSelected(null);
            setBoardIdx(i => i + 1);
            setSay(`第 ${boardIdx + 2} 版`);
          } else {
            finish(elapsedRef.current);
          }
        }, OK_HOLD - 120 + CLEAR_HOLD);
      }
    } else {
      setCombo(0);
      setWrongPairs(ps => [...ps, [leftId, rightId]]);
      setWrongBy(m => {
        const next = new Map(m);
        next.set(`L${leftId}`, (next.get(`L${leftId}`) ?? 0) + 1);
        next.set(`R${rightId}`, (next.get(`R${rightId}`) ?? 0) + 1);
        return next;
      });
      setSelected(anchor);   // 先点的那张还选着,接着找
      setSay(`${lw?.word ?? ''} 和「${rw ? posMeaning(rw) : ''}」配不上,再找找`);
    }
  };

  /** 点了一张卡(手指点 / 鼠标点 / 键盘选) */
  const pick = (side: Side, id: number) => {
    if (!board || done || clearing || isMatched(side, id)) return;
    setTouched(true);
    const sel = selected;
    if (!sel || sel.side === side) {
      if (sel && sel.id === id) { setSelected(null); return; }
      setSelected({ side, id });
      if (side === 'L') speak(id);
      return;
    }
    if (side === 'L') speak(id);
    const leftId = side === 'L' ? id : sel.id;
    const rightId = side === 'R' ? id : sel.id;
    attempt(leftId, rightId, sel);
  };

  // ---- 按住拖过去 ----
  const press = useRef<{ side: Side; id: number; x: number; y: number; dragging: boolean } | null>(null);
  const suppressClickAt = useRef(0);
  const raf = useRef(0);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>, side: Side, id: number) => {
    if (e.button !== 0 || done || clearing || isMatched(side, id)) return;
    press.current = { side, id, x: e.clientX, y: e.clientY, dragging: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 老浏览器没有,拖不了就只能点 */ }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p) return;
    const host = boardRef.current;
    if (!host) return;
    if (!p.dragging) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 10) return;
      if (isAccidentalTap()) { press.current = null; return; }
      p.dragging = true;
      setTouched(true);
      if (!selected || selected.side !== p.side || selected.id !== p.id) {
        setSelected({ side: p.side, id: p.id });
        if (p.side === 'L') speak(p.id);
      }
    }
    const cx = e.clientX;
    const cy = e.clientY;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const from = pinOf(p.side, p.id);
      if (!from || !press.current) return;
      const h = host.getBoundingClientRect();
      const hit = document.elementFromPoint(cx, cy)?.closest<HTMLElement>('[data-mm-side]');
      let over: Pick | null = null;
      if (hit && hit.dataset.mmSide && hit.dataset.mmSide !== p.side && hit.dataset.mmDone !== '1') {
        over = { side: hit.dataset.mmSide as Side, id: Number(hit.dataset.mmId) };
      }
      // 停在一张能连的卡上时,线头吸到那张卡的钉子上
      const snap = over ? pinOf(over.side, over.id) : null;
      setDrag({
        side: p.side, id: p.id, x1: from.x, y1: from.y,
        x2: snap ? snap.x : cx - h.left, y2: snap ? snap.y : cy - h.top, over,
      });
    });
  };
  /** 松手: 落在对面一张还没连的卡上就算连这一对;落在别处线收回去,先点的那张还选着 */
  const endPress = (e: React.PointerEvent<HTMLButtonElement> | null) => {
    const p = press.current;
    press.current = null;
    cancelAnimationFrame(raf.current);
    if (!p || !p.dragging) return;
    suppressClickAt.current = clockNow();
    setDrag(null);
    if (!e || !board || done || clearing) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-mm-side]');
    if (!hit || !hit.dataset.mmSide || hit.dataset.mmSide === p.side || hit.dataset.mmDone === '1') return;
    const over: Pick = { side: hit.dataset.mmSide as Side, id: Number(hit.dataset.mmId) };
    const leftId = p.side === 'L' ? p.id : over.id;
    const rightId = p.side === 'R' ? p.id : over.id;
    if (p.side === 'R') speak(over.id);   // 从中文拖到英文: 读落下去的那个英文(从英文拖的开拖时读过了)
    attempt(leftId, rightId, { side: p.side, id: p.id });
  };
  const onClickCard = (side: Side, id: number) => {
    if (clockNow() - suppressClickAt.current < 400) return;   // 刚拖完,这一下是拖的尾巴
    if (isAccidentalTap()) return;
    pick(side, id);
  };

  const completed = useRef(false);
  const goNext = () => {
    if (completed.current || isAccidentalTap()) return;
    completed.current = true;
    onComplete();
  };

  // ---- 键盘: 1–6 选英文、A–F 选中文;连完了回车去听写 ----
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    if (done) {
      if (e.key !== 'Enter' || (t && t.closest('button, a'))) return;
      e.preventDefault();
      goNext();
      return;
    }
    if (!board || clearing) return;
    if (/^[1-9]$/.test(e.key)) {
      const w = board.left[Number(e.key) - 1];
      if (w) { e.preventDefault(); pick('L', w.id); }
      return;
    }
    const ri = KEYS_R.indexOf(e.key.toLowerCase());
    if (ri >= 0 && e.key.length === 1) {
      const w = board.right[ri];
      if (w) { e.preventDefault(); pick('R', w.id); }
    }
  };
  useEffect(() => { keyRef.current = onKey; });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const restart = () => {
    if (isAccidentalTap()) return;
    timers.current.forEach(id => window.clearTimeout(id));
    timers.current = [];
    setBoards(buildBoards(words));
    setGen(g => g + 1);
    setBoardIdx(0);
    setMatchedL(new Set());
    setMatchedR(new Set());
    setDoneBefore(0);
    setSelected(null);
    setFlash(null);
    setLines([]);
    setDrag(null);
    setWrongBy(new Map());
    setWrongPairs([]);
    setCombo(0);
    setBestCombo(0);
    setClearing(false);
    setDone(false);
    setBest(null);
    elapsedRef.current = 0;
    lastTick.current = null;
    setElapsedSec(0);
    setSay('重新开始');
  };

  // 一组词不够玩(外面已经判过,这里兜一下): 直接过
  useLayoutEffect(() => {
    if (boards.length === 0 && !completed.current) { completed.current = true; onComplete(); }
  }, [boards.length, onComplete]);

  // 选中的这张连错满 HINT_AFTER 次: 把能配的那张指给他看
  const hint: Pick | null = (() => {
    if (!board || !selected) return null;
    if ((wrongBy.get(`${selected.side}${selected.id}`) ?? 0) < HINT_AFTER) return null;
    const p = partnerOf(board, matchedL, matchedR, selected.side, selected.id);
    return p == null ? null : { side: selected.side === 'L' ? 'R' : 'L', id: p };
  })();

  const confused = useMemo(() => confusedIds(wrongPairs).map(id => wordById.get(id)).filter((w): w is WordData => !!w), [wrongPairs, wordById]);
  const cleanCount = Math.max(0, total - confusedIds(wrongPairs).length);
  const clock = formatClock(elapsedSec);


  if (!board && !done) return null;

  const cardClass = (side: Side, id: number) => {
    const m = isMatched(side, id);
    const f = flash && (side === 'L' ? flash.l === id : flash.r === id) ? flash.kind : null;
    const sel = selected && selected.side === side && selected.id === id;
    const over = drag?.over && drag.over.side === side && drag.over.id === id;
    const isHint = hint && hint.side === side && hint.id === id && !m;
    return `eh-mm-tile is-${side === 'L' ? 'en' : 'cn'}`
      + (entering ? ' is-enter' : '')
      + (m && f !== 'ok' ? ' is-done' : '')
      + (f === 'ok' ? ' is-ok' : '')
      + (f === 'bad' ? ' is-bad' : '')
      + (sel && !f ? ' is-sel' : '')
      + (over ? ' is-over' : '')
      + (isHint ? ' is-hint' : '');
  };

  // ---------------- 全部连完: 小结 ----------------
  if (done) {
    const great = wrongPairs.length === 0;
    return (
      <MotionConfig reducedMotion="user">
        <div className="eh-root eh-cs eh-mm">
          <StageBridge count={`${total}/${total}`} progress={1} />
          <div className="eh-cs-grid">
            <div className="eh-cs-main eh-cs-solo">
              <motion.article
                className="eh-qcard eh-mm-result"
                initial={{ opacity: 0, y: 14, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              >
                <img src={great ? '/eh/art/result-great.webp' : '/eh/art/result-good.webp'} alt="" width={128} height={128} className="eh-mm-resultart" />
                <h1 className="eh-h1">{great ? '一次都没连错!' : `${total} 对全连上了`}</h1>
                <p className="eh-muted eh-mm-resultsub">英文和中文认得了,下一步去听写,把它们拼出来。</p>
                <div className="eh-stat3 eh-mm-stats">
                  <div className="eh-stat"><div className="eh-v eh-num">{formatClock(best?.now ?? elapsedSec)}</div><div className="eh-k">用时</div></div>
                  <div className="eh-stat"><div className="eh-v eh-num eh-c-green">{cleanCount}<small>/{total}</small></div><div className="eh-k">一次就对</div></div>
                  <div className="eh-stat"><div className="eh-v eh-num eh-c-orange">{bestCombo}</div><div className="eh-k">最多连对</div></div>
                </div>
                {best && <p className="eh-mm-best" role="status">{best.line}</p>}
                {confused.length > 0 && (
                  <section className="eh-mm-review" aria-label="刚才连错过的词">
                    <h2 className="eh-h3">刚才连错过的,听写前再看一眼</h2>
                    <ul>
                      {confused.slice(0, 8).map(w => {
                        const mp = posMeaningParts(w);
                        return (
                          <li key={w.id}>
                            <button type="button" className="eh-speak eh-sm" aria-label={`听 ${w.word}`} onClick={() => playAudio(w.word, 1, w.id)}>
                              <SpeakerGlyph />
                            </button>
                            <span className="eh-word eh-mm-revword">{w.word}</span>
                            <span className="eh-mm-revcn">{mp.pos && <span className="eh-cs-pos">{mp.pos}</span>}{mp.text}</span>
                          </li>
                        );
                      })}
                    </ul>
                    {confused.length > 8 && <p className="eh-t-sm eh-muted">还有 {confused.length - 8} 个,听写里都会再见到</p>}
                  </section>
                )}
              </motion.article>
            </div>
            <div className="eh-cs-dock">
              <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={goNext} data-autofocus>
                去听写 <span className="eh-kbd eh-cs-fine" aria-hidden="true">↵</span>
              </button>
              <button type="button" className="eh-btn eh-btn-text eh-block" onClick={restart}>再连一次,比比用时</button>
            </div>
          </div>
        </div>
      </MotionConfig>
    );
  }

  // ---------------- 连的时候 ----------------
  const rows = boardSize;
  const pinColor = (side: Side, id: number) => (isMatched(side, id) ? ' is-on' : '');

  return (
    <MotionConfig reducedMotion="user">
      <div className="eh-root eh-cs eh-mm">
        <StageBridge count={`${matchedTotal}/${total}`} progress={matchedTotal / Math.max(1, total)} onSide={setSideShown} />
        <div className="eh-cs-grid">
          <div className="eh-cs-main">
            <div className="eh-mm-head">
              <span className="eh-chip eh-orange">连连看{boards.length > 1 && <> · 第 <b className="eh-num">{boardIdx + 1}/{boards.length}</b> 版</>}</span>
              <span className="eh-mm-combo" aria-hidden="true">
                {combo >= 2 && <motion.span key={combo} className="eh-chip eh-green" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 520, damping: 18 }}>连对 ×{combo}</motion.span>}
              </span>
              <span className="eh-mm-clock eh-num" role="timer" aria-label={`用了 ${clock}`}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9.5 2.5h5" /></svg>
                {clock}
              </span>
            </div>
            <p className="eh-mm-tip">
              点一个英文,再点它的中文<span className="eh-mm-tipdrag">;按住拖过去也行</span>
              <span className="eh-cs-fine"> · 键盘 1–{rows} 选英文、A–{KEYS_R[rows - 1]?.toUpperCase()} 选中文</span>
            </p>

            <div
              ref={boardRef}
              className={`eh-mm-board${clearing ? ' is-clear' : ''}`}
              style={{ ['--mm-rows' as string]: rows }}
              role="group"
              aria-label={`第 ${boardIdx + 1} 版,${rows} 对,已经连上 ${matchedHere} 对`}
            >
              <div className="eh-mm-colhead is-en" aria-hidden="true">英文</div>
              <div className="eh-mm-colhead is-cn" aria-hidden="true">中文</div>
              {board.left.map((w, i) => {
                const m = isMatched('L', w.id);
                return (
                  <button
                    key={`${boardIdx}-L${w.id}`}
                    ref={setCardEl('L', w.id)}
                    type="button"
                    data-mm-side="L"
                    data-mm-id={w.id}
                    data-mm-done={m ? '1' : undefined}
                    className={cardClass('L', w.id) + (!touched && boardIdx === 0 && i === 0 ? ' is-invite' : '')}
                    style={{ gridRow: i + 2, ['--d' as string]: `${i * 40}ms` }}
                    disabled={m}
                    aria-pressed={selected?.side === 'L' && selected.id === w.id}
                    aria-label={m ? `${w.word},已经连上` : `英文 ${w.word}`}
                    onPointerDown={e => onPointerDown(e, 'L', w.id)}
                    onPointerMove={onPointerMove}
                    onPointerUp={e => endPress(e)}
                    onPointerCancel={() => endPress(null)}
                    onClick={() => onClickCard('L', w.id)}
                  >
                    <span className="eh-kbd eh-cs-fine eh-mm-key" aria-hidden="true">{i + 1}</span>
                    <span className={`eh-mm-en${enSizeClass(w.word)}`}>{w.word}</span>
                    <span className="eh-mm-sound" aria-hidden="true"><SpeakerGlyph /></span>
                    <span className={`eh-mm-pin${pinColor('L', w.id)}`} aria-hidden="true" />
                    {m && <span className="eh-mm-check" aria-hidden="true" />}
                  </button>
                );
              })}
              {board.right.map((w, i) => {
                const m = isMatched('R', w.id);
                const mp = posMeaningParts(w);
                return (
                  <button
                    key={`${boardIdx}-R${w.id}`}
                    ref={setCardEl('R', w.id)}
                    type="button"
                    data-mm-side="R"
                    data-mm-id={w.id}
                    data-mm-done={m ? '1' : undefined}
                    className={cardClass('R', w.id)}
                    style={{ gridRow: i + 2, ['--d' as string]: `${i * 40 + 20}ms` }}
                    disabled={m}
                    aria-pressed={selected?.side === 'R' && selected.id === w.id}
                    aria-label={m ? `${posMeaning(w)},已经连上` : `中文 ${posMeaning(w)}`}
                    title={posMeaning(w)}
                    onPointerDown={e => onPointerDown(e, 'R', w.id)}
                    onPointerMove={onPointerMove}
                    onPointerUp={e => endPress(e)}
                    onPointerCancel={() => endPress(null)}
                    onClick={() => onClickCard('R', w.id)}
                  >
                    <span className={`eh-mm-pin${pinColor('R', w.id)}`} aria-hidden="true" />
                    <span className="eh-kbd eh-cs-fine eh-mm-key" aria-hidden="true">{KEYS_R[i]?.toUpperCase()}</span>
                    <span className="eh-mm-cn">
                      {mp.pos && <span className="eh-mm-pos">{mp.pos}</span>}
                      {mp.text || mp.pos}
                    </span>
                    {m && <span className="eh-mm-check" aria-hidden="true" />}
                  </button>
                );
              })}

              {/* 线画在两列中间那条缝里,线头钉在卡片边上 */}
              <svg className="eh-mm-lines" aria-hidden="true">
                {lines.map(l => (
                  <g key={l.key} className={`eh-mm-line is-${l.kind}`}>
                    <path d={curve(l.x1, l.y1, l.x2, l.y2, 1)} pathLength={1} />
                    <circle cx={l.x1} cy={l.y1} r={5} />
                    <circle cx={l.x2} cy={l.y2} r={5} />
                  </g>
                ))}
                {drag && (
                  <g className={`eh-mm-line is-live${drag.over ? ' is-snap' : ''}`}>
                    <path d={curve(drag.x1, drag.y1, drag.x2, drag.y2, drag.side === 'L' ? 1 : -1)} />
                    <circle cx={drag.x1} cy={drag.y1} r={5} />
                    <circle cx={drag.x2} cy={drag.y2} r={drag.over ? 6 : 4} />
                  </g>
                )}
              </svg>
              {/* 连对时线中间迸出几片小纸屑(减少动态效果时不画) */}
              {lines.filter(l => l.kind === 'ok').map(l => (
                <span key={`b${l.key}`} className="eh-mm-burst" style={{ left: (l.x1 + l.x2) / 2, top: (l.y1 + l.y2) / 2 }} aria-hidden="true">
                  {[0, 1, 2, 3, 4, 5].map(k => <i key={k} style={{ ['--a' as string]: `${k * 60 + 20}deg` }} />)}
                </span>
              ))}

              {clearing && (
                <motion.div
                  className="eh-mm-clearbanner"
                  initial={{ opacity: 0, scale: 0.86, rotate: -4 }}
                  animate={{ opacity: 1, scale: 1, rotate: -2 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                  role="status"
                >
                  {boardIdx + 1 < boards.length ? <>第 {boardIdx + 1} 版连完了<small>下一版来了</small></> : <>全部连完了!</>}
                </motion.div>
              )}
            </div>
            <p className="sr-only" aria-live="polite">{say}</p>
          </div>

          <aside className="eh-cs-side" aria-label="连连看进度和快捷键">
            {sideShown && stage.rankBadge && <div className="eh-cs-rank">{stage.rankBadge}</div>}
            <div className="eh-side-card">
              <h3><span>连上 <span className="eh-num">{matchedTotal}/{total}</span> 对</span><small>{boards.length > 1 ? `第 ${boardIdx + 1} 版,共 ${boards.length} 版` : '就这一版'}</small></h3>
              <div className="eh-mm-boards" aria-hidden="true">
                {boards.map((b, i) => (
                  <span key={i} className={i < boardIdx ? 'is-done' : i === boardIdx ? 'is-now' : ''}>
                    <i style={{ width: i < boardIdx ? '100%' : i === boardIdx ? `${(matchedHere / Math.max(1, b.left.length)) * 100}%` : '0%' }} />
                  </span>
                ))}
              </div>
              <p className="eh-t-sm eh-muted">用时 <b className="eh-num">{clock}</b>{prevBest ? ` · 上次最快 ${formatClock(prevBest)}` : ''}</p>
              <p className="eh-t-sm eh-muted">连错了不扣分。同一张卡连错 {HINT_AFTER} 次,会把它的另一半指给你看。</p>
            </div>
            <div className="eh-side-card eh-cs-fine eh-cs-block">
              <h3>键盘就能连</h3>
              <div className="eh-keys">
                <div><span className="eh-kbd">1</span>–<span className="eh-kbd">{rows}</span> 选英文(会读一遍)</div>
                <div><span className="eh-kbd">A</span>–<span className="eh-kbd">{KEYS_R[rows - 1]?.toUpperCase()}</span> 选中文</div>
                <div>同一张再按一次 = 不选了</div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </MotionConfig>
  );
}
