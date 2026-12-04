/**
 * 阶段1：分类（循环模式）
 * 每轮过完所有词后，夹生+陌生的词再来一轮
 * 直到全部标为熟悉才结束
 * 每连续标记3个熟悉，插入快速回顾卡确认
 */
import { useState, useEffect, useLayoutEffect, useRef, useCallback, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react';
import { posMeaning, posMeaningParts } from '../../utils/wordMeaning';
import type { WordData } from '../../api/progress';
import client from '../../api/client';
import { getErrorMessage } from '../../utils/errorMessage';
import { findBlankRange } from '../../utils/blankSentence';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import ColoredWord from '../ColoredWord';
import ColoredPhonetic from '../ColoredPhonetic';
import AutoFitText from '../AutoFitText';
import EhIcon from '../eh/EhIcon';
import '../../styles/pages/classify.css';
import { useClassifyStage, useMinWidth, useStageReport } from './stageContext';

export type WordCategory = 'familiar' | 'semi' | 'unknown';

interface ClassificationPhaseProps {
  words: WordData[];
  onComplete: (results: Map<number, WordCategory>) => void;
  onRoundMistakes?: (wordIds: number[]) => void;
  /** 每轮结束时上报本轮标"熟悉"的词(实时落正确记录,教师端监控才有中间数据) */
  onRoundFamiliar?: (wordIds: number[]) => void;
  playAudio: (word: string, rate?: number, wordId?: number) => void;
  /** 循环播放(每遍播完 ended 再等间隔):长词组/句子不会被固定间隔拦腰掐断 */
  playAudioLoop?: (word: string, times?: number, gapMs?: number, rate?: number, wordId?: number) => Promise<void>;
  stopAudio?: () => void;
  /** 走神/切屏时置 true:暂停倒计时和循环发音。
   *  否则孩子人不在,单词还在被倒计时一个个自动判"陌生"(幽灵错题+数据污染) */
  paused?: boolean;
  // PK mode: shows just the current word with classify buttons; single-word controlled mode.
  mode?: 'solo' | 'pk';
  pkCurrentWord?: { id: number; word: string; translation: string };
  pkOnAnswer?: (category: WordCategory, timeSpentMs: number) => void;
  pkDisabled?: boolean;
  /** 组内轮次断点续学的 localStorage key(带用户+单元+组号)。
   *  传了就把 轮次/本轮词表/已分类结果/当前词 实时存档,刷新原地恢复;
   *  分类阶段完成时自动清档。不传(PK/无需续学场景)则不落盘 */
  persistKey?: string;
  /** 电脑侧栏单词地图的标题,例如「第 2 组 · 20 个词」(不传就写「这一组」) */
  groupLabel?: string;
}

/** 记忆妙招按钮上的小灯泡(按钮用线条图标,emoji 只放内容里) */
const BULB = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 18h6M10 21h4" />
    <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z" fill="currentColor" fillOpacity=".16" />
  </svg>
);

/** 例句里把这个词标出来(和填句挖空同一个找词办法,helps / moved 这类变形也认得) */
function markedSentence(sentence: string, word: string): ReactNode {
  const r = findBlankRange(sentence, word);
  if (!r) return sentence;
  return <>{sentence.slice(0, r.start)}<mark>{sentence.slice(r.start, r.end)}</mark>{sentence.slice(r.end)}</>;
}

const CHOICES: Array<{ category: WordCategory; label: string; hint: string; key: string; em: string; tone: string }> = [
  { category: 'familiar', label: '熟悉', hint: '一看就懂', key: '1', em: '😎', tone: 'eh-k1' },
  { category: 'semi', label: '夹生', hint: '有点印象', key: '2', em: '🤔', tone: 'eh-k2' },
  { category: 'unknown', label: '陌生', hint: '没见过', key: '3', em: '😵', tone: 'eh-k3' },
];

const CLASSIFY_TIME_SHORT = 10;       // 单词
const CLASSIFY_TIME_MAX = 30;         // 上限:再长也不给发呆空间
const PLAY_INTERVAL = 1800;
const PLAY_GAP = 1000; // 循环播放模式:每遍播完(ended)后到下一遍的间隔
const FAMILIAR_REVIEW_EVERY = 3; // 每N个熟悉词触发一次回顾

/**
 * 根据文本长度动态决定每项的倒计时时长。
 * 长句子 TTS 音频本身就可能 1.5-2s，学生需要至少听两遍再反应，
 * 写死 10s 会在句子场景下被自动判 unknown。
 * 多词按词数线性给时间(9 + 3×词数,带句读至少 20s,封顶 30s)——
 * 旧三档(10/14/20)对 3 词短语和 6+ 词长句都不够看。
 * 注意:这只管"判断"节奏;标陌生后的记忆时刻走不限时消化卡,别再往这里加秒数。
 */
function getClassifyTime(text: string | undefined): number {
  if (!text) return CLASSIFY_TIME_SHORT;
  const wordCount = text.trim().split(/\s+/).length;
  if (wordCount <= 1) return CLASSIFY_TIME_SHORT;
  const hasSentencePunct = /[.!?,]/.test(text);
  const t = 9 + wordCount * 3;
  return Math.min(CLASSIFY_TIME_MAX, hasSentencePunct ? Math.max(t, 20) : t);
}

/** 多词条目(短语/句子):倒计时归零时自动进不限时消化卡,不白白烧一次曝光 */
function isPhrase(text: string | undefined): boolean {
  return !!text && text.trim().split(/\s+/).length >= 2;
}

/** 轮次断点存档(刷新续学)。词表对不上(换组/换词/过期24h)即放弃,绝不半恢复 */
function tryRestoreRound(persistKey: string | undefined, words: WordData[]): {
  round: number; roundWords: WordData[]; results: Map<number, WordCategory>; currentIndex: number;
} | null {
  if (!persistKey) return null;
  try {
    const raw = localStorage.getItem(persistKey);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s?.savedAt || Date.now() - s.savedAt > 24 * 3600 * 1000) return null;
    if (!Array.isArray(s.roundWordIds) || s.roundWordIds.length === 0) return null;
    const byId = new Map(words.map(w => [w.id, w]));
    const roundWords = (s.roundWordIds as number[]).map(id => byId.get(id)).filter((w): w is WordData => !!w);
    if (roundWords.length !== s.roundWordIds.length) return null;
    const currentIndex = Math.min(Math.max(0, Number(s.currentIndex) || 0), roundWords.length - 1);
    const entries = (Array.isArray(s.results) ? s.results : []) as Array<[number, WordCategory]>;
    return {
      round: Math.max(1, Number(s.round) || 1),
      roundWords,
      results: new Map(entries.filter(([id]) => byId.has(id))),
      currentIndex,
    };
  } catch {
    return null;
  }
}

