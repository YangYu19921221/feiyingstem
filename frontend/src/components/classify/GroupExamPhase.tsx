/**
 * 过关检测组件 - 嵌入分类学习流程
 * 每个单词一道题，题型随机分配，全部覆盖
 * ≥60% 通过，否则可选重考或重学
 */
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { posMeaning, posMeaningParts } from '../../utils/wordMeaning';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import type { WordData } from '../../api/progress';
import VictoryScreen, { type WrongAnswer } from './VictoryScreen';
import { foldTypography, normalizeAnswer } from '../../utils/normalizeAnswer';
import { useAudio } from '../../hooks/useAudio';
import { imeSafeInputProps } from '../../utils/noSuggestInput';
import EhSheet from '../eh/EhSheet';
import SpeakerButton from './SpeakerButton';
import { EhIpaLine, EhMeaning, StageBridge } from './DictationPhase';
import LetterPad from './LetterPad';
import { useHardwareKeys, usePadFit, useTouchKeyboard } from './letterPadHooks';
import { useClassifyStage } from './stageContext';
import '../../styles/pages/classify-steps.css';


interface ExamQuestion {
  id: number;
  type: 'en_to_cn' | 'cn_to_en' | 'listening' | 'spelling';
  word: WordData;
  prompt: string;
  options?: string[];
  hint?: string;
  correctAnswer: string;
}

interface GroupExamPhaseProps {
  words: WordData[];
  onPass: (score: number, total: number, scorePercent: number, elapsedSeconds: number) => void;
  onRetry: () => void;
  onRelearn: () => void;
  /** 过关要多少分(服务器给的,见 backend services/autopilot.pass_line_for) */
  passLine?: number;
  /** 每考完一次都调(过了没过都调),一份试卷只调一次 */
  onFinish?: (scorePercent: number) => void;
}

function generateQuestions(words: WordData[]): ExamQuestion[] {
  const questions: ExamQuestion[] = [];
  const shuffled = [...words].sort(() => Math.random() - 0.5);
  // 释义一律带词性(「n. 苹果」),选项和题干同一种写法,答案比对也用这串
  const allMeanings = words.map(w => posMeaning(w)).filter(Boolean);
  const allWords = words.map(w => w.word);

  // 按比例分配题型：英译中 30% + 中译英 30% + 听写 20% + 拼写 20%
  const types: ExamQuestion['type'][] = [];
  const n = shuffled.length;
  const enToCn = Math.round(n * 0.3);
  const cnToEn = Math.round(n * 0.3);
  const listening = Math.round(n * 0.2);
  const spelling = n - enToCn - cnToEn - listening;

  for (let i = 0; i < enToCn; i++) types.push('en_to_cn');
  for (let i = 0; i < cnToEn; i++) types.push('cn_to_en');
  for (let i = 0; i < listening; i++) types.push('listening');
  for (let i = 0; i < spelling; i++) types.push('spelling');

  // 打乱题型顺序
  types.sort(() => Math.random() - 0.5);

  shuffled.forEach((word, i) => {
    const type = types[i] || 'en_to_cn';
    const q: ExamQuestion = {
      id: i,
      type,
      word,
      prompt: '',
      correctAnswer: '',
    };

    switch (type) {
      case 'en_to_cn': {
        q.prompt = word.word;
        q.correctAnswer = posMeaning(word);
        const distractors = allMeanings.filter(m => m !== q.correctAnswer).sort(() => Math.random() - 0.5).slice(0, 3);
        q.options = [...distractors, q.correctAnswer].sort(() => Math.random() - 0.5);
        break;
      }
      case 'cn_to_en': {
        q.prompt = posMeaning(word);
        q.correctAnswer = word.word;
        const distractors = allWords.filter(w => w !== word.word).sort(() => Math.random() - 0.5).slice(0, 3);
        q.options = [...distractors, q.correctAnswer].sort(() => Math.random() - 0.5);
        break;
      }
      case 'listening': {
        q.correctAnswer = word.word;
        break;
      }
      case 'spelling': {
        q.prompt = posMeaning(word);
        q.hint = word.word[0] + '_'.repeat(word.word.length - 1);
        q.correctAnswer = word.word;
        break;
      }
    }
    questions.push(q);
  });

  return questions;
}

