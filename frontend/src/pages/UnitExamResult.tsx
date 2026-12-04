import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { getExamAIAnalysis, type ExamResult, type AIAnalysis, type ExamDetail, EXAM_TYPE_LABELS } from '../api/unitExam';
import { API_BASE_URL } from '../config/env';
import { reportChildName } from '../utils/learningReport';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import ShareImageDialog from '../components/report/ShareImageDialog';
import ExamCert, { type ExamCertFact } from '../components/unitExam/ExamCert';
import { drawExamCert } from '../components/unitExam/drawExamCert';
import '../styles/pages/exam.css';

/*
 * 单元考试成绩(/student/exam/result/:paperId),「折纸课桌」结算页版。
 * 数据和改版前一样: 成绩来自交卷页跳过来时带的 result(不另调接口);学习建议点了才去取(那个接口要调 AI)。
 * 这一版: 上面一张能拍给家长的成绩卡(A / B / C 级才出;D 级不出,只鼓励 + 差几题)、
 * 「保存成绩卡」(网页现画一张同样的图)/「全屏拍照」、各题型、逐题回顾默认只看错的、学习建议。
 */

const GRADE_CONFIG: Record<string, { art: string; text: string }> = {
  A: { art: '/eh/art/result-choice-great.webp', text: '太棒了' },
  B: { art: '/eh/art/result-choice-good.webp',  text: '很不错' },
  C: { art: '/eh/art/result-choice-good.webp',  text: '继续加油' },
  D: { art: '/eh/art/result-choice-retry.webp', text: '需要多练习' },
};

/** 下一级要的正确率(和后端 submit_exam 判等级同一组数: A ≥90 / B ≥80 / C ≥60): 用来写「再对 N 题就是 X 级」 */
const NEXT_GRADE: Record<string, [string, number]> = { B: ['A', 90], C: ['B', 80], D: ['C', 60] };

/** 交卷页带过来的题面(不含答案): 逐题回顾里写「哪道题」 */
type PromptMap = Record<number, { p?: string; h?: string }>;

/** 交卷页 navigate 带过来的 state */
interface ResultNavState {
  result?: ExamResult;
  unitId?: string;
  unitName?: string;
  prompts?: PromptMap;
}

const isChoice = (type: string) => type === 'en_to_cn' || type === 'cn_to_en';
const isEnglishAnswer = (type: string) => type !== 'en_to_cn';

function needMore(correct: number, total: number, line: number): number | null {
  for (let c = correct + 1; c <= total; c += 1) {
    if (Math.round((c / total) * 1000) / 10 >= line) return c - correct;
  }
  return null;
}

const formatSpent = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** 分数从 0 数上来(约 1.2 秒);系统开了「减少动态效果」直接给最后的数 */
function useCountUp(target: number, run: boolean) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const animate = run && !reduce;
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!animate) return;
    let raf = 0;
    const start = performance.now() + 380; // 等成绩卡推上来、印章盖下去再数
    const dur = 1100;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / dur));
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, animate]);
  return animate ? v : target;
}

