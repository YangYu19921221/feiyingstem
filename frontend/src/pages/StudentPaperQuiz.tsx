/**
 * 学生端「今日小卷」(2026-11-22,/student/paper-quiz)。规则见后端 services/paper_bank.py。
 *
 * 一天一份,从老师传的真题卷里挑他不会的点和没记牢的单词。一次一题: 选择题点选项(键盘 1–4 / A–D),填空在格子里写;
 * 交了才告诉他对没对、正确答案、错在哪(那个错选项代表的错法)。每题只认第一次交的。
 * 做完看「今天练了这些」—— 只和自己比,不出现「弱」字。
 * 签到才能做(和作业同一个规矩);没签到给一个签到按钮。
 *
 * 2026-12 换成新设计「折纸课桌」的学习舞台(原型 screens/tasks/paper-quiz.html,样式 styles/pages/tasks.css):
 * 只换样子和交互 —— 接口、计时、防误触 350ms、按住回车不连跳、输入法组字回车不算、每题只认第一次交的,全部照旧。
 * 填空边写边填进句子的空里;多了一个「不会」= 交空答案(照样算第一次交的、算没做对,后端本来就收)。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  answerQuiz, getQuizSummary, quizItemImageUrl, startTodayQuiz,
  type Quiz, type QuizItem, type QuizSummaryPoint,
} from '../api/paperBank';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import { checkInToday, isNeedCheckin } from '../utils/checkin';
import { getErrorCode, getErrorMessage } from '../utils/errorMessage';
import { toast } from '../components/Toast';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import '../styles/pages/tasks.css';

const LETTERS = 'ABCDEF';
const HOME = '/student/dashboard';

/** 句子里的空: 写的时候边写边填进去(橙),交了以后对的绿、没对的红 */
function Stem({ item, values, tone }: { item: QuizItem; values?: string[]; tone: 'typing' | 'ok' | 'no' | null }) {
  const parts = item.stem.split('___');
  return (
    <p className="eh-tk-stem">
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 && (
            <span className={`eh-tk-blank ${values?.[i]?.trim() && tone ? `eh-tk-${tone}` : ''}`}>
              {values?.[i]?.trim() || '\u00a0'}
            </span>
          )}
        </span>
      ))}
    </p>
  );
}

function ItemImage({ itemId }: { itemId: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    let alive = true;
    quizItemImageUrl(itemId).then((u) => { made = u; if (alive) setUrl(u); else URL.revokeObjectURL(u); }).catch(() => undefined);
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [itemId]);
  if (!url) return null;
  return <img src={url} alt="题目里的图" className="eh-tk-img" />;
}

/** 交了的填空,孩子写的是不是全空(点了「不会」) */
const blankAnswer = (s: string) => !s.replace(/[\s/]/g, '');