// 题型角标(说清这一题要孩子做什么): 选择题橙、听音天蓝、看中文写藏青
const TYPE_CHIPS: Record<ExamQuestion['type'], { label: string; tone: string }> = {
  en_to_cn: { label: '看英文选中文', tone: 'eh-orange' },
  cn_to_en: { label: '看中文选英文', tone: 'eh-orange' },
  listening: { label: '听音写单词', tone: 'eh-sky' },
  spelling: { label: '看中文写单词', tone: 'eh-navy' },
};

function ClockGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2M9.5 2.5h5" />
    </svg>
  );
}

/** 听写题每题可播放次数(含自动播放的那一次) */
const MAX_PLAYS = 3;

export default function GroupExamPhase({ words, onPass, onRetry, onRelearn, passLine = 80, onFinish }: GroupExamPhaseProps) {
  const [questions] = useState(() => generateQuestions(words));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Map<number, string>>(new Map());
  const [inputValue, setInputValue] = useState('');
  const [phase, setPhase] = useState<'testing' | 'result'>('testing');
  const [timeLeft, setTimeLeft] = useState(words.length * 15); // 每题15秒
  const [playCount, setPlayCount] = useState(0);
  // 手机上的「题号」弹层(电脑上题号一直摆在右边)。开着时 1–4 / 回车不作答
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetOpenRef = useRef(false);
  sheetOpenRef.current = sheetOpen;
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  const goNextRef = useRef<() => void>(() => {});
  // 看英文选中文: 选项是「n. 苹果」这串,按它找回那个词,好把词性排浅一点(显示的字不变)
  const meaningOwner = useMemo(() => new Map(words.map(w => [posMeaning(w), w])), [words]);
  // 只管样子: 在分类学习外壳里(顶栏写第几题、步骤条走进度)时组件里不再写一遍;侧栏摆出来时班级榜放进侧栏
  const stage = useClassifyStage();
  const inStage = stage.rankBadge != null;
  const [sideShown, setSideShown] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const { playAudio: sharedPlayAudio, stopAudio } = useAudio();
  // 次数的唯一真源放 ref:闸门要在"点击的那一刻"读到最新值(state 闭包是渲染时的旧值,
  // 连点两下会双双放行)。state 只用于渲染「可播放 N 次」,两者必须一起改。
  const playCountRef = useRef(0);
  const autoPlayTimerRef = useRef<number | null>(null);
  const setPlays = useCallback((n: number) => { playCountRef.current = n; setPlayCount(n); }, []);
  // 只有真出声了才扣次数
  const countAudiblePlay = useCallback(
    () => setPlays(Math.min(playCountRef.current + 1, MAX_PLAYS)),
    [setPlays],
  );
  const cancelPendingAutoPlay = () => {
    if (autoPlayTimerRef.current !== null) {
      clearTimeout(autoPlayTimerRef.current);
      autoPlayTimerRef.current = null;
    }
  };
  const handleSubmitRef = useRef<() => void>(() => {});
  // 防误触:两类"落点不是用户本意"的点击要忽略——
  // ① 换题瞬间(上一题选完 300ms 自动切题后孩子习惯性的第二下,会落在新题的按钮上)
  // ② 软键盘弹出/收起时视口变矮/复原,居中的题卡整体位移,点击会落在
  //    移动到手指下方的「下一题/选项/题号/交卷」上(用户实报"点文本框/别处就跳题")
  const questionShownAt = useRef(Date.now());
  const lastViewportShiftAt = useRef(0);

  // 键盘弹出/收起 → visualViewport(新浏览器)或 window(老 WebView)发 resize
  useEffect(() => {
    const onShift = () => { lastViewportShiftAt.current = Date.now(); };
    const vv = window.visualViewport;
    vv?.addEventListener('resize', onShift);
    window.addEventListener('resize', onShift);
    return () => {
      vv?.removeEventListener('resize', onShift);
      window.removeEventListener('resize', onShift);
    };
  }, []);

  // 该点击是否发生在换题余点/布局位移窗口内(位移中被吃掉的点击再点一下即可,
  // 比空答案跳题/误交卷伤害小得多)
  const isAccidentalTap = () =>
    Date.now() - questionShownAt.current < 350 ||
    Date.now() - lastViewportShiftAt.current < 350;

  const currentQ = questions[currentIndex];
  const totalQuestions = questions.length;

  // 手机 / 平板上写单词的题用页面里的键盘(系统键盘换题收起又弹出,页面上下跳)
  const touch = useTouchKeyboard();
  const padOn = touch && phase === 'testing' && !!currentQ && (currentQ.type === 'listening' || currentQ.type === 'spelling');
  const [gridEl, setGridEl] = useState<HTMLDivElement | null>(null);
  usePadFit(padOn, gridEl);
  const typeChar = (ch: string) => setInputValue(v => (v + ch).slice(0, 120));
  const deleteChar = () => setInputValue(v => v.slice(0, -1));

  // 倒计时(切出页面时暂停:否则孩子被叫走/切屏,考试在后台被烧完自动交白卷)
  useEffect(() => {
    if (phase !== 'testing') return;
    const timer = setInterval(() => {
      if (document.hidden) return; // 页面不可见不走表
      setTimeLeft(prev => {
        if (prev <= 1) { clearInterval(timer); handleSubmitRef.current(); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // 切题时重置
  useEffect(() => {
    questionShownAt.current = Date.now();
    setPlays(0);
    const existing = currentQ ? answers.get(currentQ.id) : '';
    setInputValue(existing || '');
    if (currentQ && (currentQ.type === 'listening' || currentQ.type === 'spelling')) {
      // 自动聚焦弹键盘(产品要求保留);由此引发的布局位移误触交给 isAccidentalTap 挡
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [currentIndex]);

  const saveInput = useCallback(() => {
    if (!currentQ) return;
    if ((currentQ.type === 'listening' || currentQ.type === 'spelling') && inputValue.trim()) {
      setAnswers(prev => new Map(prev).set(currentQ.id, inputValue.trim()));
    }
  }, [currentQ, inputValue]);

  const handleSelect = (option: string) => {
    if (!currentQ) return;
    if (isAccidentalTap()) return;
    setAnswers(prev => new Map(prev).set(currentQ.id, option));
    setTimeout(() => {
      if (currentIndex < totalQuestions - 1) setCurrentIndex(currentIndex + 1);
    }, 300);
  };

  const handleInputNext = () => {
    if (isAccidentalTap()) return;
    saveInput();
    if (currentIndex < totalQuestions - 1) setCurrentIndex(currentIndex + 1);
  };

  // 平板接实体键盘: 页面里没有输入框了,按键自己接(回车和原来输入框里一样 = 下一题)
  useHardwareKeys(padOn && !sheetOpen, { onType: typeChar, onDelete: deleteChar, onEnter: handleInputNext });

  // PC 物理键盘作答:选择题按 1-4 或 A-D 直接选中(输入题里回车已另行处理)。
  // 走 ref 拿最新 handleSelect,避免 effect 每渲染重挂监听
  const handleSelectRef = useRef(handleSelect);
  handleSelectRef.current = handleSelect;
  useEffect(() => {
    if (phase !== 'testing') return;
    const q = questions[currentIndex];
    if (!q || (q.type !== 'en_to_cn' && q.type !== 'cn_to_en')) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (sheetOpenRef.current) return; // 题号弹层盖着题目,按的键不算作答
      const t = e.target as HTMLElement | null;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      let idx = -1;
      if (/^[1-4]$/.test(e.key)) idx = parseInt(e.key, 10) - 1;
      else if (/^[a-dA-D]$/.test(e.key)) idx = e.key.toLowerCase().charCodeAt(0) - 97;
      if (idx >= 0 && q.options && idx < q.options.length) {
        handleSelectRef.current(q.options[idx]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentIndex, phase, questions]);

  const playAudio = () => {
    if (!currentQ || playCountRef.current >= MAX_PLAYS) return;
    // 手点了就把待发的自动播放撤掉,否则 400ms 的定时器随后又响一遍(听着是两遍)
    cancelPendingAutoPlay();
    // 必须带 word_id: 父页是按 {word,id} 预热的,不传 id 缓存键对不上 → 每题都真走
    // 一次网络,慢到把上面的竞态窗口拉到几百毫秒;一词多音也会取错读音
    sharedPlayAudio(currentQ.word.word, 1, currentQ.word.id)
      .then(ok => { if (ok) countAudiblePlay(); })
      .catch(() => {});
  };

  // 自动播放听写题
  useEffect(() => {
    const q = questions[currentIndex];
    if (q?.type === 'listening' && phase === 'testing') {
      const t = window.setTimeout(() => {
        autoPlayTimerRef.current = null;
        sharedPlayAudio(q.word.word, 1, q.word.id)
          .then(ok => { if (ok) countAudiblePlay(); })
          .catch(() => {});
      }, 400);
      autoPlayTimerRef.current = t;
      return () => {
        clearTimeout(t);
        if (autoPlayTimerRef.current === t) autoPlayTimerRef.current = null;
      };
    }
  }, [currentIndex, phase, questions, sharedPlayAudio, countAudiblePlay]);

  handleSubmitRef.current = handleSubmit;

  function handleSubmit() {
    saveInput();
    setPhase('result');
  }

  // 计算成绩
  const results = questions.map(q => {
    const userAnswer = answers.get(q.id) || '';
    // 拼写/听写题目需严格相等（区分大小写+保留空格），避免 "many kinds of" 被错判；
    // 选择题（en_to_cn / cn_to_en）无需正则化
    const isCorrect = normalizeAnswer(userAnswer) === normalizeAnswer(q.correctAnswer);
    return { ...q, userAnswer, isCorrect };
  });
  const correctCount = results.filter(r => r.isCorrect).length;
  const score = Math.round((correctCount / totalQuestions) * 100);

  const formatTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;

  // 考完了就报一次分(没过的也报: 小鹰老师按「当天第一次」的分数定过关线、判学会没有)
  const finishedRef = useRef(false);
  useEffect(() => {
    if (phase !== 'result' || finishedRef.current) return;
    finishedRef.current = true;
    onFinish?.(score);
  }, [phase, score, onFinish]);

  if (phase === 'result') {
    const wrongAnswers: WrongAnswer[] = results
      .filter(r => !r.isCorrect)
      .map(r => {
        const mp = posMeaningParts(r.word);
        return {
          id: r.id,
          word: r.word.word,
          syllables: r.word.syllables,
          correctAnswer: r.correctAnswer,
          userAnswer: r.userAnswer,
          pos: mp.pos,
          meaning: mp.text,
          phonetic: r.word.phonetic,
          qtype: r.type,
          wordId: r.word.id,
        };
      });
    const elapsedSeconds = totalQuestions * 15 - timeLeft;
    return (
      <VictoryScreen
        score={score}
        correctCount={correctCount}
        totalQuestions={totalQuestions}
        elapsedSeconds={elapsedSeconds}
        wrongAnswers={wrongAnswers}
        onPass={() => onPass(correctCount, totalQuestions, score, elapsedSeconds)}
        onRetry={onRetry}
        onRelearn={onRelearn}
        passLine={passLine}
      />
    );
  }

  // ---------- 下面只管样子 ----------
  if (!currentQ) return null; // 一组没有词(不会发生): 什么也不画,别在下面读空题
  // 跳到第 i 题: 和原来点题号同一个动作(换题 / 视口位移 350ms 内的点击不算)
  const jumpTo = (i: number) => {
    if (isAccidentalTap()) return false;
    saveInput();
    setCurrentIndex(i);
    return true;
  };
  // 交卷: 和原来右下角「交卷」同一个动作
  const submitNow = () => { if (isAccidentalTap()) return; handleSubmit(); };
  const isChoice = currentQ.type === 'en_to_cn' || currentQ.type === 'cn_to_en';
  const isLast = currentIndex === totalQuestions - 1;
  const curAnswered = answers.has(currentQ.id);
  // 写单词的题按「下一题」才存;最后一题已经写了字的也算做了(交卷时会一起存)
  const pendingHere = !isChoice && !!inputValue.trim();
  const isDone = (i: number) => answers.has(questions[i].id) || (i === currentIndex && pendingHere);
  const doneCount = questions.reduce((n, _q, i) => n + (isDone(i) ? 1 : 0), 0);
  const remaining = totalQuestions - doneCount;
  const firstTodo = questions.findIndex((_q, i) => i !== currentIndex && !isDone(i));
  const low = timeLeft <= 30;
  const playsLeft = Math.max(MAX_PLAYS - playCount, 0);
  const chip = TYPE_CHIPS[currentQ.type];
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  const typedBox = (placeholder: string) => (
    <div className="eh-cs-typed" role="status" aria-label={inputValue ? `已经写了 ${inputValue}` : placeholder}>
      {inputValue && <span className="eh-cs-typed-text">{inputValue}</span>}
      <span className="eh-cs-typed-caret" aria-hidden="true" />
      {!inputValue && <span className="eh-cs-typed-ph">{placeholder}</span>}
    </div>
  );

  // 选择题回车 = 下一题(和点「下一题」同一个动作);最后一题回车不交卷,交卷要自己点
  goNextRef.current = () => { if (currentIndex < totalQuestions - 1) jumpTo(currentIndex + 1); };

  const qmap = (wide: boolean, after?: () => void) => (
    <div className={`eh-cs-qmap${wide ? ' is-wide' : ''}`}>
      {questions.map((q, i) => (
        <button
          key={q.id}
          type="button"
          onClick={() => { if (jumpTo(i)) after?.(); }}
          aria-label={`第 ${i + 1} 题${answers.has(q.id) ? ',做了' : ',没做'}${i === currentIndex ? ',现在这题' : ''}`}
          aria-current={i === currentIndex ? 'step' : undefined}
          className={`${answers.has(q.id) ? 'is-a' : ''}${i === currentIndex ? ' is-cur' : ''}`}
        >
          {i + 1}
        </button>
      ))}
    </div>
  );
  const legend = (
    <div className="eh-legend">
      <span><i style={{ background: 'var(--orange-soft)' }} />做了</span>
      <span><i style={{ background: 'var(--paper)', boxShadow: 'inset 0 0 0 1.5px var(--edge)' }} />没做</span>
      <span><i style={{ background: 'var(--paper)', boxShadow: 'inset 0 0 0 2px var(--orange)' }} />现在</span>
    </div>
  );
  const enterKey = <span className="eh-kbd eh-cs-fine" aria-hidden="true">↵</span>;

  return (
    <MotionConfig reducedMotion="user">
    <ChoiceEnter active={phase === 'testing' && isChoice && !isLast} sheetOpenRef={sheetOpenRef} goNextRef={goNextRef} />
    <div className="eh-root eh-cs eh-cs-exam">
      <StageBridge count={`${currentIndex + 1}/${totalQuestions}`} progress={doneCount / totalQuestions} onSide={padOn ? undefined : setSideShown} />
      <div ref={setGridEl} className={`eh-cs-grid${padOn ? ' is-pad' : ''}`}>
        <div className="eh-cs-main">
          {/* 进度: 做了几题。在分类学习里顶栏和步骤条已经写着,这里不再写一遍 */}
          {!inStage && (
            <div className="eh-cs-progress">
              <div className="eh-cs-meta">
                <span className="eh-cs-meta-label">过关检测</span>
                <span className="eh-cs-meta-count eh-num eh-cs-narrow-only" aria-label={`第 ${currentIndex + 1} 题,共 ${totalQuestions} 题`}>
                  {currentIndex + 1}<small>/{totalQuestions}</small>
                </span>
              </div>
              <div className="eh-bar eh-thin" aria-hidden="true">
                <i style={{ width: `${(answers.size / totalQuestions) * 100}%` }} />
              </div>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.article
              key={currentQ.id}
              data-cs-qtype={currentQ.type}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="eh-qcard eh-cs-card"
            >
              <div className="eh-cs-qhead">
                <span className={`eh-chip ${chip.tone}`}>{chip.label}</span>
                {padOn && (
                  <button
                    type="button"
                    data-cs-sheet-btn=""
                    onClick={() => setSheetOpen(true)}
                    aria-label={`题号: 做了 ${doneCount} 题,共 ${totalQuestions} 题`}
                    className="eh-cs-qnum"
                  >
                    题号 <span className="eh-num">{doneCount}/{totalQuestions}</span>
                  </button>
                )}
                <span className={`eh-cs-clock${low ? ' is-low' : ''}`} role="timer" aria-label={`还剩 ${formatTime(timeLeft)}`}>
                  <ClockGlyph />{formatTime(timeLeft)}
                </span>
              </div>

              {/* 选择题 */}
              {isChoice && (
                <>
                  <div className="eh-cs-prompt">
                    {currentQ.type === 'en_to_cn' ? (
                      <>
                        <div className="eh-cs-bigword">{currentQ.prompt}</div>
                        <EhIpaLine phonetic={currentQ.word.phonetic} />
                      </>
                    ) : (
                      <EhMeaning word={currentQ.word} className="eh-cs-prompt-cn" />
                    )}
                  </div>
                  <div className="eh-opts eh-two eh-cs-opts" role="group" aria-label="选一个答案">
                    {currentQ.options?.map((opt, i) => {
                      const isSelected = answers.get(currentQ.id) === opt;
                      const owner = currentQ.type === 'en_to_cn' ? meaningOwner.get(opt) : undefined;
                      const mp = owner ? posMeaningParts(owner) : null;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => handleSelect(opt)}
                          aria-pressed={isSelected}
                          className={`eh-opt${isSelected ? ' eh-pick' : ''}${currentQ.type === 'cn_to_en' ? ' is-en' : ''}`}
                        >
                          <span className="eh-letter">{String.fromCharCode(65 + i)}</span>
                          <span className="eh-cs-opt-text">
                            {mp && mp.pos ? <><span className="eh-cs-pos">{mp.pos}</span>{mp.text}</> : opt}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* 听音写单词 */}
              {currentQ.type === 'listening' && (
                <>
                  <div className="eh-cs-listen">
                    <SpeakerButton
                      size="xl"
                      keepFocus
                      onClick={playAudio}
                      disabled={playCount >= MAX_PLAYS}
                      label={playsLeft > 0 ? `播放发音(还能听 ${playsLeft} 次)` : `${MAX_PLAYS} 次都听完了`}
                    />
                    <div className="eh-cs-plays" aria-live="polite">
                      {playsLeft > 0 ? <>还能听 <b className="eh-num">{playsLeft}</b> 次</> : `${MAX_PLAYS} 次都听完了,凭记忆写`}
                    </div>
                  </div>
                  {padOn ? typedBox('写下听到的单词') : (
                    <input
                      {...imeSafeInputProps()}
                      ref={inputRef}
                      value={inputValue}
                      onChange={e => setInputValue(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && handleInputNext()}
                      placeholder="写下听到的单词"
                      aria-label="写下听到的单词"
                      className="eh-field eh-cs-answer"
                    />
                  )}
                </>
              )}

              {/* 看中文写单词 */}
              {currentQ.type === 'spelling' && (
                <>
                  <div className="eh-cs-prompt">
                    <EhMeaning word={currentQ.word} className="eh-cs-prompt-cn" />
                    <SpellHint word={currentQ.word.word} />
                  </div>
                  {padOn ? typedBox('在这里写') : (
                    <input
                      {...imeSafeInputProps()}
                      ref={inputRef}
                      value={inputValue}
                      onChange={e => setInputValue(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && handleInputNext()}
                      placeholder="在这里写"
                      aria-label="写出这个单词"
                      className="eh-field eh-cs-answer"
                    />
                  )}
                </>
              )}
            </motion.article>
          </AnimatePresence>
        </div>

        {/* 主按钮紧跟在卡片下面(手机上贴屏幕底,拇指够得着) */}
        <div className="eh-cs-dock">
          {isLast && remaining > 0 && (
            <div className="eh-cs-dockline" role="status">
              <span>还有 <b className="eh-num">{remaining}</b> 题没做{firstTodo < 0 ? '(就是这一题)' : ''}</span>
              {firstTodo >= 0 && (
                <button type="button" className="eh-btn eh-btn-text eh-sm" onClick={() => jumpTo(firstTodo)}>
                  去第 {firstTodo + 1} 题
                </button>
              )}
            </div>
          )}
          {padOn ? (
            <LetterPad
              onType={typeChar}
              onDelete={deleteChar}
              resetKey={currentQ.id}
              action={isLast
                ? { label: '交卷', tone: 'green', onPress: submitNow }
                : { label: '下一题', onPress: handleInputNext }}
            />
          ) : (
          <div className="eh-row eh-gap-8">
            <button
              type="button"
              data-cs-sheet-btn=""
              onMouseDown={isChoice ? undefined : keepFocus}
              onClick={() => setSheetOpen(true)}
              aria-label={`题号: 做了 ${doneCount} 题,共 ${totalQuestions} 题`}
              className="eh-btn eh-btn-ghost eh-lg eh-cs-narrow-only eh-cs-sheetbtn"
            >
              题号 <span className="eh-num">{doneCount}/{totalQuestions}</span>
            </button>
            {isLast ? (
              <button type="button" onClick={submitNow} className="eh-btn eh-btn-green eh-lg eh-grow">
                交卷
              </button>
            ) : isChoice ? (
              <button
                type="button"
                onClick={() => jumpTo(currentIndex + 1)}
                className={`eh-btn eh-lg eh-grow ${curAnswered ? 'eh-btn-primary' : 'eh-btn-ghost'}`}
              >
                {curAnswered ? <>下一题 {enterKey}</> : '先跳过这题'}
              </button>
            ) : (
              <button type="button" onMouseDown={keepFocus} onClick={handleInputNext} className="eh-btn eh-btn-primary eh-lg eh-grow">
                下一题 {enterKey}
              </button>
            )}
          </div>
          )}
          {isChoice && <div className="eh-cs-dock-hint eh-cs-fine eh-cs-block">按 1–4 或 A–D 直接选</div>}
        </div>

        {/* 宽屏右边: 题号一直摆着、能点;交卷;键盘说明 */}
        <aside className="eh-cs-side" aria-label="题号和快捷键">
          {sideShown && stage.rankBadge && <div className="eh-cs-rank">{stage.rankBadge}</div>}
          <div className="eh-side-card">
            <h3>
              做了 {doneCount} 题
              <small>{remaining > 0 ? `还有 ${remaining} 题` : '都做完了'}</small>
            </h3>
            {qmap(false)}
            {legend}
            <p className="eh-t-sm eh-muted">点题号跳过去。不当场说对错,交了卷一起看。</p>
            {!isLast && (
              <button type="button" onClick={submitNow} className="eh-btn eh-btn-ghost eh-block eh-mt-12">交卷</button>
            )}
          </div>
          <div className="eh-side-card eh-cs-fine eh-cs-block">
            <h3>键盘就能做</h3>
            <div className="eh-keys">
              <div><span className="eh-kbd">1</span>–<span className="eh-kbd">4</span> 选 A–D(按字母键也行)</div>
              <div><span className="eh-kbd">↵</span> 下一题</div>
            </div>
          </div>
        </aside>
      </div>

      {/* 手机上的题号弹层 */}
      <EhSheet
        open={sheetOpen}
        onClose={closeSheet}
        title={remaining > 0 ? `做了 ${doneCount} 题,还有 ${remaining} 题` : `${totalQuestions} 题都做了`}
      >
        {qmap(true, closeSheet)}
        {legend}
        <p className="eh-t-sm eh-muted eh-mt-8">点题号就跳过去。交了卷就不能改了。</p>
        <div className="eh-grid-2 eh-mt-12">
          {firstTodo >= 0 ? (
            <button type="button" className="eh-btn eh-btn-ghost" onClick={() => { if (jumpTo(firstTodo)) closeSheet(); }}>
              去第 {firstTodo + 1} 题
            </button>
          ) : (
            <button type="button" className="eh-btn eh-btn-ghost" onClick={closeSheet}>接着看这题</button>
          )}
          <button type="button" className="eh-btn eh-btn-green" onClick={submitNow}>交卷</button>
        </div>
      </EhSheet>
    </div>
    </MotionConfig>
  );
}

/** 看中文写单词的提示: 「s 开头 · 7 个字母」(短语写几个词) */
function SpellHint({ word: raw }: { word: string }) {
  const word = foldTypography(raw);
  const parts = word.trim().split(/\s+/);
  const letters = word.replace(/\s+/g, '').length;
  return (
    <div className="eh-cs-spellhint">
      <span className="eh-word">{word[0]}</span> 开头 · {parts.length > 1 ? `${parts.length} 个词,` : ''}{letters} 个字母
    </div>
  );
}

/** 选择题按回车去下一题。单独一个组件挂监听: 放进组件主体会排在「考完了」的早返回后面,hooks 顺序会乱 */
function ChoiceEnter({ active, sheetOpenRef, goNextRef }: {
  active: boolean;
  sheetOpenRef: React.MutableRefObject<boolean>;
  goNextRef: React.MutableRefObject<() => void>;
}) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (sheetOpenRef.current) return;
      const t = e.target as HTMLElement | null;
      // 焦点在按钮 / 输入框上时回车是它自己的事(按钮回车 = 点它)
      if (t && t.closest('input, textarea, select, button, a, [role="dialog"]')) return;
      e.preventDefault();
      goNextRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, sheetOpenRef, goNextRef]);
  return null;
}