const UnitExamResult = () => {
  const { paperId } = useParams<{ paperId: string }>();
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const location = useLocation();

  const navState = (location.state ?? {}) as ResultNavState;
  const result = navState.result;
  const unitId = navState.unitId;
  // 只给显示用,老的跳转没有它们
  const unitName = navState.unitName;
  const prompts = navState.prompts;

  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysis | null>(null);
  const [loadingAI, setLoadingAI] = useState(false);
  const [aiError, setAIError] = useState('');
  const [showAI, setShowAI] = useState(false);

  // 新设计: 逐题回顾默认只看错的;全屏拍照;保存成绩卡
  const wrongTotal = result ? result.details.filter((d) => !d.is_correct).length : 0;
  const [reviewAll, setReviewAll] = useState(wrongTotal === 0);
  const [photo, setPhoto] = useState(false);
  const [hintGone, setHintGone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [now] = useState(() => new Date());
  const mountedAt = useRef(Date.now());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const photoBackRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // 出过错就停,等孩子点「再试一次」(不然失败后会一直自己重试)
    if (showAI && paperId && !aiAnalysis && !loadingAI && !aiError) {
      loadAIAnalysis(parseInt(paperId));
    }
  }, [showAI, paperId, aiAnalysis, loadingAI, aiError]);

  const loadAIAnalysis = async (id: number) => {
    try {
      setLoadingAI(true);
      setAIError('');
      const data = await getExamAIAnalysis(id);
      setAiAnalysis(data);
    } catch (err) {
      console.error('AI分析加载失败:', err);
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      setAIError(typeof detail === 'string' && detail.trim() ? detail : '学习建议暂时没有加载出来，请稍后重试。');
    } finally {
      setLoadingAI(false);
    }
  };

  const grade = result?.grade || 'D';
  const gradeInfo = GRADE_CONFIG[grade] || GRADE_CONFIG.D;
  const hasCert = !!result && grade !== 'D';
  const tone: 'great' | 'good' = grade === 'A' ? 'great' : 'good';
  const shownScore = useCountUp(result?.score ?? 0, hasCert);

  const name = useMemo(() => {
    try { return reportChildName(JSON.parse(localStorage.getItem('user') || 'null')); } catch { return ''; }
  }, []);
  const dateText = `${now.getMonth() + 1} 月 ${now.getDate()} 日 ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const what = unitName ? `${unitName} · 单元考试` : '单元考试';

  // 拍照模式: 提示 3 秒后自己消失(不留在照片里);Esc / 点任意处回去
  useEffect(() => {
    if (!photo) return;
    setHintGone(false);
    const t = window.setTimeout(() => setHintGone(true), 3000);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const prevFocus = document.activeElement as HTMLElement | null;
    photoBackRef.current?.focus();
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [photo]);

  useEffect(() => {
    const ref = audioRef;
    return () => { ref.current?.pause(); };
  }, []);

  const playWord = (wordId: number) => {
    audioRef.current?.pause();
    const audio = new Audio(`${API_BASE_URL}/pronunciation/edge-tts?word_id=${wordId}`);
    audioRef.current = audio;
    audio.play().catch(console.error);
  };

  const closeSave = useCallback(() => setSaving(false), []);

  const facts: ExamCertFact[] = result ? [
    { v: `${result.correct_count}/${result.total_questions}`, k: '答对' },
    { v: formatSpent(result.time_spent), k: '用时' },
    { v: `${Math.round(result.accuracy)}%`, k: '正确率' },
  ] : [];
  const typeNames = result ? Object.keys(result.type_stats).map((t) => EXAM_TYPE_LABELS[t] || t) : [];
  const foot = result ? `${result.total_questions} 道题 · ${typeNames.join('、')}` : '';

  const drawCert = useCallback(async (canvas: HTMLCanvasElement) => {
    if (!result) return;
    await drawExamCert(canvas, {
      tone, name, what, score: result.score, grade, gradeText: gradeInfo.text,
      facts, foot, date: dateText, mascot: gradeInfo.art,
    });
    // facts / foot 由 result 推出来,result 不变它们就不变
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, tone, name, what, grade, gradeInfo, dateText]);

  // 键盘: S 保存成绩卡;回车 = 底部主按钮;Esc 退出拍照
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (photo) {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPhoto(false); }
      return;
    }
    if (saving || !result) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if ((e.key === 's' || e.key === 'S') && hasCert) { e.preventDefault(); setSaving(true); return; }
    if (e.key === 'Enter') {
      if (target?.closest('button, a, [role="button"]')) return;
      // 交卷那一下的回车可能还按着,刚进来的 0.8 秒不认
      if (Date.now() - mountedAt.current < 800) return;
      e.preventDefault();
      navigate('/student/mistake-book');
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!result) {
    return (
      <main className="eh-root eh-stage eh-ex">
        <header className="eh-stage-top">
          <div className="eh-line1">
            <button type="button" className="eh-icon-btn" aria-label="返回" onClick={() => goBack()}><EhIcon name="back" /></button>
            <div className="eh-where">考试成绩</div>
            <div className="eh-count" />
          </div>
        </header>
        <div className="eh-stage-body">
          <div className="eh-qcard eh-fade">
            <EhState
              kind="error"
              title="没有找到这次考试成绩"
              desc="成绩页要交卷后直接打开才看得到;可能是页面地址已经过期了。回到单元以后,可以重新考一次。"
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => goBack()}>返回学习中心</button>}
            />
          </div>
        </div>
      </main>
    );
  }

  const wrongCount = result.total_questions - result.correct_count;
  const reviewWords = result.wrong_word_ids.length;
  const full = result.score >= result.max_score && wrongCount === 0;

  // 标题: 写下一步能做到的(再对几题到哪一级)
  const nextLine = NEXT_GRADE[grade];
  const need = nextLine ? needMore(result.correct_count, result.total_questions, nextLine[1]) : null;
  let headline: string;
  if (full) headline = '满分!一道都没错';
  else if (grade === 'A') headline = '太棒了,拿到 A 级';
  else if (nextLine && need) {
    headline = grade === 'D'
      ? `别灰心,再对 ${need} 题就到 C 级`
      : `${grade === 'B' ? '很不错' : '过了'},再对 ${need} 题就是 ${nextLine[0]} 级`;
  } else headline = gradeInfo.text;
  const subline = full
    ? '这个单元的词都记住了'
    : grade === 'D'
      ? `错的 ${wrongCount} 道题下面都列出来了,复习一遍再来考`
      : `错的 ${wrongCount} 道题下面都列出来了`;

  // 学习建议里有每个错词的中文: 听写那几题拿来补一句「(甜瓜)」
  const meaningOf = new Map<string, string>();
  aiAnalysis?.wrong_words.forEach((w) => {
    if (w.meaning) meaningOf.set(`${w.question_type}|${w.correct_answer}`, w.meaning);
  });

  // 同一个词在卷子里考了几种题型,接口会列好几遍;「重点复习」只列一次
  const seenWord = new Set<string>();
  const reviewChips = (aiAnalysis?.wrong_words ?? []).filter((w) => {
    const k = (w.word || w.correct_answer || '').trim().toLowerCase();
    if (!k || seenWord.has(k)) return false;
    seenWord.add(k);
    return true;
  });

  const certLabel = `成绩卡:${name ? `${name},` : ''}${what},${result.score} 分,${grade} 级,${gradeInfo.text}`;
  const shareText = `${name ? `${name} ` : ''}${what}:${result.score} 分(${grade} 级 · ${gradeInfo.text}),答对 ${result.correct_count}/${result.total_questions} 题,用时 ${Math.floor(result.time_spent / 60)} 分 ${result.time_spent % 60} 秒。—— 飞鹰AI英语`;

  const renderQuestion = (d: ExamDetail) => {
    const pr = prompts?.[d.question_id];
    if (d.type === 'listening') {
      return (
        <div className="eh-ex-qr-q eh-row eh-gap-8">
          听音写词
          {d.word_id && (
            <button type="button" className="eh-speak eh-sm" aria-label="再听这道题的发音" onClick={() => playWord(d.word_id as number)}>
              <EhIcon name="speaker" />
            </button>
          )}
        </div>
      );
    }
    if (!pr?.p) return null;
    if (d.type === 'en_to_cn') return <div className="eh-ex-qr-q"><span className="eh-word">{pr.p}</span> 的中文</div>;
    if (d.type === 'cn_to_en') return <div className="eh-ex-qr-q">「{pr.p}」的英文是?</div>;
    if (d.type === 'spelling') return <div className="eh-ex-qr-q">{pr.p} <span className="eh-ex-mono eh-faint">{pr.h}</span></div>;
    if (d.type === 'sentence_fill') return <div className="eh-ex-qr-q eh-word">{pr.p}{pr.h ? <span className="eh-faint eh-ex-qr-hint">({pr.h})</span> : null}</div>;
    return null;
  };

  const renderAnswer = (d: ExamDetail) => {
    const verb = isChoice(d.type) ? '你选了' : '你写的';
    const wordCls = isEnglishAnswer(d.type) ? 'eh-word' : '';
    const meaning = d.type === 'listening' ? meaningOf.get(`${d.type}|${d.correct_answer}`) : undefined;
    if (d.is_correct) return <div className="eh-ex-qr-ans">{verb} <b className={wordCls}>{d.user_answer}</b></div>;
    return (
      <div className="eh-ex-qr-ans">
        {verb} {d.user_answer ? <span className={`eh-strike ${wordCls}`}>{d.user_answer}</span> : <span className="eh-faint">(没答)</span>}
        {' · '}正确 <b className={wordCls}>{d.correct_answer}</b>{meaning ? `(${meaning})` : ''}
      </div>
    );
  };

  const certNode = (
    <ExamCert
      tone={tone} name={name} what={what}
      shownScore={photo ? undefined : shownScore} score={result.score}
      grade={grade} gradeText={gradeInfo.text}
      facts={facts} foot={foot} date={dateText} mascot={gradeInfo.art} label={certLabel}
    />
  );

  const shownDetails = result.details
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => reviewAll || !d.is_correct);

  return (
    <div className="eh-root eh-result eh-ex-result">
      <section className={`eh-result-hero eh-${hasCert ? tone : 'retry'}`} aria-label="这次的成绩">
        {hasCert && <div className="eh-confetti" />}
        <div className="eh-topline eh-ex-topline">
          <span style={{ width: 44 }} />
          <span className="eh-t-sm eh-b eh-trunc">{what}</span>
          <button type="button" className="eh-icon-btn" aria-label="关闭,回到单元" onClick={() => goBack()}><EhIcon name="close" /></button>
        </div>

        {hasCert ? certNode : (
          <div className="eh-ex-retry">
            <div className="eh-art eh-ex-art"><img src={gradeInfo.art} alt="" /></div>
            <div className="eh-score eh-num">{result.score}<small> 分</small></div>
            <div className="eh-ex-retry-facts eh-num">答对 {result.correct_count}/{result.total_questions} · 用时 {formatSpent(result.time_spent)}</div>
          </div>
        )}

        <div className="eh-ex-headline eh-fade">
          <h1 className="eh-h1">{headline}</h1>
          <p>{subline}</p>
        </div>
      </section>

      <div className="eh-body eh-ex-body">
        {hasCert && (
          <div className="eh-cert-share">
            <button type="button" className="eh-btn eh-btn-primary eh-lg" onClick={() => setSaving(true)}>
              保存成绩卡,发给家长 <span className="eh-kbd eh-ex-kbd-d">S</span>
            </button>
            <button type="button" className="eh-btn eh-btn-ghost eh-lg" onClick={() => setPhoto(true)} aria-label="全屏显示成绩卡,方便拍照">全屏拍照</button>
          </div>
        )}

        <section className="eh-card eh-pad" aria-labelledby="ex-types-title">
          <h2 className="eh-h2" id="ex-types-title">各题型表现</h2>
          <div className="eh-mt-12">
            {Object.entries(result.type_stats).map(([type, stat], idx) => {
              const pct = stat.total > 0 ? Math.round(stat.correct / stat.total * 100) : 0;
              return (
                <div key={type} className="eh-ex-tyrow">
                  <span>{EXAM_TYPE_LABELS[type] || type}</span>
                  <div className={`eh-bar ${pct === 100 ? '' : 'eh-sky'}`} role="img" aria-label={`${EXAM_TYPE_LABELS[type] || type} 答对 ${stat.correct} 题,共 ${stat.total} 题`}>
                    <i className="eh-ex-grow" style={{ width: `${pct}%`, animationDelay: `${0.25 + idx * 0.06}s` }} />
                  </div>
                  <span className="eh-ex-v eh-num">{stat.correct}/{stat.total}</span>
                </div>
              );
            })}
          </div>
          {Object.values(result.type_stats).some((s) => s.total > 0 && s.correct === s.total)
            && Object.values(result.type_stats).some((s) => s.correct < s.total) && (
            <p className="eh-t-xs eh-muted" style={{ margin: '10px 0 0' }}>橙色是全对的题型</p>
          )}
        </section>

        {/* 学习建议: 要调 AI,点了才去取(和改版前一样) */}
        <section className="eh-card eh-pad eh-col eh-gap-12" aria-labelledby="ex-ai-title" aria-busy={loadingAI || undefined}>
          <div className="eh-ex-aihead">
            <div className="eh-avatar" style={{ width: 36, height: 36 }}><img src="/tutor-avatar.jpg" alt="" /></div>
            <div className="eh-grow">
              <h2 className="eh-h2" id="ex-ai-title">学习建议</h2>
              <div className="eh-t-xs eh-muted">
                {loadingAI ? '正在看你的卷子…' : aiAnalysis ? '按你这张卷子整理的' : '看看错在哪类题、先复习哪几个词'}
              </div>
            </div>
          </div>

          {!showAI && (
            <button type="button" className="eh-btn eh-btn-ghost eh-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAI(true)}>
              整理学习建议
            </button>
          )}

          {showAI && loadingAI && (
            <div className="eh-col eh-gap-8" role="status" aria-label="正在整理学习建议">
              <div className="eh-skel" style={{ height: 14, width: '60%' }} />
              <div className="eh-skel" style={{ height: 14, width: '92%' }} />
              <div className="eh-skel" style={{ height: 14, width: '84%' }} />
              <div className="eh-skel" style={{ height: 14, width: '70%' }} />
            </div>
          )}

          {showAI && !loadingAI && aiError && (
            <div className="eh-col eh-gap-12" role="alert">
              <div className="eh-ex-errbox">
                <img src="/eh/art/error.webp" alt="" />
                <div className="eh-grow">
                  <div className="eh-h3">学习建议没加载出来</div>
                  <div className="eh-t-sm eh-muted">{aiError} 成绩已经存好了,不受影响。</div>
                </div>
              </div>
              <button type="button" className="eh-btn eh-btn-ghost eh-sm" style={{ alignSelf: 'flex-start' }} onClick={() => paperId && void loadAIAnalysis(Number(paperId))}>
                <EhIcon name="history" size={18} />再试一次
              </button>
            </div>
          )}

          {showAI && !loadingAI && !aiError && aiAnalysis && (
            <div className="eh-fade">
              {Object.keys(aiAnalysis.error_patterns).length > 0 && (
                <>
                  <div className="eh-ex-sub">错在哪类题</div>
                  <div className="eh-row eh-wrap eh-gap-6">
                    {Object.entries(aiAnalysis.error_patterns).map(([type, count]) => (
                      <span key={type} className="eh-chip">{type} · <span className="eh-num">{count}</span></span>
                    ))}
                  </div>
                </>
              )}
              {reviewChips.length > 0 && (
                <>
                  <div className="eh-ex-sub">重点复习这几个词</div>
                  <div className="eh-row eh-wrap eh-gap-6">
                    {reviewChips.map((w, i) => (
                      <span key={i} className="eh-chip eh-orange eh-ex-wchip"><b className="eh-word">{w.word}</b> {w.meaning}</span>
                    ))}
                  </div>
                </>
              )}
              {aiAnalysis.analysis.suggestions.length > 0 && (
                <>
                  <div className="eh-ex-sub">建议</div>
                  <ul className="eh-ex-tips">
                    {aiAnalysis.analysis.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </>
              )}
              {Object.keys(aiAnalysis.error_patterns).length === 0 && aiAnalysis.wrong_words.length === 0 && aiAnalysis.analysis.suggestions.length === 0 && (
                <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>这次没有要特别注意的地方,保持住!</p>
              )}
            </div>
          )}
        </section>

        <section className="eh-card eh-ex-review" aria-labelledby="ex-review-title">
          <div className="eh-ex-review-head">
            <h2 className="eh-h2" id="ex-review-title">逐题回顾</h2>
            {wrongTotal > 0 && (
              <div className="eh-pill-tabs eh-ex-tabs" role="group" aria-label="看哪些题">
                <button type="button" className={!reviewAll ? 'eh-on' : ''} aria-pressed={!reviewAll} onClick={() => setReviewAll(false)}>错的 {wrongTotal} 题</button>
                <button type="button" className={reviewAll ? 'eh-on' : ''} aria-pressed={reviewAll} onClick={() => setReviewAll(true)}>全部 {result.details.length} 题</button>
              </div>
            )}
          </div>
          {shownDetails.map(({ d, i }) => (
            <div key={d.question_id} className={`eh-ex-qr ${d.is_correct ? 'eh-ex-ok' : ''}`}>
              <div className="eh-col eh-gap-4" style={{ minWidth: 0 }}>
                <div className="eh-ex-qr-meta eh-num">第 {i + 1} 题 · {EXAM_TYPE_LABELS[d.type] || d.type} · {d.score}/{d.max_score} 分</div>
                {renderQuestion(d)}
              </div>
              <span className="eh-ex-mk" aria-label={d.is_correct ? '对' : '错'}>{d.is_correct ? '✓' : '✗'}</span>
              {renderAnswer(d)}
            </div>
          ))}
          <p className="eh-t-xs eh-muted eh-ex-review-foot">
            {wrongTotal === 0
              ? '全对了,一道都没错。'
              : reviewAll ? '听写题可以点喇叭再听一遍。' : `点「全部 ${result.details.length} 题」看做对的题;听写题可以点喇叭再听一遍。`}
          </p>
        </section>
      </div>

      <div className="eh-stage-dock eh-ex-dock">
        <div className="eh-row eh-gap-8">
          <button
            type="button"
            onClick={() => unitId && navigate(`/student/units/${unitId}/exam`, { replace: true })}
            disabled={!unitId}
            className="eh-btn eh-btn-ghost"
            style={{ flex: 'none' }}
          >
            重新考试
          </button>
          <button
            type="button"
            onClick={() => navigate('/student/mistake-book')}
            className="eh-btn eh-btn-green eh-lg eh-grow"
          >
            {reviewWords > 0 ? `复习错词(${reviewWords} 个)` : '去错题本复习'}
          </button>
        </div>
      </div>

      {photo && createPortal(
        <div
          className={`eh-root eh-cert-photo eh-ex-photo eh-ex-photo-${tone}`}
          role="dialog"
          aria-modal="true"
          aria-label="全屏成绩卡,点任意处回去"
          onClick={() => setPhoto(false)}
        >
          {certNode}
          <div className={`eh-hint eh-ex-away ${hintGone ? 'eh-ex-gone' : ''}`}>拍好了点一下屏幕回去</div>
          <button
            ref={photoBackRef}
            type="button"
            className={`eh-btn eh-btn-white eh-sm eh-ex-photo-back eh-ex-away ${hintGone ? 'eh-ex-gone' : ''}`}
            onClick={(e) => { e.stopPropagation(); setPhoto(false); }}
          >
            回去
          </button>
        </div>,
        document.body,
      )}

      {saving && (
        <ShareImageDialog
          title="成绩卡"
          draw={drawCert}
          text={shareText}
          fileName={`单元考试成绩-${unitName || paperId}.jpg`}
          altText={certLabel}
          onClose={closeSave}
        />
      )}
    </div>
  );
};

export default UnitExamResult;
