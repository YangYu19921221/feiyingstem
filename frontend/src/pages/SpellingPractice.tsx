/**
 * 拼写练习(原型 learn/spelling.html): 听发音、看中文,写出单词;拼错了照着写 3 遍。
 *
 * 规矩(和改版前一样):
 * - 只有第一次作答算成绩、进学习记录;拼错时把第一次写的随记录上报(拼写错误诊断的数据源),照着写的 3 遍不计分;
 * - 「给我一个字母」最多给到差一个字母;
 * - 回车交卷,按住不连发、中文输入法组字时的回车不算;换题 / 判完 350ms 内的点击和回车不算(防误跳);
 * - 第 N 题做完自动交作业(usePracticeState),去 /student/completion 结算。
 * 改版新加的: 照着写时写错了标出是哪一格、错成了什么;一进题自动读一遍;空格再听一遍;答错手机震一下。
 */
import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { usePreventCopy } from '../hooks/usePreventCopy';
import PracticeLayout from '../components/practice/PracticeLayout';
import PracticeLoadError from '../components/practice/PracticeLoadError';
import AnswerFeedback from '../components/practice/AnswerFeedback';
import { Kbd, type SideWord } from '../components/practice/SideCards';
import { vibrateWrong } from '../components/practice/stageKeys';
import EhIcon from '../components/eh/EhIcon';
import { usePracticeState } from '../hooks/usePracticeState';
import { usePracticeQuestions, type QuizQuestion } from '../hooks/usePracticeQuestions';
import { useAudio } from '../hooks/useAudio';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import { imeSafeInputProps } from '../utils/noSuggestInput';
import { posMeaningParts } from '../utils/wordMeaning';

const COPY_REQUIRED = 3;

/** 题面: 后端的题是「请拼写单词: 紧邻 [/nekst tuː/]」,拆成中文和音标两块摆;拆不出来原样显示 */
function promptOf(q: QuizQuestion | undefined): { pos: string; text: string; ipa: string } {
  if (!q) return { pos: '', text: '', ipa: '' };
  const m = q.question.match(/^请拼写单词[:：]\s*(.+?)\s*\[(.*)\]\s*$/);
  const raw = (q.meaning || m?.[1] || q.question).trim();
  const { pos, text } = posMeaningParts({ meaning: raw });
  const ipaRaw = (q.phonetic || m?.[2] || '').trim();
  const ipa = !ipaRaw ? '' : ipaRaw.startsWith('/') || ipaRaw.startsWith('[') ? ipaRaw : `/${ipaRaw}/`;
  return { pos, text: text || raw, ipa };
}

/** 照着写时写错了: 说清楚是哪一格(按字母数,不数空格) */
function copyMistakeText(input: string, answer: string): string {
  const s = input.trim();
  let i = 0;
  while (i < answer.length && i < s.length && s[i] === answer[i]) i++;
  const ord = (k: number) => answer.slice(0, k + 1).replace(/ /g, '').length;
  if (i < answer.length && i < s.length) {
    if (answer[i] === ' ') return `第 ${ord(i - 1)} 个字母后面要空一格`;
    if (s[i] === ' ') return `第 ${ord(i)} 个字母前面多打了一个空格`;
    return `第 ${ord(i)} 个字母写成了 ${s[i]},应该是 ${answer[i]}`;
  }
  if (s.length < answer.length) return `还少写了 ${answer.slice(s.length).replace(/ /g, '').length} 个字母`;
  return `多写了 ${s.length - answer.length} 个字母`;
}

