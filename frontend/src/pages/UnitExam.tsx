import { useState, useEffect, useRef, useCallback, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import {
  generateExam, submitExam,
  type ExamData, type ExamAnswerItem, type ExamQuestion,
  EXAM_TYPE_LABELS,
} from '../api/unitExam';
import { API_BASE_URL } from '../config/env';
import { toast } from '../components/Toast';
import usePresence from '../hooks/usePresence';
import useStudyTimeReporter from '../hooks/useStudyTimeReporter';
import { usePreventCopy } from '../hooks/usePreventCopy';
import { imeSafeInputProps } from '../utils/noSuggestInput';
import { getErrorMessage } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import '../styles/pages/exam.css';

/*
 * 单元考试(/student/units/:unitId/exam),「折纸课桌」学习舞台版。
 * 出卷 / 计时 / 存答案 / 交卷 / 跳成绩页的逻辑和改版前一样(答案只在服务器,交卷靠签名的 exam_id,一份卷只交一次);
 * 这一版只换样子和交互:
 * - 舞台外壳: 左上 ✕(答过题先问一句)/ 中间哪个单元 / 右边第几题;三步「答题 › 交卷 › 看成绩」
 * - 手机上答题卡收进底部弹层(dock 左边那个按钮),电脑(≥1100)常驻右边侧栏
 * - 键盘: 选择题 1–4 / A–D 选;回车 = 底部主按钮;Esc = 退出(先问)。按住不连发、输入法组字时回车不算
 * - 防误跳: 换题后 350ms 内、手机键盘弹起把版面挤动后 350ms 内的点选不算(选了 0.4 秒后自动跳题,手指还停在原处)
 */

type ExamPhase = 'start' | 'testing' | 'submitting';

const isInputQuestion = (type: string) => (
  type === 'listening' || type === 'spelling' || type === 'sentence_fill'
);
const isChoiceQuestion = (type: string) => type === 'en_to_cn' || type === 'cn_to_en';

/** 题型 → 卡纸颜色(和开始页的题型列表同一套) */
const TYPE_TONE: Record<string, string> = {
  en_to_cn: 'orange', cn_to_en: 'orange', listening: 'sky', spelling: 'navy', sentence_fill: 'green',
};
const TYPE_ASK: Record<string, string> = {
  en_to_cn: '选出它的中文意思',
  cn_to_en: '选出它的英文',
  listening: '听发音,写出单词',
  spelling: '根据中文写出单词',
  sentence_fill: '把句子里缺的词填上',
};

/** 选择题之后多久自动跳题(和改版前一样) */
const AUTO_NEXT_MS = 400;
/** 防误跳窗口(和分类学习的 isAccidentalTap 同口径) */
const ACCIDENTAL_MS = 350;

const ClockIco = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9.5 2.5h5" />
  </svg>
);
const SheetIco = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" fill="currentColor" fillOpacity=".25" />
  </svg>
);

/** 「第 7、13 题」;太多就写前几个 + 等 N 题 */
const listQuestionNumbers = (indexes: number[], max = 5) => {
  const shown = indexes.slice(0, max).map((i) => i + 1).join('、');
  return indexes.length > max ? `第 ${shown} 等 ${indexes.length} 题` : `第 ${shown} 题`;
};

/** 例句填空: 把句子里的 ______ 换成一个空,孩子打的字边打边出现在空里 */
const renderSentence = (prompt: string, typed: string) => {
  const parts = prompt.split(/_{2,}/);
  return parts.map((part, i) => (
    <span key={i}>
      {part}
      {i < parts.length - 1 && (
        <span className={`eh-ex-gap ${typed.trim() ? 'eh-ex-gap-on' : ''}`}>{typed.trim() || ' '}</span>
      )}
    </span>
  ));
};

