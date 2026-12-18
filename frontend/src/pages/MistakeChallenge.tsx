/**
 * 错题闯关 /student/mistake-challenge(2026-12 学生端新设计「折纸课桌」,原型 screens/learn/mistake-challenge.html)。
 *
 * 关卡由后端按 10 个词一关排好(该复习的关排最前、必须先打),看中文拼单词,答完当场给对错。
 * 判分口径: 前端当场判是「和单词一模一样」(大小写也算),后端交卷时去掉首尾空格再比。
 *
 * 2026-12-18 起「错的留在最后集中改」(用户: 错一个就要从头来,错的要留在最后集中处理):
 * - 一关先按顺序每个词写一遍;写错的当场给答案,排到这一关最后
 * - 第一遍写完就把每个词第一次写的交给后端: 第一次写对的当场攻克,写错的留在错题本(后端按词算,不再一关全对才算)
 * - 然后集中改错: 写错的词再写一遍,还错就再排到最后,一个词最多再写 MAX_FIX_ROUNDS 遍;
 *   这几遍是看过答案之后写的,只在页面上练,不交给后端、不算攻克
 * - 改错中途退出不丢东西: 第一遍的成绩已经交了
 *
 * 新加的只是交互: 退出先问一句;答完主按钮原地换成「下一题」,换出来 350ms 内的点击 / 回车不算(防点穿);
 * 按住回车不连跳、输入法组字的回车不算;加载失败、交卷失败单独写原因 + 重试(原来失败了只在控制台打一行)。
 */
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import FullscreenVictory from '../components/challenge-fx/FullscreenVictory';
import { noSuggestInputProps } from '../utils/noSuggestInput';
import { usePreventCopy } from '../hooks/usePreventCopy';
import useStudyTimeReporter from '../hooks/useStudyTimeReporter';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import { useAudio } from '../hooks/useAudio';
import { getErrorMessage } from '../utils/errorMessage';
import { posMeaningParts } from '../utils/wordMeaning';
import EhIcon from '../components/eh/EhIcon';
import EhTopbar from '../components/eh/EhTopbar';
import EhState from '../components/eh/EhState';
import EhSheet from '../components/eh/EhSheet';
import { EhIpaText } from '../components/review/ReviewBits';
import {
  getChallengeLevels,
  submitChallengeLevel,
  type ChallengeLevel,
  type ChallengeLevelWord,
} from '../api/mistakeBook';
import '../styles/pages/mistakes.css';

type Phase = 'map' | 'playing' | 'result';
/** 答题队列里的一项: idx = 这一关第几个词,round 0 = 第一遍,1.. = 集中改错第几遍 */
type Turn = { idx: number; round: number };
/** 集中改错时一个词最多再写几遍,还不对就先放下(留在错题本,下次闯关再考),免得孩子卡死在一个词上 */
const MAX_FIX_ROUNDS = 3;
type FixMark = 'fixed' | 'missed';
type KeyState = { primary: (() => void) | null; escape: (() => void) | null };

interface ResultData {
  passed: boolean;
  correct_count: number;
  total_count: number;
  wrong_words: ChallengeLevelWord[];
  message: string;
}

interface WordFeedback {
  word: ChallengeLevelWord;
  userAnswer: string;
  isCorrect: boolean;
}

/** 地图上「先打哪一关」: 该复习的关优先,再是开着的那关(和后端排关的顺序一致) */
function pickTarget(levels: ChallengeLevel[], except?: number): ChallengeLevel | null {
  return levels.find((l) => l.status === 'review' && l.level !== except)
    || levels.find((l) => l.status === 'unlocked' && l.level !== except)
    || null;
}

/** 写错时把正确拼写里和孩子写的不一样的那一段标出来(只是显示,不参与判分) */
function diffParts(typed: string, right: string): [string, string, string] {
  let a = 0;
  while (a < typed.length && a < right.length && typed[a] === right[a]) a += 1;
  let b = 0;
  while (b < typed.length - a && b < right.length - a && typed[typed.length - 1 - b] === right[right.length - 1 - b]) b += 1;
  return [right.slice(0, a), right.slice(a, right.length - b), right.slice(right.length - b)];
}

