import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { getPassageDetail, submitReadingAttempt } from '../api/reading';
import type { ReadingPassageDetail, AnswerSubmission, ReadingAttemptResult, ReadingQuestion } from '../api/reading';
import { toast } from '../components/Toast';
import { getErrorMessage } from '../utils/errorMessage';
import { usePreventCopy } from '../hooks/usePreventCopy';
import useStudyTimeReporter from '../hooks/useStudyTimeReporter';
import { useAudio } from '../hooks/useAudio';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import EhSheet from '../components/eh/EhSheet';
import '../styles/pages/reading.css';

/**
 * 阅读理解 · 读文章答题(2026-12 新设计「折纸课桌」,原型 screens/modules/reading-practice.html)。
 * 学习舞台: 顶上 ✕ / 文章名 / 答了几题;手机上「读文章 | 答题」一键切换(原来文章在上题目在下,答一题要往上翻半天找原文),
 * 电脑上左边文章右边题目,两边各自滚,右栏顶上一直摆着题号。
 * 逻辑照旧: 取文章、作答、交卷接口和参数、用时、学习时长上报、防复制都没动;
 * 没答完交卷和中途退出原来是浏览器确认框,改成底部弹层,文案和走向一样。
 * 「再做一次」照旧整页重新打开(用时从头算)。
 */

const TYPE_LABEL: Record<string, string> = {
  multiple_choice: '选择题',
  true_false: '判断题',
  fill_blank: '填空题',
  short_answer: '简答题',
};

const DIFF_LABEL = ['', '简单', '一般', '中等', '困难', '挑战'];

const isTextTarget = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  if (!t) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = (t as HTMLInputElement).type;
    return type !== 'radio' && type !== 'checkbox' && type !== 'button';
  }
  return false;
};

