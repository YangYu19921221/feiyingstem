/**
 * 竞赛模式学习页面 - 对齐教师端数据结构
 *
 * 2026-12 新设计「折纸课桌」(原型 screens/learn/competition.html),类名 eh-cp- 开头(styles/pages/competition.css)。
 * 只换样子和交互: 取题 / 交答案 / 段位 / 统计 / 实时榜的接口和 WebSocket 一行没动。
 * 交互上改的几处:
 *  - 答完的反馈从弹窗挪到底部面板,只有「下一题」或回车能关(刚出来 350ms 内的点击、按住不放的回车都不算);
 *    原来点背景 / 按 Esc 就关,孩子还没看清得了几分就进了下一题
 *  - 选择题(和带选项的阅读题)电脑上按 1–4 / A–D 直接选
 *  - 名次、积分在顶栏,段位进度代替步骤条;手机上点顶栏的名次打开排行,电脑上排行一直在右边
 *  - 「结束竞赛」先问一句(答过的题都已经记下了,只是防手滑)
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import api from '../api/client';
import LiveLeaderboard from '../components/LiveLeaderboard';
import RankNotification from '../components/RankNotification';
import { type RankInfo } from '../components/RankBadge';
import { competitionWS } from '../services/websocket';
import { toast } from '../components/Toast';
import { getErrorMessage } from '../utils/errorMessage';
import { noSuggestInputProps, imeSafeInputProps } from '../utils/noSuggestInput';
import { usePreventCopy } from '../hooks/usePreventCopy';
import useGoBack from '../hooks/useGoBack';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import EhSheet from '../components/eh/EhSheet';
import '../styles/pages/competition.css';

// 题目选项接口
interface QuestionOption {
  id: number;
  option_key: string;
  option_text: string;
  display_order: number;
}

// 竞赛题目接口 - 对齐后端CompetitionQuestion
interface CompetitionQuestion {
  id: number;
  question_type: 'choice' | 'fill_blank' | 'spelling' | 'reading';
  title?: string;
  content: string;
  passage?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  word_id?: number;
  options: QuestionOption[];
  source: string;
  tags?: string;
}

// 答题状态接口
interface QuestionState extends CompetitionQuestion {
  startTime: number;
  userAnswer?: string;
}

interface CompetitionTodayStats {
  score: number;
  questions_answered: number;
  accuracy_rate: number;
  rank: number | null;
  max_combo: number;
}

interface CompetitionStats {
  today?: CompetitionTodayStats;
}

interface CompetitionFeedback {
  result: {
    is_correct: boolean;
    total_score: number;
    base_score: number;
    difficulty_bonus: number;
    speed_bonus: number;
    combo_bonus: number;
    multiplier: number;
    rank_change: number;
  };
  correct_answer?: string | { key: string; text: string };
  answer_explanation?: string;
  rank_tier?: {
    tier_emoji: string;
    tier_label: string;
    points_delta: number;
    promoted: boolean;
  };
}

const QUESTION_TYPE_LABEL: Record<CompetitionQuestion['question_type'], string> = {
  choice: '选择题',
  fill_blank: '填空题',
  spelling: '拼写题',
  reading: '阅读理解',
};

const DIFFICULTY_META: Record<CompetitionQuestion['difficulty'], { label: string; tone: string }> = {
  easy: { label: '简单', tone: 'eh-green' },
  medium: { label: '中等', tone: 'eh-yellow' },
  hard: { label: '挑战', tone: 'eh-orange' },
};

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** 加减分写成 +3 / -3 / +0(答错会扣基础分,原来写成「+-3」) */
const signed = (n: number) => (n < 0 ? `${n}` : `+${n}`);

/** 填空题干里的一串下划线画成一道橙色的空(只是显示,题目文字不动) */
function BlankText({ text }: { text: string }) {
  const parts = text.split(/(_{2,})/);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) => (/^_{2,}$/.test(p)
        ? <span key={i} className="eh-cp-gap" aria-label="空" />
        : <React.Fragment key={i}>{p}</React.Fragment>))}
    </>
  );
}