const MistakeChallenge = () => {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const goBack = useGoBack('/student/dashboard');
  const navigate = useNavigate();
  const [levels, setLevels] = useState<ChallengeLevel[]>([]);
  const [loading, setLoading] = useState(true);
  const [slowLoading, setSlowLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('map');
  const [currentLevel, setCurrentLevel] = useState<ChallengeLevel | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [turnPos, setTurnPos] = useState(0);
  const [fixIntro, setFixIntro] = useState(false);
  const [fixMarks, setFixMarks] = useState<Record<number, FixMark>>({});
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>({});
  const [inputValue, setInputValue] = useState('');
  const [resultData, setResultData] = useState<ResultData | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  // 错题闯关此前一秒都不进学习日历
  useStudyTimeReporter(phase === 'result');
  const inputRef = useRef<HTMLInputElement>(null);
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();

  // 即时反馈
  const [showFeedback, setShowFeedback] = useState(false);
  const [currentFeedback, setCurrentFeedback] = useState<WordFeedback | null>(null);
  const [feedbackHistory, setFeedbackHistory] = useState<WordFeedback[]>([]);

  useEffect(() => {
    loadLevels();
  }, []);

  useEffect(() => {
    if (!loading) {
      setSlowLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoading(true), 4500);
    return () => window.clearTimeout(timer);
  }, [loading]);

  // 从答题页返回关卡地图时刷新（页面可见时触发）
  useEffect(() => {
    const onVisible = () => { if (!document.hidden && phase === 'map') loadLevels(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [phase]);

  const loadLevels = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const data = await getChallengeLevels();
      setLevels(data.levels);
    } catch (error) {
      console.error('加载关卡失败:', error);
      setLoadError(getErrorMessage(error, '关卡没加载出来,检查一下网络再试一次'));
    } finally {
      setLoading(false);
    }
  };

  const startLevel = (level: ChallengeLevel) => {
    if (level.status === 'locked') return;
    setCurrentLevel(level);
    setTurns(level.words.map((_, i) => ({ idx: i, round: 0 })));
    setTurnPos(0);
    setFixIntro(false);
    setFixMarks({});
    setResultData(null);
    setUserAnswers({});
    setInputValue('');
    setShowFeedback(false);
    setCurrentFeedback(null);
    setFeedbackHistory([]);
    setSubmitError(null);
    setExitOpen(false);
    setPhase('playing');
    markShown();
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  const turn: Turn | undefined = turns[turnPos];
  const currentWordIndex = turn?.idx ?? 0;

  const handleCheckWord = () => {
    if (!currentLevel || !turn || !inputValue.trim() || showFeedback) return;
    const word = currentLevel.words[turn.idx];
    const answer = inputValue;
    const isCorrect = answer === word.word;

    const feedback: WordFeedback = { word, userAnswer: answer, isCorrect };
    setCurrentFeedback(feedback);
    if (turn.round === 0) {
      // 只有第一遍写的交给后端、进「这一关的词」那张表
      setUserAnswers(prev => ({ ...prev, [word.word_id]: answer }));
      setFeedbackHistory(prev => [...prev, feedback]);
      if (!isCorrect) setTurns(prev => [...prev, { idx: turn.idx, round: 1 }]);
    } else if (isCorrect) {
      setFixMarks(prev => ({ ...prev, [word.word_id]: 'fixed' }));
    } else if (turn.round < MAX_FIX_ROUNDS) {
      setTurns(prev => [...prev, { idx: turn.idx, round: turn.round + 1 }]);
    } else {
      setFixMarks(prev => ({ ...prev, [word.word_id]: 'missed' }));
    }
    setShowFeedback(true);
    markShown();
  };

  const focusSoon = () => { setTimeout(() => inputRef.current?.focus(), 50); };

  const handleNextWord = () => {
    if (!currentLevel || !turn) return;
    const next = turnPos + 1;
    // 第一遍写完(下一项是改错,或者一个都没写错): 先把第一遍的成绩交了
    if (turn.round === 0 && (next >= turns.length || turns[next].round > 0)) {
      void submitLevel();
      return;
    }
    setShowFeedback(false);
    setCurrentFeedback(null);
    setInputValue('');
    if (next < turns.length) {
      setTurnPos(next);
      markShown();
      focusSoon();
    } else {
      setPhase('result');
      markShown();
    }
  };

  const startFix = () => {
    setFixIntro(false);
    markShown();
    focusSoon();
  };

  const submitLevel = async () => {
    if (!currentLevel || submitting) return;
    const n = currentLevel.words.length;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const answerList = currentLevel.words.map(w => ({
        word_id: w.word_id,
        user_answer: userAnswers[w.word_id] || '',
      }));
      const result = await submitChallengeLevel(currentLevel.level, answerList);
      setResultData(result);
      setShowFeedback(false);
      setCurrentFeedback(null);
      setInputValue('');
      if (turns.length > n) {
        // 有写错的: 进集中改错
        setTurnPos(n);
        setFixIntro(true);
      } else {
        setPhase('result');
      }
      markShown();
      // 第一次写对的词后端已经按词攻克了,关卡要重排(写对的从关里拿掉)
      loadLevels();
    } catch (error) {
      console.error('提交失败:', error);
      setSubmitError(getErrorMessage(error, '成绩没交上去,检查一下网络'));
    } finally {
      setSubmitting(false);
    }
  };

  const backToMap = () => {
    setPhase('map');
    setCurrentLevel(null);
    setResultData(null);
    setExitOpen(false);
    loadLevels();
  };

  // ===== 按键: 回车 = 这一步的主按钮,Esc = 先退出(答题时先问一句)。结算页自己接键盘(要等庆祝动画放完)=====
  const target = pickTarget(levels);
  const goNext = () => {
    if (isAccidentalTap()) return; // 判完 350ms 内的那一下是「确认」那一下点穿过来的
    handleNextWord();
  };
  const shakeInput = () => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.classList.remove('eh-mk-shake');
    void el.offsetWidth;
    el.classList.add('eh-mk-shake');
  };
  const check = () => {
    if (submitting) return;
    if (!inputValue.trim()) { shakeInput(); return; }
    if (isAccidentalTap()) return;
    handleCheckWord();
  };
  const keys: KeyState = phase === 'map'
    ? { primary: !loading && !loadError && target ? () => startLevel(target) : null, escape: null }
    : phase === 'playing' && currentLevel
      ? {
        primary: submitting ? null : submitError ? () => { void submitLevel(); }
          : fixIntro ? () => { if (!isAccidentalTap()) startFix(); }
          : showFeedback ? goNext : check,
        escape: () => setExitOpen(true),
      }
      : { primary: null, escape: null };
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
      if (e.key !== 'Enter' || e.repeat) return;
      // 输入框里的回车由输入框自己管;焦点在按钮 / 链接上时让浏览器自己点(不然点两下)
      if (t?.closest('input, textarea, select, button, a, [role="button"], [contenteditable="true"]')) return;
      if (k.primary) { e.preventDefault(); k.primary(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ===================== 关卡地图 =====================
  if (phase === 'map') {
    return (
      <div className="eh-root eh-mk-screen">
        <EhTopbar
          lined
          title="错题闯关"
          sub={levels.length > 0 ? `${levels.length} 关 · 通关了 ${levels.filter(l => l.status === 'cleared').length} 关` : undefined}
          back={goBack}
        />
        <main className="eh-page eh-mk-map">
          {loading && levels.length === 0 ? (
            <div className="eh-split" aria-busy="true">
              <div>
                <div className="eh-skel" style={{ height: 72, borderRadius: 22 }} />
                <div className="eh-skel eh-mt-12" style={{ height: 52, borderRadius: 18 }} />
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="eh-row eh-mt-16" style={{ gap: 14 }}>
                    <div className="eh-skel" style={{ width: 64, height: 64, borderRadius: '50%', flex: 'none' }} />
                    <div className="eh-skel eh-grow" style={{ height: 76, borderRadius: 20 }} />
                  </div>
                ))}
                <p className="eh-t-sm eh-muted eh-center eh-mt-16" role="status">
                  {slowLoading ? '错题较多，正在整理关卡…' : '正在排关卡…'}
                </p>
                {slowLoading && <p className="eh-t-xs eh-muted eh-center">不用重复点击，准备好后会自动显示。</p>}
              </div>
              <aside className="eh-side eh-hide-m">
                <div className="eh-skel" style={{ height: 150, borderRadius: 22 }} />
                <div className="eh-skel eh-mt-12" style={{ height: 180, borderRadius: 22 }} />
              </aside>
            </div>
          ) : loadError && levels.length === 0 ? (
            <section className="eh-card eh-mk-state">
              <EhState
                kind="error"
                title="关卡没加载出来"
                desc={<>不是没有错题,是网络没连上或者错题太多整理超时了。<br />{loadError}</>}
                action={<>
                  <button type="button" className="eh-btn eh-btn-primary eh-mk-state-btn" onClick={() => { void loadLevels(); }}>重新加载</button>
                  <button type="button" className="eh-btn-text" onClick={() => navigate('/student/mistake-book')}>回错题本</button>
                </>}
              />
            </section>
          ) : levels.length === 0 ? (
            <section className="eh-card eh-mk-state">
              <EhState
                kind="empty"
                art="/eh/art/em-mistakes-clear.webp"
                title="没有未解决的错题"
                desc="错题本里的词都攻克了,继续保持!以后拼错的词会自动排进新的关卡。"
                action={<button type="button" className="eh-btn eh-btn-primary eh-mk-state-btn" onClick={() => navigate('/student/mistake-book')}>回错题本</button>}
              />
            </section>
          ) : (
            <MapPhase
              levels={levels}
              target={target}
              refreshing={loading}
              refreshError={loadError}
              onRetryLoad={() => { void loadLevels(); }}
              onStart={startLevel}
              onBook={() => navigate('/student/mistake-book')}
            />
          )}
        </main>
      </div>
    );
  }

  // ===================== 结算 =====================
  if (phase === 'result' && resultData && currentLevel) {
    // 关卡在交成绩那一刻已经开始重排;排好了就直接开下一关(用重排后的关号),没排好 / 没排出来就回地图
    const fresh = !loading && !loadError ? pickTarget(levels) : null;
    const hasMore = loading || !!loadError || !!fresh;
    return (
      <ResultPhase
        level={currentLevel}
        result={resultData}
        feedbackHistory={feedbackHistory}
        fixMarks={fixMarks}
        hasMore={hasMore}
        onContinue={() => { if (fresh) startLevel(fresh); else backToMap(); }}
        onBack={backToMap}
        guard={{ markShown, isAccidentalTap }}
      />
    );
  }

  // ===================== 答题 =====================
  if (!currentLevel || !turn) return null;
  const word = currentLevel.words[currentWordIndex];
  const total = currentLevel.words.length;
  const isReview = currentLevel.status === 'review';
  const fixing = turn.round > 0;
  // 改错还剩几个词(同一个词写错又排到后面,只算一个)
  const fixLeft = new Set(turns.slice(turnPos).map(t => t.idx)).size;
  const firstPassEnd = !fixing && turnPos >= total - 1;
  // 写错了且这个词还会再排到后面(第一遍写错一定会;改错时没到最多遍数也会)
  const willRetry = !!currentFeedback && !currentFeedback.isCorrect && turns.slice(turnPos + 1).some(t => t.idx === turn.idx);
  const nextLabel = firstPassEnd
    ? (turns.length > total ? '交成绩,去改错' : '看成绩')
    : turnPos >= turns.length - 1 ? '看成绩' : '下一题';
  const wrongFirst = feedbackHistory.filter(f => !f.isCorrect);

  return (
    <div className="eh-root">
      <PlayingPhase
        level={currentLevel}
        word={word}
        currentIndex={currentWordIndex}
        total={total}
        isReview={isReview}
        inputValue={inputValue}
        setInputValue={setInputValue}
        onCheck={check}
        onNext={goNext}
        fixing={fixing}
        fixLeft={fixLeft}
        fixIntro={fixIntro}
        onStartFix={() => { if (!isAccidentalTap()) startFix(); }}
        rightFirst={resultData?.correct_count ?? feedbackHistory.length - wrongFirst.length}
        wrongFirst={wrongFirst}
        willRetry={willRetry}
        nextLabel={nextLabel}
        fixMarks={fixMarks}
        onExit={() => setExitOpen(true)}
        onResubmit={() => { void submitLevel(); }}
        onLeave={backToMap}
        showFeedback={showFeedback}
        feedback={currentFeedback}
        feedbackHistory={feedbackHistory}
        submitting={submitting}
        submitError={submitError}
        inputRef={inputRef}
      />
      <EhSheet open={exitOpen} onClose={() => setExitOpen(false)} title="先退出吗?">
        <div className="eh-mk-exit">
          <img src="/eh/art/result-retry.webp" alt="" />
          <p className="eh-t-sm eh-muted">
            {resultData
              ? <>第一遍写对的已经攻克了。改错还剩 {fixLeft} 个,退出也不要紧,写错的词都还在错题本,下次闯关再考。</>
              : <>第 {currentLevel.level} 关写到第 {currentWordIndex + 1} 个,退出这一遍不算。错题都还在,下次再打。</>}
          </p>
        </div>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" data-autofocus onClick={() => setExitOpen(false)}>{resultData ? '接着改' : '接着打'}</button>
        <button type="button" className="eh-btn-text eh-block" onClick={backToMap}>先退出</button>
      </EhSheet>
    </div>
  );
};