/** 文章里的重点词标橙色(按词表,整词、不分大小写) */
function buildHighlighter(words: string[]) {
  {
    const list = words.map((w) => w.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
    if (list.length === 0) return (text: string): ReactNode => text;
    const esc = list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp(`(?<![A-Za-z])(${esc.join('|')})(?![A-Za-z])`, 'gi');
    return (text: string): ReactNode => {
      const out: ReactNode[] = [];
      let last = 0;
      for (const m of text.matchAll(re)) {
        const i = m.index ?? 0;
        if (i > last) out.push(text.slice(last, i));
        out.push(<span key={i} className="eh-rd-kw">{m[0]}</span>);
        last = i + m[0].length;
      }
      if (last < text.length) out.push(text.slice(last));
      return out;
    };
  }
}

const splitParas = (s: string) => s.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

const StudentReadingPractice = () => {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const { passageId } = useParams<{ passageId: string }>();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const { playAudio } = useAudio();

  const [passage, setPassage] = useState<ReadingPassageDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showTranslation, setShowTranslation] = useState(false);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [startTime] = useState(Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ReadingAttemptResult | null>(null);
  // 阅读理解此前一秒都不进学习日历(读+答十几分钟,教师端显示 0 分钟)
  useStudyTimeReporter(!!result);

  // 只是摆法: 手机上看文章还是看题目、没答完交卷 / 退出的弹层、标黄还没答的题、右栏「现在」那一题
  const [pane, setPane] = useState<'a' | 'q'>('a');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [showMiss, setShowMiss] = useState(false);
  const [curQ, setCurQ] = useState<number | null>(null);
  const qRefs = useRef<Record<number, HTMLElement | null>>({});

  useEffect(() => {
    if (passageId) {
      loadPassage();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passageId]);

  const loadPassage = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const id = Number(passageId);
      if (!Number.isFinite(id)) throw new Error('invalid passage id');
      const data = await getPassageDetail(id);
      setPassage(data);
    } catch (error: unknown) {
      console.error('加载文章失败:', error);
      setPassage(null);
      setLoadError(getErrorMessage(error, '阅读文章暂时没有加载出来'));
    } finally {
      setLoading(false);
    }
  };

  const handleAnswerChange = (questionId: number, answer: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: answer }));
    setCurQ(questionId);
  };

  const isAnswered = useCallback((qid: number) => Boolean(answers[qid] && answers[qid].trim() !== ''), [answers]);

  const doSubmit = async () => {
    if (!passage) return;
    setConfirmOpen(false);
    try {
      setSubmitting(true);

      const answerSubmissions: AnswerSubmission[] = passage.questions.map((q) => ({
        question_id: q.id,
        answer: answers[q.id] || '',
      }));

      const timeSpent = Math.floor((Date.now() - startTime) / 1000);

      const result = await submitReadingAttempt({
        passage_id: passage.id,
        answers: answerSubmissions,
        time_spent: timeSpent,
      });

      setResult(result);
      setPane('q');
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    } catch (error: unknown) {
      console.error('提交失败:', error);
      toast.error(getErrorMessage(error, '提交失败'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = () => {
    if (!passage || submitting) return;
    // 检查是否所有题目都已作答: 没答完先问一句(原来是浏览器确认框)
    const unanswered = passage.questions.filter((q) => !isAnswered(q.id));
    if (unanswered.length > 0) {
      setShowMiss(true);
      setConfirmOpen(true);
      return;
    }
    void doSubmit();
  };

  const jumpTo = (qid: number) => {
    setPane('q');
    setCurQ(qid);
    window.requestAnimationFrame(() => {
      const el = qRefs.current[qid];
      if (!el) return;
      el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
      el.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
    });
  };

  const backToAnswer = () => {
    setConfirmOpen(false);
    const first = passage?.questions.find((q) => !isAnswered(q.id));
    if (first) jumpTo(first.id);
  };

  const switchPane = (p: 'a' | 'q') => {
    setPane(p);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const exitNow = () => navigate('/student/reading');

  // 电脑键盘: 回车交卷(在输入框里打字时不算,按住不连发,输入法选字的回车不算);Esc 退出
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (!passage || confirmOpen || exitOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (result) exitNow(); else setExitOpen(true);
      return;
    }
    if (e.key !== 'Enter' || e.repeat || e.isComposing || result) return;
    if (isTextTarget(e.target)) return;
    const t = e.target as HTMLElement | null;
    if (t && t.closest('button, a') ) return;
    e.preventDefault();
    handleSubmit();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const highlight = buildHighlighter((passage?.vocabularies || []).map((v) => v.word));

  if (loading) {
    return (
      <div className="eh-root eh-stage eh-rd-stage">
        <header className="eh-stage-top">
          <div className="eh-line1">
            <button type="button" className="eh-icon-btn" aria-label="退出" onClick={exitNow}><EhIcon name="close" /></button>
            <div className="eh-where">阅读理解</div>
            <div className="eh-count" />
          </div>
        </header>
        <div className="eh-rd-rp" aria-busy="true">
          <div className="eh-rd-pa">
            <div className="eh-skel eh-rd-skel-art" />
          </div>
          <div className="eh-rd-pq eh-hide-m">
            <div className="eh-skel eh-rd-skel-q" />
            <div className="eh-skel eh-rd-skel-q" />
          </div>
        </div>
        <p className="eh-rd-loading">正在打开阅读文章…</p>
      </div>
    );
  }

  if (loadError || !passage) {
    return (
      <div className="eh-root eh-stage eh-rd-stage">
        <header className="eh-stage-top">
          <div className="eh-line1">
            <button type="button" className="eh-icon-btn" aria-label="退出" onClick={exitNow}><EhIcon name="close" /></button>
            <div className="eh-where">阅读理解</div>
            <div className="eh-count" />
          </div>
        </header>
        <div className="eh-stage-body">
          <section className="eh-card eh-rd-state">
            <EhState kind="error" title="阅读文章暂时没打开"
              desc={<>{loadError || '没有找到这篇阅读文章。'} 已有答题记录不会受影响。</>}
              action={<>
                <button type="button" className="eh-btn eh-btn-primary" onClick={() => void loadPassage()}>再试一次</button>
                <button type="button" className="eh-btn eh-btn-ghost" onClick={exitNow}>回阅读列表</button>
              </>} />
          </section>
        </div>
      </div>
    );
  }

  const total = passage.questions.length;
  const answeredCount = passage.questions.filter((q) => isAnswered(q.id)).length;
  const unanswered = passage.questions.map((q, i) => ({ q, n: i + 1 })).filter(({ q }) => !isAnswered(q.id));
  const paras = splitParas(passage.content);
  const trParas = passage.content_translation ? splitParas(passage.content_translation) : [];
  const interleave = showTranslation && trParas.length > 1 && trParas.length === paras.length;
  const metaLine = [passage.topic, DIFF_LABEL[passage.difficulty], passage.grade_level].filter(Boolean);

  const optionText = (q: ReadingQuestion | undefined, ans: string) => {
    if (!q || !ans) return ans;
    if (q.question_type !== 'multiple_choice' && q.question_type !== 'true_false') return ans;
    const opt = q.options.find((o) => o.option_label === ans);
    if (!opt) return ans;
    return q.question_type === 'true_false' ? opt.option_text : `${opt.option_label}. ${opt.option_text}`;
  };

  const article = (
    <div className="eh-rd-pa">
      <section className="eh-card eh-rd-artcard">
        <div className="eh-rd-arthead">
          <div className="eh-grow">
            <h1 className="eh-rd-h1">{passage.title}</h1>
            <div className="eh-rd-meta">
              {metaLine.join(' · ')}{metaLine.length > 0 ? ' · ' : ''}<span className="eh-num">{passage.word_count}</span> 词
            </div>
          </div>
          {passage.content_translation && (
            <button
              type="button"
              role="switch"
              aria-checked={showTranslation}
              className={`eh-rd-toggle${showTranslation ? ' eh-rd-on' : ''}`}
              onClick={() => setShowTranslation(!showTranslation)}
            >
              <span className="eh-rd-sw" aria-hidden="true" />中文翻译
            </button>
          )}
        </div>
        {paras.map((p, i) => (
          <div key={i}>
            <p className="eh-rd-para">{highlight(p)}</p>
            {interleave && <div className="eh-rd-tr">{trParas[i]}</div>}
          </div>
        ))}
        {showTranslation && passage.content_translation && !interleave && (
          <div className="eh-rd-trblock">
            <h3 className="eh-h3">中文翻译</h3>
            <p>{passage.content_translation}</p>
          </div>
        )}
      </section>

      {/* 重点词汇 */}
      {passage.vocabularies.length > 0 && (
        <section className="eh-card eh-rd-vocab">
          <div className="eh-rd-vocab-h"><h2 className="eh-h3">重点词汇</h2></div>
          {passage.vocabularies.map((vocab) => (
            <div key={vocab.id} className="eh-li">
              <div className="eh-grow">
                <span className="eh-word eh-rd-vw">{vocab.word}</span>
                {vocab.phonetic && <> <span className="eh-ipa eh-rd-vipa">{/^[/[]/.test(vocab.phonetic.trim()) ? vocab.phonetic : `/${vocab.phonetic}/`}</span></>}
                {vocab.meaning && <div className="eh-meta">{vocab.meaning}</div>}
              </div>
              <button type="button" className="eh-speak eh-sm" aria-label={`听 ${vocab.word}`} onClick={() => void playAudio(vocab.word)}>
                <EhIcon name="speaker" />
              </button>
            </div>
          ))}
        </section>
      )}

      {!result && (
        <div className="eh-rd-dock eh-hide-d">
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => switchPane('q')}>读完了,去答题</button>
        </div>
      )}
    </div>
  );

  const questionsPane = (
    <div className="eh-rd-pq">
      <div className="eh-side-card eh-hide-m eh-rd-qmap">
        <h3><span>答了 <span className="eh-num">{answeredCount}</span> 题</span><small>共 <span className="eh-num">{total}</span> 题</small></h3>
        <div className="eh-wordmap eh-rd-wordmap">
          {passage.questions.map((q, i) => {
            const done = isAnswered(q.id);
            const cls = done ? 'eh-a' : showMiss ? 'eh-no' : curQ === q.id ? 'eh-cur' : '';
            return (
              <button key={q.id} type="button" className={cls} onClick={() => jumpTo(q.id)}
                aria-label={`第 ${i + 1} 题,${done ? '答了' : '没答'}`}>
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="eh-legend">
          <span><i style={{ background: 'var(--orange-soft)' }} />答了</span>
          <span><i style={{ background: 'var(--paper-2)' }} />没答</span>
          <span><span className="eh-kbd">↵</span> 交卷</span>
          <span><span className="eh-kbd">Esc</span> 退出</span>
        </div>
      </div>

      {passage.questions.map((question, index) => {
        const miss = showMiss && !isAnswered(question.id);
        const choice = question.question_type === 'multiple_choice' || question.question_type === 'true_false';
        const text = question.question_type === 'fill_blank' || question.question_type === 'short_answer';
        return (
          <section
            key={question.id}
            ref={(el) => { qRefs.current[question.id] = el; }}
            className={`eh-card eh-rd-q${miss ? ' eh-rd-miss' : ''}`}
            onFocusCapture={() => setCurQ(question.id)}
            aria-label={`第 ${index + 1} 题`}
          >
            <div className="eh-rd-qh">
              <span className="eh-rd-qn">{index + 1}</span>
              <span className="eh-chip eh-rd-type">{TYPE_LABEL[question.question_type] || question.question_type}</span>
              {miss && <span className="eh-chip eh-yellow">还没答</span>}
              <span className="eh-rd-pts"><span className="eh-num">{question.points}</span> 分</span>
            </div>
            <div className="eh-rd-stem">{question.question_text}</div>

            {/* 选择题/判断题 */}
            {choice && (
              <div
                className={question.question_type === 'true_false' ? 'eh-rd-tf' : 'eh-opts eh-rd-opts'}
                role="radiogroup"
                aria-label={`第 ${index + 1} 题选项`}
              >
                {question.options.map((option) => {
                  const picked = answers[question.id] === option.option_label;
                  return (
                    <label key={option.id} className={`eh-opt eh-rd-choice${picked ? ' eh-pick' : ''}`}>
                      <input
                        type="radio"
                        className="eh-rd-radio"
                        name={`question-${question.id}`}
                        value={option.option_label}
                        checked={picked}
                        onChange={(e) => handleAnswerChange(question.id, e.target.value)}
                      />
                      {question.question_type === 'multiple_choice' && <span className="eh-letter">{option.option_label}</span>}
                      <span className="eh-rd-otext">{option.option_text}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* 填空题/简答题 */}
            {text && question.question_type === 'fill_blank' && (
              <input
                className="eh-field eh-rd-fill"
                value={answers[question.id] || ''}
                onChange={(e) => handleAnswerChange(question.id, e.target.value)}
                placeholder="填在这里…"
                aria-label={`第 ${index + 1} 题答案`}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
              />
            )}
            {text && question.question_type === 'short_answer' && (
              <textarea
                className="eh-rd-ta"
                value={answers[question.id] || ''}
                onChange={(e) => handleAnswerChange(question.id, e.target.value)}
                placeholder="用英文写一两句就行"
                rows={4}
                aria-label={`第 ${index + 1} 题答案`}
                spellCheck={false}
              />
            )}
          </section>
        );
      })}

      <div className="eh-rd-dock">
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={handleSubmit} disabled={submitting}>
          {submitting ? '正在交卷…' : <>交卷<span className="eh-kbd eh-hide-m">↵</span></>}
        </button>
        <span className="eh-rd-docknote">
          {unanswered.length > 0 ? <>还有 <span className="eh-num">{unanswered.length}</span> 题没答</> : '都答完了,可以交卷'}
        </span>
      </div>
    </div>
  );

  const resultPane = result && (() => {
    const right = result.question_results.filter((r) => r.is_correct).length;
    return (
      <div className="eh-rd-pq eh-fade">
        <section className="eh-card eh-rd-score">
          <img src={result.is_passed ? '/eh/art/result-sentence-good.webp' : '/eh/art/result-sentence-retry.webp'} alt="" />
          <div className="eh-grow">
            <div className="eh-rd-big">
              <span className="eh-num">{result.score}</span>
              <small> / <span className="eh-num">{result.total_points}</span> 分</small>
            </div>
            <div className="eh-b eh-mt-4">
              {result.is_passed ? '过关了' : '还差一点'} · <span className="eh-num">{result.question_results.length}</span> 题对了 <span className="eh-num">{right}</span> 题
            </div>
            <div className="eh-t-sm eh-muted">正确率 <span className="eh-num">{result.percentage.toFixed(1)}</span>%{!result.is_passed && ',对照下面的解析再读一遍'}</div>
          </div>
        </section>

        {/* 题目详解 */}
        {result.question_results.map((qr, index) => {
          const q = passage.questions.find((x) => x.id === qr.question_id);
          return (
            <section key={qr.question_id} className="eh-card eh-rd-res">
              <div className="eh-row-top">
                <span className={`eh-rd-mark ${qr.is_correct ? 'eh-rd-ok' : 'eh-rd-no'}`} aria-label={qr.is_correct ? '对' : '错'}>
                  {qr.is_correct ? '✓' : '✗'}
                </span>
                <div className="eh-grow">
                  <div className="eh-rd-res-q">
                    <span className="eh-num">{index + 1}</span> · {q?.question_text || `第 ${index + 1} 题`}
                  </div>
                  <div className="eh-rd-kv">
                    你的答案 {qr.user_answer
                      ? <b className={qr.is_correct ? undefined : 'eh-strike'}>{optionText(q, qr.user_answer)}</b>
                      : <span className="eh-muted">(没答)</span>}
                  </div>
                  {!qr.is_correct && (
                    <div className="eh-rd-kv eh-c-green">正确答案 <b>{optionText(q, qr.correct_answer)}</b></div>
                  )}
                  {qr.explanation && <div className="eh-rd-why"><b>为什么:</b>{qr.explanation}</div>}
                </div>
                <span className="eh-rd-earn"><span className="eh-num">{qr.earned_points}</span>/<span className="eh-num">{qr.points}</span></span>
              </div>
            </section>
          );
        })}

        <div className="eh-rd-dock">
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => window.location.reload()}>再做一次</button>
          <button type="button" className="eh-btn eh-btn-ghost eh-block" onClick={exitNow}>回阅读列表</button>
        </div>
      </div>
    );
  })();

  return (
    <div className="eh-root eh-stage eh-rd-stage">
      <header className="eh-stage-top">
        <div className="eh-line1">
          <button type="button" className="eh-icon-btn" aria-label={result ? '回阅读列表' : '退出'}
            onClick={() => (result ? exitNow() : setExitOpen(true))}>
            <EhIcon name="close" />
          </button>
          <div className="eh-where">阅读理解 · {passage.title}</div>
          <div className="eh-count eh-num">{result ? '' : `${answeredCount}/${total}`}</div>
        </div>
        <div className="eh-rd-seg eh-hide-d">
          <div className="eh-pill-tabs" role="tablist" aria-label="看文章还是答题">
            <button type="button" role="tab" aria-selected={pane === 'a'} className={pane === 'a' ? 'eh-on' : ''} onClick={() => switchPane('a')}>读文章</button>
            <button type="button" role="tab" aria-selected={pane === 'q'} className={pane === 'q' ? 'eh-on' : ''} onClick={() => switchPane('q')}>
              {result ? '看成绩' : <>答题 <span className="eh-num">{answeredCount}/{total}</span></>}
            </button>
          </div>
        </div>
      </header>

      <div className={`eh-rd-rp ${pane === 'q' ? 'eh-rd-show-q' : 'eh-rd-show-a'}`}>
        {article}
        {result ? resultPane : questionsPane}
      </div>

      <EhSheet open={confirmOpen} onClose={backToAnswer} title={`还有 ${unanswered.length} 题没答`} dismissible>
        <p className="eh-t-sm eh-muted">
          第 {unanswered.map((u) => u.n).join('、')} 题还空着,空着交算错。
        </p>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" data-autofocus onClick={backToAnswer}>回去答完</button>
        <button type="button" className="eh-btn eh-btn-text eh-block" onClick={() => void doSubmit()}>就这样交卷</button>
      </EhSheet>

      <EhSheet open={exitOpen} onClose={() => setExitOpen(false)} title="先退出吗?" dismissible>
        <p className="eh-t-sm eh-muted">还没交卷,这次答的不会保存。</p>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" data-autofocus onClick={() => setExitOpen(false)}>接着做</button>
        <button type="button" className="eh-btn eh-btn-text eh-block" onClick={exitNow}>先退出</button>
      </EhSheet>
    </div>
  );
};

export default StudentReadingPractice;