const SpellingPractice = () => {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const { unitId } = useParams<{ unitId: string }>();
  const fromHomework = !!(useLocation().state as { fromHomework?: boolean } | null)?.fromHomework;
  const { playAudio } = useAudio();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const firstWrongInputRef = useRef<string>('');  // 本题首次错误输入(抄写3遍后随记录上报)

  const { questions, unitInfo, unitWords, loading, error, retry } = usePracticeQuestions({
    unitId,
    questionType: 'spelling',
    questionCount: 10,
  });

  const {
    currentIndex, isChecking, isCorrect,
    timeSpent, results, accuracy, answered, formatTime,
    recordAnswer, goToNext,
  } = usePracticeState({
    mode: 'spelling',
    modeName: '拼写练习',
    unitId,
    questions,
    unitName: unitInfo?.name,
    totalUnitWords: unitWords.length || undefined,
  });

  const [userInput, setUserInput] = useState('');
  const [revealedLetters, setRevealedLetters] = useState<Set<number>>(new Set());
  const [letterResults, setLetterResults] = useState<string[]>([]);
  // 错答后进入"抄写模式"：需连续 3 次完整正确输入才能继续
  const [copyMode, setCopyMode] = useState(false);
  const [copyDoneCount, setCopyDoneCount] = useState(0);
  // 显示用: 上一次交的是什么(格子对错只在没改动之前标)、是首答还是照着写、第一次写错的那个词
  const [checked, setChecked] = useState<{ input: string; copy: boolean } | null>(null);
  const [firstWrong, setFirstWrong] = useState('');
  const [shakeKey, setShakeKey] = useState(0);
  const [wrongs, setWrongs] = useState<SideWord[]>([]);

  const currentQuestion = questions[currentIndex];
  const answer = currentQuestion?.correct_answer ?? '';
  const answerLength = answer.length;
  const hasSpace = answer.includes(' ');
  const prompt = useMemo(() => promptOf(currentQuestion), [currentQuestion]);
  const letters = answer.replace(/ /g, '').length;
  const maxHints = Math.max(0, answerLength - 1);

  const say = useCallback(() => {
    if (currentQuestion) playAudio(currentQuestion.word, 1, currentQuestion.word_id);
  }, [currentQuestion, playAudio]);

  // 换题: 防误触计时重来、光标回到格子上、自动读一遍(先听再写)
  useEffect(() => {
    if (!currentQuestion) return;
    markShown();
    const t = setTimeout(() => {
      hiddenInputRef.current?.focus({ preventScroll: true });
      playAudio(currentQuestion.word, 1, currentQuestion.word_id);
    }, 300);
    return () => clearTimeout(t);
  }, [currentQuestion, markShown, playAudio]);

  // 判完(反馈出来那一刻)也重新计 350ms:「检查拼写」和「下一题」在同一个位置
  useEffect(() => {
    if (isChecking) markShown();
  }, [isChecking, markShown]);

  const handleHint = () => {
    const ans = questions[currentIndex].correct_answer;
    for (let i = 0; i < ans.length; i++) {
      // 跳过空格位置
      if (ans[i] === ' ') continue;
      if (!revealedLetters.has(i)) {
        setRevealedLetters(prev => new Set(prev).add(i));
        break;
      }
    }
    hiddenInputRef.current?.focus({ preventScroll: true });
  };

  const handleCheck = () => {
    const q = questions[currentIndex];
    const ans = q.correct_answer.trim();
    const input = userInput.trim();
    const correct = input === ans;

    // 抄写模式下：只判断是否完整正确，正确则计数；不再调 recordAnswer
    if (copyMode) {
      const compareResults: string[] = [];
      for (let i = 0; i < ans.length; i++) {
        if (i < input.length) {
          compareResults.push(input[i] === ans[i] ? 'correct' : 'wrong');
        } else {
          compareResults.push('missing');
        }
      }
      setLetterResults(compareResults);

      if (correct) {
        const nextDone = copyDoneCount + 1;
        setCopyDoneCount(nextDone);
        if (nextDone >= COPY_REQUIRED) {
          // 抄完三遍 → 真正进入"已答完"状态，让反馈出现并允许下一题
          recordAnswer(false, firstWrongInputRef.current || undefined);
        } else {
          // 还差几遍：清空输入、保持答案可见，重新让用户写
          setTimeout(() => {
            setUserInput('');
            setLetterResults([]);
            hiddenInputRef.current?.focus();
          }, 350);
        }
      } else {
        // 抄写时输错不计数，也不影响成绩 — 标出错的那一格,让他改
        vibrateWrong();
        setShakeKey(k => k + 1);
      }
      return;
    }

    // 正常首答
    const compareResults: string[] = [];
    for (let i = 0; i < ans.length; i++) {
      if (i < input.length) {
        compareResults.push(input[i] === ans[i] ? 'correct' : 'wrong');
      } else {
        compareResults.push('missing');
      }
    }
    setLetterResults(compareResults);

    if (correct) {
      recordAnswer(true);
    } else {
      // 错一次就进抄写模式，亮答案、清输入、要求抄 3 遍
      firstWrongInputRef.current = input;  // 记住首次错误输入(拼写诊断数据源)
      setFirstWrong(input);
      setCopyMode(true);
      setCopyDoneCount(0);
      vibrateWrong();
      setShakeKey(k => k + 1);
      setWrongs(prev => [...prev, {
        key: `${currentIndex}-${q.word_id}`,
        word: q.word,
        line: `${prompt.text || q.meaning || ''}${input ? ` · 写成了 ${input}` : ''}`,
        onSpeak: () => playAudio(q.word, 1, q.word_id),
      }]);
      setTimeout(() => {
        setUserInput('');
        setLetterResults([]);
        hiddenInputRef.current?.focus();
      }, 700);
    }
  };

  /** 交卷(检查拼写 / 交第 N 遍): 回车和按钮走同一个口,刚换完 350ms 内不算 */
  const submit = () => {
    if (!currentQuestion || isChecking || !userInput.trim()) return;
    if (isAccidentalTap()) return;
    markShown();  // 连点两下不会把同一遍算两次
    setChecked({ input: userInput, copy: copyMode });
    handleCheck();
  };

  const handleNext = () => {
    goToNext(() => {
      setUserInput('');
      setLetterResults([]);
      setRevealedLetters(new Set());
      setCopyMode(false);
      setCopyDoneCount(0);
      setChecked(null);
      setFirstWrong('');
    });
  };
  const next = () => {
    if (!isChecking || isAccidentalTap()) return;
    handleNext();
  };

  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  const isLast = currentIndex >= questions.length - 1;
  const where = `${unitInfo?.name ?? (unitId === '0' ? '错题' : '本单元')} · 拼写练习`;

  if (error) {
    return <PracticeLoadError title="拼写题暂时没准备好" message={error} onRetry={retry} where={where} />;
  }

  // 格子对错: 刚交完、还没改动时标出来(改了一个字母就回到正常打字的样子)
  const showMarks = letterResults.length > 0 && (isChecking || (checked != null && userInput === checked.input));
  // 照着写交过一遍以后: 版面换成「照着它写」那一块(改字母的时候不再跳回大红框);写错的那句话留到下一次交
  const copyStarted = copyMode && !isChecking && (!!checked?.copy || copyDoneCount > 0);
  const copyMistake = copyMode && !isChecking && !!checked?.copy && checked.input.trim() !== answer.trim();

  const slotOf = (i: number) => {
    const ch = answer[i];
    let letter = '';
    let cls = '';
    if (showMarks) {
      const r = letterResults[i];
      letter = i < userInput.length ? userInput[i] : '';
      cls = r === 'correct' ? 'eh-ok' : r === 'wrong' ? 'eh-bad' : 'eh-pr-miss';
    } else if (i < userInput.length) {
      letter = userInput[i];
      if (revealedLetters.has(i)) cls = 'eh-pr-hint';
    } else if (revealedLetters.has(i)) {
      letter = ch;
      cls = 'eh-pr-hint';
    } else if (i === 0 && !userInput && !copyMode) {
      letter = ch;
      cls = 'eh-ghost';
    }
    const cur = !isChecking && !showMarks && i === userInput.length;
    return <span key={i} className={`eh-slot ${cls}${cur ? ' eh-cur' : ''}`}>{letter}</span>;
  };

  // 一个词一组(组内不断),词和词之间的空格单独一小块: 没打空格时那个字母红着显示在这里
  const groups: React.ReactNode[] = [];
  let cur: React.ReactNode[] = [];
  for (let i = 0; i < answerLength; i++) {
    if (answer[i] === ' ') {
      groups.push(<span key={`g${i}`} className="eh-pr-grp">{cur}</span>);
      cur = [];
      const typed = userInput[i];
      groups.push(
        <span key={`s${i}`} className="eh-pr-sp" aria-hidden="true">{typed && typed !== ' ' ? typed : ''}</span>,
      );
    } else {
      cur.push(slotOf(i));
    }
  }
  groups.push(<span key="g-end" className="eh-pr-grp">{cur}</span>);
  const spaceCount = answerLength - letters;

  const yours = firstWrong
    ? [...firstWrong].map((c, i) => <span key={i} className={c === answer[i] ? 'eh-pr-o' : 'eh-pr-x'}>{c}</span>)
    : null;

  const answerBox = (label: string, big: number) => (
    <div className="eh-pr-answer">
      <div className="eh-pr-k">{label}</div>
      <div className="eh-bigword" style={{ fontSize: big }}>{answer}</div>
      {prompt.ipa && <div className="eh-ipa">{prompt.ipa}</div>}
    </div>
  );

  const copyDots = (
    <div className="eh-pr-copydots" aria-label={`照着写:写对了 ${copyDoneCount} 遍,共 ${COPY_REQUIRED} 遍`}>
      {Array.from({ length: COPY_REQUIRED }, (_, k) => <i key={k} className={k < copyDoneCount ? 'eh-pr-on' : ''} />)}
      <span>{copyDoneCount > 0 ? `写对了 ${copyDoneCount}/${COPY_REQUIRED} 遍` : `照着写 0/${COPY_REQUIRED} 遍`}</span>
    </div>
  );

  const dock = !currentQuestion ? null : isChecking ? (
    <button
      type="button"
      className={`eh-btn ${isCorrect ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-lg`}
      data-key="enter"
      onClick={next}
    >
      {isLast ? '看结算' : '下一题'} <span className="eh-kbd">↵</span>
    </button>
  ) : (
    <>
      <button
        type="button"
        className="eh-btn eh-btn-primary eh-block eh-lg"
        data-key="enter"
        onMouseDown={keepFocus}
        onClick={submit}
        disabled={!userInput.trim()}
      >
        {copyMode
          ? `${copyMistake ? '改好了,' : ''}交第 ${Math.min(copyDoneCount + 1, COPY_REQUIRED)} 遍`
          : '检查拼写'} <span className="eh-kbd">↵</span>
      </button>
      {!copyMode && (
        <p className="eh-pr-dock-hint">
          写好了就检查<span className="eh-pr-fine"> · 回车检查{hasSpace ? '' : ' · 空格再听一遍'}</span>
        </p>
      )}
    </>
  );

  const exitText = answered > 0
    ? `做过的 ${answered} 题已经记下了。下次进来会重新出 ${questions.length} 题${fromHomework ? ',作业要做完一整轮才交' : ''}。`
    : `下次进来会重新出 ${questions.length} 题。`;

  return (
    <PracticeLayout
      loading={loading || questions.length === 0}
      loadingText="正在出拼写题…"
      where={where}
      sub={answered > 0 ? `正确率 ${accuracy}% · ${formatTime(timeSpent)}` : `用时 ${formatTime(timeSpent)}`}
      total={questions.length}
      results={results}
      currentIndex={currentIndex}
      dock={dock}
      wrongs={wrongs}
      exitText={exitText}
      keys={[
        <>直接打字母,<Kbd>↵</Kbd> 检查</>,
        <><Kbd>空格</Kbd> 再听一遍{hasSpace ? '(这题是短语,空格要打出来)' : ''}</>,
        <><Kbd>Esc</Kbd> 先退出(会先问一句)</>,
      ]}
    >
      {currentQuestion && (
        <article key={currentIndex} className="eh-qcard eh-pr-card eh-fade" aria-label={`第 ${currentIndex + 1} 题`}>
          <div className="eh-pr-prompt">
            <span className="eh-chip eh-sky">{copyMode && !isChecking ? '照着正确写法写一遍' : '听发音,看中文,写出单词'}</span>
            <button
              type="button"
              className="eh-speak eh-lg"
              aria-label="再听一遍(空格)"
              data-key={hasSpace ? undefined : 'space'}
              onMouseDown={keepFocus}
              onClick={say}
            >
              <EhIcon name="speaker" />
            </button>
            <div className="eh-pr-mean">
              {prompt.pos && <span className="eh-pr-pos">{prompt.pos}</span>}{prompt.text}
            </div>
            {prompt.ipa && !copyMode && !isChecking && <div className="eh-ipa">{prompt.ipa}</div>}
            {!isChecking && !copyMode && (
              <p className="eh-pr-len" id="spelling-length-help">
                {letters} 个字母{hasSpace ? ' · 是短语,词和词之间要打空格' : ''} · 点格子或直接打字
              </p>
            )}
          </div>

          {/* 拼错了: 亮答案,照着写 3 遍 */}
          {copyMode && !isChecking && !copyStarted && (
            <div className="eh-fb eh-no" role="status">
              <div className="eh-title">拼错了,照着写 {COPY_REQUIRED} 遍就记住了</div>
              {yours && (
                <div className="eh-row eh-t-sm" style={{ gap: 8 }}>
                  你写的
                  <span className="eh-pr-yours" aria-label={`你写的 ${firstWrong}`}>{yours}</span>
                </div>
              )}
              {answerBox('正确拼写', 40)}
            </div>
          )}
          {copyStarted && answerBox('照着它写', 36)}

          <div className="eh-pr-slotwrap">
            <div
              key={shakeKey}
              className={`eh-pr-slots${shakeKey > 0 && showMarks && !isChecking ? ' eh-pr-shake' : ''}`}
              style={{ '--n': Math.max(letters, 1), '--g': spaceCount } as React.CSSProperties}
              aria-hidden="true"
            >
              {groups}
            </div>
            <input
              {...imeSafeInputProps({ visible: false })}
              ref={hiddenInputRef}
              value={userInput}
              onChange={(e) => {
                if (!isChecking) {
                  const val = e.target.value.replace(/[^a-zA-Z '\-!?.,！？，。…]/g, '');
                  const cap = Math.max(answerLength + 4, Math.ceil(answerLength * 1.5));
                  setUserInput(val.slice(0, cap));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.repeat || e.nativeEvent.isComposing) return;
                  submit();
                  return;
                }
                // 单词里没有空格时,空格 = 再听一遍(短语的空格要打出来)
                if ((e.key === ' ' || e.key === 'Spacebar') && !hasSpace && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!e.repeat) say();
                }
              }}
              className="eh-pr-type-input"
              aria-label={copyMode
                ? `照着正确写法写第 ${Math.min(copyDoneCount + 1, COPY_REQUIRED)} 遍`
                : `拼写:${prompt.text},${letters} 个字母`}
              aria-describedby={!isChecking && !copyMode ? 'spelling-length-help' : undefined}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              disabled={isChecking}
            />
          </div>

          {/* 提示一个字母(照着写时不给: 答案已经亮在上面) */}
          {!isChecking && !copyMode && (
            <>
              {revealedLetters.size > 0 && (
                <div className="eh-pr-tip" role="status">
                  <span className="eh-pr-em" aria-hidden="true">💡</span>
                  <span>黄格是提示给你的字母,也要自己打进去。{revealedLetters.size < maxHints ? `还能再要 ${maxHints - revealedLetters.size} 个。` : '提示已经给满了。'}</span>
                </div>
              )}
              <div className="eh-center">
                <button
                  type="button"
                  className="eh-btn eh-btn-ghost eh-sm"
                  onMouseDown={keepFocus}
                  onClick={handleHint}
                  disabled={revealedLetters.size >= maxHints}
                >
                  {revealedLetters.size > 0 ? '再给我一个字母' : '给我一个字母'} <span className="eh-num">({revealedLetters.size}/{maxHints})</span>
                </button>
              </div>
            </>
          )}

          {copyMistake && checked && (
            <div className="eh-fb eh-no" role="status">
              <div className="eh-title" style={{ fontSize: 15 }}>{copyMistakeText(checked.input, answer)}</div>
              <p className="eh-t-sm" style={{ margin: 0 }}>把红的那一格改对,再交这一遍。照着写不算分,写错也不扣分。</p>
            </div>
          )}
          {copyMode && !isChecking && copyDots}

          {isChecking && (
            <AnswerFeedback
              isCorrect={!!isCorrect}
              tone="ok"
              title={isCorrect ? '拼对了!' : `写好 ${COPY_REQUIRED} 遍了,记住它`}
              note={isCorrect ? undefined : '这题算没拼对,进了错题本,结算时再看一眼'}
              word={currentQuestion.word}
              wordId={currentQuestion.word_id}
              phonetic={prompt.ipa}
              meaning={`${prompt.pos ? `${prompt.pos} ` : ''}${prompt.text}`}
              correctAnswer={currentQuestion.correct_answer}
              onNext={handleNext}
              isLast={isLast}
              hideNext
            />
          )}
        </article>
      )}
    </PracticeLayout>
  );
};

export default SpellingPractice;
