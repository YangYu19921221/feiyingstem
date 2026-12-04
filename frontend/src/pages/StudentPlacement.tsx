/**
 * 学生入学摸底测评页
 *
 * 流程：引导 → 认知题（4选1）/ 拼写题（写英文）→ 结果页
 * 题目一道道呈现，答完自动下一道，全部完成后统一提交。
 *
 * 2026-12 换成新设计「折纸课桌」的学习舞台(样式 styles/pages/tasks.css,类名 eh-tk-)。只换样子和交互:
 * 题目、答题收集、全部答完一次交、键盘 1–4 选,照旧。新的几处:
 * - 「跳过,告诉老师年级」原来是浏览器自带的输入框,现在是底部弹层里点年级(交给后端的还是那几个字,如「三年级」「初一」);
 * - 拼写题「不会写」交一个空答案(原来那个「跳过这题」空着点没反应);
 * - 选了一个意思后 350ms 内的余点不算(下一题的选项会出现在同一个位置);
 * - 做到一半点 ✕ 先问一句(答案要全部做完才交,中途走了要从第 1 题再答);
 * - 最后交卷失败时停在这一屏「再交一次」,不再退回最后一题(退回去再答一遍,最后一题会交两份)。
 * 结果页里后端写的建议若带「较薄弱」,显示成「还要多练」(给孩子的字里不出现「弱」)。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { placementApi } from '../api/placement';
import type { PlacementQuestion, SubmitAnswer, SubmitResponse } from '../api/placement';
import { toast } from '../components/Toast';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import { getErrorMessage } from '../utils/errorMessage';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import '../styles/pages/tasks.css';

const HOME = '/student/dashboard';

const BAND_LABEL: Record<number, string> = {
  1: '小学低段', 2: '小学高段', 3: '初中入门', 4: '初中进阶', 5: '高中',
};

/** 难度档的颜色(只是区分档位,不分好坏) */
const BAND_TONE: Record<number, string> = {
  1: 'eh-green', 2: 'eh-sky', 3: 'eh-navy', 4: 'eh-orange', 5: 'eh-coral',
};

const GRADES = ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '初一', '初二', '初三', '高一', '高二', '高三'];

/** 后端规则写的建议是给老师和孩子共用的,孩子这边不出现「弱」 */
const kidText = (s: string) => s.replace(/较?薄弱/g, '还要多练');