export default function StudentPaperQuiz() {
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [error, setError] = useState<{ code: string | null; message: string; status?: number } | null>(null);
  const [idx, setIdx] = useState(0);
  const [values, setValues] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [summary, setSummary] = useState<QuizSummaryPoint[] | null>(null);
  const startedAt = useRef(Date.now());
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const firstInput = useRef<HTMLInputElement>(null);
  const fbRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const q = await startTodayQuiz();
      setQuiz(q);
      const first = q.items.findIndex((i) => !i.result);
      setIdx(first < 0 ? q.items.length : first);
    } catch (e) {
      setError({
        code: isNeedCheckin(e) ? 'need_checkin' : getErrorCode(e),
        message: getErrorMessage(e, '小卷没打开'),
        status: (e as { response?: { status?: number } })?.response?.status,
      });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const item = quiz && idx < quiz.items.length ? quiz.items[idx] : null;
  const finished = !!quiz && idx >= quiz.items.length;

  // 换到新的一题: 清空、计时、防误触、填空题自动聚焦
  useEffect(() => {
    if (!item) return;
    setValues(item.kind === 'fill' ? Array(item.blanks || 1).fill('') : []);
    startedAt.current = Date.now();
    markShown();
    if (item.kind === 'fill' && !item.result) window.setTimeout(() => firstInput.current?.focus(), 60);
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (finished && quiz && !summary) {
      getQuizSummary(quiz.id).then((r) => setSummary(r.points)).catch(() => setSummary([]));
    }
  }, [finished, quiz, summary]);

  const submit = useCallback(async (answer: string | string[]) => {
    if (!quiz || !item || item.result || sending) return;
    setSending(true);
    try {
      const r = await answerQuiz(quiz.id, item.id, answer, Date.now() - startedAt.current);
      setQuiz((q) => q && {
        ...q, answered: r.answered, right: r.right, status: r.done ? 'done' : q.status,
        items: q.items.map((x) => (x.id === item.id ? { ...x, result: r.result } : x)),
      });
      markShown();
    } catch (e) {
      toast.error(getErrorMessage(e, '没交上,再点一次'));
    } finally {
      setSending(false);
    }
  }, [quiz, item, sending, markShown]);

  const next = useCallback(() => {
    if (isAccidentalTap()) return;
    setIdx((i) => i + 1);
  }, [isAccidentalTap]);

  // 键盘: 选择题 1–4 / A–D 直接选;交完了回车下一题(按住回车不连跳)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!item || e.repeat || e.isComposing) return;
      const inInput = (e.target as HTMLElement)?.tagName === 'INPUT';
      if (item.result) {
        if (e.key === 'Enter') { e.preventDefault(); next(); }
        return;
      }
      if (item.kind === 'mc' && !inInput) {
        const k = e.key.toUpperCase();
        const n = /^[1-6]$/.test(k) ? Number(k) - 1 : LETTERS.indexOf(k);
        if (n >= 0 && n < (item.options?.length ?? 0) && !isAccidentalTap()) void submit(LETTERS[n]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, next, submit, isAccidentalTap]);

  const progressPct = quiz ? Math.round((quiz.answered / Math.max(1, quiz.total)) * 100) : 0;
  const fillReady = values.length > 0 && values.every((v) => v.trim());

  const doCheckin = useCallback(async () => {
    if (checking) return;
    setChecking(true);
    try {
      await checkInToday();
      await load();
    } catch (e) {
      toast.error(getErrorMessage(e, '没签上'));
    } finally {
      setChecking(false);
    }
  }, [checking, load]);

  // 没签到那一屏: 回车 = 「签到,开始做」(签到仍是孩子自己按的那一下)
  const needCheckin = error?.code === 'need_checkin';
  useEffect(() => {
    if (!needCheckin) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return;
      e.preventDefault();
      void doCheckin();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [needCheckin, doCheckin]);

  // 交了以后: 手机上对错说明常在主按钮下面,滚上来让他看见(只滚到刚好露出来)
  const answeredNow = !!(quiz && idx < quiz.items.length && quiz.items[idx].result);
  useEffect(() => {
    if (!answeredNow) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => fbRef.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }), 60);
  }, [answeredNow, idx]);

  const litCount = useMemo(() => (summary || []).filter((p) => p.lit).length, [summary]);

  // ---------------------------------------------------------------- 做完了(统一结算页的样子)
  if (finished && quiz) {
    const tone = quiz.right >= quiz.total ? 'great' : quiz.right * 2 >= quiz.total ? 'good' : 'retry';
    return (
      <div className="eh-root eh-result eh-tk-stage">
        <section className={`eh-result-hero eh-tk-hero eh-${tone}`}>
          <div className="eh-confetti" />
          <div className="eh-tk-topline eh-topline">
            <span style={{ width: 44 }} />
            <span className="eh-t-sm eh-b">今日小卷</span>
            <button type="button" className="eh-icon-btn" aria-label="回今天" onClick={() => navigate(HOME)}><EhIcon name="close" /></button>
          </div>
          <div className="eh-art"><img src={`/eh/art/result-choice-${tone}.webp`} alt="" /></div>
          <div className="eh-score">{quiz.right}<small>/{quiz.total}</small></div>
          <h1 className="eh-h1">今天的小卷做完了</h1>
          <div className="eh-tk-passline">{litCount ? `有 ${litCount} 个点点亮了 · ` : ''}明天还有一份新的</div>
        </section>
        <div className="eh-body eh-tk-res-body">
          {summary === null ? (
            <div className="eh-card eh-pad eh-col eh-gap-12" aria-busy="true">
              <div className="eh-skel" style={{ height: 22, width: '40%' }} />
              {[0, 1, 2].map((i) => <div key={i} className="eh-skel" style={{ height: 52 }} />)}
            </div>
          ) : summary.length > 0 && (
            <>
              <div className="eh-card eh-fade">
                <div style={{ padding: '14px 14px 4px' }}><h2 className="eh-h2">今天练了这些</h2></div>
                {summary.map((p) => (
                  <div key={p.kp} className="eh-tk-kp">
                    <div className={`eh-tile-ico ${p.lit ? 'eh-yellow' : 'eh-sky'}`} aria-hidden="true">{p.lit ? '⭐' : '📘'}</div>
                    <div className="eh-grow">
                      <div className="eh-h3">{p.kid}</div>
                      <div className="eh-t-sm eh-muted">对了 {p.right} 道,共 {p.n} 道</div>
                    </div>
                    {p.lit && <span className="eh-tk-lit">点亮了</span>}
                  </div>
                ))}
              </div>
              <div className="eh-inset eh-t-sm">没做对的不用担心,过几天会换一道题再考你;连着做对就点亮了。</div>
            </>
          )}
        </div>
        <div className="eh-stage-dock" style={{ marginTop: 'auto' }}>
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => navigate(HOME)}>回今天</button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- 打不开 / 没签到 / 加载中
  if (!quiz || !item) {
    const locked = !!error && !needCheckin && error.status === 403;
    const empty = !!error && error.code === 'no_bank';
    return (
      <div className="eh-root eh-stage eh-tk-stage">
        <header className="eh-stage-top">
          <div className="eh-line1">
            <button type="button" className="eh-icon-btn" aria-label="回今天" onClick={() => navigate(HOME)}><EhIcon name="close" /></button>
            <div className="eh-where">今日小卷</div>
            <span style={{ width: 44 }} />
          </div>
        </header>
        <main className="eh-stage-body">
          {!error ? (
            <article className="eh-qcard eh-col eh-gap-16" aria-busy="true" aria-label="正在打开今天的小卷">
              <div className="eh-skel" style={{ height: 14, width: '32%' }} />
              <div className="eh-skel" style={{ height: 30 }} />
              <div className="eh-skel" style={{ height: 30, width: '70%' }} />
              <div className="eh-opts eh-two">{[0, 1, 2, 3].map((i) => <div key={i} className="eh-skel" style={{ height: 58 }} />)}</div>
            </article>
          ) : needCheckin ? (
            <article className="eh-qcard eh-col eh-gap-12 eh-center eh-fade">
              <img src="/eh/art/checkin.webp" alt="" className="eh-tk-art" />
              <h1 className="eh-h1">今天还没签到</h1>
              <p className="eh-muted" style={{ margin: 0 }}>签到以后才能做今天的小卷。</p>
            </article>
          ) : (
            <article className="eh-qcard eh-fade">
              <EhState
                kind={locked ? 'locked' : empty ? 'empty' : 'error'}
                art={locked || empty ? '/eh/art/pg-quiz.webp' : undefined}
                title={locked ? '今日小卷还没开放' : empty ? '今天还没有能做的题' : '小卷没打开'}
                desc={locked || empty ? error.message : `${error.message.replace(/[。.!!]+$/, '')}。做过的题都记下了,再试一次会接着做。`}
              />
            </article>
          )}
        </main>
        <div className="eh-stage-dock">
          {needCheckin ? (
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => void doCheckin()} disabled={checking}>
              {checking ? '正在签到…' : '签到,开始做'}<span className="eh-kbd eh-tk-kbd-d">↵</span>
            </button>
          ) : error && error.status !== 403 && error.code !== 'no_bank' ? (
            <div className="eh-grid-2">
              <button type="button" className="eh-btn eh-btn-ghost" onClick={() => navigate(HOME)}>回今天</button>
              <button type="button" className="eh-btn eh-btn-primary" onClick={() => void load()}>再试一次</button>
            </div>
          ) : error ? (
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => navigate(HOME)}>回今天</button>
          ) : (
            <div className="eh-skel" style={{ height: 58 }} />
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- 做题
  const r = item.result;
  const isMc = item.kind === 'mc';
  const blanks = item.stem.split('___').length - 1;
  const rightIdx = r ? LETTERS.indexOf(String(r.answer)) : -1;
  const mineIdx = r ? LETTERS.indexOf(r.yours) : -1;
  const stemValues = isMc
    ? (r && blanks === 1 && rightIdx >= 0 ? [item.options?.[rightIdx] || ''] : undefined)
    : (r ? r.yours.split(' / ') : values);
  const stemTone: 'typing' | 'ok' | 'no' | null = isMc ? (r ? 'ok' : null) : r ? (r.correct ? 'ok' : 'no') : 'typing';
  const isLast = idx + 1 >= quiz.total;
  const diagnoseTip = quiz.mode === 'diagnose' && idx === 0 && !r;

  return (
    <div className="eh-root eh-stage eh-tk-stage">
      <header className="eh-stage-top">
        <div className="eh-line1">
          <button type="button" className="eh-icon-btn" aria-label="先离开(做过的题都记下了)" onClick={() => navigate(HOME)}><EhIcon name="close" /></button>
          <div className="eh-where">{quiz.mode === 'diagnose' ? '今日小卷 · 先摸摸底' : '今日小卷'}</div>
          <div className="eh-count eh-num">{Math.min(idx + 1, quiz.total)}/{quiz.total}</div>
        </div>
        <div className="eh-steps" aria-label={`已做 ${quiz.answered} 题,共 ${quiz.total} 题`}>
          <div className="eh-s eh-now">
            <i><b style={{ width: `${progressPct}%`, transition: 'width .3s var(--ease)' }} /></i>
            <span>已做 {quiz.answered} 题 · 共 {quiz.total} 题</span>
          </div>
        </div>
      </header>

      <main className="eh-stage-body">
        <article key={item.id} className="eh-qcard eh-col eh-gap-16 eh-fade" aria-label={`第 ${idx + 1} 题`}>
          {diagnoseTip && (
            <div className="eh-inset eh-tk-tip" role="note">
              <b>先做几道摸摸底</b>,看看哪些你已经会了。不会的猜一个就行。
            </div>
          )}
          <div className="eh-row eh-between eh-wrap eh-gap-8">
            <span className="eh-tk-qno">第 {idx + 1} 题 · {isMc ? '单项选择' : '填空'}</span>
            {item.base_word && <span className="eh-tk-use">用这个词:<b>{item.base_word}</b></span>}
          </div>
          <Stem item={item} values={stemValues} tone={stemTone} />
          {item.has_image && <ItemImage itemId={item.id} />}

          {isMc && (
            <div className="eh-opts eh-two" role="group" aria-label="选项">
              {(item.options || []).map((o, i) => {
                const L = LETTERS[i];
                const isRight = !!r && i === rightIdx;
                const isMine = !!r && i === mineIdx;
                const cls = !r ? '' : isRight ? 'eh-right' : isMine ? 'eh-wrong' : 'eh-dim';
                return (
                  <button key={L} type="button" disabled={!!r || sending} className={`eh-opt ${cls}`}
                    aria-label={isRight ? `${L} ${o},正确答案` : isMine ? `${L} ${o},你选的,不对` : undefined}
                    onClick={() => { if (!isAccidentalTap()) void submit(L); }}>
                    <span className="eh-letter">{isRight ? '✓' : L}</span>
                    <span className="eh-grow eh-tk-opt-text">{o}</span>
                    {isMine && !isRight && <span className="eh-tk-opt-tag">你选的</span>}
                    {!r && <span className="eh-kbd eh-tk-opt-kbd">{i + 1}</span>}
                  </button>
                );
              })}
            </div>
          )}

          {item.kind === 'fill' && !r && (
            <form id="eh-tk-fill" className="eh-tk-fills" onSubmit={(e) => { e.preventDefault(); if (fillReady && !isAccidentalTap()) void submit(values); }}>
              {values.map((v, i) => (
                <div key={i}>
                  {values.length > 1 && <div className="eh-tk-fill-label">第 {i + 1} 个空</div>}
                  <input ref={i === 0 ? firstInput : undefined} value={v} autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false}
                    onChange={(e) => setValues((vs) => vs.map((x, j) => (j === i ? e.target.value : x)))}
                    placeholder={values.length > 1 ? `第 ${i + 1} 个空` : '写在这里'} aria-label={`第 ${i + 1} 个空`}
                    disabled={sending} className="eh-field eh-tk-input" />
                </div>
              ))}
            </form>
          )}

          {r && (
            <div ref={fbRef} className={`eh-fb ${r.correct ? 'eh-ok' : 'eh-no'}`} role="status">
              <div className="eh-title">{r.correct ? '对啦!' : '这题没对'}</div>
              {!r.correct && (
                <div className="eh-t-sm">
                  <b>正确答案:{r.answer_text}</b>
                  {isMc && mineIdx >= 0 ? `(你选的是 ${r.yours} ${item.options?.[mineIdx] || ''})` : ''}
                  {!isMc && r.yours && !blankAnswer(r.yours) ? `(你写的是 ${r.yours})` : ''}
                </div>
              )}
              {!r.correct && r.why && <div className="eh-tk-why"><b>{isMc && mineIdx >= 0 ? `选 ${r.yours} 错在哪:` : '错在哪:'}</b>{r.why}</div>}
              {r.explain && <div className="eh-t-sm"><b>讲解:</b>{r.explain}</div>}
            </div>
          )}
        </article>
      </main>

      <div className="eh-stage-dock">
        {r ? (
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={next}>
            {isLast ? '看今天练了什么' : '下一题'}<span className="eh-kbd eh-tk-kbd-d">↵</span>
          </button>
        ) : isMc ? (
          <div className="eh-tk-dockhint" style={{ minHeight: 58, display: 'grid', placeItems: 'center' }}>
            {sending ? '正在交…' : '点一个选项就交了 · 电脑上按 1–4 或 A–D'}
          </div>
        ) : (
          <div className="eh-grid-2">
            <button type="button" className="eh-btn eh-btn-ghost" disabled={sending}
              onClick={() => { if (!isAccidentalTap()) void submit(values.map(() => '')); }}>
              不会
            </button>
            <button type="submit" form="eh-tk-fill" className="eh-btn eh-btn-primary" disabled={!fillReady || sending}>
              {sending ? '正在交…' : '交这一题'}<span className="eh-kbd eh-tk-kbd-d">↵</span>
            </button>
          </div>
        )}
      </div>

      <aside className="eh-stage-side" aria-label="小卷进度和快捷键">
        <div className="eh-side-card">
          <h3>{quiz.total} 道题 <small>在做第 {Math.min(idx + 1, quiz.total)} 道</small></h3>
          <div className="eh-wordmap">
            {quiz.items.map((x, i) => (
              <span key={x.id} className={x.result ? (x.result.correct ? 'eh-ok' : 'eh-no') : i === idx ? 'eh-cur' : ''}>{i + 1}</span>
            ))}
          </div>
          <div className="eh-legend">
            <span><i style={{ background: 'var(--green-soft)' }} />对了</span>
            <span><i style={{ background: 'var(--coral-soft)' }} />没对</span>
            <span><i style={{ boxShadow: 'inset 0 0 0 2px var(--orange)' }} />现在</span>
          </div>
          <p className="eh-t-sm eh-muted" style={{ margin: '10px 0 0' }}>每道只认第一次交的,交了就不能改。</p>
        </div>
        {quiz.mode === 'diagnose' && (
          <div className="eh-side-card">
            <h3>这一份是摸底</h3>
            <p className="eh-t-sm" style={{ margin: 0 }}>题库里考得多的点各出一道,再加几个你背单词时错过的词。</p>
            <p className="eh-t-sm eh-muted" style={{ margin: '8px 0 0' }}>做完就知道哪些你已经会了,之后先练还没会的。</p>
          </div>
        )}
        <div className="eh-side-card">
          <h3>键盘就能做</h3>
          <div className="eh-keys">
            <div><span className="eh-kbd">1</span>–<span className="eh-kbd">4</span> 或 <span className="eh-kbd">A</span>–<span className="eh-kbd">D</span> 选一个(选了就交)</div>
            <div><span className="eh-kbd">↵</span> 交这一题 / 下一题</div>
          </div>
        </div>
      </aside>
    </div>
  );
}