export default MistakeChallenge;

// ===== 关卡地图 =====
function MapPhase({ levels, target, refreshing, refreshError, onRetryLoad, onStart, onBook }: {
  levels: ChallengeLevel[];
  target: ChallengeLevel | null;
  refreshing: boolean;
  refreshError: string | null;
  onRetryLoad: () => void;
  onStart: (l: ChallengeLevel) => void;
  onBook: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const cleared = levels.filter(l => l.status === 'cleared').length;
  const reviewCount = levels.filter(l => l.status === 'review').length;
  const totalWords = levels.reduce((n, l) => n + l.word_count, 0);
  // 关卡多时(几十关)先列到第一道锁后面两关,其余收起来
  const firstLocked = levels.findIndex(l => l.status === 'locked');
  const cut = firstLocked === -1 ? levels.length : Math.max(firstLocked + 2, 6);
  const shown = showAll ? levels : levels.slice(0, cut);
  const hidden = levels.length - shown.length;
  const pct = levels.length > 0 ? Math.round((cleared / levels.length) * 100) : 0;

  return (
    <div className="eh-split eh-fade">
      <div>
        {refreshError && (
          <div className="eh-inset eh-row eh-between eh-t-sm" role="alert" style={{ marginBottom: 12, gap: 8 }}>
            <span>关卡没刷新: {refreshError}</span>
            <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={onRetryLoad}>再试一次</button>
          </div>
        )}
        {reviewCount > 0 && (
          <section className="eh-card eh-mk-mapdue">
            <div className="eh-tile-ico" aria-hidden>⏰</div>
            <div className="eh-grow">
              <div className="eh-h3">有 {reviewCount} 关该复习了</div>
              <p className="eh-t-sm">隔了几天再打一遍,才记得牢。先打{reviewCount > 1 ? '这几关' : '这一关'}。</p>
            </div>
          </section>
        )}
        {target ? (
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-12" onClick={() => onStart(target)}>
            {target.status === 'review' ? `复习第 ${target.level} 关` : `挑战第 ${target.level} 关`} <span className="eh-kbd eh-mk-fine">↵</span>
          </button>
        ) : (
          <div className="eh-inset eh-t-sm eh-mt-12">这些关都通关了。新拼错的词会排进新的关卡。</div>
        )}

        <div className="eh-mk-path" role="list" aria-label="关卡" aria-busy={refreshing || undefined}>
          {shown.map((level) => {
            const isCleared = level.status === 'cleared';
            const isLocked = level.status === 'locked';
            const isReview = level.status === 'review';
            const nodeCls = isReview ? 'eh-mk-review' : isCleared ? 'eh-mk-clear' : isLocked ? 'eh-mk-lock' : 'eh-mk-open';
            const preview = level.words.slice(0, 4);
            const label = isLocked
              ? `第 ${level.level} 关,还锁着,过了第 ${level.level - 1} 关就开`
              : isReview ? `复习第 ${level.level} 关,${level.word_count} 个词`
              : isCleared ? `第 ${level.level} 关,通关了,点开再打一遍`
              : `挑战第 ${level.level} 关,${level.word_count} 个词`;
            return (
              <div role="listitem" key={level.level}>
                <button
                  type="button"
                  className={`eh-mk-lv ${target?.level === level.level ? 'eh-mk-lv-first' : ''}`}
                  disabled={isLocked}
                  onClick={() => onStart(level)}
                  aria-label={label}
                >
                  <span className={`eh-mk-node ${nodeCls}`} aria-hidden>
                    {isCleared ? '✓' : isLocked ? '🔒' : level.level}
                  </span>
                  <span className="eh-card eh-mk-lv-card" aria-hidden>
                    <span className="eh-row eh-between" style={{ gap: 8 }}>
                      <span className="eh-h3">
                        第 {level.level} 关 {isReview && <span className="eh-chip eh-yellow">该复习了</span>}
                      </span>
                      {isCleared ? <span className="eh-chip eh-green">通关了</span>
                        : isLocked ? <span className="eh-t-xs eh-muted">过了第 {level.level - 1} 关就开</span>
                        : <span className="eh-btn eh-btn-ghost eh-sm eh-mk-go">{isReview ? '复习' : '挑战'}</span>}
                    </span>
                    <span className="eh-mk-lv-zh">
                      {preview.map(w => <span key={w.word_id}>{posMeaningParts(w).text || w.meaning}</span>)}
                      <span>{level.word_count > preview.length ? `…共 ${level.word_count} 个` : `共 ${level.word_count} 个`}</span>
                    </span>
                  </span>
                </button>
              </div>
            );
          })}
        </div>
        {hidden > 0 && (
          <button type="button" className="eh-btn-text eh-mk-more" onClick={() => setShowAll(true)}>
            后面还有 {hidden} 关,展开看看
          </button>
        )}
      </div>

      <aside className="eh-side">
        <section className="eh-card eh-pad">
          <div className="eh-row eh-between">
            <h2 className="eh-h3">打到哪了</h2>
            <button type="button" className="eh-link eh-t-sm" onClick={onBook}>错题本 ›</button>
          </div>
          <div className="eh-row eh-mt-12" style={{ alignItems: 'baseline', gap: 6 }}>
            <span className="eh-num eh-mk-prog-big">{cleared}</span>
            <span className="eh-t-sm eh-muted">/ {levels.length} 关通关</span>
          </div>
          <div className="eh-bar eh-green eh-mt-8" role="progressbar" aria-valuemin={0} aria-valuemax={levels.length} aria-valuenow={cleared} aria-label="通关进度">
            <i style={{ width: `${pct}%` }} />
          </div>
          <p className="eh-t-sm eh-muted eh-mt-8" style={{ marginBottom: 0 }}>
            一共 {totalWords} 个错题词,10 个一关。{reviewCount > 0 ? `其中 ${reviewCount} 关该复习了。` : ''}
          </p>
        </section>
        <section className="eh-card eh-pad eh-mt-12">
          <h2 className="eh-h3">怎么打</h2>
          <ul className="eh-mk-how eh-t-sm">
            <li>看中文拼单词,不会读就点喇叭听一遍</li>
            <li>要和单词一模一样,大小写也算(Monday 要大写 M)</li>
            <li>写错了不用从头来: 先往下写,错的排到这一关最后,集中再写一遍</li>
            <li>第一次就写对的词当场攻克;写错又改对的留在错题本,下次闯关再考一次</li>
            <li>攻克的词过几天会跳出来再考一次,再对一遍才记得牢</li>
          </ul>
        </section>
      </aside>
    </div>
  );
}

// ===== 答题阶段（即时反馈）=====
function PlayingPhase({
  level, word, currentIndex, total, isReview, inputValue, setInputValue, onCheck, onNext, onExit, onResubmit, onLeave,
  showFeedback, feedback, feedbackHistory, submitting, submitError, inputRef,
  fixing, fixLeft, fixIntro, onStartFix, rightFirst, wrongFirst, willRetry, nextLabel, fixMarks,
}: {
  level: ChallengeLevel;
  word: ChallengeLevelWord;
  currentIndex: number;
  total: number;
  isReview: boolean;
  fixing: boolean;
  fixLeft: number;
  fixIntro: boolean;
  onStartFix: () => void;
  rightFirst: number;
  wrongFirst: WordFeedback[];
  willRetry: boolean;
  nextLabel: string;
  fixMarks: Record<number, FixMark>;
  inputValue: string;
  setInputValue: (v: string) => void;
  onCheck: () => void;
  onNext: () => void;
  onExit: () => void;
  onResubmit: () => void;
  onLeave: () => void;
  showFeedback: boolean;
  feedback: WordFeedback | null;
  feedbackHistory: WordFeedback[];
  submitting: boolean;
  submitError: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { playAudio } = useAudio();
  const say = (w: ChallengeLevelWord) => { void playAudio(w.word, 1, w.word_id); };
  const { pos, text } = posMeaningParts(word);
  const answered = feedbackHistory.length;
  const right = feedbackHistory.filter(f => f.isCorrect).length;
  const fb = showFeedback ? feedback : null;
  const [pre, mid, post] = fb && !fb.isCorrect ? diffParts(fb.userAnswer, word.word) : ['', '', ''];
  const caseOnly = !!fb && !fb.isCorrect && fb.userAnswer.toLowerCase() === word.word.toLowerCase();

  return (
    <div className="eh-stage eh-mk-stage">
      <header className="eh-stage-top">
        <div className="eh-line1">
          <button type="button" className="eh-icon-btn" aria-label="先退出" onClick={onExit}><EhIcon name="close" /></button>
          <div className="eh-where">错题闯关 · 第 {level.level} 关{isReview ? '(复习)' : ''}{fixing || fixIntro ? ' · 集中改错' : ''}</div>
          <div className="eh-count eh-num">{fixing || fixIntro ? `还剩 ${fixLeft}` : `${Math.min(currentIndex + 1, total)}/${total}`}</div>
        </div>
        <div className="eh-steps" role="img" aria-label={fixing || fixIntro ? `集中改错,还剩 ${fixLeft} 个` : `第 ${currentIndex + 1} 题,前面答对 ${right} 个`}>
          {level.words.map((w, i) => {
            const h = feedbackHistory[i];
            const mark = fixMarks[w.word_id];
            const cls = !fixIntro && i === currentIndex && !(showFeedback && !fixing && h) ? 'eh-now'
              : h ? (h.isCorrect || mark === 'fixed' ? 'eh-done' : 'eh-mk-bad') : '';
            return <div key={w.word_id} className={`eh-s ${cls}`}><i><b /></i></div>;
          })}
        </div>
      </header>

      <main className="eh-stage-body">
        {submitError ? (
          <section className="eh-qcard">
            <EhState
              kind="error"
              title="成绩没交上去"
              desc={<>{submitError}<br />你答的都还在,点「再交一次」就行。</>}
            />
          </section>
        ) : fixIntro ? (
          <section className="eh-qcard eh-mk-fixin eh-fade">
            <img src="/eh/art/result-review-good.webp" alt="" className="eh-mk-fixin-art" />
            <h2 className="eh-h2">{total} 个写完了,一次写对 {rightFirst} 个</h2>
            <p className="eh-t-sm eh-muted">
              {rightFirst > 0 ? '写对的已经攻克,不用再写。' : ''}写错的 {wrongFirst.length} 个放在最后,现在集中再写一遍:
            </p>
            <div className="eh-mk-lv-zh eh-mk-fixin-zh">
              {wrongFirst.map(f => <span key={f.word.word_id}>{posMeaningParts(f.word).text || f.word.meaning}</span>)}
            </div>
          </section>
        ) : (
          <>
            <article className="eh-qcard eh-mk-ask eh-fade" key={word.word_id}>
              <div className="eh-mk-zh">{pos && <span className="eh-mk-pos">{pos}</span>}{text || word.meaning}</div>
              <div className="eh-mk-say">
                {word.phonetic && <EhIpaText ipa={word.phonetic} />}
                <button type="button" className="eh-speak eh-sm" aria-label="听读音" onClick={() => say(word)}><EhIcon name="speaker" /></button>
              </div>
              <input
                {...noSuggestInputProps()}
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  // 输入法组字时的回车是在选字,不算交卷
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.preventDefault();
                  if (e.repeat) return; // 按住回车不连跳
                  if (showFeedback) onNext(); else onCheck();
                }}
                readOnly={showFeedback}
                disabled={submitting}
                placeholder="拼出这个英文单词"
                aria-label={showFeedback ? '你写的' : '输入英文单词'}
                className={`eh-field eh-mk-in ${fb ? (fb.isCorrect ? 'eh-mk-ok' : 'eh-mk-no') : ''}`}
              />
              {!fb && <p className="eh-t-xs eh-muted eh-mk-hint">拼完按回车 · 大小写也要和单词一样</p>}
            </article>

            {fb && (fb.isCorrect ? (
              <div className="eh-fb eh-ok" role="status">
                <div className="eh-title">{fixing ? '改对了!' : '对了!'}</div>
                <div className="eh-mk-fbline">
                  <span className="eh-mk-ans">{word.word}</span>
                  <button type="button" className="eh-speak eh-sm" aria-label={`听 ${word.word}`} onClick={() => say(word)}><EhIcon name="speaker" /></button>
                </div>
              </div>
            ) : (
              <div className="eh-fb eh-no" role="status">
                <div className="eh-title">差一点</div>
                <div className="eh-t-sm">
                  你写的 <span className="eh-strike eh-word">{fb.userAnswer}</span>
                  {caseOnly ? ',只差大小写。正确是' : ',正确是'}
                </div>
                <div className="eh-mk-fbline">
                  <span className="eh-mk-ans">{pre}{mid && <b style={{ color: 'var(--coral-deep)' }}>{mid}</b>}{post}</span>
                  <button type="button" className="eh-speak eh-sm" aria-label={`听 ${word.word}`} onClick={() => say(word)}><EhIcon name="speaker" /></button>
                </div>
                <div className="eh-t-sm eh-mk-fbnext">
                  {willRetry
                    ? (fixing ? '记一下,等会儿再写一遍。' : '记一下,这个词放到这一关最后再写一遍。')
                    : '先记下来,它还在错题本里,下次闯关再考。'}
                </div>
              </div>
            ))}
          </>
        )}
      </main>

      <div className="eh-stage-dock">
        {submitError ? (
          <>
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" disabled={submitting} onClick={onResubmit}>
              {submitting ? '正在交成绩…' : <>再交一次 <span className="eh-kbd eh-mk-fine">↵</span></>}
            </button>
            <button type="button" className="eh-btn-text eh-block" onClick={onLeave}>先回地图(这次不算)</button>
          </>
        ) : submitting ? (
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" disabled>正在交成绩…</button>
        ) : fixIntro ? (
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={onStartFix}>
            开始改错 <span className="eh-kbd eh-mk-fine">↵</span>
          </button>
        ) : fb ? (
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={onNext}>
            {nextLabel} <span className="eh-kbd eh-mk-fine">↵</span>
          </button>
        ) : (
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={onCheck}>
            确认 <span className="eh-kbd eh-mk-fine">↵</span>
          </button>
        )}
      </div>

      <aside className="eh-stage-side" aria-label="这一关的词和快捷键">
        <div className="eh-side-card">
          <h3>第 {level.level} 关 · {total} 个词 <small>答了 {answered} 个</small></h3>
          <div className="eh-wordmap">
            {level.words.map((w, i) => {
              const h = feedbackHistory[i];
              const mark = fixMarks[w.word_id];
              const cls = !fixIntro && i === currentIndex && !(showFeedback && !fixing && h) ? 'eh-cur'
                : h ? (h.isCorrect || mark === 'fixed' ? 'eh-ok' : 'eh-no') : '';
              return <span key={w.word_id} className={cls}>{i + 1}</span>;
            })}
          </div>
          <div className="eh-legend">
            <span><i style={{ background: 'var(--green-soft)' }} />对了</span>
            <span><i style={{ background: 'var(--coral-soft)' }} />错了</span>
            <span><i style={{ boxShadow: 'inset 0 0 0 2px var(--orange)' }} />现在</span>
          </div>
        </div>
        <div className="eh-side-card">
          <h3>答过的词 <small>点喇叭再听</small></h3>
          {answered === 0 ? (
            <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>答过的词会出现在这里。</p>
          ) : (
            <div className="eh-side-words">
              {[...feedbackHistory].reverse().map((h) => {
                // 写错、还要在最后再写一遍的词: 这里不露拼写(不然改错时照着旁边抄)
                const pending = !h.isCorrect && !fixMarks[h.word.word_id];
                return (
                  <div className="eh-sw" key={h.word.word_id}>
                    <button type="button" className="eh-speak eh-sm" aria-label={pending ? '听这个词' : `听 ${h.word.word}`} onClick={() => say(h.word)}><EhIcon name="speaker" /></button>
                    <div className="eh-grow">
                      <div className="eh-word">{pending ? '最后再写一遍' : h.word.word}</div>
                      <div className="eh-m">
                        {h.isCorrect ? <span className="eh-mk-side-ok">✓</span> : <span className="eh-mk-side-no">✗</span>}{' '}
                        {posMeaningParts(h.word).text || h.word.meaning}
                        {!h.isCorrect && fixMarks[h.word.word_id] === 'fixed' && <> · 改对了</>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="eh-side-card">
          <h3>键盘就能打</h3>
          <div className="eh-keys">
            <div><span className="eh-kbd">↵</span> 确认 / 下一题</div>
            <div><span className="eh-kbd">Esc</span> 先退出(会先问一句)</div>
          </div>
        </div>
      </aside>
    </div>
  );
}

// ===== 结果阶段（评分+彩蛋）=====
function ResultPhase({
  level, result, feedbackHistory, fixMarks, hasMore, onContinue, onBack, guard,
}: {
  level: ChallengeLevel;
  result: ResultData;
  feedbackHistory: WordFeedback[];
  fixMarks: Record<number, FixMark>;
  hasMore: boolean;
  onContinue: () => void;
  onBack: () => void;
  guard: { markShown: () => void; isAccidentalTap: () => boolean };
}) {
  const score = result.total_count > 0 ? Math.round(result.correct_count / result.total_count * 100) : 0;
  const isPerfect = score === 100;

  // 满分通关：全屏电影级庆祝（4 秒）
  const [victoryDone, setVictoryDone] = useState(!isPerfect);
  const featureWord = feedbackHistory.filter(fb => fb.isCorrect).pop()?.word.word ?? '';

  if (isPerfect && !victoryDone) {
    return (
      <FullscreenVictory
        featureWord={featureWord}
        onComplete={() => { guard.markShown(); setVictoryDone(true); }}
      />
    );
  }
  return (
    <ResultPanel
      level={level}
      result={result}
      score={score}
      isPerfect={isPerfect}
      feedbackHistory={feedbackHistory}
      fixMarks={fixMarks}
      hasMore={hasMore}
      onContinue={onContinue}
      onBack={onBack}
      guard={guard}
    />
  );
}

function ResultPanel({
  level, result, score, isPerfect, feedbackHistory, fixMarks, hasMore, onContinue, onBack, guard,
}: {
  level: ChallengeLevel;
  result: ResultData;
  score: number;
  isPerfect: boolean;
  feedbackHistory: WordFeedback[];
  fixMarks: Record<number, FixMark>;
  hasMore: boolean;
  onContinue: () => void;
  onBack: () => void;
  guard: { markShown: () => void; isAccidentalTap: () => boolean };
}) {
  const { playAudio } = useAudio();
  // 「接着闯关」还是「回地图」只在结算页出来那一刻定下来,免得按钮的字在手指底下变
  const [more] = useState(hasMore);
  const wrongCount = result.total_count - result.correct_count;
  const fixedCount = feedbackHistory.filter(f => !f.isCorrect && fixMarks[f.word.word_id] === 'fixed').length;
  const tone = isPerfect ? 'eh-great' : score >= 80 ? 'eh-good' : 'eh-retry';
  const art = isPerfect ? '/eh/art/result-review-great.webp' : score >= 80 ? '/eh/art/result-review-good.webp' : '/eh/art/result-review-retry.webp';
  const isReview = level.status === 'review';
  const title = isPerfect
    ? (isReview ? `第 ${level.level} 关全对,复习过了` : `第 ${level.level} 关全对,通关了!`)
    : result.correct_count > 0 ? `一次写对 ${result.correct_count} 个,已经攻克`
    : '这一关的词还要多练练';
  const line = isPerfect
    ? '这一关的词过几天会再考一次,再对一遍就记牢了'
    : fixedCount === wrongCount
      ? `写错的 ${wrongCount} 个最后都改对了,先留在错题本,下次闯关一次写对就攻克`
      : `写错的 ${wrongCount} 个改对了 ${fixedCount} 个,都留在错题本,下次闯关再考`;
  // 没全对时写错的排前面(先看要再练的)
  const list = isPerfect ? feedbackHistory : [...feedbackHistory].sort((a, b) => Number(a.isCorrect) - Number(b.isCorrect));

  const primary = more ? onContinue : onBack;
  const tap = (fn: () => void) => () => { if (guard.isAccidentalTap()) return; fn(); };
  const act = useRef<KeyState>({ primary: null, escape: null });
  useEffect(() => { act.current = { primary: tap(primary), escape: onBack }; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (document.querySelector('.eh-scrim')) return;
      const t = e.target as HTMLElement | null;
      if (e.key === 'Escape') { e.preventDefault(); act.current.escape?.(); return; }
      if (e.key !== 'Enter') return;
      if (t?.closest('input, textarea, select, button, a, [role="button"]')) return;
      e.preventDefault();
      act.current.primary?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="eh-root">
      <div className="eh-result eh-mk-res">
        <section className={`eh-result-hero ${tone}`}>
          {isPerfect && <div className="eh-confetti" aria-hidden />}
          <div className="eh-topline">
            <span style={{ width: 44 }} />
            <span className="eh-t-sm eh-b">错题闯关 · 第 {level.level} 关</span>
            <button type="button" className="eh-icon-btn" aria-label="回地图" onClick={onBack}><EhIcon name="close" /></button>
          </div>
          <div className="eh-art"><img src={art} alt="" /></div>
          <div className="eh-score eh-num" aria-label={`拼对 ${result.correct_count} 个,一共 ${result.total_count} 个`}>
            {result.correct_count}<small>/{result.total_count}</small>
          </div>
          <h1 className="eh-h1">{title}</h1>
          <div className="eh-line">{line}</div>
        </section>
        <div className="eh-body">
          <div className="eh-stat3">
            <div className="eh-stat"><div className="eh-v eh-c-green">{result.correct_count}</div><div className="eh-k">一次写对</div></div>
            <div className="eh-stat"><div className="eh-v">{isPerfect ? 0 : fixedCount}</div><div className="eh-k">最后改对</div></div>
            <div className="eh-stat"><div className="eh-v">{score}</div><div className="eh-k">得分</div></div>
          </div>
          {list.length > 0 && (
            <>
              <div className="eh-section-head eh-mt-24"><h2 className="eh-h3">这一关的词</h2><span className="eh-t-xs eh-muted">点喇叭再听</span></div>
              <div className="eh-card eh-list eh-mk-rv">
                {list.map((fb) => (
                  <div className="eh-li" key={fb.word.word_id}>
                    {fb.isCorrect
                      ? <span className="eh-check eh-on" aria-label="拼对了">✓</span>
                      : <span className="eh-check eh-mk-check-no" aria-label="拼错了">✗</span>}
                    <div className="eh-grow">
                      <span className="eh-word">{fb.word.word}</span>{' '}
                      <span className="eh-t-sm eh-muted">{posMeaningParts(fb.word).text || fb.word.meaning}</span>
                      {!fb.isCorrect && (
                        <div className="eh-mk-rv-fix eh-muted">
                          你写成 <span className="eh-strike">{fb.userAnswer}</span>
                          {fixMarks[fb.word.word_id] === 'fixed' ? ' · 最后改对了' : ' · 还要多练'}
                        </div>
                      )}
                    </div>
                    <button type="button" className="eh-speak eh-sm" aria-label={`听 ${fb.word.word}`}
                      onClick={() => { void playAudio(fb.word.word, 1, fb.word.word_id); }}>
                      <EhIcon name="speaker" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="eh-stage-dock eh-mk-res-dock">
          {more ? (
            <>
              <button type="button" className={`eh-btn ${isPerfect ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-lg`} onClick={tap(onContinue)}>
                接着闯关 <span className="eh-kbd eh-mk-fine">↵</span>
              </button>
              <button type="button" className="eh-btn-text eh-block" onClick={onBack}>回地图</button>
            </>
          ) : (
            <button type="button" className={`eh-btn ${isPerfect ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-lg`} onClick={tap(onBack)}>
              回地图 <span className="eh-kbd eh-mk-fine">↵</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