export default function StudentPlacement() {
  const navigate = useNavigate();

  // ── 状态机：intro → quiz → submitting → result(交卷失败停在 failed,点「再交一次」回 submitting)
  const [phase, setPhase] = useState<'intro' | 'quiz' | 'submitting' | 'failed' | 'result'>('intro');
  const [questions, setQuestions] = useState<PlacementQuestion[]>([]);
  const [testId, setTestId] = useState<number>(0);
  const [cursor, setCursor] = useState(0);           // 当前题序
  const [answers, setAnswers] = useState<SubmitAnswer[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);     // 认知题已选项
  const [typed, setTyped] = useState('');                        // 拼写题输入
  const [result, setResult] = useState<SubmitResponse | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [submitErr, setSubmitErr] = useState('');
  const [skipOpen, setSkipOpen] = useState(false);
  const [grade, setGrade] = useState('');
  const [skipping, setSkipping] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();

  const q = questions[cursor] ?? null;
  const progress = questions.length ? Math.round((cursor / questions.length) * 100) : 0;

  // ── 开始 ──────────────────────────────────────────────────────────────────
  const startQuiz = useCallback(async () => {
    setLoadErr('');
    setPhase('quiz');
    try {
      const res = await placementApi.start();
      setTestId(res.test_id);
      setQuestions(res.questions);
      setCursor(0);
      setAnswers([]);
    } catch (e) {
      setLoadErr(getErrorMessage(e, '无法加载题目，请稍后重试'));
      setPhase('intro');
    }
  }, []);

  // 拼写题时自动聚焦输入框;换题时记一下(350ms 内的余点不算)
  useEffect(() => {
    if (q?.question_type === 'spelling') {
      setTyped('');
      setTimeout(() => inputRef.current?.focus(), 80);
    }
    if (q) markShown();
  }, [cursor, q, markShown]);

  // ── 提交单题答案（本地收集，全部完成后统一发送） ──────────────────────────
  const submitAnswer = useCallback((answer: SubmitAnswer) => {
    setAnswers(prev => [...prev, answer]);
    setChosen(null);
    setTyped('');
    if (cursor + 1 < questions.length) {
      setCursor(c => c + 1);
    } else {
      // 全部答完 → 提交
      setPhase('submitting');
    }
  }, [cursor, questions.length]);

  // ── 认知题点击选项 ─────────────────────────────────────────────────────────
  const handleChoice = (idx: number) => {
    if (chosen !== null || exitOpen) return;
    if (isAccidentalTap()) return;
    setChosen(idx);
    setTimeout(() => submitAnswer({
      word_id: q!.word_id,
      question_type: 'recognition',
      chosen_index: idx,
    }), 300);
  };

  // ── 拼写题提交 ─────────────────────────────────────────────────────────────
  const handleSpelling = () => {
    if (!typed.trim()) return;
    submitAnswer({
      word_id: q!.word_id,
      question_type: 'spelling',
      typed_answer: typed.trim(),
    });
  };

  // 不会写: 交一个空答案(后端判错),到下一题
  const handleCantSpell = () => {
    if (!q || isAccidentalTap()) return;
    submitAnswer({ word_id: q.word_id, question_type: 'spelling', typed_answer: '' });
  };

  // ── 统一提交到服务器 ───────────────────────────────────────────────────────
  useEffect(() => {
    if (phase !== 'submitting' || !testId || answers.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await placementApi.submit(testId, answers);
        if (!cancelled) { setResult(res); setPhase('result'); }
      } catch (e) {
        if (!cancelled) {
          const msg = getErrorMessage(e, '提交失败，请重试');
          toast.error(msg);
          setSubmitErr(msg);
          setPhase('failed');   // 答案还留着,点「再交一次」原样再交
        }
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // ── 跳过 ──────────────────────────────────────────────────────────────────
  const handleSkip = async () => {
    if (!grade || skipping) return;
    setSkipping(true);
    try {
      await placementApi.skip(grade);
      navigate(HOME);
    } catch (e) {
      toast.error(getErrorMessage(e, '跳过失败，请重试'));
    } finally {
      setSkipping(false);
    }
  };

  // ── 键盘快捷键（认知题：1-4选，拼写题：回车提交；Esc 先离开） ─────────────
  useEffect(() => {
    if (phase !== 'quiz' || !q || exitOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === 'Escape') { e.preventDefault(); setExitOpen(true); return; }
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (q.question_type === 'recognition') {
        const n = Number(e.key);
        if (n >= 1 && n <= (q.options?.length ?? 0)) handleChoice(n - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // 引导页: 回车 = 开始测评
  useEffect(() => {
    if (phase !== 'intro' || skipOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return;
      if ((e.target as HTMLElement)?.tagName === 'BUTTON') return;   // 焦点在按钮上时归按钮自己
      e.preventDefault();
      void startQuiz();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, skipOpen, startQuiz]);

  // ── 渲染 ──────────────────────────────────────────────────────────────────
  const inQuiz = phase === 'quiz' && !!q;
  const isResult = phase === 'result' && !!result;
  const where = inQuiz && q ? `入学摸底 · ${q.question_type === 'spelling' ? '写单词' : '选意思'}` : '入学摸底';

  let body: ReactNode;
  let dock: ReactNode;
  if (phase === 'intro') {
    body = (
      <article className="eh-qcard eh-col eh-gap-16 eh-fade">
        <div className="eh-col eh-gap-8 eh-center">
          <img src="/eh/art/exam.webp" alt="" className="eh-tk-art" />
          <h1 className="eh-h1">先摸摸底</h1>
          <div className="eh-row eh-gap-8" style={{ justifyContent: 'center' }}>
            <span className="eh-chip eh-lg">12 道题</span>
            <span className="eh-chip eh-lg">约 3 分钟</span>
          </div>
          <p className="eh-muted" style={{ margin: 0 }}>测出你已经会哪些词,以后就不用再背,只学你还不会的。</p>
        </div>
        <ul className="eh-tk-bullets eh-inset">
          <li><span className="eh-tk-bn">1</span><span><b>选意思</b>:看英文,选出中文意思(4 选 1)</span></li>
          <li><span className="eh-tk-bn">2</span><span><b>写单词</b>:看中文,写出英文单词</span></li>
          <li><span className="eh-tk-bn">!</span><span>别乱猜 —— 猜对了反而测不准。不会写就点「不会写」</span></li>
        </ul>
        {loadErr && (
          <div className="eh-fb eh-no" role="alert">
            <div className="eh-title">题目没打开</div>
            <div className="eh-t-sm">{loadErr}</div>
          </div>
        )}
      </article>
    );
    dock = (
      <div className="eh-col eh-gap-4">
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => void startQuiz()}>
          {loadErr ? '再试一次' : '开始测评'}<span className="eh-kbd eh-tk-kbd-d">↵</span>
        </button>
        <button type="button" className="eh-btn eh-btn-text" onClick={() => setSkipOpen(true)}>跳过,直接告诉老师我的年级</button>
      </div>
    );
  } else if (phase === 'submitting' || (phase === 'quiz' && !q)) {
    const analyzing = phase === 'submitting';
    body = (
      <article className="eh-qcard eh-fade" aria-busy="true">
        <EhState kind="loading" title={analyzing ? '分析中…' : '加载题目…'}
          desc={analyzing ? '正在看你会哪些词,马上就好' : undefined} />
      </article>
    );
    dock = <div className="eh-tk-countline" role="status">{analyzing ? '别关页面,马上出结果' : ' '}</div>;
  } else if (phase === 'failed') {
    body = (
      <article className="eh-qcard eh-fade">
        <EhState kind="error" title="答案没交上"
          desc={`${submitErr.replace(/[。.!!]+$/, '')}。你答的 ${answers.length} 题还在,点「再交一次」原样再交,不用重答。`} />
      </article>
    );
    dock = (
      <div className="eh-grid-2">
        <button type="button" className="eh-btn eh-btn-ghost" onClick={() => navigate(HOME)}>回今天</button>
        <button type="button" className="eh-btn eh-btn-primary" onClick={() => setPhase('submitting')}>再交一次</button>
      </div>
    );
  } else if (isResult && result) {
    body = <ResultCard result={result} />;
    dock = <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => navigate(HOME)}>回今天,等老师分配学习内容</button>;
  } else if (q) {
    const band = (
      <div className="eh-row eh-gap-8" style={{ justifyContent: 'center' }}>
        <span className={`eh-chip ${BAND_TONE[q.difficulty] ?? ''}`}>{BAND_LABEL[q.difficulty] ?? `难度 ${q.difficulty}`}</span>
        <span className="eh-t-sm eh-muted">{q.question_type === 'spelling' ? '写出英文单词' : '选出正确意思'}</span>
      </div>
    );
    if (q.question_type === 'recognition') {
      body = (
        <article key={`${cursor}`} className="eh-qcard eh-col eh-gap-12 eh-fade">
          {band}
          <div className="eh-tk-prompt">
            <div className={`eh-bigword ${q.word.length > 11 ? 'eh-tk-long' : ''}`}>{q.word}</div>
            {q.phonetic && <div className="eh-tk-hint">{q.phonetic}</div>}
          </div>
          <div className="eh-opts eh-two" role="group" aria-label="选项">
            {(q.options ?? []).map((opt, i) => (
              <button key={i} type="button" disabled={chosen !== null} onClick={() => handleChoice(i)}
                className={`eh-opt ${chosen === i ? 'eh-pick' : chosen !== null ? 'eh-dim' : ''}`}>
                <span className="eh-letter">{i + 1}</span>
                <span className="eh-grow eh-tk-opt-text">{opt}</span>
              </button>
            ))}
          </div>
        </article>
      );
      dock = <div className="eh-tk-countline">选一个意思,选了就到下一题<span className="eh-tk-kbd-d">(键盘 1–4)</span></div>;
    } else {
      body = (
        <article key={`${cursor}`} className="eh-qcard eh-col eh-gap-12 eh-fade">
          {band}
          <form id="eh-tk-pl-spell" className="eh-col eh-gap-12" onSubmit={(e) => { e.preventDefault(); handleSpelling(); }}>
            <div className="eh-tk-prompt">
              <div className="eh-tk-cn">{q.prompt}</div>
            </div>
            <input ref={inputRef} type="text" value={typed} onChange={(e) => setTyped(e.target.value)}
              placeholder="在这里写英文…" aria-label="写英文"
              autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
              className="eh-field eh-tk-input" />
          </form>
        </article>
      );
      dock = (
        <div className="eh-col eh-gap-4">
          <button type="submit" form="eh-tk-pl-spell" className="eh-btn eh-btn-primary eh-block eh-lg" disabled={!typed.trim()}>
            写好了<span className="eh-kbd eh-tk-kbd-d">↵</span>
          </button>
          <button type="button" className="eh-btn eh-btn-text" onClick={handleCantSpell}>不会写,下一题</button>
        </div>
      );
    }
  }

  const leave = () => (inQuiz ? setExitOpen(true) : navigate(HOME));
  return (
    <div className={`eh-root eh-stage eh-tk-stage ${isResult ? 'eh-tk-pl-res' : ''}`}>
      <header className="eh-stage-top">
        <div className="eh-line1">
          <button type="button" className="eh-icon-btn" aria-label={inQuiz ? '先离开' : '回今天'} onClick={leave}><EhIcon name="close" /></button>
          <div className="eh-where">{where}</div>
          {inQuiz ? <span className="eh-count eh-num">{cursor + 1} / {questions.length}</span> : <span style={{ width: 44 }} />}
        </div>
        {inQuiz && (
          <div className="eh-steps" aria-label={`第 ${cursor + 1} 题,共 ${questions.length} 题`}>
            <div className="eh-s eh-now"><i><b style={{ width: `${progress}%`, transition: 'width .3s var(--ease)' }} /></i></div>
          </div>
        )}
      </header>

      <main className="eh-stage-body">{body}</main>
      <div className="eh-stage-dock">{dock}</div>

      {(inQuiz || phase === 'intro') && (
        <aside className="eh-stage-side" aria-label="测评说明和快捷键">
          {inQuiz && (
            <div className="eh-side-card">
              <h3>第 {cursor + 1} 题 · 共 {questions.length} 题</h3>
              <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>每题答完就到下一题,不会马上告诉你对错;全部答完一起看结果。</p>
            </div>
          )}
          {phase === 'intro' && (
            <div className="eh-side-card">
              <h3>测完会怎样</h3>
              <div className="eh-keys">
                <div>看到你从哪一段开始学合适</div>
                <div>已经会的词以后不用再背</div>
                <div>老师照这个给你分配学习内容</div>
              </div>
            </div>
          )}
          <div className="eh-side-card">
            <h3>键盘就能做</h3>
            <div className="eh-keys">
              <div><span className="eh-kbd">1</span>–<span className="eh-kbd">4</span> 选意思</div>
              <div><span className="eh-kbd">↵</span> 开始 / 写好了</div>
              <div><span className="eh-kbd">Esc</span> 先离开(会先问一句)</div>
            </div>
          </div>
        </aside>
      )}

      <EhSheet open={skipOpen} onClose={() => { if (!skipping) setSkipOpen(false); }} title="你现在几年级?">
        <p className="eh-t-sm eh-muted" style={{ margin: '0 0 12px' }}>不测也行,告诉老师你的年级,老师照这个给你分配学习内容。</p>
        <div className="eh-tk-grades" role="group" aria-label="年级">
          {GRADES.map((g) => (
            <button key={g} type="button" aria-pressed={grade === g} onClick={() => setGrade(g)}>{g}</button>
          ))}
        </div>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" disabled={!grade || skipping} onClick={() => void handleSkip()}>
          {skipping ? '正在告诉老师…' : grade ? `我在${grade.endsWith('年级') ? '' : '读'}${grade},告诉老师` : '先选一个年级'}
        </button>
        <button type="button" className="eh-btn eh-btn-text eh-block" disabled={skipping} onClick={() => setSkipOpen(false)}>还是测一下吧</button>
      </EhSheet>

      <EhSheet open={exitOpen} onClose={() => { setExitOpen(false); markShown(); }} label="先离开吗">
        <div className="eh-tk-sheet-row">
          <img src="/eh/art/exam.webp" alt="" />
          <div>
            <h2 className="eh-h2">还没测完,先离开?</h2>
            <p className="eh-t-sm eh-muted" style={{ margin: '4px 0 0' }}>答案要全部答完才一起交。现在离开,下次进来还是这 {questions.length} 道题,要从第 1 题再答。</p>
          </div>
        </div>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" data-autofocus onClick={() => { setExitOpen(false); markShown(); }}>接着测</button>
        <button type="button" className="eh-btn eh-btn-text eh-block" onClick={() => navigate(HOME)}>先离开</button>
      </EhSheet>
    </div>
  );
}

// ── 结果 ────────────────────────────────────────────────────────────────────

function ResultCard({ result }: { result: SubmitResponse }) {
  const { placement_label, recognition_accuracy, spelling_accuracy,
    band_scores, recommendation, correct_count, total_questions, weak_words } = result;

  const recPct = Math.round(recognition_accuracy * 100);
  const spPct = spelling_accuracy !== null ? Math.round(spelling_accuracy * 100) : null;

  return (
    <article className="eh-qcard eh-tk-res eh-fade">
      <div className="eh-tk-res-l">
        <div className="eh-row eh-tk-res-head">
          <img src="/eh/art/pg-placement.webp" alt="" className="eh-tk-art-sm" />
          <div>
            <div className="eh-t-sm eh-muted">测评完成,推荐起点</div>
            <h1 className="eh-h1">{placement_label}</h1>
            <div className="eh-t-sm eh-muted" style={{ marginTop: 4 }}>
              <span className="eh-num">{correct_count} / {total_questions}</span> 题正确
            </div>
          </div>
        </div>
        <div className="eh-grid-2">
          <div className="eh-stat"><div className="eh-v">{recPct}%</div><div className="eh-k">识别准确率</div></div>
          <div className="eh-stat"><div className="eh-v">{spPct !== null ? `${spPct}%` : '—'}</div><div className="eh-k">拼写准确率</div></div>
        </div>
      </div>

      <div className="eh-tk-res-r">
        <section>
          <h2 className="eh-h3" style={{ marginBottom: 10 }}>各难度表现</h2>
          {Object.entries(band_scores).map(([b, score]) => {
            const d = Number(b);
            const pct = Math.round(score * 100);
            return (
              <div key={b} className="eh-tk-band">
                <span className={`eh-chip ${BAND_TONE[d] ?? ''}`} style={{ justifyContent: 'center' }}>{BAND_LABEL[d] ?? `难度 ${d}`}</span>
                <div className="eh-bar"><i style={{ width: `${pct}%` }} /></div>
                <span className="eh-num" style={{ textAlign: 'right' }}>{pct}%</span>
              </div>
            );
          })}
        </section>

        <section className="eh-inset">
          <h2 className="eh-h3" style={{ marginBottom: 6 }}>给你的建议</h2>
          <p className="eh-t-sm" style={{ margin: 0, lineHeight: 1.7 }}>{kidText(recommendation)}</p>
        </section>

        {weak_words.length > 0 && (
          <section>
            <h2 className="eh-h3" style={{ marginBottom: 10 }}>要注意的词({weak_words.length} 个)</h2>
            <div className="eh-row eh-wrap eh-gap-8">
              {weak_words.map((w) => (
                <span key={w.word_id} className={`eh-chip eh-lg eh-tk-wchip ${BAND_TONE[w.difficulty] ?? ''}`}>{w.word}</span>
              ))}
            </div>
          </section>
        )}
      </div>
    </article>
  );
}