const isWide = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1100px)').matches;

const CompetitionLearning: React.FC = () => {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const [token] = useState(localStorage.getItem('access_token') || '');
  const [currentQuestion, setCurrentQuestion] = useState<QuestionState | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedbackData, setFeedbackData] = useState<CompetitionFeedback | null>(null);
  const [myStats, setMyStats] = useState<CompetitionStats | null>(null);
  const [, setWsConnected] = useState(false);
  const [userAnswer, setUserAnswer] = useState('');
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false); // 是否答完所有题目
  const [rankInfo, setRankInfo] = useState<RankInfo | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const boardRef = useRef<HTMLElement | null>(null);
  const boardTitleRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  // 连接WebSocket
  useEffect(() => {
    if (token) {
      competitionWS.connect(token, 1);

      // 监听连接状态
      const handleConnected = () => setWsConnected(true);
      competitionWS.on('connected', handleConnected);

      return () => {
        competitionWS.off('connected', handleConnected);
        competitionWS.disconnect();
      };
    }
  }, [token]);

  const fetchMyStats = useCallback(async () => {
    try {
      const data = await api.get('/competition/my-stats', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setMyStats(data);
    } catch (error) {
      console.error('获取统计失败:', error);
    }
  }, [token]);

  const fetchRankInfo = useCallback(async () => {
    try {
      const data = await api.get('/competition/my-rank?season_id=1', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setRankInfo(data);
    } catch (error) {
      console.error('获取段位失败:', error);
    }
  }, [token]);

  // 获取个人统计
  useEffect(() => {
    void fetchMyStats();
    void fetchRankInfo();
  }, [fetchMyStats, fetchRankInfo]);

  // 加载题目 - 从真实API获取
  const loadQuestion = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    setUserAnswer('');

    try {
      const response = await api.get('/competition/random-question', {
        headers: { Authorization: `Bearer ${token}` }
      });

      const question: CompetitionQuestion = response;

      // 添加答题开始时间
      const questionWithTime: QuestionState = {
        ...question,
        startTime: Date.now()
      };

      setCurrentQuestion(questionWithTime);
    } catch (error: unknown) {
      console.error('❌ 加载题目失败:', error);

      // 如果是404错误,说明没有更多题目了
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        setIsCompleted(true);
        setLoading(false);
        return;
      }

      const errorMsg = getErrorMessage(error, '加载题目失败,请稍后重试');
      toast.error(errorMsg);
      setLoadError(errorMsg);
    } finally {
      setLoading(false);
    }
  }, [token]);

  // 提交答案
  const handleSubmitAnswer = async (answer: string) => {
    if (!currentQuestion || isSubmitting) return;

    // 设置选中状态
    setSelectedOption(answer);
    setIsSubmitting(true);

    const timeSpent = Date.now() - currentQuestion.startTime;

    // 延迟500ms,让用户看到选中效果
    await new Promise(resolve => setTimeout(resolve, 500));

    try {
      const response = await api.post(
        '/competition/submit-answer',
        {
          question_id: currentQuestion.id,
          user_answer: answer,
          time_spent_ms: timeSpent,
          season_id: 1
        },
        {
          headers: { Authorization: `Bearer ${token}` }
        }
      );

      // 显示答题反馈
      setFeedbackData(response);
      setShowFeedback(true);
      markShown();

      // 更新统计
      void fetchMyStats();
      void fetchRankInfo();
    } catch (error: unknown) {
      console.error('提交答案失败:', error);
      toast.error(getErrorMessage(error, '提交失败'));
      setIsSubmitting(false);
      setSelectedOption(null);
    }
  };

  // 关闭反馈,加载下一题
  const handleCloseFeedback = useCallback(() => {
    setShowFeedback(false);
    setFeedbackData(null);
    setSelectedOption(null);
    setIsSubmitting(false);
    void loadQuestion();
  }, [loadQuestion]);

  const nextQuestion = useCallback(() => {
    if (isAccidentalTap()) return;
    handleCloseFeedback();
  }, [handleCloseFeedback, isAccidentalTap]);

  // 初始加载
  useEffect(() => {
    void loadQuestion();
  }, [loadQuestion]);

  // 新题出来: 防误触从这一刻算;电脑上(有鼠标)填写类的题直接把光标放进输入框
  useEffect(() => {
    if (!currentQuestion) return;
    markShown();
    if (currentQuestion.question_type === 'fill_blank' || currentQuestion.question_type === 'spelling') {
      if (window.matchMedia('(pointer: fine)').matches) {
        window.setTimeout(() => inputRef.current?.focus(), 30);
      }
    }
  }, [currentQuestion, markShown]);

  // 反馈出来: 阅读题文章长时「下一题」常在屏幕外,滚到刚好露出来
  useEffect(() => {
    if (!showFeedback) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => dockRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }), 60);
  }, [showFeedback]);

  const openBoard = useCallback(() => {
    if (isWide()) {
      // 电脑上排行一直在右边,点名次就把焦点挪过去
      boardTitleRef.current?.focus();
      return;
    }
    setBoardOpen(true);
  }, []);

  // 手机上的排行弹层: 锁住背后的滚动,焦点进弹层,关了还回去
  useEffect(() => {
    if (!boardOpen) return;
    const prev = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => boardRef.current?.focus(), 30);
    const closeIfWide = () => { if (isWide()) setBoardOpen(false); };
    window.addEventListener('resize', closeIfWide);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', closeIfWide);
      document.body.style.overflow = prevOverflow;
      prev?.focus?.();
    };
  }, [boardOpen]);

  // 键盘: 选择题 1–4 / A–D 直接选;反馈出来以后回车 = 下一题(按住不放不连跳);Esc 先关排行,再问要不要结束
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (e.repeat || e.isComposing || exitOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (boardOpen) setBoardOpen(false);
      else setExitOpen(true);
      return;
    }
    if (boardOpen) return;
    if (showFeedback && feedbackData) {
      if (e.key === 'Enter') { e.preventDefault(); nextQuestion(); }
      return;
    }
    if (!currentQuestion || isSubmitting || loading) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    const opts = currentQuestion.options;
    const hasOpts = currentQuestion.question_type === 'choice' || (currentQuestion.question_type === 'reading' && opts.length > 0);
    if (!hasOpts) return;
    const k = e.key.toUpperCase();
    let opt: QuestionOption | undefined;
    if (/^[1-6]$/.test(k)) opt = opts[Number(k) - 1];
    else if (LETTERS.includes(k)) opt = opts.find((o) => o.option_key.toUpperCase() === k);
    if (opt && !isAccidentalTap()) { e.preventDefault(); void handleSubmitAnswer(opt.option_key); }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const today = myStats?.today;
  const correctKey = typeof feedbackData?.correct_answer === 'object' ? feedbackData.correct_answer.key : null;

  // 选项: 交之前可点;交的那一下选中的亮橙、别的变淡;判完对的绿、选错的红
  const renderOptions = (opts: QuestionOption[], two: boolean) => (
    <div className={`eh-opts ${two ? 'eh-two' : ''}`} role="group" aria-label="选项">
      {opts.map((option, i) => {
        const picked = selectedOption === option.option_key;
        const judged = !!feedbackData;
        const isRight = judged && correctKey === option.option_key;
        const isWrong = judged && picked && !feedbackData.result.is_correct;
        let cls = '';
        if (judged) cls = isRight ? 'eh-right' : isWrong ? 'eh-wrong' : (picked ? 'eh-pick' : 'eh-dim');
        else if (isSubmitting) cls = picked ? 'eh-pick' : 'eh-dim';
        return (
          <button
            key={option.id}
            type="button"
            className={`eh-opt ${cls}`}
            disabled={isSubmitting || judged}
            aria-pressed={picked}
            aria-label={isRight ? `${option.option_key} ${option.option_text},正确答案` : isWrong ? `${option.option_key} ${option.option_text},你选的,不对` : undefined}
            onClick={() => { if (!isAccidentalTap()) void handleSubmitAnswer(option.option_key); }}
          >
            <span className="eh-letter">{isRight ? '✓' : isWrong ? '✕' : option.option_key}</span>
            <span className="eh-grow eh-cp-opt-text">{option.option_text}</span>
            {!judged && !isSubmitting && i < 6 && <span className="eh-kbd eh-cp-kbd">{i + 1}</span>}
          </button>
        );
      })}
    </div>
  );

  const textAnswer = currentQuestion && (currentQuestion.question_type === 'fill_blank'
    || currentQuestion.question_type === 'spelling'
    || (currentQuestion.question_type === 'reading' && currentQuestion.options.length === 0));
  const submitText = () => { if (userAnswer.trim() && !isAccidentalTap()) void handleSubmitAnswer(userAnswer); };

  // 题目卡片
  const renderQuestion = (q: QuestionState) => {
    const meta = (
      <div className="eh-cp-meta">
        <span className="eh-chip eh-sky">{QUESTION_TYPE_LABEL[q.question_type]}</span>
        <span className={`eh-chip ${DIFFICULTY_META[q.difficulty].tone}`}>{DIFFICULTY_META[q.difficulty].label}</span>
        {q.source && <span className="eh-chip">{q.source === 'ai' ? '智能题库' : '教师出题'}</span>}
      </div>
    );
    switch (q.question_type) {
      case 'choice':
        return (
          <>
            {meta}
            <div className="eh-cp-prompt">
              {q.title && <div className="eh-bigword eh-cp-title">{q.title}</div>}
              <p className="eh-cp-content">{q.content}</p>
            </div>
            {renderOptions(q.options, true)}
            <p className="eh-cp-hint">🔥 连续答对会获得连击加成</p>
          </>
        );
      case 'fill_blank':
        return (
          <>
            {meta}
            <p className="eh-cp-sent"><BlankText text={q.content} /></p>
            <input
              {...imeSafeInputProps()}
              ref={inputRef}
              value={userAnswer}
              onChange={(e) => setUserAnswer(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) { e.preventDefault(); submitText(); } }}
              disabled={isSubmitting}
              aria-label="输入填空答案"
              className="allow-select eh-field eh-cp-input"
              placeholder="把空里的词写在这里"
            />
          </>
        );
      case 'spelling':
        return (
          <>
            {meta}
            <div className="eh-cp-prompt">
              <p className="eh-cp-content eh-cp-spellq">{q.content}</p>
              {q.passage && <p className="eh-cp-quote">“{q.passage}”</p>}
            </div>
            <input
              {...imeSafeInputProps()}
              ref={inputRef}
              value={userAnswer}
              onChange={(e) => setUserAnswer(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) { e.preventDefault(); submitText(); } }}
              disabled={isSubmitting}
              aria-label="输入拼写答案"
              className="allow-select eh-field eh-cp-input eh-cp-input-word"
              placeholder="写出这个单词"
            />
          </>
        );
      case 'reading':
        return (
          <>
            {meta}
            {q.passage && (
              <div className="eh-cp-passage" tabIndex={0} aria-label="阅读短文">
                <div className="eh-cp-pt">阅读文章</div>
                {q.passage}
              </div>
            )}
            <p className="eh-cp-rq">{q.content}</p>
            {q.options.length > 0 ? renderOptions(q.options, false) : (
              <textarea
                {...noSuggestInputProps()}
                value={userAnswer}
                onChange={(e) => setUserAnswer(e.target.value)}
                disabled={isSubmitting}
                aria-label="输入阅读题答案"
                className="allow-select eh-field eh-cp-textarea"
                rows={3}
                placeholder="输入答案"
              />
            )}
          </>
        );
      default:
        return null;
    }
  };

  // 答完的反馈(放在底部,不是弹窗)
  const renderFeedback = (fb: CompetitionFeedback) => {
    const ok = fb.result.is_correct;
    const r = fb.result;
    return (
      <div className="eh-col eh-gap-8">
        <section className={`eh-cp-panel ${ok ? 'eh-ok' : 'eh-no'}`} role="status" aria-labelledby="eh-cp-fb-title">
          <div className="eh-cp-panel-hd">
            <span id="eh-cp-fb-title" className="eh-cp-panel-t">{ok ? '回答正确' : '这题再记一下'}</span>
            <span className="eh-cp-pts eh-num" aria-label={`本题得分 ${r.total_score}`}>{ok ? signed(r.total_score) : r.total_score}</span>
          </div>
          <div className="eh-cp-brk" aria-label="得分组成">
            <span>基础 <b className="eh-num">{signed(r.base_score)}</b></span>
            <span>难度 <b className="eh-num">{signed(r.difficulty_bonus)}</b></span>
            <span>速度 <b className="eh-num">{signed(r.speed_bonus)}</b></span>
            <span>连击 <b className="eh-num">{signed(r.combo_bonus)}</b></span>
            {r.multiplier > 1 && <span>连击倍数 <b className="eh-num">×{r.multiplier}</b></span>}
          </div>
          {!ok && fb.correct_answer && (
            <div className="eh-cp-ans">
              正确答案:<b>{typeof fb.correct_answer === 'object' ? `${fb.correct_answer.key}. ${fb.correct_answer.text}` : fb.correct_answer}</b>
            </div>
          )}
          {fb.answer_explanation && <div className="eh-cp-exp">{fb.answer_explanation}</div>}
          {(r.rank_change !== 0 || fb.rank_tier) && (
            <div className="eh-cp-moves">
              {r.rank_change !== 0 && (
                <span className="eh-chip eh-navy">名次{r.rank_change > 0 ? '上升' : '变化'} {Math.abs(r.rank_change)} 名</span>
              )}
              {fb.rank_tier && (
                <span className="eh-chip">
                  {fb.rank_tier.tier_emoji} {fb.rank_tier.tier_label} · 段位积分 {signed(fb.rank_tier.points_delta)}
                </span>
              )}
              {fb.rank_tier?.promoted && <span className="eh-chip eh-orange">段位晋升</span>}
            </div>
          )}
        </section>
        <button type="button" className={`eh-btn ${ok ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-lg`} onClick={nextQuestion}>
          下一题<span className="eh-kbd eh-cp-kbd-d">↵</span>
        </button>
      </div>
    );
  };

  const toNext = rankInfo?.next_tier ? Math.max(rankInfo.next_tier.min_points - rankInfo.rank_points, 0) : 0;
  const tierPct = rankInfo ? (rankInfo.next_tier ? Math.min(rankInfo.progress_to_next * 100, 100) : 100) : 0;

  return (
    <div className={`eh-root eh-stage eh-cp ${boardOpen ? 'eh-cp-board-open' : ''}`}>
      <header className="eh-stage-top">
        <div className="eh-line1">
          <button type="button" className="eh-icon-btn" aria-label="结束竞赛" onClick={() => setExitOpen(true)}><EhIcon name="close" /></button>
          <div className="eh-where">
            单词竞赛
            <small>
              {isCompleted ? '今天的题答完了'
                : today ? `今日 ${today.score || 0} 分 · 正确率 ${(today.accuracy_rate || 0).toFixed(0)}%` : '答题得分,和同学一起进步'}
            </small>
          </div>
          <button
            type="button"
            className="eh-cp-rankpill"
            onClick={openBoard}
            aria-label={today?.rank ? `今日第 ${today.rank} 名,${today.score || 0} 分,看排行` : '看排行'}
          >
            🏅 {today?.rank ? <>第 <span className="eh-num">{today.rank}</span> · <span className="eh-num">{today.score || 0}</span></> : '排行'}
          </button>
        </div>
        {rankInfo && (
          <div className="eh-cp-tier" aria-label={`段位 ${rankInfo.tier_label},段位积分 ${rankInfo.rank_points}`}>
            <span className="eh-cp-tier-nm">{rankInfo.tier_emoji} {rankInfo.tier_label}</span>
            <div className="eh-bar eh-thin eh-grow"><i style={{ width: `${tierPct}%` }} /></div>
            <span className="eh-cp-tier-to">
              {rankInfo.next_tier ? <>离{rankInfo.next_tier.label}还差 <span className="eh-num">{toNext}</span></> : '已经是最高段位'}
            </span>
          </div>
        )}
      </header>

      <main className="eh-stage-body" aria-label="竞赛题目">
        {loading ? (
          <div className="eh-qcard eh-col eh-gap-16" aria-busy="true">
            <div className="eh-row eh-gap-8" style={{ justifyContent: 'center' }}>
              <div className="eh-skel" style={{ width: 64, height: 26 }} />
              <div className="eh-skel" style={{ width: 48, height: 26 }} />
            </div>
            <div className="eh-skel" style={{ width: '60%', height: 34, margin: '6px auto' }} />
            <div className="eh-cp-skelopts">
              {[0, 1, 2, 3].map((i) => <div key={i} className="eh-skel" style={{ height: 58 }} />)}
            </div>
            <p className="eh-cp-hint">正在出题…</p>
          </div>
        ) : isCompleted ? (
          <article className="eh-qcard eh-col eh-gap-12 eh-cp-done eh-fade">
            <img src="/eh/art/pl-competition.webp" alt="" />
            <h2 className="eh-h2">这一轮完成了</h2>
            <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>今天能答的题都答完了,休息一下再继续挑战。</p>
            {today && (
              <>
                <div className="eh-stat3">
                  <div className="eh-stat"><div className="eh-v eh-c-orange">{today.score || 0}</div><div className="eh-k">今日积分</div></div>
                  <div className="eh-stat"><div className="eh-v">{today.questions_answered || 0}</div><div className="eh-k">答了几题</div></div>
                  <div className="eh-stat"><div className="eh-v">{(today.accuracy_rate || 0).toFixed(0)}%</div><div className="eh-k">正确率</div></div>
                </div>
                <div className="eh-row eh-gap-8 eh-wrap" style={{ justifyContent: 'center' }}>
                  {today.rank ? <span className="eh-chip eh-navy">今日第 {today.rank} 名</span> : null}
                  <span className="eh-chip eh-orange">最高连击 {today.max_combo || 0}</span>
                </div>
              </>
            )}
          </article>
        ) : loadError ? (
          <div className="eh-qcard">
            <EhState
              kind="error"
              title="题目暂时没加载出来"
              desc={loadError}
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => void loadQuestion()}><EhIcon name="refresh" />重新加载</button>}
            />
          </div>
        ) : currentQuestion ? (
          <article key={currentQuestion.id} className="eh-qcard eh-col eh-gap-16 eh-fade eh-cp-q" aria-label={QUESTION_TYPE_LABEL[currentQuestion.question_type]}>
            {renderQuestion(currentQuestion)}
          </article>
        ) : null}
      </main>

      {!loading && (isCompleted || (currentQuestion && !loadError)) && (
        <div className={`eh-stage-dock ${showFeedback ? 'eh-cp-dock-fb' : ''}`} ref={dockRef}>
          {isCompleted ? (
            <div className="eh-row eh-gap-8">
              <button type="button" className="eh-btn eh-btn-ghost" style={{ flex: 'none' }} onClick={() => navigate('/student/dashboard')}>返回首页</button>
              <button
                type="button"
                className="eh-btn eh-btn-primary eh-grow eh-lg"
                onClick={() => {
                  setIsCompleted(false);
                  void loadQuestion();
                }}
              >
                再来一轮
              </button>
            </div>
          ) : showFeedback && feedbackData ? (
            renderFeedback(feedbackData)
          ) : (
            <div className="eh-col eh-gap-4">
              <div className="eh-row eh-gap-8">
                <button
                  type="button"
                  className="eh-btn eh-btn-ghost"
                  style={{ flex: 'none' }}
                  onClick={() => void loadQuestion()}
                  disabled={isSubmitting}
                >
                  换一道题
                </button>
                {textAnswer ? (
                  <button
                    type="button"
                    className="eh-btn eh-btn-primary eh-grow eh-lg"
                    onClick={submitText}
                    disabled={!userAnswer.trim() || isSubmitting}
                  >
                    {isSubmitting ? '正在交…' : <>提交<span className="eh-kbd eh-cp-kbd-d">↵</span></>}
                  </button>
                ) : (
                  <div className="eh-grow eh-cp-dockhint">
                    {isSubmitting ? '正在交…' : '点一个选项就交了'}
                  </div>
                )}
              </div>
              <div className="eh-cp-dockfoot">
                {textAnswer ? '写好按回车也能交 · ' : '电脑上按 1–4 或 A–D 直接选 · '}只有第一次作答算分
                <button type="button" className="eh-cp-boardlink" onClick={openBoard}>看排行 ›</button>
              </div>
            </div>
          )}
        </div>
      )}

      {boardOpen && <div className="eh-cp-scrim" aria-hidden="true" onClick={() => setBoardOpen(false)} />}
      <aside
        ref={boardRef}
        className="eh-stage-side eh-cp-side"
        aria-label="实时排行"
        role={boardOpen ? 'dialog' : undefined}
        aria-modal={boardOpen ? true : undefined}
        tabIndex={boardOpen ? -1 : undefined}
      >
        <div className="eh-cp-grab" aria-hidden="true" />
        <LiveLeaderboard token={token} seasonId={1} titleRef={boardTitleRef} />
        {(today || rankInfo) && (
          <section className="eh-side-card eh-cp-todaycard" aria-label="我今天的成绩">
            <h3>我今天 {today?.rank ? <small>今日第 {today.rank} 名</small> : null}</h3>
            {today && (
              <div className="eh-cp-today3">
                <div><div className="eh-v eh-num">{today.score || 0}</div><div className="eh-k">今日积分</div></div>
                <div><div className="eh-v eh-num">{(today.accuracy_rate || 0).toFixed(0)}%</div><div className="eh-k">正确率</div></div>
                <div><div className="eh-v eh-num">{today.max_combo || 0}</div><div className="eh-k">最高连击</div></div>
              </div>
            )}
            {rankInfo && (
              <p className="eh-t-sm eh-muted" style={{ margin: today ? '10px 0 0' : 0 }}>
                {rankInfo.tier_emoji} {rankInfo.tier_label} · 段位积分 <b className="eh-num" style={{ color: 'var(--ink)' }}>{rankInfo.rank_points}</b>
                {rankInfo.next_tier ? ` · 离${rankInfo.next_tier.label}还差 ${toNext}` : ''}
              </p>
            )}
          </section>
        )}
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-cp-backbtn" onClick={() => setBoardOpen(false)}>回去答题</button>
      </aside>

      <EhSheet open={exitOpen} onClose={() => setExitOpen(false)} title="结束这一轮吗?">
        <div className="eh-row eh-gap-12">
          <img src="/eh/art/result-retry.webp" alt="" className="eh-cp-exitart" />
          <div>
            <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>
              {today ? `今天的 ${today.score || 0} 分已经记下了,名次照常算。` : '答过的题都已经记下了,名次照常算。'}
            </p>
          </div>
        </div>
        <button type="button" data-autofocus className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={() => setExitOpen(false)}>接着答题</button>
        <button type="button" className="eh-btn eh-btn-text eh-block" disabled={isSubmitting} onClick={() => goBack()}>
          {isSubmitting ? '正在交这一题…' : '结束竞赛'}
        </button>
      </EhSheet>

      {/* 实时通知 */}
      <RankNotification />
    </div>
  );
};

export default CompetitionLearning;