const UnitExam = () => {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const { unitId } = useParams<{ unitId: string }>();
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');

  const [phase, setPhase] = useState<ExamPhase>('start');
  const [examData, setExamData] = useState<ExamData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // 出卷被拒的 HTTP 状态(403 = 这个单元还没开 → 画「锁着」,不给「重新出题」)。只管显示
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Map<number, string>>(new Map());
  const [timeLeft, setTimeLeft] = useState(900);
  const [startTime, setStartTime] = useState(0);
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);
  // 新设计的两个弹层: 手机上的答题卡、退出前问一句(原来是浏览器自带的 confirm 框)
  const [showSheet, setShowSheet] = useState(false);
  const [showExitDialog, setShowExitDialog] = useState(false);

  // 单元考试此前一秒都不进学习日历(考 15 分钟教师端显示 0 分钟)。
  // 交卷后跳走,靠卸载补尾巴结算即可。
  useStudyTimeReporter();

  // 实时课堂:考试中也上报在线状态(考试切屏更要盯)
  usePresence({
    unitId: unitId ? parseInt(unitId) : undefined,
    unitName: examData?.unit_name ? `${examData.unit_name}(考试)` : '考试中',
    idle: false,  // 考试页有倒计时,不做无操作判定
    enabled: phase === 'testing',
  });

  // 听写播放次数
  const [playCount, setPlayCount] = useState(0);
  // 只管显示: 喇叭正在响(画波纹)/ 这次没放出来(写一句「再点一下」;没放出来不算次数,和原来一样)
  const [speaking, setSpeaking] = useState(false);
  const [audioFailed, setAudioFailed] = useState(false);

  // 输入框
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const handleSubmitRef = useRef<() => void>(() => {});
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // 防误跳: 换题那一刻 / 手机键盘弹起挤动版面那一刻
  const questionShownAt = useRef(0);
  const lastViewportShiftAt = useRef(0);

  // 加载试卷
  useEffect(() => {
    if (unitId) loadExam(parseInt(unitId));
  }, [unitId]);

  const loadExam = async (id: number) => {
    try {
      setLoading(true);
      const data = await generateExam(id);
      setExamData(data);
      setTimeLeft(data.time_limit);
    } catch (err: unknown) {
      setError(getErrorMessage(err, '加载试卷失败'));
      setErrorStatus((err as { response?: { status?: number } })?.response?.status ?? null);
    } finally {
      setLoading(false);
    }
  };

  // 倒计时
  useEffect(() => {
    if (phase !== 'testing') return;
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          handleSubmitRef.current();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };

  const currentQuestion = examData?.questions[currentIndex];

  // 切换题目时重置状态
  useEffect(() => {
    setPlayCount(0);
    const existing = currentQuestion ? answers.get(currentQuestion.id) : '';
    setInputValue(existing || '');
    if (currentQuestion && ['listening', 'spelling', 'sentence_fill'].includes(currentQuestion.type)) {
      setTimeout(() => inputRef.current?.focus(), 350);
    }
  }, [currentIndex]);

  // 只管显示和防误跳: 换题记一下时间,喇叭状态清掉
  useEffect(() => {
    questionShownAt.current = Date.now();
    setSpeaking(false);
    setAudioFailed(false);
  }, [currentIndex, phase]);

  // 手机键盘弹起 / 收起会把底部按钮挤到手指底下,这一下的点击不算
  useEffect(() => {
    const vv = window.visualViewport;
    const onShift = () => { lastViewportShiftAt.current = Date.now(); };
    vv?.addEventListener('resize', onShift);
    window.addEventListener('resize', onShift);
    return () => {
      vv?.removeEventListener('resize', onShift);
      window.removeEventListener('resize', onShift);
    };
  }, []);

  // 离开页面时别让听写的声音接着响
  useEffect(() => {
    const ref = audioRef;
    return () => { ref.current?.pause(); };
  }, []);

  // 弹层的关闭函数要稳定(EhSheet 的焦点 effect 依赖它;计时器每秒重画一次,不稳定会让焦点每秒跳一下)
  const closeSheet = useCallback(() => setShowSheet(false), []);
  const closeSubmitDialog = useCallback(() => setShowSubmitDialog(false), []);
  const closeExitDialog = useCallback(() => setShowExitDialog(false), []);

  const isAccidentalTap = () =>
    Date.now() - questionShownAt.current < ACCIDENTAL_MS ||
    Date.now() - lastViewportShiftAt.current < ACCIDENTAL_MS;

  // 保存当前输入题的答案
  const saveInputAnswer = useCallback(() => {
    if (!currentQuestion) return;
    if (isInputQuestion(currentQuestion.type)) {
      setAnswers(prev => {
        const next = new Map(prev);
        const answer = inputValue.trim();
        if (answer) {
          next.set(currentQuestion.id, answer);
        } else {
          next.delete(currentQuestion.id);
        }
        return next;
      });
    }
  }, [currentQuestion, inputValue]);

  // 选择题选择
  const handleSelectOption = (option: string) => {
    if (!currentQuestion) return;
    setAnswers(prev => new Map(prev).set(currentQuestion.id, option));
    // 自动跳下一题
    setTimeout(() => {
      if (currentIndex < (examData?.questions.length || 0) - 1) {
        setCurrentIndex(currentIndex + 1);
      }
    }, AUTO_NEXT_MS);
  };

  // 输入题下一题
  const handleInputNext = () => {
    saveInputAnswer();
    if (currentIndex < (examData?.questions.length || 0) - 1) {
      setCurrentIndex(currentIndex + 1);
    }
  };

  // 听写题播放（通过 word_id，不泄露答案）
  const playListeningAudio = useCallback(() => {
    if (!currentQuestion || playCount >= 3) return;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    const url = `${API_BASE_URL}/pronunciation/edge-tts?word_id=${currentQuestion.word_id}`;
    const audio = new Audio(url);
    audioRef.current = audio;
    // 只管显示: 响着的时候喇叭有波纹
    audio.onplaying = () => setSpeaking(true);
    audio.onended = () => setSpeaking(false);
    audio.onpause = () => setSpeaking(false);
    setAudioFailed(false);
    audio.play()
      .then(() => setPlayCount(prev => prev + 1))
      .catch((err) => {
        console.error(err);
        setSpeaking(false);
        setAudioFailed(true);
      });
  }, [currentQuestion, playCount]);

  // 提交考试
  const handleSubmit = async () => {
    if (!examData || phase === 'submitting') return;
    saveInputAnswer();
    setShowSubmitDialog(false);
    setShowSheet(false);
    setShowExitDialog(false);
    setPhase('submitting');

    const answerList: ExamAnswerItem[] = [];
    // 确保输入题的最新值也被保存
    const finalAnswers = new Map(answers);
    if (currentQuestion && isInputQuestion(currentQuestion.type)) {
      if (inputValue.trim()) {
        finalAnswers.set(currentQuestion.id, inputValue.trim());
      } else {
        finalAnswers.delete(currentQuestion.id);
      }
    }

    for (const q of examData.questions) {
      answerList.push({
        question_id: q.id,
        answer: finalAnswers.get(q.id) || '',
      });
    }

    try {
      const timeSpent = Math.floor((Date.now() - startTime) / 1000);
      const result = await submitExam(examData.exam_id, answerList, timeSpent);
      // 跳转到成绩页。unitName / prompts 只给成绩卡和逐题回顾显示用(题面,不含答案);
      // 成绩页没有它们照样能看(老的跳转只带 result / unitId)
      const prompts: Record<number, { p?: string; h?: string }> = {};
      for (const q of examData.questions) prompts[q.id] = { p: q.prompt, h: q.hint };
      navigate(`/student/exam/result/${result.paper_id}`, {
        state: { result, unitId, unitName: examData.unit_name, prompts },
      });
    } catch (err: unknown) {
      console.error('提交失败:', err);
      const msg = getErrorMessage(err, '提交失败，请重试');
      toast.error(msg);
      setPhase('testing');
    }
  };
  handleSubmitRef.current = () => { void handleSubmit(); };

  // 开始考试
  const handleStart = () => {
    setPhase('testing');
    setStartTime(Date.now());
    setCurrentIndex(0);
  };

  // 退出: 答过题先问一句(原来是浏览器自带的 confirm 框,现在是底部弹层);没答过直接走
  const handleExit = () => {
    if (phase === 'testing' && answers.size > 0) {
      setShowExitDialog(true);
      return;
    }
    goBack();
  };

  const retryLoad = () => {
    if (!unitId) return;
    setError('');
    setErrorStatus(null);
    void loadExam(parseInt(unitId));
  };

  // ===== 答题页要用的几个数(和改版前同一套算法) =====
  const questions = examData?.questions ?? [];
  const totalQuestions = questions.length;
  const currentDraftQuestionId = currentQuestion
    && isInputQuestion(currentQuestion.type)
    && inputValue.trim()
    && !answers.has(currentQuestion.id)
      ? currentQuestion.id
      : null;
  const answeredCount = answers.size + (currentDraftQuestionId ? 1 : 0);
  const unansweredIndexes = questions.reduce<number[]>((indexes, question, index) => {
    if (!answers.has(question.id) && question.id !== currentDraftQuestionId) indexes.push(index);
    return indexes;
  }, []);
  const unansweredCount = unansweredIndexes.length;
  const isUrgent = timeLeft <= 60;
  const isLast = currentIndex >= totalQuestions - 1;

  const goToQuestion = (index: number) => {
    saveInputAnswer();
    setCurrentIndex(index);
  };

  const requestSubmit = () => {
    saveInputAnswer();
    setShowSheet(false);
    setShowSubmitDialog(true);
  };

  // 底部主按钮: 不是最后一题 → 下一题(写的题先保存);最后一题 → 交卷(先问一句)
  const dockAction = () => {
    if (!currentQuestion || phase !== 'testing') return;
    if (isLast) { requestSubmit(); return; }
    if (isAccidentalTap()) return;
    if (isInputQuestion(currentQuestion.type)) handleInputNext();
    else goToQuestion(currentIndex + 1);
  };

  const pickOption = (opt: string) => {
    if (phase !== 'testing') return;
    if (isAccidentalTap()) return;
    handleSelectOption(opt);
  };

  // 「再检查一下」: 关掉交卷确认;手机上(没有右边侧栏)顺手打开答题卡
  const backToCheck = () => {
    setShowSubmitDialog(false);
    if (unansweredCount > 0 && !window.matchMedia('(min-width: 1100px)').matches) setShowSheet(true);
  };

  // 最后 1 分钟只提醒一次(给读屏;屏幕上计时本来就变红)
  const [urgentSaid, setUrgentSaid] = useState(false);
  useEffect(() => {
    if (phase === 'testing' && isUrgent && timeLeft > 0 && !urgentSaid) setUrgentSaid(true);
  }, [phase, isUrgent, timeLeft, urgentSaid]);

  // ===== 键盘(走 ref 拿最新的处理函数,监听只挂一次) =====
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (e.repeat || e.isComposing || e.keyCode === 229) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (phase === 'submitting') return; // 交卷路上不认任何键(Esc 会把页面带走)
    if (showSheet || showSubmitDialog || showExitDialog) return; // 弹层开着只认弹层里的键(Esc 弹层自己管)
    if (!examData || loading || error) return;
    const target = e.target as HTMLElement | null;
    const inField = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
    const onButton = !!target && !!target.closest('button, a, [role="button"]');

    if (e.key === 'Escape') { e.preventDefault(); handleExit(); return; }
    if (inField) return; // 输入框里的回车由输入框自己管(保存并下一题)

    if (phase === 'start') {
      if (e.key === 'Enter' && !onButton) { e.preventDefault(); handleStart(); }
      return;
    }
    if (phase !== 'testing' || !currentQuestion) return;

    if (e.key === 'Enter') {
      if (onButton) return; // 焦点在按钮上时回车会自己点那个按钮,别再点一遍主按钮
      e.preventDefault();
      dockAction();
      return;
    }
    if (isChoiceQuestion(currentQuestion.type) && currentQuestion.options) {
      const k = e.key.toLowerCase();
      const idx = '1234'.indexOf(k) >= 0 ? '1234'.indexOf(k) : 'abcd'.indexOf(k);
      if (idx >= 0 && idx < currentQuestion.options.length) {
        e.preventDefault();
        pickOption(currentQuestion.options[idx]);
      }
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // 输入框里的回车: 保存并下一题。按住不连跳、输入法组字时的回车不算
  const onInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    if (e.repeat || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    handleInputNext();
  };

  // ===== 画面 =====
  const unitTitle = examData ? `${examData.unit_name} · 单元考试` : '单元考试';

  const renderTop = (count: string, closeAction: () => void) => {
    const answeredPct = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;
    const testing = phase !== 'start' && !!examData && !loading && !error;
    return (
      <header className="eh-stage-top">
        <div className="eh-line1">
          <button type="button" className="eh-icon-btn" aria-label="退出考试" onClick={closeAction}><EhIcon name="close" /></button>
          <div className="eh-where eh-trunc">{unitTitle}</div>
          <div className="eh-count eh-num">{count}</div>
        </div>
        <div className="eh-steps" aria-label="单元考试三步:答题、交卷、看成绩">
          <div className={`eh-s ${testing ? 'eh-now' : ''}`}>
            <i><b style={{ width: testing ? `${answeredPct}%` : 0 }} /></i>
            <span>{testing ? `答题 · 已答 ${answeredCount}` : '答题'}</span>
          </div>
          <div className={`eh-s ${phase === 'submitting' ? 'eh-now' : ''}`}><i><b style={{ width: phase === 'submitting' ? '60%' : 0 }} /></i><span>交卷</span></div>
          <div className="eh-s"><i><b /></i><span>看成绩</span></div>
        </div>
      </header>
    );
  };

  if (loading) {
    return (
      <div className="eh-root eh-stage eh-ex no-select" aria-busy="true" aria-label="正在生成单元考试">
        {renderTop('', () => goBack())}
        <main className="eh-stage-body">
          <div className="eh-qcard eh-col eh-gap-16">
            <div className="eh-row eh-gap-12">
              <div className="eh-skel" style={{ width: 88, height: 88, borderRadius: 22, flex: 'none' }} />
              <div className="eh-col eh-grow eh-gap-8">
                <div className="eh-skel" style={{ height: 26, width: '72%' }} />
                <div className="eh-skel" style={{ height: 14, width: '92%' }} />
              </div>
            </div>
            <div className="eh-stat3">{[0, 1, 2].map((i) => <div key={i} className="eh-skel" style={{ height: 64 }} />)}</div>
            {[0, 1, 2, 3].map((i) => <div key={i} className="eh-skel" style={{ height: 36 }} />)}
          </div>
          <p className="eh-t-sm eh-muted eh-center" role="status" style={{ margin: 0 }}>正在用这个单元的词出一份卷子…</p>
        </main>
        <div className="eh-stage-dock"><div className="eh-skel" style={{ height: 58 }} /></div>
      </div>
    );
  }

  if (error || !examData) {
    const locked = errorStatus === 403;
    return (
      <div className="eh-root eh-stage eh-ex no-select">
        {renderTop('', () => goBack())}
        <main className="eh-stage-body">
          <div className="eh-qcard eh-fade">
            <EhState
              kind={locked ? 'locked' : 'error'}
              title={locked ? '这个单元现在还不能考' : '卷子没出来'}
              desc={error || '请稍后重试'}
              action={(
                <>
                  <button type="button" className="eh-btn eh-btn-ghost" onClick={() => goBack()}>回到单元</button>
                  {!locked && <button type="button" className="eh-btn eh-btn-primary" onClick={retryLoad}>重新出题</button>}
                </>
              )}
            />
          </div>
        </main>
      </div>
    );
  }

  // 开始页
  if (phase === 'start') {
    const typeCount = (types: string[]) => examData.questions.filter((q) => types.includes(q.type)).length;
    const scores = examData.questions.map((q) => q.score);
    const minScore = scores.length ? Math.min(...scores) : 0;
    const maxScore = scores.length ? Math.max(...scores) : 0;
    const scoreText = minScore === maxScore ? `${minScore}` : `${minScore}–${maxScore}`;
    const types = [
      { key: 'choice', ico: '🔤', tone: 'orange', name: '选择题', desc: '看英文选中文、看中文选英文', n: typeCount(['en_to_cn', 'cn_to_en']) },
      { key: 'listening', ico: '🎧', tone: 'sky', name: '听音写词', desc: '每题最多听 3 次', n: typeCount(['listening']) },
      { key: 'spelling', ico: '✍️', tone: 'navy', name: '看中文写词', desc: '给首字母和字母个数', n: typeCount(['spelling']) },
      { key: 'sentence', ico: '📝', tone: 'green', name: '句子填空', desc: '把例句里缺的词填上', n: typeCount(['sentence_fill']) },
    ].filter((t) => t.n > 0);
    return (
      <div className="eh-root eh-stage eh-ex no-select">
        {renderTop(`${examData.question_count} 题`, handleExit)}
        <main className="eh-stage-body">
          <article className="eh-qcard eh-col eh-gap-16 eh-fade eh-ex-start">
            <div className="eh-row eh-gap-12">
              <img src="/eh/art/exam.webp" alt="" className="eh-ex-start-art" />
              <div className="eh-grow">
                <h1 className="eh-h1 eh-ex-start-title">{examData.unit_name}</h1>
                <p className="eh-t-sm eh-muted" style={{ margin: '4px 0 0' }}>单元考试 · 做一次单元检查,看看哪些词还要再巩固。</p>
              </div>
            </div>
            <div className="eh-stat3">
              <div className="eh-stat"><div className="eh-v">{examData.question_count}</div><div className="eh-k">题目</div></div>
              <div className="eh-stat"><div className="eh-v">{examData.total_score}</div><div className="eh-k">总分</div></div>
              <div className="eh-stat"><div className="eh-v">{Math.floor(examData.time_limit / 60)}</div><div className="eh-k">分钟</div></div>
            </div>
            <div className="eh-ex-types">
              {types.map((t) => (
                <div key={t.key} className="eh-ex-ty">
                  <span className={`eh-tile-ico eh-${t.tone}`} aria-hidden="true">{t.ico}</span>
                  <div className="eh-grow"><b>{t.name}</b><span className="eh-muted"> · {t.desc}</span></div>
                  <span className="eh-num eh-faint">{t.n} 题</span>
                </div>
              ))}
            </div>
            <ul className="eh-ex-rules">
              <li>每题 {scoreText} 分,满分 {examData.total_score}。选择题点了就跳到下一题,写的题按回车保存。</li>
              <li>可以跳着做,答题卡里能看到哪题还没答。时间到了会自动交卷。</li>
              <li>交了卷就不能改了。</li>
            </ul>
          </article>
        </main>
        <div className="eh-stage-dock">
          <div className="eh-row eh-gap-8">
            <button type="button" className="eh-btn eh-btn-ghost" style={{ flex: 'none' }} onClick={() => goBack()}>稍后再做</button>
            <button type="button" className="eh-btn eh-btn-primary eh-lg eh-grow" onClick={handleStart}>
              开始考试 <span className="eh-kbd eh-ex-kbd-d">↵</span>
            </button>
          </div>
        </div>
        <aside className="eh-stage-side" aria-label="考试说明">
          <div className="eh-side-card">
            <h3>键盘就能做</h3>
            <div className="eh-keys">
              <div><span className="eh-kbd">1</span>–<span className="eh-kbd">4</span> 选择题选 A–D</div>
              <div><span className="eh-kbd">↵</span> 写的题保存,到下一题</div>
              <div><span className="eh-kbd">Esc</span> 先不考了(答过题会先问一句)</div>
            </div>
          </div>
        </aside>
      </div>
    );
  }

  // ===== 答题页 =====
  const submitting = phase === 'submitting';
  const q = currentQuestion as ExamQuestion | undefined;
  const typeLabel = q ? (EXAM_TYPE_LABELS[q.type] || q.type) : '';
  const tone = q ? (TYPE_TONE[q.type] || 'orange') : 'orange';
  const hasAnswerNow = !!q && (isInputQuestion(q.type) ? !!inputValue.trim() : answers.has(q.id));

  const dockLabel = submitting
    ? (timeLeft === 0 ? '时间到了,正在交卷…' : '正在交卷…')
    : isLast
      ? '交卷'
      : q && isInputQuestion(q.type)
        ? (hasAnswerNow ? '保存,下一题' : '跳过,下一题')
        : (hasAnswerNow ? '下一题' : '跳过,下一题');

  const renderGrid = (afterPick?: () => void) => (
    <div className="eh-ex-qgrid">
      {questions.map((question, index) => {
        const isAnswered = answers.has(question.id) || question.id === currentDraftQuestionId;
        const isCurrent = index === currentIndex;
        const statusText = isCurrent ? '当前题' : isAnswered ? '已作答' : '未作答';
        return (
          <button
            key={question.id}
            type="button"
            onClick={() => { goToQuestion(index); afterPick?.(); }}
            className={`eh-ex-qn eh-num ${isCurrent ? 'eh-ex-cur' : isAnswered ? 'eh-ex-done' : ''}`}
            aria-label={`第 ${index + 1} 题，${statusText}`}
            aria-current={isCurrent ? 'step' : undefined}
            disabled={submitting}
          >
            {index + 1}
          </button>
        );
      })}
    </div>
  );

  const legend = (
    <div className="eh-legend" aria-label="答题状态图例" style={{ marginTop: 0 }}>
      <span><i style={{ background: 'var(--orange-btn)' }} />当前</span>
      <span><i style={{ background: 'var(--green-soft)' }} />已答</span>
      <span><i style={{ background: 'var(--paper-2)', boxShadow: 'inset 0 0 0 1.5px var(--line)' }} />没答</span>
    </div>
  );

  const leftover = (
    <div className={`eh-ex-left ${unansweredCount === 0 ? 'eh-ex-all' : ''}`} aria-live="polite">
      {unansweredCount > 0
        ? (unansweredCount <= 5
          ? `还有 ${unansweredCount} 道没答(${listQuestionNumbers(unansweredIndexes)}),交卷前看一眼`
          : `还有 ${unansweredCount} 道没答,交卷前看一眼`)
        : `${totalQuestions} 道都答完了,可以交卷了`}
    </div>
  );

  return (
    <div className="eh-root eh-stage eh-ex no-select" aria-busy={submitting || undefined}>
      {renderTop(`${currentIndex + 1}/${totalQuestions}`, handleExit)}

      <main className="eh-stage-body">
        {q && (
          <article key={q.id} className="eh-qcard eh-col eh-gap-12 eh-fade eh-ex-q" aria-label={`第 ${currentIndex + 1} 题,${typeLabel}`}>
            <div className="eh-ex-qhead">
              <span className={`eh-chip eh-${tone}`}>{typeLabel} · {q.score} 分</span>
              <span className={`eh-ex-clock eh-num ${isUrgent ? 'eh-ex-low' : ''}`} role="timer" aria-label={`还剩 ${formatTime(timeLeft)}`}>
                <ClockIco />{formatTime(timeLeft)}
              </span>
            </div>

            {/* 选择题（英译中 / 中译英） */}
            {isChoiceQuestion(q.type) && (
              <>
                <div className="eh-ex-prompt">
                  {q.type === 'en_to_cn'
                    ? <div className={`eh-bigword eh-ex-word ${(q.prompt || '').length > 12 ? 'eh-ex-long' : ''}`}>{q.prompt}</div>
                    : <div className="eh-ex-cn">{q.prompt}</div>}
                  <div className="eh-ex-ask">{TYPE_ASK[q.type]}</div>
                </div>
                <div className="eh-opts eh-two" role="group" aria-label="选项">
                  {q.options?.map((opt, i) => {
                    const isSelected = answers.get(q.id) === opt;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => pickOption(opt)}
                        className={`eh-opt ${isSelected ? 'eh-pick' : ''}`}
                        aria-pressed={isSelected}
                        disabled={submitting}
                      >
                        <span className="eh-letter">{String.fromCharCode(65 + i)}</span>
                        <span className={`eh-grow eh-ex-opt-text ${q.type === 'cn_to_en' ? 'eh-word' : ''}`}>{opt}</span>
                        <span className="eh-kbd eh-ex-kbd">{i + 1}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {/* 听写 */}
            {q.type === 'listening' && (
              <div className="eh-col eh-gap-8 eh-center eh-ex-listen">
                <div className="eh-ex-ask">{TYPE_ASK.listening}</div>
                <button
                  type="button"
                  onClick={playListeningAudio}
                  disabled={playCount >= 3 || submitting}
                  className={`eh-speak eh-lg eh-ex-speak ${speaking ? 'eh-ex-speaking' : ''}`}
                  aria-label={playCount >= 3 ? '3 次都听完了' : `播放听写发音,还能听 ${3 - playCount} 次`}
                >
                  <EhIcon name="speaker" />
                </button>
                <div className="eh-ex-plays" aria-hidden="true">
                  {[0, 1, 2].map((i) => <i key={i} className={i < playCount ? 'eh-ex-used' : ''} />)}
                </div>
                <div className={`eh-t-sm ${audioFailed ? 'eh-c-orange eh-b' : 'eh-muted'}`} aria-live="polite">
                  {audioFailed
                    ? '声音没放出来,再点一下喇叭(这次不算次数)'
                    : playCount >= 3
                      ? '3 次都听完了,凭印象写吧'
                      : playCount === 0 ? '点喇叭听发音,最多听 3 次' : `还能听 ${3 - playCount} 次`}
                </div>
                <input
                  ref={inputRef}
                  value={inputValue}
                  onChange={e => setInputValue(e.target.value)}
                  onKeyDown={onInputKeyDown}
                  placeholder="写下听到的单词"
                  className="eh-field eh-center eh-word eh-ex-input"
                  aria-label="输入你听到的单词"
                  disabled={submitting}
                  {...imeSafeInputProps()}
                />
              </div>
            )}

            {/* 拼写填空 */}
            {q.type === 'spelling' && (
              <div className="eh-col eh-gap-12 eh-center">
                <div className="eh-ex-prompt">
                  <div className="eh-ex-cn">{q.prompt}</div>
                  <div className="eh-ex-ask">{TYPE_ASK.spelling}</div>
                </div>
                <div className="eh-ex-hint">
                  提示 <span className="eh-ex-mono">{q.hint}</span>
                  <span className="eh-muted eh-ex-hint-n">({q.word_length} 个字母)</span>
                </div>
                <input
                  ref={inputRef}
                  value={inputValue}
                  onChange={e => setInputValue(e.target.value)}
                  onKeyDown={onInputKeyDown}
                  placeholder="写出完整单词"
                  maxLength={(q.word_length || 20) + 5}
                  className="eh-field eh-center eh-word eh-ex-input"
                  aria-label="输入完整单词"
                  disabled={submitting}
                  {...imeSafeInputProps()}
                />
                {!!q.word_length && inputValue.trim().length > 0 && (
                  <div className="eh-t-xs eh-faint eh-num" aria-live="polite">已写 {inputValue.trim().length} 个字母 / 一共 {q.word_length} 个</div>
                )}
              </div>
            )}

            {/* 例句填空 */}
            {q.type === 'sentence_fill' && (
              <div className="eh-col eh-gap-12 eh-center">
                <div className="eh-ex-ask">{TYPE_ASK.sentence_fill}</div>
                <div className="eh-ex-sentence">{renderSentence(q.prompt || '', inputValue)}</div>
                <div className="eh-ex-hint">提示:{q.hint}</div>
                <input
                  ref={inputRef}
                  value={inputValue}
                  onChange={e => setInputValue(e.target.value)}
                  onKeyDown={onInputKeyDown}
                  placeholder="填入单词"
                  className="eh-field eh-center eh-word eh-ex-input"
                  aria-label="填入正确单词"
                  disabled={submitting}
                  {...imeSafeInputProps()}
                />
              </div>
            )}
          </article>
        )}
        {urgentSaid && <span className="eh-ex-sr" role="status">只剩最后 1 分钟了,时间到会自动交卷</span>}
      </main>

      <div className="eh-stage-dock">
        <div className="eh-row eh-gap-8">
          <button
            type="button"
            className="eh-btn eh-btn-ghost eh-ex-sheet-btn"
            onClick={() => setShowSheet(true)}
            disabled={submitting}
            aria-label={`打开答题卡,已答 ${answeredCount} 题,共 ${totalQuestions} 题`}
          >
            <SheetIco /><span className="eh-num">{answeredCount}/{totalQuestions}</span>
          </button>
          <button
            type="button"
            className="eh-btn eh-btn-primary eh-lg eh-grow"
            onClick={dockAction}
            disabled={submitting}
          >
            {dockLabel}{!submitting && !isLast && <span className="eh-kbd eh-ex-kbd-d">↵</span>}
          </button>
        </div>
      </div>

      {/* 电脑: 答题卡常驻右边 */}
      <aside className="eh-stage-side" aria-labelledby="answer-sheet-title">
        <div className="eh-side-card eh-col eh-gap-12">
          <h3 id="answer-sheet-title" style={{ margin: 0 }}>答题卡 <small className="eh-num">已答 {answeredCount} / {totalQuestions}</small></h3>
          {legend}
          {renderGrid()}
          {leftover}
          {unansweredCount > 0 && (
            <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => goToQuestion(unansweredIndexes[0])} disabled={submitting}>
              去第 {unansweredIndexes[0] + 1} 题(第一道没答的)
            </button>
          )}
          {!isLast && (
            <button
              type="button"
              className={`eh-btn ${unansweredCount === 0 ? 'eh-btn-green' : 'eh-btn-ghost'}`}
              onClick={requestSubmit}
              disabled={submitting}
            >
              {submitting ? '正在交卷…' : '检查完了,交卷'}
            </button>
          )}
        </div>
        <div className="eh-side-card">
          <h3>键盘就能做</h3>
          <div className="eh-keys">
            <div><span className="eh-kbd">1</span>–<span className="eh-kbd">4</span> 或 <span className="eh-kbd">A</span>–<span className="eh-kbd">D</span> 选答案</div>
            <div><span className="eh-kbd">↵</span> 保存,到下一题</div>
            <div><span className="eh-kbd">Esc</span> 先不考了(会先问一句)</div>
          </div>
        </div>
      </aside>

      {/* 手机: 答题卡 */}
      <EhSheet
        open={showSheet}
        onClose={closeSheet}
        title={unansweredCount > 0 ? `答了 ${answeredCount} 道,还有 ${unansweredCount} 道没答` : `${totalQuestions} 道都答完了`}
      >
        <div className="eh-col eh-gap-12">
          {legend}
          {renderGrid(() => setShowSheet(false))}
          <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>点题号就跳过去。交了卷就不能改了。</p>
          <div className={unansweredCount > 0 ? 'eh-grid-2' : ''}>
            {unansweredCount > 0 && (
              <button type="button" className="eh-btn eh-btn-ghost" data-autofocus onClick={() => { goToQuestion(unansweredIndexes[0]); setShowSheet(false); }}>
                去第 {unansweredIndexes[0] + 1} 题
              </button>
            )}
            <button
              type="button"
              className={`eh-btn eh-btn-primary ${unansweredCount === 0 ? 'eh-block' : ''}`}
              onClick={requestSubmit}
            >
              交卷
            </button>
          </div>
        </div>
      </EhSheet>

      {/* 交卷确认 */}
      <EhSheet open={showSubmitDialog} onClose={closeSubmitDialog} title="交卷吗?" label="确认交卷">
        <div className="eh-col eh-gap-16">
          <div className="eh-row eh-gap-12">
            <img src="/eh/art/exam.webp" alt="" className="eh-ex-sheet-art" />
            <p className="eh-t-md eh-muted" style={{ margin: 0 }}>
              {unansweredCount > 0
                ? <>交了卷就不能改了。没答的题算 0 分:<b className="eh-c-yellow">{listQuestionNumbers(unansweredIndexes, 4)}</b>。</>
                : `${totalQuestions} 道都答完了。交了卷就不能改了。`}
            </p>
          </div>
          <div className="eh-grid-2">
            <div className="eh-stat"><div className="eh-v eh-c-green">{answeredCount}</div><div className="eh-k">答了</div></div>
            <div className="eh-stat">
              <div className={`eh-v ${unansweredCount > 0 ? 'eh-c-yellow' : 'eh-faint'}`}>{unansweredCount}</div>
              <div className="eh-k">还没答</div>
            </div>
          </div>
          <div className="eh-grid-2">
            <button type="button" className="eh-btn eh-btn-ghost" data-autofocus onClick={backToCheck}>再检查一下</button>
            <button type="button" className="eh-btn eh-btn-primary" onClick={() => void handleSubmit()} disabled={submitting}>交卷</button>
          </div>
        </div>
      </EhSheet>

      {/* 退出确认(原来是浏览器自带的确认框) */}
      <EhSheet open={showExitDialog} onClose={closeExitDialog} title="退出考试吗?" label="确认退出考试">
        <div className="eh-col eh-gap-16">
          <div className="eh-row eh-gap-12">
            <img src="/eh/art/result-retry.webp" alt="" className="eh-ex-sheet-art" />
            <p className="eh-t-md eh-muted" style={{ margin: 0 }}>
              还没交卷,已经答的 <b className="eh-num">{answeredCount}</b> 道不会保留。下次进来会重新出一份卷子。
            </p>
          </div>
          <div className="eh-col eh-gap-4">
            <button type="button" className="eh-btn eh-btn-primary eh-block" data-autofocus onClick={() => setShowExitDialog(false)}>接着考</button>
            <button type="button" className="eh-btn eh-btn-text eh-block" onClick={() => { setShowExitDialog(false); goBack(); }}>先退出</button>
          </div>
        </div>
      </EhSheet>
    </div>
  );
};

export default UnitExam;
