/**
 * 句子填空阶段(循环模式)—— 2026-10-23 重做,用户「填错没有提示,正确答案也没有」
 * 2026-12-04 按「折纸课桌」原型(learn/sentencefill.html)换样子: 外面是学习舞台(✕ / 在哪 / 第几个 + 每个词一段的进度),
 * 一张题卡,底部主按钮在同一个位置换字,电脑右边题号格 + 快捷键。下面这些规矩一条没改。
 *
 * 显示例句(目标词挖空)+ 中文翻译,学生填入该词。没有例句/挖不出空的词自动跳过。
 *
 * 判分按**句子里那个空该填的形式**(utils/sentenceFill,挖空和判分同一个区间):
 * 句子是 "She sings a song" 就判 sings,大小写不算错;写成原形 sing 单独提示「放进句子要变个样子」。
 *
 * 一个词的流程:
 *   第一次写 → 对: ✅ 下一个
 *            → 错: 不给答案,提示首字母 + 字母个数(写成原形则提示要变形),再写一次
 *   第二次写 → 对: ✅ 改对了
 *            → 错 / 任何时候点「不会,看答案」: 正确的词绿色填回句子 + 逐字母对比 + 自动朗读句子,
 *              **照着写对一遍才能下一个**(订正)
 *   第一次没写对的词收进下一轮,全对才结束。
 *   一轮结束停在小结上,点「继续」才开始下一轮(原来 2.5 秒自己跳走,孩子还没看清)。
 *
 * 防误跳(以前判完再按一下回车就跳走,答案一闪而过):
 *   出答案后 1 秒、判对后 0.4 秒、换题后 0.35 秒内的回车和点击都不算;按住回车不连跳;中文输入法组字时的回车不算提交。
 *
 * 只把**第一轮每个词的第一次作答**交给 onFirstAnswer(放弃看答案也算一次做错),
 * 页面拿去记学习记录;后面的重试和轮次不记 —— 看过答案再写对不该算会了。
 *
 * 第一轮里第一次写错、进了「再写一次」的词,结果交给 onRetryOutcome(2026-11-29,只给老师的「填句学情」):
 * 看了提示自己改对了(fixed)/ 还是看了答案。第一次就点「看答案」的不报(学习记录里已经是放弃)。
 */
import { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from 'react';
import type { WordData } from '../../api/progress';
import ColoredWord from '../ColoredWord';
import ColoredPhonetic from '../ColoredPhonetic';
import EhIcon from '../eh/EhIcon';
import PracticeStage from '../practice/PracticeStage';
import ProgressDots from '../practice/ProgressDots';
import { Kbd, SideKeysCard, SideMapCard } from '../practice/SideCards';
import type { MapCell, StepState } from '../practice/stepStates';
import { vibrateWrong } from '../practice/stageKeys';
import { useAudioPlaying } from '../../hooks/useAudio';
import { blankAnswer, checkFill, letterCount, letterDiff, type BlankAnswer } from '../../utils/sentenceFill';
import { imeSafeInputProps } from '../../utils/noSuggestInput';
import { posMeaning } from '../../utils/wordMeaning';

export interface FillBlankResult {
  wordId: number;
  word: string;
  userInput: string;
  isCorrect: boolean;
  /** 例句与空里该填的形式(结束页回顾用) */
  sentence?: string;
  expected?: string;
}

export interface FirstAnswer {
  wordId: number;
  isCorrect: boolean;
  /** 孩子写的;直接点「看答案」时为空串 */
  userAnswer: string;
}

export interface RetryOutcome {
  wordId: number;
  /** 看了提示自己改对了 */
  fixed: boolean;
  /** 第二次写的(没改对时;直接点「看答案」为空串) */
  secondAnswer: string;
}

interface SentenceFillPhaseProps {
  words: WordData[];
  onComplete: (results: FillBlankResult[]) => void;
  playAudio: (text: string, rate?: number, wordId?: number) => void;
  /** 每个词第一轮的第一次作答(放弃也算一次做错) */
  onFirstAnswer?: (answer: FirstAnswer) => void;
  /** 第一轮里第一次写错之后: 看提示改对了 / 还是看了答案 */
  onRetryOutcome?: (outcome: RetryOutcome) => void;
  /** 顶栏中间写在哪(「七上 Unit 3 · 句子填空」) */
  where?: ReactNode;
  /** 点 ✕ 确认退出以后;不传 = 返回上一页 */
  onExit?: () => void;
}

type Stage = 'answer' | 'retry' | 'correct' | 'revealed';

interface Item {
  word: WordData;
  blank: BlankAnswer;
}

const REVEAL_GUARD_MS = 1000;
const CORRECT_GUARD_MS = 400;
const NEW_WORD_GUARD_MS = 350;

export default function SentenceFillPhase({
  words,
  onComplete,
  playAudio,
  onFirstAnswer,
  onRetryOutcome,
  where = '句子填空',
  onExit,
}: SentenceFillPhaseProps) {
  // 只取能正确挖空的词,避免出现没有横线的坏句
  const items = useMemo<Item[]>(() => words.flatMap((w) => {
    const blank = blankAnswer(w.example_sentence, w.word);
    return blank ? [{ word: w, blank }] : [];
  }), [words]);

  const [roundItems, setRoundItems] = useState<Item[]>(items);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [round, setRound] = useState(1);
  const [stage, setStage] = useState<Stage>('answer');
  const [hint, setHint] = useState<'wrong' | 'base' | null>(null);
  const [userInput, setUserInput] = useState('');
  const [firstWrong, setFirstWrong] = useState('');
  const [lastWrong, setLastWrong] = useState('');
  const [copyInput, setCopyInput] = useState('');
  const [copyMiss, setCopyMiss] = useState(false);
  const [showRoundSummary, setShowRoundSummary] = useState(false);
  const [summary, setSummary] = useState<{ correct: number; missed: number; words: Item[] }>({ correct: 0, missed: 0, words: [] });
  // 这一轮每个词的样子(只管显示: 进度条和电脑侧栏的题号格)。ok = 这一轮第一次就写对,no = 要再练
  const [marks, setMarks] = useState<Record<number, 'ok' | 'no'>>({});

  // 跨渲染累积的数据放 ref: 轮次结束时要读到最新值,state 会读到旧闭包
  const resultsRef = useRef<FillBlankResult[]>([]);
  const retryReported = useRef<Set<number>>(new Set());
  const missRef = useRef<Item[]>([]);
  const guardUntil = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const copyRef = useRef<HTMLInputElement>(null);
  const audioPlaying = useAudioPlaying();

  const current = roundItems[currentIndex];
  const expected = current?.blank.expected ?? '';
  const expectedLetters = letterCount(expected);
  const capLength = Math.max(expected.length + 4, Math.ceil(expected.length * 1.5));

  const guarded = () => Date.now() < guardUntil.current;
  const guardFor = (ms: number) => { guardUntil.current = Date.now() + ms; };

  // 没有能挖空的词,直接完成
  useEffect(() => {
    if (items.length === 0) onComplete([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 聚焦: 作答/重写时聚焦答题框,出答案后聚焦订正框(延迟到动画结束再弹键盘)
  useEffect(() => {
    if (!current || showRoundSummary || stage === 'correct') return;
    const target = stage === 'revealed' ? copyRef : inputRef;
    const t = setTimeout(() => {
      target.current?.focus({ preventScroll: true });
      target.current?.click();   // 移动端要再触发一次才弹键盘
    }, 300);
    return () => clearTimeout(t);
  }, [currentIndex, current, round, stage, showRoundSummary]);

  const recordFirst = useCallback((item: Item, isCorrect: boolean, input: string) => {
    if (round !== 1 || resultsRef.current.some((r) => r.wordId === item.word.id)) return;
    resultsRef.current = [...resultsRef.current, {
      wordId: item.word.id,
      word: item.word.word,
      userInput: input,
      isCorrect,
      sentence: item.word.example_sentence ?? undefined,
      expected: item.blank.expected,
    }];
    onFirstAnswer?.({ wordId: item.word.id, isCorrect, userAnswer: input });
  }, [round, onFirstAnswer]);

  /** 第一轮、第一次写错之后的结果,一个词只报一次 */
  const reportRetry = useCallback((item: Item, fixed: boolean, second: string) => {
    if (round !== 1 || retryReported.current.has(item.word.id)) return;
    retryReported.current.add(item.word.id);
    onRetryOutcome?.({ wordId: item.word.id, fixed, secondAnswer: fixed ? '' : second });
  }, [round, onRetryOutcome]);

  const markMissed = (item: Item) => {
    if (!missRef.current.some((m) => m.word.id === item.word.id)) missRef.current = [...missRef.current, item];
    setMarks((m) => (m[item.word.id] ? m : { ...m, [item.word.id]: 'no' }));
  };

  const reveal = useCallback((wrongInput: string) => {
    if (!current) return;
    if (stage === 'answer') {
      recordFirst(current, false, wrongInput);   // 第一次就点了看答案 = 一次做错
      markMissed(current);
    } else if (stage === 'retry') {
      reportRetry(current, false, wrongInput);   // 给了提示还是不会
    }
    setLastWrong(wrongInput);
    setCopyInput('');
    setCopyMiss(false);
    setStage('revealed');
    guardFor(REVEAL_GUARD_MS);
    if (current.word.example_sentence) playAudio(current.word.example_sentence);
  }, [current, stage, recordFirst, reportRetry, playAudio]);

  const handleSubmit = useCallback(() => {
    if (!current || guarded() || !userInput.trim()) return;
    if (stage !== 'answer' && stage !== 'retry') return;
    const result = checkFill(userInput, current.blank.expected, current.word.word);
    if (stage === 'answer') {
      recordFirst(current, result.correct, userInput);
      if (result.correct) {
        setMarks((m) => (m[current.word.id] ? m : { ...m, [current.word.id]: 'ok' }));
        setStage('correct');
        guardFor(CORRECT_GUARD_MS);
        playAudio(current.word.word, 1, current.word.id);
        return;
      }
      markMissed(current);
      setFirstWrong(userInput);
      setHint(result.baseForm ? 'base' : 'wrong');
      setUserInput('');
      setStage('retry');
      vibrateWrong();
      return;
    }
    // 第二次
    if (result.correct) {
      reportRetry(current, true, '');
      setStage('correct');
      guardFor(CORRECT_GUARD_MS);
      playAudio(current.word.word, 1, current.word.id);
      return;
    }
    vibrateWrong();
    reveal(userInput);
  }, [current, stage, userInput, recordFirst, reportRetry, reveal, playAudio]);

  const handleRoundEnd = useCallback(() => {
    const missed = missRef.current;
    if (missed.length === 0) {
      onComplete(resultsRef.current);
      return;
    }
    setSummary({ correct: roundItems.length - missed.length, missed: missed.length, words: [...missed] });
    setShowRoundSummary(true);
    // 小结出来 0.4 秒内的回车 / 点击不算(上一题的「下一个」和「继续」在同一个位置)
    guardFor(CORRECT_GUARD_MS);
  }, [roundItems.length, onComplete]);

  /** 小结上点「继续」: 开始下一轮(只练这一轮没一次写对的词) */
  const startNextRound = () => {
    if (guarded() || !showRoundSummary) return;
    setRound((r) => r + 1);
    setRoundItems([...missRef.current]);
    missRef.current = [];
    setMarks({});
    setCurrentIndex(0);
    resetWord();
    setShowRoundSummary(false);
    guardFor(NEW_WORD_GUARD_MS);
  };

  function resetWord() {
    setStage('answer');
    setHint(null);
    setUserInput('');
    setFirstWrong('');
    setLastWrong('');
    setCopyInput('');
    setCopyMiss(false);
  }

  const handleNext = useCallback(() => {
    if (guarded()) return;
    if (stage !== 'correct' && stage !== 'revealed') return;
    if (currentIndex + 1 >= roundItems.length) {
      handleRoundEnd();
      return;
    }
    setCurrentIndex((i) => i + 1);
    resetWord();
    guardFor(NEW_WORD_GUARD_MS);
  }, [stage, currentIndex, roundItems.length, handleRoundEnd]);

  const copyOk = !!current && checkFill(copyInput, current.blank.expected, current.word.word).correct;
  const handleCopySubmit = useCallback(() => {
    if (guarded() || !current) return;
    if (copyOk) handleNext();
    else setCopyMiss(true);
  }, [current, copyOk, handleNext]);

  const cleanInput = (v: string) => v.replace(/[^a-zA-Z '\-!?.,！？，。…]/g, '').slice(0, capLength);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || e.repeat || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (stage === 'revealed') handleCopySubmit();
    else handleSubmit();
  };

  // 判对后没有输入框,用全局回车进下一题(按住不连跳、组字时不算);一轮小结开着时这里不接,交给小结的「继续」
  useEffect(() => {
    if (stage !== 'correct' || showRoundSummary) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.repeat && !e.isComposing) handleNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, handleNext, showRoundSummary]);

  // ---------- 下面只管样子 ----------
  const total = roundItems.length;
  const okCount = roundItems.filter((it) => marks[it.word.id] === 'ok').length;
  const answeredCount = Object.keys(marks).length;

  const stepStates: StepState[] = roundItems.map((it, i) => {
    const m = marks[it.word.id];
    if (m === 'ok') return 'done';
    if (m === 'no') return 'miss';
    return i === currentIndex && !showRoundSummary ? 'now' : 'todo';
  });
  const mapCells: MapCell[] = roundItems.map((it, i) => {
    const m = marks[it.word.id];
    if (m) return m;
    return i === currentIndex && !showRoundSummary ? 'cur' : '';
  });

  const exitText = !onFirstAnswer
    ? '这是错词再练,不记成绩。退出后这一轮不保留。'
    : round > 1
      ? '第一轮写的都已经记下了。现在是错词再练,退出后不保留。'
      : answeredCount > 0
        ? `写过的 ${answeredCount} 个词已经记下了。退出后这一轮不保留,下次从头写。`
        : '退出后这一轮不保留,下次从头写。';

  const side = (
    <>
      <SideMapCard
        title={`第 ${round} 轮 ${total} 句`}
        small={`一次写对 ${okCount} 句`}
        cells={mapCells}
        legend={[
          { swatch: 'var(--green-soft)', text: round === 1 ? '一次写对' : '这轮写对' },
          { swatch: 'var(--coral-soft)', text: '要再练' },
          { swatch: 'cur', text: '现在' },
        ]}
        note={round > 1 ? '错词再练这一轮不算成绩,全写对就完成了' : undefined}
      />
      <SideKeysCard rows={[
        <>直接打字,<Kbd>↵</Kbd> 提交</>,
        '中文输入法选字时的回车不算提交',
        <><Kbd>Esc</Kbd> 先退出(会先问一句)</>,
      ]} />
    </>
  );

  const stageProps = {
    where,
    sub: round > 1 ? `第 ${round} 轮 · 错词再练(不算成绩)` : undefined,
    steps: (
      <ProgressDots
        total={total}
        currentIndex={currentIndex}
        states={stepStates}
        label={showRoundSummary
          ? `第 ${round} 轮写完: ${summary.correct} 个一次写对,${summary.missed} 个要再练`
          : `这一轮 ${total} 个词,正在写第 ${currentIndex + 1} 个`}
      />
    ),
    side,
    exitText,
    onExit,
  };

  if (showRoundSummary) {
    return (
      <PracticeStage
        {...stageProps}
        count={`${total}/${total}`}
        dock={(
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={startNextRound}>
            继续,再练 {summary.missed} 个 <span className="eh-kbd">↵</span>
          </button>
        )}
      >
        <article className="eh-qcard eh-pr-card eh-pr-round eh-center eh-fade" role="status">
          <img src="/eh/art/result-good.webp" alt="" />
          <h2 className="eh-h1">第 {round} 轮写完了</h2>
          <div className="eh-grid-2">
            <div className="eh-stat">
              <div className="eh-v eh-c-green">{summary.correct}</div>
              <div className="eh-k">{round === 1 ? '一次写对' : '这轮写对'}</div>
            </div>
            <div className="eh-stat">
              <div className="eh-v eh-c-orange">{summary.missed}</div>
              <div className="eh-k">要再练</div>
            </div>
          </div>
          <p className="eh-muted">这 {summary.missed} 个再写一遍,全写对就完成了。再练的这一轮不算成绩。</p>
          {/* 错得多时只摆前 12 个(一整单元 59 个词错 48 个,全摆出来要往下翻两屏,「继续」被挡在后面) */}
          <div className="eh-pr-chips">
            {summary.words.slice(0, 12).map((it) => (
              <span key={it.word.id} className="eh-chip eh-lg eh-orange eh-word">{it.word.word}</span>
            ))}
            {summary.words.length > 12 && (
              <span className="eh-chip eh-lg">还有 {summary.words.length - 12} 个</span>
            )}
          </div>
        </article>
      </PracticeStage>
    );
  }

  if (!current) return null;

  const sentence = current.word.example_sentence || '';
  const before = sentence.slice(0, current.blank.start);
  const after = sentence.slice(current.blank.end);
  const filled = stage === 'correct' || stage === 'revealed';
  const sameAsBase = expected.toLowerCase() === current.word.word.trim().toLowerCase();
  const wrongShown = lastWrong || firstWrong;
  const diff = stage === 'revealed' && wrongShown ? letterDiff(wrongShown, expected) : null;
  const meaningLine = posMeaning(current.word);

  // 句子里的空按字母画成一个个格子,边打边填进去(孩子不用在句子和输入框之间来回看)。
  // 一个词一组不断行,词与词之间的空格可以断行 —— 长短语在手机上也不会撑破
  const typed = filled ? '' : userInput.replace(/[^A-Za-z]/g, '');
  let letterIdx = 0;
  const blankSlots = expected.split(' ').map((part, wi) => (
    <span key={wi} className="eh-pr-gw">
      {[...part].map((ch, ci) => {
        if (!/[A-Za-z]/.test(ch)) {
          return <span key={ci} className="eh-pr-lc eh-pr-punct">{ch}</span>;
        }
        const i = letterIdx++;
        let shown = '';
        let cls = '';
        if (filled) {
          shown = ch;
        } else if (i < typed.length) {
          shown = typed[i];
          cls = ' eh-pr-typed';
        } else if (i === 0 && hint === 'wrong') {
          shown = ch;
          cls = ' eh-pr-faint';
        } else if (i === typed.length) {
          cls = ' eh-pr-cur';
        }
        return <span key={ci} className={`eh-pr-lc${cls}`}>{shown || ' '}</span>;
      })}
    </span>
  ));

  const answering = stage === 'answer' || stage === 'retry';

  const dock = answering ? (
    <>
      <button
        type="button"
        className="eh-btn eh-btn-primary eh-block eh-lg"
        data-key="enter"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleSubmit}
        disabled={userInput.trim().length === 0}
      >
        提交 <span className="eh-kbd">↵</span>
      </button>
      <button
        type="button"
        className="eh-btn eh-btn-text"
        onClick={() => { if (!guarded()) reveal(stage === 'retry' ? '' : userInput); }}
      >
        {stage === 'answer' && round === 1 && onFirstAnswer ? '不会,看答案(算没写对)' : '不会,看答案'}
      </button>
    </>
  ) : stage === 'revealed' ? (
    <>
      <button
        type="button"
        className="eh-btn eh-btn-primary eh-block eh-lg"
        data-key={copyOk ? 'enter' : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleCopySubmit}
        disabled={!copyOk}
      >
        {copyOk ? <>下一个 <span className="eh-kbd">↵</span></> : '照着写对才能下一个'}
      </button>
      {!copyOk && <p className="eh-pr-dock-hint">写对了按钮才亮<span className="eh-pr-fine"> · 刚出答案 1 秒内的回车不算</span></p>}
    </>
  ) : (
    // 判对了: 回车由上面挂在 window 上的那个接(这里不写 data-key,不然一下回车会推两次)
    <button type="button" className="eh-btn eh-btn-green eh-block eh-lg" onClick={handleNext}>
      下一个 <span className="eh-kbd">↵</span>
    </button>
  );

  return (
    <PracticeStage {...stageProps} count={`${currentIndex + 1}/${total}`} dock={dock}>
      <article key={`${round}-${current.word.id}`} className="eh-qcard eh-pr-card eh-fade" aria-label={`第 ${currentIndex + 1} 个`}>
        {/* 顶栏: 题型 + 朗读 */}
        <div className="eh-pr-qhead">
          <span className="eh-chip eh-orange">把句子补完整</span>
          <button type="button" className="eh-pr-readbtn" onClick={() => playAudio(sentence)}>
            <span className="eh-speak" aria-hidden="true"><EhIcon name="speaker" /></span>
            朗读句子
          </button>
        </div>

        {/* 例句: 空里按字母画格子,边打边填;判对/出答案后变绿 */}
        <p className="eh-pr-sent">
          {before}
          <span
            className={`eh-pr-gap${filled ? ' eh-pr-done' : ''}`}
            aria-label={filled ? expected : `${expectedLetters} 个字母的空`}
          >
            {blankSlots}
          </span>
          {after}
        </p>

        {current.word.example_translation && (
          <div className="eh-inset eh-pr-zh">
            <span className="eh-pr-tag">中文</span>
            <p>{current.word.example_translation}</p>
          </div>
        )}

        {/* 作答 / 再写一次 */}
        {answering && (
          <div className="eh-col eh-gap-8">
            {stage === 'retry' && (
              <div className="eh-pr-tip eh-fade" role="status">
                <span className="eh-pr-em" aria-hidden="true">{hint === 'base' ? '🧩' : '💡'}</span>
                <span>
                  {hint === 'base' ? (
                    <>单词没错!放进这句话里要<b>变个样子</b>(看看前面是谁、是什么时候),再改一下。</>
                  ) : (
                    <>还差一点。首字母是 <b className="eh-word" style={{ fontSize: 18 }}>{expected[0]}</b>,一共 <b>{expectedLetters}</b> 个字母,再写一次。</>
                  )}
                  <span className="eh-pr-was">
                    你刚才写的:<span className="eh-strike eh-word">{firstWrong}</span>
                  </span>
                </span>
              </div>
            )}
            <input
              {...imeSafeInputProps()}
              ref={inputRef}
              value={userInput}
              onChange={(e) => setUserInput(cleanInput(e.target.value))}
              onKeyDown={handleKeyDown}
              maxLength={capLength}
              placeholder={stage === 'retry' ? '再写一次…' : '在这里写单词…'}
              aria-label={stage === 'retry' ? '再写一次' : '填入单词'}
              className="eh-field eh-pr-input"
              autoFocus
            />
            <p className="eh-pr-count">
              一共 {expectedLetters} 个字母 · 已写 <b className="eh-num">{letterCount(userInput)}</b>
            </p>
          </div>
        )}

        {/* 写对了 */}
        {stage === 'correct' && (
          <div className="eh-col eh-gap-8 eh-center eh-fade" role="status">
            <div className="eh-pr-okmark" aria-hidden="true">✓</div>
            <div className="eh-h2 eh-c-green">{firstWrong ? '改对了!' : '正确!'}</div>
            {current.word.phonetic && (
              <div className="eh-row" style={{ justifyContent: 'center' }}>
                <ColoredPhonetic phonetic={current.word.phonetic} size="sm" />
              </div>
            )}
            {meaningLine && <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>{meaningLine}</p>}
          </div>
        )}

        {/* 出答案 + 订正 */}
        {stage === 'revealed' && (
          <div className="eh-col eh-gap-12 eh-fade">
            <div className="eh-pr-ans">
              <div className="eh-pr-k">正确答案</div>
              <div className="eh-bigword">
                {sameAsBase
                  ? <ColoredWord word={expected} syllables={current.word.syllables} />
                  : expected}
              </div>
              <div className="eh-row eh-wrap" style={{ justifyContent: 'center', gap: 8, marginTop: 4 }}>
                {current.word.phonetic && <ColoredPhonetic phonetic={current.word.phonetic} size="sm" />}
                {audioPlaying && (
                  <span className="eh-pr-playing">
                    <span className="eh-pr-bars eh-pr-on" aria-hidden="true"><i /><i /><i /></span>
                    正在读这一句
                  </span>
                )}
              </div>
              {!sameAsBase && (
                <p className="eh-pr-base">
                  原形 <b className="eh-word">{current.word.word}</b>,放进这句话里要写成 <b className="eh-word eh-c-green">{expected}</b>
                </p>
              )}

              {diff && (
                <div className="eh-pr-diff" aria-label={`你写的 ${wrongShown},应该是 ${expected}`}>
                  <div className="eh-pr-r">
                    <span className="eh-pr-k2">你写的</span>
                    <span className="eh-pr-w">
                      {diff.got.map((d, i) => (
                        <span key={i} className={d.ok ? undefined : 'eh-pr-x'}>{d.ch}</span>
                      ))}
                    </span>
                  </div>
                  <div className="eh-pr-r">
                    <span className="eh-pr-k2">应该是</span>
                    <span className="eh-pr-w">
                      {diff.want.map((d, i) => (
                        <span key={i} className={d.ok ? undefined : 'eh-pr-add'}>{d.ch}</span>
                      ))}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <p className="eh-pr-copylabel">照着写一遍再继续</p>
            <input
              {...imeSafeInputProps()}
              ref={copyRef}
              value={copyInput}
              onChange={(e) => { setCopyInput(cleanInput(e.target.value)); setCopyMiss(false); }}
              onKeyDown={handleKeyDown}
              maxLength={capLength}
              placeholder={expected}
              aria-label="照着写一遍"
              className={`eh-field eh-pr-input eh-pr-copyinput${copyOk ? ' eh-pr-good' : copyMiss ? ' eh-pr-bad' : ''}`}
            />
            {copyMiss && !copyOk && <p className="eh-pr-misstext" role="status">再对照上面的答案看一看</p>}
          </div>
        )}
      </article>
    </PracticeStage>
  );
}