/**
 * 分类附加语义:
 * - studied: 学生在"不限时学习态"里点了继续——记为陌生,但不再攒连错/弹消化卡
 *   (刚刚已经不限时学过了,再弹卡是重复打断)
 */
interface ClassifyOpts {
  studied?: boolean;
}

export default function ClassificationPhase(props: ClassificationPhaseProps) {
  const { mode, pkCurrentWord, pkOnAnswer, pkDisabled, playAudio } = props;
  // PK mode: render a controlled single-word card; skip solo loop entirely.
  if (mode === 'pk' && pkCurrentWord && pkOnAnswer) {
    return (
      <PkClassifySingle
        word={pkCurrentWord}
        onAnswer={pkOnAnswer}
        disabled={!!pkDisabled}
        playAudio={playAudio}
      />
    );
  }
  return <SoloClassification {...props} />;
}

/** 自己学(分类记忆页):一轮一轮分,直到全组都熟悉。拆成单独组件是为了 hooks 不跟在 PK 的提前返回后面 */
function SoloClassification({
  words,
  onComplete,
  onRoundMistakes,
  onRoundFamiliar,
  playAudio,
  playAudioLoop,
  stopAudio,
  paused = false,
  persistKey,
  groupLabel,
}: ClassificationPhaseProps) {
  // 挂载时读一次轮次断点(刷新续学):恢复 轮次/本轮词表/已分类/当前词
  const [restored] = useState(() => tryRestoreRound(persistKey, words));
  const [roundWords, setRoundWords] = useState<WordData[]>(restored ? restored.roundWords : words);
  const [currentIndex, setCurrentIndex] = useState(restored ? restored.currentIndex : 0);
  const [round, setRound] = useState(restored ? restored.round : 1);
  const [timeLeft, setTimeLeft] = useState(() =>
    getClassifyTime((restored ? restored.roundWords[restored.currentIndex] : words[0])?.word));
  // 倒计时的权威值放 ref(interval 里读写),state 仅驱动进度条渲染;
  // 外部 setTimeLeft 重置时由下方 effect 同步回 ref
  const timeLeftRef = useRef(timeLeft);
  const [results, setResults] = useState<Map<number, WordCategory>>(() => restored ? new Map(restored.results) : new Map());
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [showRoundSummary, setShowRoundSummary] = useState(false);
  const [roundErrors, setRoundErrors] = useState(0);
  const [showTutorial, setShowTutorial] = useState(() => {
    return !localStorage.getItem('classify_tutorial_done');
  });

  // 熟悉词回顾相关状态
  const [familiarBuffer, setFamiliarBuffer] = useState<WordData[]>([]); // 待回顾的熟悉词
  const [showFamiliarReview, setShowFamiliarReview] = useState(false);   // 显示回顾卡
  const [reviewWords, setReviewWords] = useState<WordData[]>([]);        // 本次回顾的词
  // 回顾卡类型: familiar=熟悉词确认(绿) / struggle=连错消化卡(橙,先记一记再继续)
  const [reviewKind, setReviewKind] = useState<'familiar' | 'struggle'>('familiar');
  // 连错缩组: 连续标"陌生"的词,攒到3个立即弹消化卡——防止状态差时硬灌,后面全是无效曝光
  const unknownStreakRef = useRef<WordData[]>([]);
  // AI记忆妙招: 带 wordId 存储——响应飞行中若倒计时切了词,渲染时按词校验,
  // 晚到的响应不会把上一个词的妙招挂到新词上(也因此无需"切词清空"的effect)
  const [memoryHook, setMemoryHook] = useState<{ wordId: number; text: string } | null>(null);
  const [hookLoading, setHookLoading] = useState(false);

  // 刚分的那一下是哪颗按钮(只给按钮亮一下用,和分类结果无关)
  const [lastPick, setLastPick] = useState<{ c: WordCategory; at: string } | null>(null);

  // 不限时学习态("时间不够"按钮/长条目超时进入): 进度条停住,发音照常无限循环,
  // 学生点"继续"才记陌生并切词。倒计时只负责催"判断",记忆时刻不设闹钟
  const [studyMode, setStudyMode] = useState(false);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const classifyRef = useRef<(category: WordCategory, opts?: ClassifyOpts) => void>(() => {});
  // 倒计时 interval 里要拿"当下"的词和入口函数,闭包会过期,统一走 ref
  const currentWordRef = useRef<WordData | undefined>(undefined);
  const enterStudyRef = useRef<() => void>(() => {});
  // 同步重入锁: isTransitioning state 是渲染快照,定时器/事件在 commit 前读到旧值
  // 会绕过防抖(同词双分类)。ref 同步生效,state 只留给 UI 禁用态。
  const lockRef = useRef(false);
  // 轮结束防重入: 双触发会导致错题重复提交(batch_id 每次新生成,后端幂等挡不住)
  const roundEndedRef = useRef(false);
  // 200ms 过渡 setTimeout 存引用,卸载时清理
  const transitionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentWord = roundWords[currentIndex];
  currentWordRef.current = currentWord;

  // 单词配图(2026-11-06): 后端只在分类模式下发(图里画着单词,听写拿到等于给答案,见 services/word_art)。
  // 加载失败的图记下来,这个词退回原来的卡,不留一个破图框
  const [brokenArt, setBrokenArt] = useState<Set<string>>(() => new Set());
  const artUrl = currentWord?.image_url && !brokenArt.has(currentWord.image_url) ? currentWord.image_url : null;
  // 用 state 当 ref: 看完玩法 / 回顾卡回来时卡片是重新挂上的,artUrl 没变也要重新算一次尺寸
  const [artBox, setArtBox] = useState<HTMLDivElement | null>(null);
  // 图最后定下来的边长: 换了尺寸单词那一栏变宽 / 变窄,大字要重新量一次
  const [artPx, setArtPx] = useState(0);
  // 图按屏幕高度定大小: 从最大往下缩,缩到整页不用滚动为止(一屏放下: 1366×768、390×844 都不滚)。
  // 电脑上图在单词左边(最大 300),手机 / 平板图在单词上面(最大 208 / 240)
  useLayoutEffect(() => {
    const box = artBox;
    if (!box) return;
    const fit = () => {
      const desk = window.matchMedia('(min-width: 900px)').matches;
      const max = desk ? 300 : window.matchMedia('(min-width: 641px)').matches ? 240 : 208;
      const min = desk ? 120 : 92;
      // 以最下面那排按钮(熟悉/夹生/陌生 + 不限时)整个露出来为准,按钮下面的留白滚不滚无所谓。
      // 手机上按钮贴在屏幕底(sticky),那就看整页滚不滚
      const dock = box.closest('.eh-cl-stage')?.querySelector<HTMLElement>('.eh-cl-dock');
      const fits = () => (dock && getComputedStyle(dock).position !== 'sticky')
        ? dock.getBoundingClientRect().bottom + window.scrollY <= window.innerHeight - 4
        : document.documentElement.scrollHeight <= window.innerHeight;
      let px = max;
      for (; px >= min; px -= 4) {
        box.style.setProperty('--cl-art', `${px}px`);
        if (fits()) break;
      }
      setArtPx(Math.max(px, min));
    };
    fit();
    // 任务横幅晚到、妙招展开都会让页面变高;放到下一帧再算,免得在 ResizeObserver 回调里改尺寸报循环
    let raf = 0;
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
    const ro = new ResizeObserver(later);
    ro.observe(document.body);
    window.addEventListener('resize', later);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', later);
    };
  }, [artBox]);
  // 下一个词的图先取回来,切词时不闪白
  const nextArt = roundWords[currentIndex + 1]?.image_url;
  useEffect(() => {
    if (!nextArt) return;
    const im = new Image();
    im.src = nextArt;
  }, [nextArt]);

  // 循环播放发音(走神/切屏暂停时停播,人回来自动续上;
  // 回顾/消化卡打开时也停——弹卡前 index 已+1,不停会循环播孩子还没见过的下一词)
  // 进页即自动循环发第一个词(不再要求先交互)。纯刷新无用户手势时浏览器可能拦截
  // audio.play(),useAudio 已 catch 该拒绝(不报错、不留坏状态),用户一交互即可正常出声。
  useEffect(() => {
    if (!currentWord || showRoundSummary || showTutorial || showFamiliarReview || paused) return;

    // 优先用"播完一遍(ended)再等间隔"的循环:固定 setInterval 会在长词组/句子
    // (TTS 音频常 2-3s,超过 1.8s 间隔)播到一半时被下一次 playAudio 的全局互斥
    // 拦腰掐断,家长/学生反馈"发音读不完整"即此因
    const t = setTimeout(() => {
      if (playAudioLoop) {
        playAudioLoop(currentWord.word, Infinity, PLAY_GAP, 1, currentWord.id);
      } else {
        playAudio(currentWord.word, 1, currentWord.id);
      }
    }, 300);

    // 兼容未传 playAudioLoop 的调用方:维持旧的固定间隔重播
    let t2: ReturnType<typeof setTimeout> | null = null;
    if (!playAudioLoop) {
      t2 = setTimeout(() => {
        audioTimerRef.current = setInterval(() => {
          playAudio(currentWord.word, 1, currentWord.id);
        }, PLAY_INTERVAL);
      }, 300 + PLAY_INTERVAL);
    }

    return () => {
      clearTimeout(t);
      if (t2) clearTimeout(t2);
      if (audioTimerRef.current) {
        clearInterval(audioTimerRef.current);
        audioTimerRef.current = null;
      }
      // 切词/卸载时立刻打断旧词发音(含飞行中的请求)：否则切词后的 300ms 空档里,
      // 上一个词还没被 token 作废、fetch 返回后会照样播出来,造成与新词重叠/听到旧词。
      stopAudio?.();
    };
    // showTutorial 必须在依赖里:教程打开(含中途重看)要停发音,关闭要自动开播——
    // 缺它时"关掉教程后第一个词不自动发音"且重看教程时旧词还在循环朗读
  }, [currentIndex, currentWord, playAudio, playAudioLoop, stopAudio, showRoundSummary, showTutorial, showFamiliarReview, paused]);

  // 一轮结束时的处理
  const handleRoundEnd = useCallback((newResults: Map<number, WordCategory>) => {
    // 防重入: 定时器归零与手点竞态下可能被同一轮触发两次,
    // 第二次会把错题再提交一遍(统计翻倍),这里同步拦掉
    if (roundEndedRef.current) return;
    roundEndedRef.current = true;

    // 收集本轮中不是熟悉的词
    const errorWords = roundWords.filter(w => newResults.get(w.id) !== 'familiar');
    // 本轮标熟悉的词立即上报正确记录:否则全对的学生整组(5-15分钟)
    // 零落库,教师端实时课堂的"今日单词数"一直不动
    const familiarWords = roundWords.filter(w => newResults.get(w.id) === 'familiar');
    if (familiarWords.length > 0) {
      onRoundFamiliar?.(familiarWords.map(w => w.id));
    }

    if (errorWords.length === 0) {
      // 全部熟悉，分类结束;清掉轮次断点档(下次学这组从头开始是应该的)
      if (persistKey) localStorage.removeItem(persistKey);
      onComplete(newResults);
    } else {
      // 实时通知错题
      onRoundMistakes?.(errorWords.map(w => w.id));

      // 还有错误词，显示轮次总结后进入下一轮
      setRoundErrors(errorWords.length);
      setShowRoundSummary(true);

      setTimeout(() => {
        setRound(prev => prev + 1);
        setRoundWords(errorWords);
        setCurrentIndex(0);
        setTimeLeft(getClassifyTime(errorWords[0]?.word));
        setStudyMode(false); // 新一轮从计时判断开始,不继承上一词的不限时态
        setShowRoundSummary(false);
        setFamiliarBuffer([]); // 新一轮清空熟悉词缓冲
        unknownStreakRef.current = []; // 连错计数不跨轮:残留会让下一轮首个陌生词就误弹消化卡
        roundEndedRef.current = false; // 新一轮解锁
      }, 2000);
    }
  }, [roundWords, onComplete, onRoundMistakes, onRoundFamiliar, persistKey]);

  const handleClassify = useCallback((category: WordCategory, opts?: ClassifyOpts) => {
    // lockRef 同步生效: 定时器归零瞬间的手点、渲染 commit 前的连点都会被拦,
    // 不依赖 state 闭包快照(isTransitioning 仅驱动按钮禁用态 UI)
    if (lockRef.current || !currentWord) return;
    lockRef.current = true;
    setIsTransitioning(true);
    setLastPick({ c: category, at: `${round}-${currentIndex}` });

    if (timerRef.current) clearInterval(timerRef.current);
    if (audioTimerRef.current) clearInterval(audioTimerRef.current);

    const newResults = new Map(results);
    newResults.set(currentWord.id, category);
    setResults(newResults);

    // 如果标记为熟悉，加入缓冲区
    const newBuffer = category === 'familiar'
      ? [...familiarBuffer, currentWord]
      : familiarBuffer;

    transitionTimeoutRef.current = setTimeout(() => {
      const isLastInRound = currentIndex + 1 >= roundWords.length;

      // 打断卡通用推进: 切到下一词并弹回顾/消化卡(两种卡同一套推进样板,别再抄第三份)
      const advanceWithReviewCard = (kind: 'familiar' | 'struggle', words: WordData[]) => {
        setReviewWords(words);
        setReviewKind(kind);
        setCurrentIndex(currentIndex + 1);
        setTimeLeft(getClassifyTime(roundWords[currentIndex + 1]?.word));
        setStudyMode(false);
        setIsTransitioning(false);
        lockRef.current = false;
        setShowFamiliarReview(true);
      };

      // 不限时学习态收尾: 刚学完的词记陌生但不攒连错、不弹卡(避免二次打断)
      if (category === 'unknown') {
        if (opts?.studied) {
          unknownStreakRef.current = [];
        } else {
          unknownStreakRef.current = [...unknownStreakRef.current, currentWord];
          // 连错消化: 连续3个"陌生"先停一停,把这3个词摆出来记一记再继续
          // (状态差时继续硬灌只是无效曝光)
          // 本轮最后一词也弹(索引会推到越界,收轮逻辑在 dismissReviewCard 里兜)
          if (unknownStreakRef.current.length >= 3) {
            const streak = [...unknownStreakRef.current];
            unknownStreakRef.current = [];
            advanceWithReviewCard('struggle', streak);
            return;
          }
        }
      } else {
        unknownStreakRef.current = [];
      }

      // 只有当前词标为熟悉才检查是否触发回顾
      if (category === 'familiar' && newBuffer.length >= FAMILIAR_REVIEW_EVERY && !isLastInRound) {
        setFamiliarBuffer([]);
        advanceWithReviewCard('familiar', [...newBuffer]);
        return;
      }

      setFamiliarBuffer(newBuffer);

      if (isLastInRound) {
        handleRoundEnd(newResults);
      } else {
        setCurrentIndex(currentIndex + 1);
        setTimeLeft(getClassifyTime(roundWords[currentIndex + 1]?.word));
      }
      setStudyMode(false);
      setIsTransitioning(false);
      lockRef.current = false;
    }, 200);
  }, [currentWord, currentIndex, roundWords.length, results, handleRoundEnd, familiarBuffer, round]);

  // 卸载时清理飞行中的过渡 timeout
  useEffect(() => () => {
    if (transitionTimeoutRef.current) clearTimeout(transitionTimeoutRef.current);
  }, []);

  useEffect(() => {
    classifyRef.current = handleClassify;
  }, [handleClassify]);

  // 进入不限时学习态: 停表(进度条冻结),发音循环不动,词先不判——点"继续"才记陌生。
  // 入口: "时间不够"按钮 / 按键4 / 长条目(短语句子)倒计时归零
  const enterStudyMode = useCallback(() => {
    if (lockRef.current || !currentWord || studyMode) return;
    if (timerRef.current) clearInterval(timerRef.current);
    setStudyMode(true);
  }, [currentWord, studyMode]);

  useEffect(() => {
    enterStudyRef.current = enterStudyMode;
  }, [enterStudyMode]);

  // setTimeLeft 重置(切词/新一轮)时同步权威 ref
  useEffect(() => {
    timeLeftRef.current = timeLeft;
  }, [timeLeft]);

  // 轮次断点实时落盘:每次分类/换轮后写入,刷新可原地恢复。
  // 回顾卡开着时索引会越界(收轮前瞬态),跳过不写,免得存出一个恢复不了的档
  useEffect(() => {
    if (!persistKey || currentIndex >= roundWords.length) return;
    localStorage.setItem(persistKey, JSON.stringify({
      round,
      roundWordIds: roundWords.map(w => w.id),
      results: Array.from(results.entries()),
      currentIndex,
      savedAt: Date.now(),
    }));
  }, [persistKey, round, roundWords, results, currentIndex]);

  const fetchMemoryHook = useCallback(async () => {
    if (!currentWord || hookLoading) return;
    const wordId = currentWord.id;
    setHookLoading(true);
    try {
      const r = await client.post<{ hook: string }>(`/ai/memory-hook/${wordId}`);
      setMemoryHook({ wordId, text: r.hook });
    } catch (e: unknown) {
      // 后端会说清为什么(欠费 / 太忙…),detail 现在是 {code, message}
      setMemoryHook({ wordId, text: getErrorMessage(e, '妙招获取失败,先靠自己记~') });
    } finally {
      setHookLoading(false);
    }
  }, [currentWord, hookLoading]);

  // 键盘快捷键: 1=熟悉, 2=夹生, 3=陌生, 4=不限时, 空格=播放发音
  useEffect(() => {
    if (showTutorial || showRoundSummary || showFamiliarReview) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (studyMode) {
        // 不限时学习态: 只留 空格=再听一遍 / 回车=记住了继续
        if (e.key === ' ') {
          e.preventDefault();
          if (currentWord) playAudio(currentWord.word, 1, currentWord.id);
        } else if (e.key === 'Enter') {
          if (e.isComposing) return;
          e.preventDefault();
          classifyRef.current('unknown', { studied: true });
        }
        return;
      }
      switch (e.key) {
        case '1': classifyRef.current('familiar'); break;
        case '2': classifyRef.current('semi'); break;
        case '3': classifyRef.current('unknown'); break;
        case '4': enterStudyRef.current(); break;
        case ' ':
          e.preventDefault();
          if (currentWord) {
            playAudio(currentWord.word, 1, currentWord.id);
          }
          break;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showTutorial, showRoundSummary, showFamiliarReview, currentWord, playAudio, studyMode]);

  // 倒计时（回顾时暂停;走神/切屏 paused 时也暂停,人不在不烧词;不限时学习态整段停表）
  useEffect(() => {
    if (isTransitioning || showRoundSummary || showTutorial || showFamiliarReview || paused || studyMode) return;

    timerRef.current = setInterval(() => {
      // 副作用(自动判陌生)必须在 interval 回调顶层做,不能写进 setTimeLeft 的
      // updater 里: updater 要求纯函数,StrictMode/并发渲染下会双调用或重放,
      // 曾导致同词双分类、下一词被"幽灵判陌生"(快速点击压测的跳词/状态错乱)。
      if (timeLeftRef.current <= 0.1) {
        if (timerRef.current) clearInterval(timerRef.current);
        // 短语/句子超时说明时间确实不够:自动转不限时学习态,别白烧一次曝光;
        // 单词超时维持原样自动判陌生(防划水节奏不变)
        if (isPhrase(currentWordRef.current?.word)) {
          enterStudyRef.current();
        } else {
          classifyRef.current('unknown');
        }
        return;
      }
      timeLeftRef.current -= 0.1;
      setTimeLeft(timeLeftRef.current);
    }, 100);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
    // 依赖必须含所有 guard 条件:否则回顾卡/教程关闭(showFamiliarReview/showTutorial
    // 变 false)后 effect 不重跑,倒计时不会恢复,当前词卡死不再自动判定
  }, [currentIndex, isTransitioning, showRoundSummary, showFamiliarReview, showTutorial, paused, studyMode]);

  // 关闭教程
  const dismissTutorial = useCallback(() => {
    setShowTutorial(false);
    localStorage.setItem('classify_tutorial_done', '1');
  }, []);

  // ── 熟悉词快速回顾卡 ──────────────────────────────────────
  // 关卡恢复主流程;若弹卡的是本轮最后一词(索引已越界),这里负责收轮——
  // results 此时已 commit(弹卡到手点之间隔了渲染),handleRoundEnd 自带防重入
  const dismissReviewCard = useCallback(() => {
    setShowFamiliarReview(false);
    if (currentIndex >= roundWords.length && !roundEndedRef.current) {
      handleRoundEnd(results);
    }
  }, [currentIndex, roundWords.length, results, handleRoundEnd]);

  // ── 学习舞台(外壳画顶栏,这里画题目卡 / 底部按钮 / 电脑侧栏)────────────
  const stage = useClassifyStage();
  const wide = useMinWidth(1100);     // 电脑: 右边侧栏(这一组的词、陌生词、快捷键)
  const twoCol = useMinWidth(900);    // 有配图时 图在左、字在右
  // 防误触(350ms,与听写 / 过关同口径): 换一种卡(回顾卡 / 玩法 / 一轮小结 / 不限时)之后,
  // 上一下手指还落在底部同一个位置,会直接点穿到新出来的按钮上
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  useEffect(() => { markShown(); }, [showFamiliarReview, showTutorial, showRoundSummary, studyMode, markShown]);

  // 回顾卡 / 玩法: 回车 = 底部那个大按钮(按住不放不连跳、输入法组字的回车不算)
  useEffect(() => {
    if (!showFamiliarReview && !showTutorial) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return;
      e.preventDefault();
      if (showFamiliarReview) dismissReviewCard();
      else dismissTutorial();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showFamiliarReview, showTutorial, dismissReviewCard, dismissTutorial]);

  // 大字用 Andika(按需下载):字体到了再量一次宽度,不然先按后备字体量的字号会偏
  const [fontTick, setFontTick] = useState(0);
  useEffect(() => {
    let alive = true;
    document.fonts?.load?.('700 46px Andika').then(() => { if (alive) setFontTick(t => t + 1); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // 刚分的那颗按钮亮一下(换词有 200ms 过渡,孩子要看见自己按的是哪个;时间到自动判陌生也亮「陌生」)
  const pickKey = `${round}-${currentIndex}`;
  const pickedNow = isTransitioning && lastPick && lastPick.at === pickKey ? lastPick.c : null;
  const pick = (c: WordCategory) => {
    if (isAccidentalTap()) return;
    handleClassify(c);
  };
  // 按钮点了不留焦点: 焦点留在「熟悉」上时,回车会把下一个词也点成熟悉
  const noFocus = (e: ReactMouseEvent) => e.preventDefault();

  // 顶栏右上角「第几个」和步骤条「分类」那一段走了多少(按全组已熟悉的词算,走到满才进听写)
  let familiarAll = 0;
  results.forEach(v => { if (v === 'familiar') familiarAll++; });
  const roundLen = roundWords.length;
  const countText = showTutorial
    ? null
    : showRoundSummary
      ? `${roundLen}/${roundLen}`
      : `${Math.min(currentIndex + (showFamiliarReview ? 0 : 1), roundLen)}/${roundLen}`;
  useStageReport({
    count: countText,
    progress: words.length ? familiarAll / words.length : 0,
    ownsRank: wide && !!stage.rankBadge,
  });

  // ── 电脑侧栏 ──
  const seen = results.size;
  const tally = { familiar: 0, semi: 0, unknown: 0 };
  results.forEach(v => { tally[v]++; });
  const weakWords = [
    ...words.filter(w => results.get(w.id) === 'unknown'),
    ...words.filter(w => results.get(w.id) === 'semi'),
  ];
  const WEAK_MAX = 6;
  const cardOpen = !showFamiliarReview && !showTutorial && !showRoundSummary;
  const side = wide ? (
    <aside className="eh-stage-side eh-cl-side" aria-label="这一组的词和快捷键">
      {stage.rankBadge && <div className="eh-cl-rank">{stage.rankBadge}</div>}
      <div className="eh-side-card">
        <h3>
          <span>{groupLabel || `这一组 · ${words.length} 个词`}</span>
          <small>{round > 1 ? `熟悉 ${familiarAll}/${words.length}` : `分完 ${seen} 个`}</small>
        </h3>
        <div className="eh-wordmap">
          {words.map((w, i) => {
            const r = results.get(w.id);
            const cur = cardOpen && w.id === currentWord?.id;
            const cls = cur ? 'eh-cur' : r === 'familiar' ? 'eh-ok' : r === 'semi' ? 'eh-mid' : r === 'unknown' ? 'eh-no' : '';
            return <span key={w.id} className={cls} title={r ? w.word : undefined}>{i + 1}</span>;
          })}
        </div>
        <div className="eh-legend">
          <span><i style={{ background: 'var(--green-soft)' }} />熟悉 {tally.familiar}</span>
          <span><i style={{ background: 'var(--yellow-soft)' }} />夹生 {tally.semi}</span>
          <span><i style={{ background: 'var(--coral-soft)' }} />陌生 {tally.unknown}</span>
        </div>
      </div>
      {/* 回顾卡那一屏主卡片已经把这几个词列出来了,侧栏不再重复一遍 */}
      {weakWords.length > 0 && !showFamiliarReview && (
        <div className="eh-side-card">
          <h3>陌生的,听写前再看一遍</h3>
          <div className="eh-side-words">
            {weakWords.slice(0, WEAK_MAX).map(w => (
              <div className="eh-sw" key={w.id}>
                <button type="button" className="eh-speak eh-sm" aria-label={`听 ${w.word}`} onMouseDown={noFocus} onClick={() => playAudio(w.word, 1, w.id)}>
                  <EhIcon name="speaker" />
                </button>
                <div className="eh-grow eh-cl-swtext">
                  <div className="eh-word">{w.word}</div>
                  <div className="eh-m">{posMeaning(w)}{results.get(w.id) === 'semi' ? ' · 夹生' : ''}</div>
                </div>
              </div>
            ))}
          </div>
          {weakWords.length > WEAK_MAX && <p className="eh-cl-more">还有 {weakWords.length - WEAK_MAX} 个,下一轮会再出来</p>}
        </div>
      )}
      <div className="eh-side-card">
        <h3>{cardOpen ? '键盘就能分' : '用键盘'}</h3>
        <div className="eh-keys">
          {/* 写的是这一屏真能按的键(回顾卡 / 玩法只认回车,一轮小结不用按) */}
          {showFamiliarReview ? (
            <div><span className="eh-kbd">↵</span> {reviewKind === 'struggle' ? '记住了,继续' : '认识,继续'}</div>
          ) : showTutorial ? (
            <div><span className="eh-kbd">↵</span> 知道了,开始</div>
          ) : showRoundSummary ? (
            <div>2 秒后自动开始下一轮,不用按</div>
          ) : studyMode ? (
            <>
              <div><span className="eh-kbd">↵</span> 记住了,继续</div>
              <div><span className="eh-kbd">空格</span> 再听一遍</div>
            </>
          ) : (
            <>
              <div><span className="eh-kbd">1</span> 熟悉 <span className="eh-kbd">2</span> 夹生 <span className="eh-kbd">3</span> 陌生</div>
              <div><span className="eh-kbd">4</span> 不限时慢慢记</div>
              <div><span className="eh-kbd">空格</span> 再听一遍</div>
            </>
          )}
          <div><span className="eh-kbd">Esc</span> 先退出(会先问一句)</div>
        </div>
      </div>
    </aside>
  ) : null;

  const enterKey = <span className="eh-kbd eh-cl-fine" aria-hidden>↵</span>;

  if (showFamiliarReview) {
    const isStruggle = reviewKind === 'struggle';
    const single = reviewWords.length === 1 ? reviewWords[0] : null;
    const n = reviewWords.length;
    return (
      <>
        <main className="eh-stage-body eh-cl-body">
          <article className={`eh-qcard eh-cl-review ${isStruggle ? 'is-struggle' : 'is-familiar'}`}>
            <div className="eh-cl-reviewhead">
              <img src={isStruggle ? '/eh/art/result-retry.webp' : '/eh/art/result-good.webp'} alt="" width={72} height={72} />
              <div className="eh-grow">
                <h2 className="eh-h2">{isStruggle ? (single ? '先把这个记一记' : `先把这 ${n} 个记一记`) : '快速回顾一下'}</h2>
                <p className="eh-t-sm eh-muted">
                  {isStruggle
                    ? single
                      ? `这个${isPhrase(single.word) ? '词组' : '词'}有点难,这里不限时,记牢了再继续`
                      : `连着 ${n} 个都没见过,不着急,慢慢看`
                    : `你标记了 ${n} 个熟悉的词,确认都认识吗?`}
                </p>
              </div>
            </div>
            <div className="eh-cl-wl">
              {reviewWords.map(w => (
                <div key={w.id} className="eh-cl-wlrow">
                  <button type="button" className="eh-speak eh-sm" aria-label={`听 ${w.word}`} onMouseDown={noFocus} onClick={() => playAudio(w.word, 1, w.id)}>
                    <EhIcon name="speaker" />
                  </button>
                  <div className="eh-grow eh-cl-wltext">
                    <div className="eh-word eh-cl-wlword">{w.word}</div>
                    <div className="eh-t-sm eh-muted">{posMeaning(w)}</div>
                    {memoryHook?.wordId === w.id && (
                      <p className="eh-cl-wlhook"><span aria-hidden>💡</span><span>{memoryHook.text}</span></p>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {isStruggle && single?.example_sentence && (
              <div className="eh-inset eh-cl-eg">
                <div className="eh-cl-en">{markedSentence(single.example_sentence, single.word)}</div>
                {single.example_translation && <div className="eh-cl-zh">{single.example_translation}</div>}
              </div>
            )}
          </article>
        </main>
        <div className="eh-stage-dock eh-cl-dock">
          <button
            type="button"
            className="eh-btn eh-btn-primary eh-block eh-lg"
            onClick={() => { if (!isAccidentalTap()) dismissReviewCard(); }}
          >
            {isStruggle ? '记住了,继续' : '认识,继续'} {enterKey}
          </button>
        </div>
        {side}
      </>
    );
  }

  // 使用教程(第一次进来自动出;卡片上「玩法」随时再看)
  if (showTutorial) {
    return (
      <>
        <main className="eh-stage-body eh-cl-body">
          <article className="eh-qcard eh-cl-tut">
            <img src="/eh/art/exam.webp" alt="" width={120} height={120} className="eh-cl-tutart" />
            <h1 className="eh-h1">分类记忆怎么玩</h1>
            <p className="eh-muted eh-cl-tutlead">每个词看一眼,马上分三类。不认识的会一直回来,直到你说「熟悉」为止。</p>
            <div className="eh-sort3 eh-cl-tutsort" aria-hidden="true">
              {CHOICES.map(c => (
                <span key={c.category} className={c.tone}>
                  <span className="eh-em">{c.em}</span>{c.label}<small>{c.hint}</small>
                </span>
              ))}
            </div>
            <ol className="eh-cl-tutsteps" aria-label="每一组的四步">
              <li><b className="eh-num">1</b>分类</li>
              <li><b className="eh-num">2</b>听写</li>
              <li><b className="eh-num">3</b>过关</li>
              <li><b className="eh-num">4</b>小结</li>
            </ol>
            <p className="eh-t-sm eh-muted eh-cl-tutnote">
              单词有 {CLASSIFY_TIME_SHORT} 秒,词组和句子最多 {CLASSIFY_TIME_MAX} 秒。时间到了单词算「陌生」,词组转成不限时慢慢记。
              <span className="eh-cl-fine"> 电脑上按 1 / 2 / 3 分类,4 不限时,空格再听一遍。</span>
            </p>
          </article>
        </main>
        <div className="eh-stage-dock eh-cl-dock">
          <button
            type="button"
            className="eh-btn eh-btn-primary eh-block eh-lg"
            onClick={() => { if (!isAccidentalTap()) dismissTutorial(); }}
          >
            知道了,开始 {enterKey}
          </button>
        </div>
        {side}
      </>
    );
  }

  // 轮次间过渡画面(2 秒后自动进下一轮,不用点)
  if (showRoundSummary) {
    const familiarCount = roundWords.filter(w => results.get(w.id) === 'familiar').length;
    const semiCount = roundWords.filter(w => results.get(w.id) === 'semi').length;
    const unknownCount = roundWords.filter(w => results.get(w.id) === 'unknown').length;
    return (
      <>
        <main className="eh-stage-body eh-cl-body">
          <article className="eh-qcard eh-cl-round">
            <img src="/eh/art/result-good.webp" alt="" width={120} height={120} className="eh-cl-tutart" />
            <h1 className="eh-h1">第 {round} 轮分完了</h1>
            <div className="eh-stat3">
              <div className="eh-stat"><div className="eh-v eh-c-green">{familiarCount}</div><div className="eh-k">熟悉</div></div>
              <div className="eh-stat"><div className="eh-v eh-c-yellow">{semiCount}</div><div className="eh-k">夹生</div></div>
              <div className="eh-stat"><div className="eh-v eh-c-coral">{unknownCount}</div><div className="eh-k">陌生</div></div>
            </div>
            <p className="eh-muted eh-cl-roundnote">夹生和陌生的 {roundErrors} 个再来一轮,直到都熟悉</p>
          </article>
        </main>
        <div className="eh-stage-dock eh-cl-dock">
          <div className="eh-cl-autonext" role="status">
            <span>马上开始第 {round + 1} 轮</span>
            <i aria-hidden="true"><b /></i>
          </div>
        </div>
        {side}
      </>
    );
  }

  if (!currentWord) return null;

  const currentMaxTime = getClassifyTime(currentWord.word);
  const progress = Math.max(0, Math.min(1, timeLeft / currentMaxTime));
  const timerTone = studyMode ? ' is-free' : progress <= 0.3 ? ' is-low' : '';
  const meaningParts = posMeaningParts(currentWord);
  const hasHook = memoryHook?.wordId === currentWord.id;

  return (
    <>
      <main className="eh-stage-body eh-cl-body">
        <article
          key={`${round}-${currentWord.id}`}
          className={`eh-qcard eh-cl-card${artUrl ? ' eh-cl-has-art' : ''}${studyMode ? ' is-study' : ''}`}
        >
          <div className="eh-cl-cardtop">
            <div className={`eh-timer eh-cl-timer${timerTone}`} aria-hidden="true">
              <i style={{ width: `${(studyMode ? 1 : progress) * 100}%` }} />
            </div>
            <span className={`eh-cl-secs eh-num${timerTone}`}>{studyMode ? '不限时' : `${Math.ceil(timeLeft)} 秒`}</span>
            {round > 1 && <span className="eh-chip eh-orange eh-cl-roundchip">第 {round} 轮</span>}
            <button type="button" className="eh-cl-howto" onMouseDown={noFocus} onClick={() => setShowTutorial(true)} title="重看分类记忆怎么玩">
              玩法
            </button>
          </div>

          <div className="eh-cl-wcard">
            {artUrl && (
              <div ref={setArtBox} className="eh-cl-pic">
                <img
                  src={artUrl}
                  alt={`配图:${posMeaning(currentWord) || currentWord.word}`}
                  width={512}
                  height={512}
                  draggable={false}
                  onError={() => setBrokenArt(prev => new Set(prev).add(artUrl))}
                />
              </div>
            )}
            <div className="eh-cl-info">
              <AutoFitText
                maxPx={twoCol ? 58 : 44}
                minPx={22}
                fitKey={`${currentWord.word}|${fontTick}|${twoCol ? 1 : 0}|${artUrl ? artPx : 0}`}
                className="eh-cl-bigword"
              >
                <ColoredWord word={currentWord.word} syllables={currentWord.syllables} />
              </AutoFitText>
              <div className="eh-cl-say">
                {currentWord.phonetic && <ColoredPhonetic phonetic={currentWord.phonetic} size="sm" />}
                <button
                  type="button"
                  className="eh-speak eh-sm"
                  aria-label="再听一遍(空格)"
                  onMouseDown={noFocus}
                  onClick={() => playAudio(currentWord.word, 1, currentWord.id)}
                >
                  <EhIcon name="speaker" />
                </button>
              </div>
              {(meaningParts.pos || meaningParts.text) && (
                <p className="eh-cl-mean">
                  {meaningParts.pos && <span className="eh-cl-pos">{meaningParts.pos}</span>}
                  {meaningParts.text}
                </p>
              )}
              {hasHook ? (
                <div className="eh-inset eh-cl-hook">
                  <span aria-hidden>💡</span>
                  <span><b>记忆妙招</b> {memoryHook.text}</span>
                </div>
              ) : (
                <button type="button" className="eh-cl-hookbtn" onMouseDown={noFocus} onClick={fetchMemoryHook} disabled={hookLoading}>
                  {BULB}{hookLoading ? '妙招生成中…' : '记忆妙招'}
                </button>
              )}
              {currentWord.example_sentence && (
                <div className="eh-cl-eg">
                  <div className="eh-cl-en">{markedSentence(currentWord.example_sentence, currentWord.word)}</div>
                  {currentWord.example_translation && <div className="eh-cl-zh">{currentWord.example_translation}</div>}
                </div>
              )}
            </div>
          </div>
        </article>
      </main>

      <div className="eh-stage-dock eh-cl-dock">
        {studyMode ? (
          <>
            <p className="eh-cl-dockhint"><b>不限时慢慢记</b> · 跟着发音多读几遍,记牢为止</p>
            <button
              type="button"
              className="eh-btn eh-btn-primary eh-block eh-lg"
              onMouseDown={noFocus}
              onClick={() => { if (!isAccidentalTap()) handleClassify('unknown', { studied: true }); }}
              disabled={isTransitioning}
            >
              记住了,继续 {enterKey}
            </button>
            <p className="eh-cl-docknote">这个词会进下一轮再考一次,记牢再走不吃亏</p>
          </>
        ) : (
          <>
            <div className="eh-sort3 eh-cl-sort" role="group" aria-label="这个词熟不熟">
              {CHOICES.map(c => (
                <button
                  key={c.category}
                  type="button"
                  className={`${c.tone}${pickedNow === c.category ? ' is-picked' : ''}`}
                  onMouseDown={noFocus}
                  onClick={() => pick(c.category)}
                  disabled={isTransitioning}
                  aria-keyshortcuts={c.key}
                >
                  <span className="eh-kbd eh-cl-key eh-cl-fine" aria-hidden>{c.key}</span>
                  <span className="eh-em" aria-hidden>{c.em}</span>
                  {c.label}
                  <small>{c.hint}</small>
                </button>
              ))}
            </div>
            {/* 时间不够:停表进不限时学习态,点"继续"记陌生并切词(下一轮照常再考,统计口径不变) */}
            <button
              type="button"
              className="eh-btn eh-btn-text eh-cl-moretime"
              onMouseDown={noFocus}
              onClick={enterStudyMode}
              disabled={isTransitioning}
            >
              时间不够?不限时慢慢记 <span className="eh-kbd eh-cl-fine" aria-hidden>4</span>
            </button>
          </>
        )}
      </div>
      {side}
    </>
  );
}

function PkClassifySingle({
  word,
  onAnswer,
  disabled,
  playAudio,
}: {
  word: { id: number; word: string; translation: string };
  onAnswer: (category: WordCategory, timeSpentMs: number) => void;
  disabled: boolean;
  playAudio: (word: string, rate?: number, wordId?: number) => void;
}) {
  // 点喇叭不抢焦点(和分类卡同一处理)
  const noFocus = (e: ReactMouseEvent) => e.preventDefault();
  // 开始计时的时刻在出题那一下(effect 里)记,渲染时不读时钟
  const startRef = useRef<number>(0);

  useEffect(() => {
    startRef.current = Date.now();
    if (word.word) playAudio(word.word, 1, word.id);
  }, [word.id, word.word, playAudio]);

  const handle = (cat: WordCategory) => {
    if (disabled) return;
    onAnswer(cat, Date.now() - startRef.current);
  };

  // PK 里的分类(2026-12 换成「折纸课桌」的样子): 三个按钮和自学的分类卡同一套颜色,文字仍是 PK 原来的「熟悉 / 学过 / 陌生」
  return (
    <div className="eh-qcard eh-col eh-gap-16 eh-cl-pk">
      <div className="eh-cl-pkword">
        <AutoFitText maxPx={44} minPx={20} fitKey={word.word} className="eh-center">
          <ColoredWord word={word.word} className="eh-word" />
        </AutoFitText>
        <button type="button" className="eh-speak eh-sm" aria-label={`听 ${word.word}`} onMouseDown={noFocus} onClick={() => playAudio(word.word, 1, word.id)}>
          <EhIcon name="speaker" />
        </button>
      </div>
      <p className="eh-cl-pkmean">{word.translation}</p>
      <div className="eh-sort3" role="group" aria-label="这个词熟不熟">
        <button type="button" className="eh-k1" onClick={() => handle('familiar')} disabled={disabled}>
          <span className="eh-em" aria-hidden>😎</span>熟悉
        </button>
        <button type="button" className="eh-k2" onClick={() => handle('semi')} disabled={disabled}>
          <span className="eh-em" aria-hidden>🤔</span>学过
        </button>
        <button type="button" className="eh-k3" onClick={() => handle('unknown')} disabled={disabled}>
          <span className="eh-em" aria-hidden>😵</span>陌生
        </button>
      </div>
    </div>
  );
}
