/**
 * 错题练习 /student/mistake-practice(2026-12 学生端新设计「折纸课桌」,骨架照原型 learn/quiz.html 的学习舞台)。
 *
 * 只换了样子和交互,出题、判分、上报一行没改:
 * - 词从 sessionStorage「mistake_practice_words」取,按顺序 选择题 / 填空 / 拼写 轮着来(i % 3),
 *   选择题和填空题各请求一次 /ai/generate-quiz-from-words(60 秒超时),拼写题直接用词本身;
 * - 选择 / 填空点一个选项就交;拼写和单词一模一样才算对,错满 3 次给答案;「提示」翻开下一个字母;
 * - 每题交一次学习记录(拼写答错带上孩子写的),宠物跟着答对 / 答错 / 练完。
 *
 * 新加的只是交互: 退出先问一句;答完主按钮原地换成「下一题」,换出来 350ms 内的点击 / 回车不算(防点穿);
 * 按住回车不连跳、输入法组字的回车不算、拼写没改过的答案不能再交一次(白白用掉一次机会);
 * 电脑上 1–4 / A–D 直接选;题目没出好时写原因 + 再试一次(原来是弹一句提示就退回上一页)。
 */
import { useState, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import api from '../api/client';
import { dispatchPetEvent } from '../utils/petEventBus';
import { submitMistakePracticeRecord } from '../api/learningRecords';
import { useAudio } from '../hooks/useAudio';
import { imeSafeInputProps } from '../utils/noSuggestInput';
import { usePreventCopy } from '../hooks/usePreventCopy';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import { getErrorMessage } from '../utils/errorMessage';
import { posMeaningParts } from '../utils/wordMeaning';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import EhSheet from '../components/eh/EhSheet';
import { EhIpaText } from '../components/review/ReviewBits';
import '../styles/pages/mistakes.css';

type QuestionType = 'quiz' | 'fillblank' | 'spelling';

interface MixedQuestion {
  type: QuestionType;
  word_id: number;
  word: string;
  phonetic?: string;
  meaning?: string;
  question?: string;
  options?: string[];
  correct_answer: string;
}

const TYPE_LABELS: Record<QuestionType, string> = {
  quiz: '选择题',
  fillblank: '填空',
  spelling: '拼写',
};

// 题型小标签的颜色(只用 eh.css 的几种卡纸色,不用淡紫)
const TYPE_CHIP: Record<QuestionType, string> = {
  quiz: 'eh-sky',
  fillblank: 'eh-yellow',
  spelling: 'eh-orange',
};

const TYPE_ASK: Record<QuestionType, string> = {
  quiz: '选出它的英文',
  fillblank: '选一个词填进空里',
  spelling: '看中文,把单词拼出来',
};

const DATA_LOST = '错题数据丢失';

async function loadQuestions(): Promise<MixedQuestion[]> {
  const wordsJson = sessionStorage.getItem('mistake_practice_words');
  if (!wordsJson) throw new Error(DATA_LOST);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const words: any[] = JSON.parse(wordsJson);

  const quizWords = words.filter((_, i) => i % 3 === 0);
  const fillWords = words.filter((_, i) => i % 3 === 1);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = (wds: any[], type: string) =>
    wds.length === 0
      ? Promise.resolve([])
      : api
          .post('/ai/generate-quiz-from-words', {
            word_ids: wds.map(w => w.word_id),
            question_count: wds.length,
            question_type: type,
          }, { timeout: 60000 })
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .then((r: any) => r.questions as any[]);

  const [quizQs, fillQs] = await Promise.all([
    call(quizWords, 'choice'),
    call(fillWords, 'fillblank'),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const quizMap = new Map(quizQs.map((q: any) => [q.word_id, q]));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fillMap = new Map(fillQs.map((q: any) => [q.word_id, q]));

  return words.map((w, i): MixedQuestion => {
    const type: QuestionType = i % 3 === 0 ? 'quiz' : i % 3 === 1 ? 'fillblank' : 'spelling';
    if (type === 'quiz') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q = quizMap.get(w.word_id) as any;
      return {
        type, word_id: w.word_id,
        word: q?.word || w.word,
        phonetic: q?.phonetic || w.phonetic,
        meaning: q?.meaning || w.meaning,
        question: q?.question,
        options: q?.options,
        correct_answer: q?.correct_answer || w.word,
      };
    }
    if (type === 'fillblank') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q = fillMap.get(w.word_id) as any;
      return {
        type, word_id: w.word_id,
        word: q?.word || w.word,
        phonetic: q?.phonetic || w.phonetic,
        meaning: q?.meaning || w.meaning,
        question: q?.question,
        options: q?.options,
        correct_answer: q?.correct_answer || w.word,
      };
    }
    return {
      type, word_id: w.word_id, word: w.word,
      phonetic: w.phonetic, meaning: w.meaning,
      correct_answer: w.word,
    };
  });
}

/** 拼写格子按词分组(短语一个词一组,换行时整词一起走);idx 是在整个答案里的位置 */
function letterGroups(answer: string): { ch: string; idx: number }[][] {
  const groups: { ch: string; idx: number }[][] = [[]];
  answer.split('').forEach((ch, idx) => {
    if (ch === ' ') { groups.push([]); return; }
    groups[groups.length - 1].push({ ch, idx });
  });
  return groups.filter(g => g.length > 0);
}

type KeyState = {
  enter: (() => void) | null;
  escape: (() => void) | null;
  pick: ((i: number) => void) | null;
};

const MistakePractice = () => {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const { playAudio } = useAudio();
  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();

  const [questions, setQuestions] = useState<MixedQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ message: string; canRetry: boolean } | null>(null);
  const [loadSeq, setLoadSeq] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showResult, setShowResult] = useState(false);
  const [results, setResults] = useState<boolean[]>([]);
  const [exitOpen, setExitOpen] = useState(false);

  const [selectedAnswer, setSelectedAnswer] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);

  const [userInput, setUserInput] = useState('');
  const [letterResults, setLetterResults] = useState<string[]>([]);
  const [revealedLetters, setRevealedLetters] = useState<Set<number>>(new Set());
  const [attemptCount, setAttemptCount] = useState(0);
  const [showCorrectAnswer, setShowCorrectAnswer] = useState(false);

  useEffect(() => {
    let alive = true;
    loadQuestions()
      .then(qs => { if (!alive) return; setQuestions(qs); setLoading(false); markShown(); })
      .catch((e) => {
        if (!alive) return;
        console.error('加载错题练习失败:', e);
        // 错题数据丢了(直接打开了这个网址 / 换了浏览器标签页): 重试也没用,只能回去重新开始
        const lost = e instanceof Error && e.message === DATA_LOST;
        setLoadError({
          message: lost ? '这一轮要练的错题没找到,回错题本重新点一次就好。' : getErrorMessage(e, '网络没连上,或者服务器这会儿忙'),
          canRetry: !lost,
        });
        setLoading(false);
      });
    return () => { alive = false; };
  }, [loadSeq, markShown]);

  const retryLoad = () => {
    setLoadError(null);
    setLoading(true);
    setLoadSeq(n => n + 1);
  };

  const resetState = () => {
    setSelectedAnswer('');
    setIsChecking(false);
    setIsCorrect(false);
    setUserInput('');
    setLetterResults([]);
    setRevealedLetters(new Set());
    setAttemptCount(0);
    setShowCorrectAnswer(false);
  };

  const comboRef = useRef(0);
  const recordAnswer = (correct: boolean) => {
    setIsCorrect(correct);
    setIsChecking(true);
    markShown();
    setResults(prev => {
      const next = [...prev, correct];
      // 计算连击
      if (correct) {
        comboRef.current += 1;
        dispatchPetEvent('correct', { combo: comboRef.current });
      } else {
        comboRef.current = 0;
        dispatchPetEvent('wrong');
      }
      return next;
    });
    const q = questions[currentIndex];
    if (q?.word_id) {
      // 拼写题答错时带上真实输入(拼写错误诊断数据源)
      const wrongInput = !correct && q.type === 'spelling' ? userInput.trim() : undefined;
      submitMistakePracticeRecord(q.word_id, correct, wrongInput).catch(() => {});
    }
  };

  const handleNext = () => {
    if (currentIndex >= questions.length - 1) {
      dispatchPetEvent('complete');
      setShowResult(true);
    } else {
      setCurrentIndex(i => i + 1);
      resetState();
    }
    markShown();
  };

  const handleHint = (answer: string) => {
    for (let i = 0; i < answer.length; i++) {
      if (answer[i] === ' ') continue;
      if (!revealedLetters.has(i)) {
        setRevealedLetters(prev => new Set(prev).add(i));
        break;
      }
    }
  };

  const handleCheck = (q: MixedQuestion) => {
    const answer = q.correct_answer;
    const input = userInput;
    const correct = input === answer;
    const compareResults: string[] = [];
    for (let i = 0; i < answer.length; i++) {
      if (i < input.length) compareResults.push(input[i] === answer[i] ? 'correct' : 'wrong');
      else compareResults.push('missing');
    }
    setLetterResults(compareResults);
    if (correct) {
      recordAnswer(true);
    } else {
      const newCount = attemptCount + 1;
      setAttemptCount(newCount);
      if (newCount >= 3) {
        setShowCorrectAnswer(true);
        recordAnswer(false);
      } else {
        markShown();
      }
    }
  };

  const restart = () => { resetState(); setCurrentIndex(0); setResults([]); setShowResult(false); markShown(); };
  const toBook = () => navigate('/student/mistake-book');

  // ===== 按键(回车 = 这一步的主按钮,1–4 / A–D 选,Esc 先退出)=====
  const currentQ: MixedQuestion | undefined = questions[currentIndex];
  const pickOption = (option: string) => {
    if (!currentQ || isChecking) return;
    if (isAccidentalTap()) return; // 换题 / 键盘弹起后 350ms 内的那一下不算
    setSelectedAnswer(option);
    recordAnswer(option === currentQ.correct_answer);
  };
  const goNext = () => {
    if (isAccidentalTap()) return; // 判完 350ms 内的那一下是交卷那一下点穿过来的
    handleNext();
  };
  // 拼写: 交过一次还没改过的答案再交,结果一样,只会白白用掉一次机会
  const spellUnchanged = letterResults.length > 0;
  const trySpell = () => {
    if (!currentQ || isChecking || !userInput.trim() || spellUnchanged) return;
    if (isAccidentalTap()) return;
    handleCheck(currentQ);
  };

  const keys: KeyState = loading || loadError
    ? { enter: loadError?.canRetry ? retryLoad : null, escape: null, pick: null }
    : showResult
      ? { enter: () => { if (!isAccidentalTap()) restart(); }, escape: toBook, pick: null }
      : currentQ
        ? {
          enter: isChecking ? goNext : null, // 拼写没交之前的回车由输入框自己管
          escape: () => setExitOpen(true),
          pick: !isChecking && currentQ.type !== 'spelling' && currentQ.options
            ? (i: number) => { const o = currentQ.options?.[i]; if (o !== undefined) pickOption(o); }
            : null,
        }
        : { enter: null, escape: null, pick: null };
  const keyRef = useRef<KeyState>(keys);
  useEffect(() => { keyRef.current = keys; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('.eh-scrim')) return; // 弹层开着: 交给弹层自己
      const t = e.target as HTMLElement | null;
      const k = keyRef.current;
      if (e.key === 'Escape') {
        if (k.escape) { e.preventDefault(); k.escape(); }
        return;
      }
      if (t?.closest('input, textarea, select, [contenteditable="true"]')) return; // 输入框里的键由输入框自己管
      if (e.repeat) return; // 按住不连发
      if (e.key === 'Enter') {
        // 焦点在按钮 / 链接上时让浏览器自己点(不然点两下)
        if (t?.closest('button, a, [role="button"]')) return;
        if (k.enter) { e.preventDefault(); k.enter(); }
        return;
      }
      if (!k.pick) return;
      const n = '1234'.indexOf(e.key);
      const l = 'abcd'.indexOf(e.key.toLowerCase());
      const i = n >= 0 ? n : l;
      if (i >= 0) { e.preventDefault(); k.pick(i); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ===================== 加载 / 出错 / 没题 =====================
  if (loading || loadError || !currentQ) {
    return (
      <div className="eh-root">
        <div className="eh-stage eh-mk-stage">
          <header className="eh-stage-top">
            <div className="eh-line1">
              <button type="button" className="eh-icon-btn" aria-label="返回" onClick={() => goBack()}><EhIcon name="close" /></button>
              <div className="eh-where">错题练习</div>
              <div className="eh-count" />
            </div>
          </header>
          <main className="eh-stage-body">
            {loading ? (
              <section className="eh-qcard eh-mk-pcard" aria-busy="true">
                <div className="eh-skel" style={{ height: 28, width: 90, borderRadius: 999 }} />
                <div className="eh-skel" style={{ height: 34, width: '70%', margin: '6px auto 0' }} />
                <div className="eh-opts eh-two eh-mt-12">
                  {[0, 1, 2, 3].map(i => <div key={i} className="eh-skel" style={{ height: 58, borderRadius: 16 }} />)}
                </div>
                <p className="eh-t-sm eh-muted eh-center" role="status" style={{ margin: 0 }}>正在出题:选择、填空、拼写混着来,题多时要十几秒…</p>
              </section>
            ) : loadError ? (
              <section className="eh-qcard">
                <EhState
                  kind="error"
                  title="题目没出好"
                  desc={<>不是没有错题。{loadError.message}</>}
                  action={<>
                    {loadError.canRetry && (
                      <button type="button" className="eh-btn eh-btn-primary eh-mk-state-btn" onClick={retryLoad}>
                        再试一次 <span className="eh-kbd eh-mk-fine">↵</span>
                      </button>
                    )}
                    <button type="button" className={loadError.canRetry ? 'eh-btn-text' : 'eh-btn eh-btn-primary eh-mk-state-btn'} onClick={toBook}>回错题本</button>
                  </>}
                />
              </section>
            ) : (
              <section className="eh-qcard">
                <EhState
                  kind="empty"
                  title="这一轮没有要练的词"
                  desc="错题本里待攻克的词会排进来。先回错题本看看。"
                  action={<button type="button" className="eh-btn eh-btn-primary eh-mk-state-btn" onClick={toBook}>回错题本</button>}
                />
              </section>
            )}
          </main>
        </div>
      </div>
    );
  }

  // ===================== 结算 =====================
  if (showResult) {
    return <ResultPanel questions={questions} results={results} onRestart={() => { if (!isAccidentalTap()) restart(); }} onBook={toBook} />;
  }

  // ===================== 答题 =====================
  const total = questions.length;
  const isLast = currentIndex >= total - 1;
  const right = results.filter(Boolean).length;
  const wrong = results.length - right;
  const say = (q: MixedQuestion) => { void playAudio(q.word, 1, q.word_id); };
  const userAnswer = !isCorrect ? (currentQ.type === 'spelling' ? userInput : selectedAnswer) : undefined;

  const optionCls = (option: string) => {
    if (!isChecking) return 'eh-opt';
    if (option === currentQ.correct_answer) return 'eh-opt eh-right';
    if (option === selectedAnswer && !isCorrect) return 'eh-opt eh-wrong';
    return 'eh-opt eh-dim';
  };
  const renderOptions = (q: MixedQuestion, words: boolean) => (
    <div className="eh-opts eh-two" role="group" aria-label="选项">
      {q.options?.map((option, idx) => {
        const isRightOpt = isChecking && option === q.correct_answer;
        const isWrongPick = isChecking && option === selectedAnswer && !isCorrect && !isRightOpt;
        return (
          <button
            type="button"
            key={idx}
            className={optionCls(option)}
            disabled={isChecking}
            onClick={() => pickOption(option)}
          >
            <span className="eh-letter">{String.fromCharCode(65 + idx)}</span>
            <span className={`eh-grow ${words ? 'eh-mk-optword' : ''}`}>{option}</span>
            {isRightOpt && <span className="eh-mk-mark eh-mk-mark-ok" aria-label={option === selectedAnswer ? '正确答案,你选的' : '正确答案'}>✓</span>}
            {isWrongPick && <span className="eh-mk-mark eh-mk-mark-no" aria-label="你选的">✗</span>}
            {!isChecking && idx < 4 && <span className="eh-kbd eh-mk-fine">{idx + 1}</span>}
          </button>
        );
      })}
    </div>
  );

  const renderSentence = (question: string): ReactNode => {
    const sentence = question.replace('选择正确的单词填空:\n', '');
    const parts = sentence.split('______');
    if (parts.length < 2) return <span>{sentence}</span>;
    return parts.map((part, i) => (
      <span key={i}>
        {part}
        {i < parts.length - 1 && (
          isChecking && selectedAnswer ? (
            <span className={`eh-mk-blank ${isCorrect ? 'eh-mk-blank-ok' : 'eh-mk-blank-no'}`}>{selectedAnswer}</span>
          ) : (
            <span className="eh-mk-blank eh-mk-blank-on" aria-label="空">?</span>
          )
        )}
      </span>
    ));
  };

  const meaningOf = (q: MixedQuestion) => posMeaningParts({ meaning: q.meaning });

  const renderSpelling = (q: MixedQuestion) => {
    const answer = q.correct_answer;
    const groups = letterGroups(answer);
    const longest = Math.max(1, ...groups.map(g => g.length));
    const allRevealed = groups.every(g => g.every(({ idx }) => revealedLetters.has(idx)));
    const { pos, text } = meaningOf(q);
    return (
      <>
        <div className="eh-mk-spell-top">
          <div className="eh-mk-zh eh-mk-pzh">{pos && <span className="eh-mk-pos">{pos}</span>}{text || q.meaning}</div>
          <button type="button" className="eh-mk-sayword" onClick={() => say(q)} aria-label={`听 ${q.word}`}>
            <span className="eh-speak eh-sm" aria-hidden><EhIcon name="speaker" /></span>
            <span className="eh-word">{q.word}</span>
            {q.phonetic && <EhIpaText ipa={q.phonetic} />}
          </button>
        </div>

        <div className="eh-mk-slots" style={{ '--n': Math.min(longest, 12) } as CSSProperties}>
          <div className="eh-mk-slots-in" aria-hidden>
            {groups.map((g, gi) => (
              <div className="eh-mk-grp" key={gi}>
                {g.map(({ ch, idx }) => {
                  const typed = userInput[idx] || '';
                  const result = letterResults[idx];
                  const isRevealed = revealedLetters.has(idx);
                  let cls = 'eh-slot';
                  if (result === 'correct') cls += ' eh-ok';
                  else if (result === 'wrong') cls += ' eh-bad';
                  else if (result === 'missing') cls += ' eh-mk-slot-miss';
                  else if (isRevealed) cls += ' eh-mk-slot-hint';
                  else if (!isChecking && idx === userInput.length) cls += ' eh-cur';
                  return <span key={idx} className={cls}>{isRevealed ? ch : typed}</span>;
                })}
              </div>
            ))}
          </div>
          {/* 透明输入框盖在格子上: 点哪里都能打字,读屏读它;字号 16 防 iPhone 聚焦时放大整页 */}
          <input
            {...imeSafeInputProps({ visible: false })}
            ref={hiddenInputRef}
            value={userInput}
            onChange={e => {
              if (!isChecking) {
                setUserInput(e.target.value);
                setLetterResults([]);
              }
            }}
            onKeyDown={e => {
              if (e.key !== 'Enter') return;
              // 输入法组字时的回车是在选字,不算交卷
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              if (e.repeat) return; // 按住回车不连交
              trySpell();
            }}
            className="eh-mk-type-in"
            disabled={isChecking}
            aria-label={`拼出「${text || q.meaning || ''}」的英文,一共 ${answer.replace(/ /g, '').length} 个字母`}
            autoFocus
          />
        </div>

        {!isChecking && (
          <p className="eh-t-xs eh-muted eh-mk-tries" aria-live="polite">
            {attemptCount > 0
              ? `红的是不对的字母,改一改再交 · 还有 ${3 - attemptCount} 次机会`
              : allRevealed ? '字母都翻开了,照着拼出来' : `一共 ${answer.replace(/ /g, '').length} 个字母 · 大小写也要一样`}
          </p>
        )}
      </>
    );
  };

  const { pos: qPos, text: qText } = meaningOf(currentQ);

  return (
    <div className="eh-root">
      <div className="eh-stage eh-mk-stage">
        <header className="eh-stage-top">
          <div className="eh-line1">
            <button type="button" className="eh-icon-btn" aria-label="先退出" onClick={() => setExitOpen(true)}><EhIcon name="close" /></button>
            <div className="eh-where">错题练习 · {TYPE_LABELS[currentQ.type]}</div>
            <div className="eh-count eh-num">{currentIndex + 1}/{total}</div>
          </div>
          {total <= 20 ? (
            <div className="eh-steps" role="img" aria-label={`一共 ${total} 题,第 ${currentIndex + 1} 题,前面对了 ${right} 题`}>
              {questions.map((q, i) => {
                const r = results[i];
                const cls = r === undefined ? (i === currentIndex ? 'eh-now' : '') : r ? 'eh-done' : 'eh-mk-bad';
                return <div key={`${q.word_id}-${i}`} className={`eh-s ${cls}`}><i><b /></i></div>;
              })}
            </div>
          ) : (
            <div className="eh-mk-pbar">
              <div className="eh-bar eh-thin" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={results.length} aria-label="做了几题">
                <i style={{ width: `${Math.round((results.length / total) * 100)}%` }} />
              </div>
            </div>
          )}
        </header>

        <main className="eh-stage-body">
          <article className="eh-qcard eh-mk-pcard eh-fade" key={`${currentQ.word_id}-${currentIndex}`}>
            <div className="eh-row eh-between">
              <span className={`eh-chip ${TYPE_CHIP[currentQ.type]}`}>{TYPE_LABELS[currentQ.type]}</span>
              <span className="eh-t-xs eh-muted">{TYPE_ASK[currentQ.type]}</span>
            </div>

            {currentQ.type === 'quiz' && (
              <>
                {currentQ.meaning ? (
                  <div className="eh-mk-zh eh-mk-pzh">{qPos && <span className="eh-mk-pos">{qPos}</span>}{qText || currentQ.meaning}</div>
                ) : (
                  <h2 className="eh-mk-pq">{currentQ.question}</h2>
                )}
                {renderOptions(currentQ, true)}
              </>
            )}

            {currentQ.type === 'fillblank' && (
              <>
                <p className="eh-mk-sent eh-word">{currentQ.question && renderSentence(currentQ.question)}</p>
                {renderOptions(currentQ, true)}
              </>
            )}

            {currentQ.type === 'spelling' && renderSpelling(currentQ)}
          </article>

          {isChecking && (
            <div className={`eh-fb ${isCorrect ? 'eh-ok' : 'eh-no'}`} role="status" aria-live="polite">
              <div className="eh-title">
                {isCorrect
                  ? (comboRef.current >= 3 ? `答对了!连对 ${comboRef.current} 题` : '答对了!')
                  : currentQ.type === 'spelling'
                    ? (showCorrectAnswer ? '试了 3 次,看一眼正确的写法' : '这次没拼对')
                    : `你选了「${selectedAnswer}」,这题是「${currentQ.correct_answer}」`}
              </div>
              <div className="eh-mk-fbline">
                <span className="eh-mk-ans">{currentQ.word}</span>
                {currentQ.phonetic && <EhIpaText ipa={currentQ.phonetic} />}
                <button type="button" className="eh-speak eh-sm" aria-label={`听 ${currentQ.word}`} onClick={() => say(currentQ)}><EhIcon name="speaker" /></button>
              </div>
              {currentQ.meaning && <div className="eh-t-sm eh-muted">{currentQ.meaning}</div>}
              {!isCorrect && userAnswer && (
                <div className="eh-t-sm">
                  你的答案 <span className="eh-strike eh-word">{userAnswer}</span>
                  {' · '}正确答案 <b className="eh-word eh-mk-fb-right">{currentQ.correct_answer}</b>
                </div>
              )}
              {!isCorrect && <div className="eh-t-xs eh-muted">这个词还留在错题本里,下次再练。</div>}
            </div>
          )}
        </main>

        <div className="eh-stage-dock">
          {isChecking ? (
            <button type="button" className={`eh-btn ${isCorrect ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-lg`} onClick={goNext}>
              {isLast ? '看结果' : '下一题'} <span className="eh-kbd eh-mk-fine">↵</span>
            </button>
          ) : currentQ.type === 'spelling' ? (
            <div className="eh-mk-dock-row">
              <button
                type="button"
                className="eh-btn eh-btn-ghost eh-lg eh-mk-hint-btn"
                onClick={() => { handleHint(currentQ.correct_answer); hiddenInputRef.current?.focus(); }}
                disabled={isChecking || letterGroups(currentQ.correct_answer).every(g => g.every(({ idx }) => revealedLetters.has(idx)))}
              >
                提示一个字母
              </button>
              <button
                type="button"
                className="eh-btn eh-btn-primary eh-lg eh-grow"
                onClick={trySpell}
                disabled={isChecking || !userInput.trim() || spellUnchanged}
              >
                {attemptCount > 0 ? `再试一次(还有 ${3 - attemptCount} 次)` : '检查'} <span className="eh-kbd eh-mk-fine">↵</span>
              </button>
            </div>
          ) : (
            <p className="eh-mk-dock-hint">点一个选项就交<span className="eh-mk-fine"> · 电脑上按 1–4 也行</span></p>
          )}
        </div>

        <aside className="eh-stage-side" aria-label="这一轮的进度和快捷键">
          <div className="eh-side-card">
            <h3>这一轮 {total} 题 <small>对 {right} · 错 {wrong}</small></h3>
            <div className="eh-wordmap">
              {questions.map((q, i) => {
                const r = results[i];
                const cls = r === undefined ? (i === currentIndex ? 'eh-cur' : '') : r ? 'eh-ok' : 'eh-no';
                return <span key={`${q.word_id}-${i}`} className={cls} title={TYPE_LABELS[q.type]}>{i + 1}</span>;
              })}
            </div>
            <div className="eh-legend">
              <span><i style={{ background: 'var(--green-soft)' }} />对了</span>
              <span><i style={{ background: 'var(--coral-soft)' }} />错了</span>
              <span><i style={{ boxShadow: 'inset 0 0 0 2px var(--orange)' }} />现在</span>
            </div>
          </div>
          <div className="eh-side-card">
            <h3>三种题轮着来</h3>
            <div className="eh-mk-types">
              <div><span className="eh-chip eh-sky">选择题</span><span className="eh-t-sm eh-muted">看中文选英文</span></div>
              <div><span className="eh-chip eh-yellow">填空</span><span className="eh-t-sm eh-muted">选一个词填进句子</span></div>
              <div><span className="eh-chip eh-orange">拼写</span><span className="eh-t-sm eh-muted">错 3 次给答案,「提示」翻开一个字母</span></div>
            </div>
            <p className="eh-t-xs eh-muted" style={{ margin: '10px 0 0' }}>答对的词从错题本里划掉,答错的还留着。</p>
          </div>
          <div className="eh-side-card">
            <h3>键盘就能做</h3>
            <div className="eh-keys">
              <div><span className="eh-kbd">1</span>–<span className="eh-kbd">4</span> 选 A–D,点了就交</div>
              <div><span className="eh-kbd">↵</span> 检查 / 下一题</div>
              <div><span className="eh-kbd">Esc</span> 先退出(会先问一句)</div>
            </div>
          </div>
        </aside>
      </div>

      <EhSheet open={exitOpen} onClose={() => setExitOpen(false)} title="先退出吗?">
        <div className="eh-mk-exit">
          <img src="/eh/art/result-retry.webp" alt="" />
          <p className="eh-t-sm eh-muted">
            {results.length > 0
              ? `做过的 ${results.length} 题已经记下了:答对的从错题本里划掉了,答错的还在。`
              : '还一题没做。错题都还在错题本里,下次再来。'}
          </p>
        </div>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" data-autofocus onClick={() => setExitOpen(false)}>接着做</button>
        <button type="button" className="eh-btn-text eh-block" onClick={() => goBack()}>先退出</button>
      </EhSheet>
    </div>
  );
};

export default MistakePractice;

// ===== 结算 =====
function ResultPanel({ questions, results, onRestart, onBook }: {
  questions: MixedQuestion[];
  results: boolean[];
  onRestart: () => void;
  onBook: () => void;
}) {
  const { playAudio } = useAudio();
  const total = questions.length;
  const correctCount = results.filter(Boolean).length;
  const wrongWords = questions.filter((_, i) => !results[i]);
  const rate = total > 0 ? Math.round(correctCount / total * 100) : 0;
  const perfect = total > 0 && correctCount === total;
  const good = !perfect && correctCount / total >= 0.8;
  const tone = perfect ? 'eh-great' : good ? 'eh-good' : 'eh-retry';
  const art = perfect ? '/eh/art/result-review-great.webp' : good ? '/eh/art/result-review-good.webp' : '/eh/art/result-review-retry.webp';
  const title = perfect ? '全对了!练完一轮' : good ? '练完了,做得不错' : '练完了,错的再看一眼';
  const line = perfect
    ? '这些词都从错题本里划掉了'
    : `答对的从错题本里划掉了,还有 ${wrongWords.length} 个留着下次再练`;

  return (
    <div className="eh-root">
      <div className="eh-result eh-mk-res">
        <section className={`eh-result-hero ${tone}`}>
          {perfect && <div className="eh-confetti" aria-hidden />}
          <div className="eh-topline">
            <span style={{ width: 44 }} />
            <span className="eh-t-sm eh-b">错题练习 · 练完了</span>
            <button type="button" className="eh-icon-btn" aria-label="回错题本" onClick={onBook}><EhIcon name="close" /></button>
          </div>
          <div className="eh-art"><img src={art} alt="" /></div>
          <div className="eh-score eh-num" aria-label={`答对 ${correctCount} 题,一共 ${total} 题`}>
            {correctCount}<small>/{total}</small>
          </div>
          <h1 className="eh-h1">{title}</h1>
          <div className="eh-line">{line}</div>
        </section>
        <div className="eh-body">
          <div className="eh-stat3">
            <div className="eh-stat"><div className="eh-v eh-c-green">{correctCount}</div><div className="eh-k">答对</div></div>
            <div className="eh-stat"><div className="eh-v">{total - correctCount}</div><div className="eh-k">答错</div></div>
            <div className="eh-stat"><div className="eh-v">{rate}%</div><div className="eh-k">正确率</div></div>
          </div>
          {wrongWords.length > 0 && (
            <>
              <div className="eh-section-head eh-mt-24"><h2 className="eh-h3">要多练的词</h2><span className="eh-t-xs eh-muted">点喇叭再听</span></div>
              <div className="eh-card eh-list eh-mk-rv">
                {wrongWords.map((w, i) => (
                  <div className="eh-li" key={`${w.word_id}-${i}`}>
                    <span className="eh-check eh-mk-check-no" aria-label="答错了">✗</span>
                    <div className="eh-grow">
                      <span className="eh-word">{w.word}</span>{' '}
                      <span className="eh-t-sm eh-muted">{w.meaning}</span>
                    </div>
                    <button type="button" className="eh-speak eh-sm" aria-label={`听 ${w.word}`} onClick={() => { void playAudio(w.word, 1, w.word_id); }}>
                      <EhIcon name="speaker" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="eh-stage-dock eh-mk-res-dock">
          <button type="button" className={`eh-btn ${perfect ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-lg`} onClick={onRestart}>
            再练一次 <span className="eh-kbd eh-mk-fine">↵</span>
          </button>
          <button type="button" className="eh-btn-text eh-block" onClick={onBook}>回错题本</button>
        </div>
      </div>
    </div>
  );
}
