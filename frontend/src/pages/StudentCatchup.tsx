/**
 * 学生「小鹰老师摸摸底」(2026-11-01,查缺补漏试点)。规则真源 backend/app/services/catchup.py 文件头。
 *
 * 一题一个词: 看英文选中文(有「不认识」,不会就别猜 —— 猜对了反而补不上),对 2 个的单元再写 2 个确认。
 * 答案只在服务器判,下发的题没有答案。孩子可以随时「先测到这」,测过的照样算。
 * 测完: 哪几个单元要补;小鹰老师之后每天的任务里会带上这几个单元。
 *
 * 2026-12 换成新设计「折纸课桌」的学习舞台(原型 screens/tasks/catchup.html,样式 styles/pages/tasks.css):
 * 只换样子和交互 —— 只认当前这一题、换题后 350ms 内的余点不算、1–4 选 0 不认识、错了停一下给看对的、
 * 「先测到这」按老师的设置显示(后端也拦),全部照旧。
 * 新的: 第一题之前先单独讲一屏规则(没答过题时);「先测到这」和左上 ✕ 用底部弹层问一句(原来是浏览器自带的确认框),
 * ✕ 多一个「先离开,下次接着测」;选错时自己选的标红、对的标绿。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { autopilotApi, type CatchupState } from '../api/autopilot';
import { toast } from '../components/Toast';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import { getErrorMessage } from '../utils/errorMessage';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import '../styles/pages/tasks.css';

const FEEDBACK_MS = 900;
const HOME = '/student/dashboard';

export default function StudentCatchup() {
  const navigate = useNavigate();
  const [state, setState] = useState<CatchupState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; right: string; picked?: number } | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const s = await autopilotApi.catchup();
      setState(s);
      markShown();
    } catch (e) {
      setLoadError(getErrorMessage(e, '摸底没打开,稍后再试'));
    }
  }, [markShown]);
  useEffect(() => { void load(); }, [load]);

  const q = state?.question ?? null;
  // 还一题没答: 先单独讲一屏规则(只是先看一眼,题目已经在服务器上排好了)
  const showIntro = !!q && (state?.answered ?? 0) === 0 && !introDone;
  useEffect(() => {
    setText('');
    if (q?.type === 'spell' && !showIntro) setTimeout(() => inputRef.current?.focus(), 50);
  }, [q?.word_id, q?.type, showIntro]);

  const submit = async (body: { choice?: number; text?: string; dont_know?: boolean }) => {
    if (!q || busy || feedback) return;
    if (isAccidentalTap()) return;   // 换题后 350ms 内的余点不算
    setBusy(true);
    try {
      const r = await autopilotApi.catchupAnswer({ word_id: q.word_id, ...body });
      if (r.stale) { setState(r); markShown(); return; }
      // 错了停一下给他看正确的;对了很快过去(浮躁的孩子等不了)
      setFeedback({ ok: !!r.correct, right: r.right || '', picked: body.choice });
      setTimeout(() => {
        setFeedback(null);
        setState(r);
        markShown();
      }, r.correct ? 350 : FEEDBACK_MS + (body.dont_know ? 300 : 600));
    } catch (e) {
      toast.error(getErrorMessage(e, '没交上,再点一次'));
    } finally {
      setBusy(false);
    }
  };

  // 「先测到这」: 原来是 window.confirm,现在是底部弹层里点「先测到这,看结果」
  const finishEarly = async () => {
    if (busy) return;
    setBusy(true);
    try {
      setState(await autopilotApi.catchupFinish());
      setExitOpen(false);
    } catch (e) {
      toast.error(getErrorMessage(e, '没结束成功,再点一次'));
    } finally {
      setBusy(false);
    }
  };

  const startQuiz = useCallback(() => {
    setIntroDone(true);
    markShown();   // 「开始摸底」和「不认识」在同一个位置: 这一下不能点穿到下一屏
  }, [markShown]);
  const closeExit = useCallback(() => { setExitOpen(false); markShown(); }, [markShown]);

  // 物理键盘: 1-4 选、0 / ? 不认识(打字的时候不劫持)
  useEffect(() => {
    if (q?.type !== 'choice' || showIntro || exitOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      const n = Number(e.key);
      if (n >= 1 && n <= (q.options?.length || 0)) void submit({ choice: n - 1 });
      else if (e.key === '0' || e.key === '?') void submit({ dont_know: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const done = state?.status === 'done' || state?.status === 'skipped';
  const total = (state?.answered ?? 0) + (state?.left ?? 0);
  const pct = total ? Math.round(((state?.answered ?? 0) / total) * 100) : 0;
  const inQuiz = !!q && !done && !showIntro && !loadError;
  const canFinish = !done && !!state && state.status !== 'none' && state.can_finish_early !== false;

  // 回车 = 开始摸底;Esc = 先离开(先问一句)。弹层开着时 Esc 归弹层管
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || exitOpen) return;
      if (showIntro && e.key === 'Enter') { e.preventDefault(); startQuiz(); }
      else if (inQuiz && e.key === 'Escape') { e.preventDefault(); setExitOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showIntro, inQuiz, exitOpen, startQuiz]);

  const where = inQuiz && q ? `摸摸底 · ${q.unit}${q.type === 'spell' ? ' · 写一写' : ''}` : '小鹰老师摸摸底';

  let body: ReactNode;
  let dock: ReactNode;
  if (loadError) {
    body = (
      <article className="eh-qcard eh-fade">
        <EhState kind="error" title="摸底没打开" desc={`${loadError.replace(/[。.!!]+$/, '')}。刚才答过的都已经记下了,不用重做。`} />
      </article>
    );
    dock = (
      <div className="eh-grid-2">
        <button type="button" className="eh-btn eh-btn-ghost" onClick={() => navigate(HOME)}>回今天</button>
        <button type="button" className="eh-btn eh-btn-primary" onClick={() => void load()}>再试一次</button>
      </div>
    );
  } else if (!state || (!done && state.status !== 'none' && !q)) {
    body = (
      <article className="eh-qcard eh-col eh-gap-16" aria-busy="true" aria-label="加载中">
        <div className="eh-skel" style={{ height: 14, width: '40%', margin: '0 auto' }} />
        <div className="eh-skel" style={{ height: 52, width: '60%', margin: '0 auto' }} />
        <div className="eh-opts eh-two">{[0, 1, 2, 3].map((i) => <div key={i} className="eh-skel" style={{ height: 58 }} />)}</div>
      </article>
    );
    dock = <div className="eh-skel" style={{ height: 58 }} />;
  } else if (state.status === 'none') {
    body = (
      <article className="eh-qcard eh-fade">
        <EhState kind="empty" title="现在没有要做的摸底" desc="老师打开摸底后,这里会出现题目。" />
      </article>
    );
    dock = <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => navigate(HOME)}>回今天</button>;
  } else if (done) {
    body = <Result s={state} />;
    dock = <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => navigate(HOME)}>回今天</button>;
  } else if (q && showIntro) {
    body = (
      <article className="eh-qcard eh-col eh-gap-12 eh-center eh-fade">
        <img src="/eh/art/tutor.webp" alt="" className="eh-tk-art" />
        <h1 className="eh-h1">小鹰老师先看看你会哪些词</h1>
        <p className="eh-muted" style={{ margin: 0 }}>会的单元以后就不用再背,小鹰老师只帮你补不会的。</p>
        <div className="eh-tk-rule">不认识就点「不认识」,别猜<small>猜对了反而补不上</small></div>
        <div className="eh-row eh-wrap eh-gap-8" style={{ justifyContent: 'center' }}>
          {state.minutes ? <span className="eh-chip eh-lg">大约 {state.minutes} 分钟</span> : null}
          {state.can_finish_early !== false && <span className="eh-chip eh-lg">随时可以「先测到这」</span>}
        </div>
      </article>
    );
    dock = (
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={startQuiz}>
        开始摸底<span className="eh-kbd eh-tk-kbd-d">↵</span>
      </button>
    );
  } else if (q) {
    const lock = busy || !!feedback;
    body = (
      <article key={`${q.word_id}-${q.type}`} className="eh-qcard eh-col eh-gap-12 eh-fade" aria-live="polite">
        {q.type === 'choice' ? (
          <>
            <div className="eh-tk-ask">这个词是什么意思?</div>
            <div className="eh-tk-prompt">
              <div className={`eh-bigword ${(q.word || '').length > 11 ? 'eh-tk-long' : ''}`}>{q.word}</div>
            </div>
            <div className="eh-opts eh-two" role="group" aria-label="选项">
              {(q.options || []).map((o, i) => {
                const isRight = !!feedback && o === feedback.right;
                const isMine = !!feedback && !feedback.ok && i === feedback.picked && !isRight;
                const cls = !feedback ? '' : isRight ? 'eh-right' : isMine ? 'eh-wrong' : 'eh-dim';
                return (
                  <button key={i} type="button" disabled={lock} className={`eh-opt ${cls}`} onClick={() => void submit({ choice: i })}
                    aria-label={isRight ? `${o},正确答案` : isMine ? `你选了 ${o},不对` : undefined}>
                    <span className="eh-letter">{isRight ? '✓' : i + 1}</span>
                    <span className="eh-grow eh-tk-opt-text">{o}</span>
                    {isMine && <span className="eh-tk-opt-tag">你选的</span>}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <form id="eh-tk-cu-spell" className="eh-col eh-gap-12" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void submit({ text }); }}>
            <div className="eh-tk-ask">写出这个词的英文</div>
            <div className="eh-tk-prompt">
              <div className="eh-tk-cn">{q.meaning}</div>
              <div className="eh-tk-hint"><span className="eh-num">{q.letters}</span> 个字母,<b>{q.first}</b> 开头</div>
            </div>
            <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} disabled={lock}
              autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} aria-label="写英文"
              className="eh-field eh-tk-input" />
          </form>
        )}
        {feedback && (
          <div className={`eh-fb ${feedback.ok ? 'eh-ok' : 'eh-no'}`} role="status">
            <div className="eh-title">
              {feedback.ok ? '对了' : <span>是「<span className={q.type === 'spell' ? 'eh-word' : ''}>{feedback.right}</span>」,记下来</span>}
            </div>
            {!feedback.ok && <div className="eh-t-sm">小鹰老师会给你补。</div>}
          </div>
        )}
      </article>
    );
    dock = feedback ? (
      <div className="eh-tk-countline" role="status">{feedback.ok ? '对了,下一题…' : '下一题马上来…'}</div>
    ) : q.type === 'choice' ? (
      <div className="eh-col eh-gap-4">
        <button type="button" className="eh-btn eh-tk-dunno eh-block eh-lg" disabled={busy} onClick={() => void submit({ dont_know: true })}>
          不认识<span className="eh-kbd eh-tk-kbd-d">0</span>
        </button>
        <div className="eh-tk-dockhint">不会就点这个,别猜</div>
      </div>
    ) : (
      <div className="eh-col eh-gap-4">
        <button type="submit" form="eh-tk-cu-spell" className="eh-btn eh-btn-primary eh-block eh-lg" disabled={busy || !text.trim()}>
          写好了<span className="eh-kbd eh-tk-kbd-d">↵</span>
        </button>
        <button type="button" className="eh-btn eh-btn-text" disabled={busy} onClick={() => void submit({ dont_know: true })}>不认识</button>
      </div>
    );
  }

  const sideFor = inQuiz || showIntro || done;
  return (
    <div className="eh-root eh-stage eh-tk-stage">
      <header className="eh-stage-top">
        <div className="eh-line1">
          {inQuiz ? (
            <button type="button" className="eh-icon-btn" aria-label="先离开(下次接着测)" onClick={() => setExitOpen(true)}><EhIcon name="close" /></button>
          ) : (
            <button type="button" className="eh-icon-btn" aria-label="回今天" onClick={() => navigate(HOME)}><EhIcon name="close" /></button>
          )}
          <img src="/tutor-avatar.jpg" alt="" className="eh-avatar" style={{ width: 28, height: 28 }} />
          <div className="eh-where eh-trunc" style={{ textAlign: 'left' }}>{where}</div>
          {canFinish && !showIntro ? (
            <button type="button" className="eh-tk-finish" onClick={() => setExitOpen(true)} disabled={busy}>先测到这</button>
          ) : <span style={{ width: 44 }} />}
        </div>
        {inQuiz && (
          <div className="eh-steps" aria-label={`已经答了 ${state?.answered ?? 0} 题,大约还剩 ${state?.left ?? 0} 题`}>
            <div className="eh-s eh-now">
              <i><b style={{ width: `${pct}%`, transition: 'width .3s var(--ease)' }} /></i>
              <span>已答 {state?.answered ?? 0} 题{state?.left ? ` · 大约还剩 ${state.left} 题` : ''}</span>
            </div>
          </div>
        )}
      </header>

      <main className="eh-stage-body">{body}</main>
      <div className="eh-stage-dock">{dock}</div>

      {sideFor && (
        <aside className="eh-stage-side" aria-label="摸底说明和快捷键">
          {inQuiz && q && (
            <div className="eh-side-card">
              <h3>现在测:{q.unit}</h3>
              <p className="eh-t-sm" style={{ margin: 0 }}>
                已答 <b className="eh-num">{state?.answered ?? 0}</b> 题{state?.units_done ? `,测完了 ${state.units_done} 个单元` : ''}。
              </p>
              <p className="eh-t-sm eh-muted" style={{ margin: '8px 0 0' }}>每个单元先选 3 个意思:3 个都对算会;对 2 个再写 2 个确认;对 1 个以下要补。从在学的单元往前测,连着 3 个单元都会就停。</p>
            </div>
          )}
          {showIntro && (
            <div className="eh-side-card">
              <h3>怎么算「会」</h3>
              <div className="eh-keys">
                <div>每个单元出 3 个选意思</div>
                <div>3 个都对 → 会,以后不再背</div>
                <div>对 2 个 → 再写 2 个确认</div>
                <div>对 1 个以下 → 要补</div>
              </div>
            </div>
          )}
          {(inQuiz || showIntro) && (
            <div className="eh-side-card">
              <h3>键盘就能做</h3>
              <div className="eh-keys">
                <div><span className="eh-kbd">1</span>–<span className="eh-kbd">4</span> 选意思</div>
                <div><span className="eh-kbd">0</span> 不认识</div>
                <div><span className="eh-kbd">↵</span> 开始 / 写好了</div>
                <div><span className="eh-kbd">Esc</span> 先离开(会先问一句)</div>
              </div>
            </div>
          )}
          {done && state?.status === 'done' && (
            <div className="eh-side-card">
              <h3>接下来会怎样</h3>
              <div className="eh-keys">
                <div>每天的任务里多几个要补的词</div>
                <div>补上一个单元 = 这个单元的组都学会</div>
                <div>老师那边看得到这次结果</div>
              </div>
            </div>
          )}
        </aside>
      )}

      <EhSheet open={exitOpen} onClose={closeExit} label={canFinish ? '先测到这里吗' : '先离开吗'}>
        <div className="eh-tk-sheet-row">
          <img src="/eh/art/tutor.webp" alt="" />
          <div>
            <h2 className="eh-h2">{canFinish ? '先测到这里?' : '先离开?'}</h2>
            <p className="eh-t-sm eh-muted" style={{ margin: '4px 0 0' }}>
              {canFinish
                ? `测过的${state?.units_done ? ` ${state.units_done} 个` : ''}单元照样算,剩下的以后再说。`
                : '老师想让你这次测完。现在离开也没关系,下次进来接着测。'}
            </p>
          </div>
        </div>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" data-autofocus onClick={closeExit}>接着测</button>
        {canFinish && (
          <button type="button" className="eh-btn eh-btn-ghost eh-block eh-mt-8" disabled={busy} onClick={() => void finishEarly()}>
            {busy ? '正在结束…' : '先测到这,看结果'}
          </button>
        )}
        <button type="button" className="eh-btn eh-btn-text eh-block" onClick={() => navigate(HOME)}>先离开,下次接着测</button>
      </EhSheet>
    </div>
  );
}

function Result({ s }: { s: CatchupState }) {
  const r = s.result;
  if (!r) return null;
  if (s.status === 'skipped') {
    return (
      <article className="eh-qcard eh-fade">
        <EhState kind="empty" title={r.note || '现在没什么要摸底的'} />
      </article>
    );
  }
  const gaps = r.gaps.filter((g) => !g.blocked);
  const blocked = r.gaps.filter((g) => g.blocked);
  const name = (g: { book: string; unit: string }) => `${g.book.replace('人教版', '')} · ${g.unit}`;
  return (
    <article className="eh-qcard eh-col eh-gap-16 eh-fade">
      <div className="eh-row">
        <img src="/eh/art/pg-catchup.webp" alt="" className="eh-tk-art-sm" />
        <div>
          <h1 className="eh-h1">摸完底了</h1>
          <p className="eh-t-sm eh-muted" style={{ margin: '4px 0 0' }}>一共答了 <span className="eh-num">{r.questions}</span> 题</p>
        </div>
      </div>
      <div className="eh-tk-resgrid eh-col eh-gap-12">
        <div className="eh-tk-known">
          <span className="eh-tk-n">{r.known_units}</span>
          <div><div className="eh-h3">个单元已经会了</div><div className="eh-t-sm eh-muted">这些单元的词以后不用再背</div></div>
        </div>
        {r.gap_units ? (
          <div>
            <h2 className="eh-h3">要补的 {r.gap_units} 个单元</h2>
            {gaps.length > 0 && (
              <>
                <div className="eh-mt-8">
                  {gaps.map((g) => (
                    <div key={g.unit_id} className="eh-tk-unit eh-tk-gap">
                      <span className="eh-tile-ico eh-orange" aria-hidden="true"><img src="/eh/ico/book.webp" alt="" /></span>
                      <div className="eh-grow eh-b">{name(g)}</div>
                    </div>
                  ))}
                </div>
                <p className="eh-t-sm eh-muted" style={{ margin: '8px 0 0' }}>小鹰老师会把这几个单元一点点放进每天的任务里,每天只多几个词,不会一下子很多。</p>
              </>
            )}
          </div>
        ) : (
          <div className="eh-inset eh-row">
            <span className="eh-tile-ico eh-green" aria-hidden="true"><img src="/eh/ico/party.webp" alt="" /></span>
            <div className="eh-h3">没有要补的,很棒!</div>
          </div>
        )}
      </div>
      {blocked.length > 0 && (
        <div className="eh-inset">
          <div className="eh-h3">{r.gap_units ? '其中 ' : ''}{blocked.length} 个单元的书还没开</div>
          <div className="eh-mt-8">
            {blocked.map((g) => (
              <div key={g.unit_id} className="eh-tk-unit eh-tk-wait">
                <span className="eh-tile-ico" style={{ background: 'var(--paper-2)' }} aria-hidden="true"><img src="/eh/ico/lock.webp" alt="" /></span>
                <div className="eh-grow">{name(g)}</div>
                <span className="eh-chip">等老师开</span>
              </div>
            ))}
          </div>
          <p className="eh-t-sm eh-muted" style={{ margin: '8px 0 0' }}>这几个单元的书你还没开,等老师开了小鹰老师再帮你补(老师那边看得到)。</p>
        </div>
      )}
    </article>
  );
}
