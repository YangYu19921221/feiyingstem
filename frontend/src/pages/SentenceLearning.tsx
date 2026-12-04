/**
 * 句子背诵(2026-10-11 重做,取代「英翻中选择 / 听句子默写」二选一的单遍版)。
 *
 * 单元按服务端切好的组走,每组: 听读 → 连词成句 → 开口背 → 默写 → 过关检测(80 分);
 * 最后一组过关后「跟读整篇」(整单元连着播,不打分)→ 总结。
 * - 错的句子放到本轮最后再来,一轮全对才进下一步(与分类学习同口径);每句只记首答
 * - 开口背不用语音识别、不自评,只判真的开口说够了长度
 * - 断点: 服务端记已过关几组,刷新/明天再来从下一组开始;组内进度不存(一组 6-8 分钟)
 * - 首答在每一步做完时上报(走可靠队列),过关检测通过再上报一次 group-pass
 *
 * 2026-12 换成「折纸课桌」学习舞台(原型 screens/modules/sentence-learn.html),上面这些一行没动:
 * 顶栏 ✕(先问再退)/ 在哪一单元第几组 / 第几句 + 五段步骤条;题卡在中间;主按钮在底部同一个位置;
 * 电脑 ≥1100 右边侧栏列这一组的句子(开口背、默写、过关时只列中文,不露答案)、单元里每组过没过、快捷键。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import useNetActiveTime from '../hooks/useNetActiveTime';
import useIdleDetector from '../hooks/useIdleDetector';
import usePresence from '../hooks/usePresence';
import { usePreventCopy } from '../hooks/usePreventCopy';
import { useAudio } from '../hooks/useAudio';
import FocusReminder from '../components/FocusReminder';
import { parseError } from '../utils/errorMessage';
import { stripDialogueDash } from '../utils/sentenceCheck';
import { earnFood } from '../api/pet';
import { dispatchPetEvent } from '../utils/petEventBus';
import {
  getLearnUnit, submitSentenceGroupPass, submitSentenceRecords,
  type LearnSentence, type LearnUnit, type SentenceStage,
} from '../api/sentences';
import ListenStage from '../components/sentence/ListenStage';
import ArrangeStage from '../components/sentence/ArrangeStage';
import SpeakStage from '../components/sentence/SpeakStage';
import DictationStage from '../components/sentence/DictationStage';
import ExamStage from '../components/sentence/ExamStage';
import ReadAlongStage from '../components/sentence/ReadAlongStage';
import type { FirstResult } from '../components/sentence/useRoundQueue';
import { PrimaryButton, SecondaryButton, StageDock, StepIntro } from '../components/sentence/ui';
import { StageSlotsContext, useStageKeys } from '../components/sentence/stage';
import { PASS_SCORE, STEP_NAMES } from '../components/sentence/constants';
import MarkedText from '../components/sentence/MarkedText';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import '../styles/pages/sentences.css';

type Phase =
  | { kind: 'intro'; step: number }
  | { kind: 'listen' } | { kind: 'arrange' } | { kind: 'speak' } | { kind: 'dictation' } | { kind: 'exam' }
  | { kind: 'examResult'; score: number; wrong: FirstResult[] }
  | { kind: 'readAlong' }
  | { kind: 'summary' };

const STEP_DESC = [
  '句子会循环播放,跟着读。会读了点「会读了」,没把握就「再听听」。',
  '看中文、听录音,把打乱的词块按顺序点出来。',
  '只看中文,凭记忆把英文大声说出来,说完会放原句给你对照。',
  '看中文,把英文整句写出来。大小写和标点不用管,写错的词会标出来。',
  `每句一道题,题型不一样,每题只答一次。${PASS_SCORE} 分过关。`,
];
const STEP_ORDER = ['listen', 'arrange', 'speak', 'dictation', 'exam'];

export default function SentenceLearning() {
  usePreventCopy();
  const goBack = useGoBack('/student/dashboard');
  const { unitId } = useParams<{ bookId: string; unitId: string }>();
  const uid = parseInt(unitId || '0', 10);

  const [data, setData] = useState<LearnUnit | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [groupIdx, setGroupIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: 'intro', step: 1 });
  // 每进一次过关检测 +1: 重测换一套题序,但同一次检测里重渲染不能重新出题
  const [examRun, setExamRun] = useState(0);
  const totals = useRef({ correct: 0, total: 0 });
  const [summaryStats, setSummaryStats] = useState({ correct: 0, total: 0 });
  // 只给侧栏画「每组过没过」用(这次过了哪几组);断点照旧以服务端 groups_passed 为准
  const [passedNow, setPassedNow] = useState<Set<number>>(() => new Set());
  const [asking, setAsking] = useState(false);

  // 舞台留给各阶段组件的位置(portal 目标)
  const [countEl, setCountEl] = useState<HTMLElement | null>(null);
  const [barEl, setBarEl] = useState<HTMLElement | null>(null);
  const [dockEl, setDockEl] = useState<HTMLElement | null>(null);
  const slots = useMemo(() => ({ count: countEl, bar: barEl, dock: dockEl }), [countEl, barEl, dockEl]);
  const rootRef = useRef<HTMLDivElement>(null);

  const { idle, takeDelta } = useNetActiveTime();
  const isNudge = useIdleDetector(30_000);
  usePresence({
    unitName: data ? `句子·${data.book_name} ${data.unit_name}` : undefined,
    idle,
    enabled: !!data,
  });

  useEffect(() => {
    if (!uid) return;
    getLearnUnit(uid)
      .then(d => {
        setData(d);
        // 断点: 已全过的单元从第 1 组重来;否则从下一组开始
        setGroupIdx(d.groups_passed >= d.groups.length ? 0 : d.groups_passed);
      })
      .catch(e => setLoadError(parseError(e, '加载失败').message));
  }, [uid]);

  // 退出页面把没报的时长补上
  const takeRef = useRef(takeDelta);
  useEffect(() => { takeRef.current = takeDelta; }, [takeDelta]);
  useEffect(() => () => {
    const sec = takeRef.current();
    if (sec > 0 && uid) submitSentenceRecords({ unit_id: uid, answers: [], session_seconds: sec }).catch(() => {});
  }, [uid]);

  /** 返回上报的 Promise: 过关要等首答落库后再报(两条写同时到 SQLite 会撞写锁,实测 500 一次靠重试队列补上) */
  const report = useCallback((stage: SentenceStage, first: FirstResult[]): Promise<unknown> => {
    totals.current.correct += first.filter(r => r.isCorrect).length;
    totals.current.total += first.length;
    const sent = submitSentenceRecords({
      unit_id: uid,
      session_seconds: takeDelta(),
      answers: first.map(r => ({
        sentence_id: r.sentence.id, stage, is_correct: r.isCorrect,
        answer: r.isCorrect ? undefined : r.answer,
      })),
    }).catch(() => { /* 已进可靠队列,稍后自动补交 */ });
    const right = first.filter(r => r.isCorrect).length;
    if (right > 0) dispatchPetEvent('correct', { combo: right });
    return sent;
  }, [uid, takeDelta]);

  // 退出: 学到一半先问一句(这一组没过关的部分不会存);别的时候直接退
  const midGroup = ['intro', 'listen', 'arrange', 'speak', 'dictation', 'exam'].includes(phase.kind)
    || (phase.kind === 'examResult' && phase.score < PASS_SCORE);
  const askExit = useCallback(() => {
    if (data && midGroup) setAsking(true); else goBack();
  }, [data, midGroup, goBack]);
  useStageKeys(rootRef, askExit);

  if (loadError || !data || data.groups.length === 0) {
    return (
      <div className="eh-root eh-stage eh-sn-stage">
        <header className="eh-stage-top">
          <div className="eh-line1">
            <button type="button" className="eh-icon-btn" aria-label="退出" onClick={() => goBack()}><EhIcon name="close" /></button>
            <div className="eh-where">句子背诵</div>
            <div className="eh-count" />
          </div>
        </header>
        <main className="eh-sn-loading">
          {loadError ? (
            <section className="eh-card">
              <EhState kind="error" title="这个单元没打开"
                desc={<>{loadError}。背过的进度都记着,回去再点一次试试。</>}
                action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => goBack()}>回去选单元</button>} />
            </section>
          ) : !data ? (
            <EhState kind="loading" title="正在取这个单元的句子…" />
          ) : (
            <section className="eh-card">
              <EhState kind="empty" title="这个单元还没有句子"
                desc="老师传好句子以后才能背。先换一个单元吧。"
                action={<button type="button" className="eh-btn eh-btn-ghost" onClick={() => goBack()}>换一个单元</button>} />
            </section>
          )}
        </main>
      </div>
    );
  }

  const group: LearnSentence[] = data.groups[groupIdx] ?? [];
  const isLastGroup = groupIdx + 1 >= data.groups.length;
  const allSentences = data.groups.flat();

  const startStep = (step: number) => {
    const kinds = ['listen', 'arrange', 'speak', 'dictation', 'exam'] as const;
    if (step === 5) setExamRun(n => n + 1);
    setPhase({ kind: kinds[step - 1] });
  };

  const onExamDone = (score: number, first: FirstResult[]) => {
    const sent = report('exam', first);
    if (score >= PASS_SCORE) {
      void sent.finally(() => submitSentenceGroupPass(uid, groupIdx, score).catch(() => {}));
      setPassedNow(s => new Set(s).add(groupIdx));
    }
    setPhase({ kind: 'examResult', score, wrong: first.filter(r => !r.isCorrect) });
  };

  const finishUnit = () => {
    const { correct, total } = totals.current;
    setSummaryStats({ correct, total });
    if (total > 0) {
      earnFood({ score: correct, total, mode: 'spelling' })
        .then(() => dispatchPetEvent('complete')).catch(() => {});
    }
    setPhase({ kind: 'summary' });
  };

  const body = (() => {
    switch (phase.kind) {
      case 'intro':
        return (
          <>
            <StepIntro step={phase.step} title={STEP_NAMES[phase.step - 1]} desc={STEP_DESC[phase.step - 1]}>
              {phase.step === 1 && <GroupPreview group={group} groupIdx={groupIdx} />}
            </StepIntro>
            <StageDock>
              <PrimaryButton onClick={() => startStep(phase.step)}>
                {phase.step === 1 ? `开始第 ${groupIdx + 1} 组` : `开始${STEP_NAMES[phase.step - 1]}`}
              </PrimaryButton>
            </StageDock>
          </>
        );
      case 'listen':
        return <ListenStage key={`l${groupIdx}`} items={group} onDone={() => setPhase({ kind: 'intro', step: 2 })} />;
      case 'arrange':
        return <ArrangeStage key={`a${groupIdx}`} items={group} onDone={first => { report('arrange', first); setPhase({ kind: 'intro', step: 3 }); }} />;
      case 'speak':
        return <SpeakStage key={`s${groupIdx}`} items={group} unitId={uid} onDone={() => setPhase({ kind: 'intro', step: 4 })} />;
      case 'dictation':
        return <DictationStage key={`d${groupIdx}`} items={group} onDone={first => { report('dictation', first); setPhase({ kind: 'intro', step: 5 }); }} />;
      case 'exam':
        return <ExamStage key={`e${groupIdx}-${examRun}`} items={group} onDone={onExamDone} />;
      case 'examResult':
        return (
          <ExamResult
            score={phase.score}
            wrong={phase.wrong}
            total={group.length}
            groupNo={groupIdx + 1}
            isLastGroup={isLastGroup}
            onNext={() => {
              if (isLastGroup) setPhase({ kind: 'readAlong' });
              else { setGroupIdx(groupIdx + 1); setPhase({ kind: 'intro', step: 1 }); }
            }}
            onRetry={() => { setExamRun(n => n + 1); setPhase({ kind: 'exam' }); }}
            onRelearn={() => setPhase({ kind: 'intro', step: 1 })}
          />
        );
      case 'readAlong':
        return <ReadAlongStage sentences={allSentences} onDone={finishUnit} />;
      case 'summary': {
        const { correct, total } = summaryStats;
        const rate = total > 0 ? Math.round((correct / total) * 100) : 0;
        return (
          <>
            <section className="eh-result-hero eh-great eh-sn-hero eh-fade">
              <div className="eh-confetti" />
              <div className="eh-art"><img src="/eh/art/result-sentence-great.webp" alt="" /></div>
              <div className="eh-score" style={{ fontSize: 40 }}>背完了</div>
              <div className="eh-sn-hero-t">{data.unit_name}</div>
            </section>
            <div className="eh-stat3">
              <div className="eh-stat"><div className="eh-v">{allSentences.length}</div><div className="eh-k">句</div></div>
              <div className="eh-stat"><div className="eh-v eh-c-green">{rate}%</div><div className="eh-k">第一次就做对</div></div>
              <div className="eh-stat"><div className="eh-v">{data.groups.length}</div><div className="eh-k">组都过关</div></div>
            </div>
            <StageDock>
              <PrimaryButton onClick={goBack}>换一个单元</PrimaryButton>
              <SecondaryButton onClick={() => { totals.current = { correct: 0, total: 0 }; setGroupIdx(0); setPhase({ kind: 'intro', step: 1 }); }}>
                <EhIcon name="history" />从头再背一遍
              </SecondaryButton>
            </StageDock>
          </>
        );
      }
    }
  })();

  const where = phase.kind === 'readAlong' ? `${data.unit_name} · 跟读整篇`
    : phase.kind === 'summary' ? data.unit_name
    : `${data.unit_name} · 第 ${groupIdx + 1}/${data.groups.length} 组`;
  const showSteps = !['readAlong', 'summary'].includes(phase.kind);
  const curStep = phase.kind === 'intro' ? phase.step - 1
    : phase.kind === 'examResult' ? (phase.score >= PASS_SCORE ? 5 : 4)
    : STEP_ORDER.indexOf(phase.kind);
  const showSide = phase.kind !== 'summary' && phase.kind !== 'readAlong';
  // 听读之前英文都能看(开组、听读);连词成句开始英文藏起来,侧栏只列中文
  const showEnglish = (phase.kind === 'intro' && phase.step === 1) || phase.kind === 'listen';

  return (
    <StageSlotsContext.Provider value={slots}>
      <div ref={rootRef} className="eh-root eh-stage eh-sn-stage">
        <header className="eh-stage-top">
          <div className="eh-line1">
            <button type="button" className="eh-icon-btn" aria-label="退出" onClick={askExit}><EhIcon name="close" /></button>
            <div className="eh-where">{where}</div>
            <div className="eh-count" ref={setCountEl} />
          </div>
          {showSteps && (
            <div className="eh-steps" aria-label={`学习步骤,现在是第 ${Math.min(curStep + 1, 5)} 步`}>
              {STEP_NAMES.map((name, i) => (
                <div key={name} className={`eh-s ${i < curStep ? 'eh-done' : i === curStep ? 'eh-now' : ''}`}>
                  <i ref={i === curStep ? setBarEl : undefined}>{i < curStep && <b />}</i>
                  <span>{name}</span>
                </div>
              ))}
            </div>
          )}
        </header>

        <main className="eh-stage-body">{body}</main>
        <div className="eh-stage-dock" ref={setDockEl} />

        {showSide && (
          <aside className="eh-stage-side eh-sn-side" aria-label="这一组的句子和进度">
            <SideGroup group={group} showEnglish={showEnglish} />
            <section className="eh-side-card">
              <h3>这个单元 <small><span className="eh-num">{allSentences.length}</span> 句 · <span className="eh-num">{data.groups.length}</span> 组</small></h3>
              <div className="eh-wordmap">
                {data.groups.map((_, i) => {
                  const passed = passedNow.has(i) || i < Math.max(data.groups_passed, groupIdx) || data.groups_passed >= data.groups.length;
                  const cur = i === groupIdx && !passedNow.has(i);
                  return <span key={i} className={cur ? 'eh-cur' : passed ? 'eh-ok' : undefined}>{i + 1}</span>;
                })}
              </div>
              <div className="eh-legend">
                <span><i style={{ background: 'var(--green-soft)' }} />过关了</span>
                <span><i style={{ boxShadow: 'inset 0 0 0 2px var(--orange)' }} />在背</span>
                <span><i style={{ background: 'var(--paper-2)' }} />还没背</span>
              </div>
              <p className="eh-t-xs eh-muted">每组都过关后,整个单元跟读一遍。</p>
            </section>
            <section className="eh-side-card">
              <h3>键盘就能背</h3>
              <div className="eh-keys">
                <div><span className="eh-kbd">↵</span> 下一步 / 交这一题</div>
                <div><span className="eh-kbd">R</span> 再听一遍</div>
                <div><span className="eh-kbd">1</span>–<span className="eh-kbd">4</span> 选意思</div>
                <div><span className="eh-kbd">Esc</span> 先不背了(会先问一句)</div>
              </div>
            </section>
          </aside>
        )}

        {phase.kind !== 'summary' && <FocusReminder nudge={isNudge} block={idle} />}

        <EhSheet open={asking} onClose={() => setAsking(false)} title="先退出吗?">
          <p className="eh-t-sm eh-muted" style={{ marginTop: 0 }}>
            {groupIdx > 0 || data.groups_passed > 0 ? '已经过关的组都记下了;' : ''}
            第 {groupIdx + 1} 组还没过关,下次从这一组开头来。
          </p>
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" data-autofocus onClick={() => setAsking(false)}>接着背</button>
          <button type="button" className="eh-btn eh-btn-text eh-block eh-mt-8" onClick={() => { setAsking(false); goBack(); }}>先退出</button>
        </EhSheet>
      </div>
    </StageSlotsContext.Provider>
  );
}

/** 开组: 这一组有哪几句(一问一答放在一起背) */
function GroupPreview({ group, groupIdx }: { group: LearnSentence[]; groupIdx: number }) {
  const dialogue = group.some(s => s.is_dialogue);
  return (
    <>
      <div className="eh-sn-label" style={{ marginTop: 16 }}>第 {groupIdx + 1} 组 · <span className="eh-num">{group.length}</span> 句</div>
      <div className="eh-sn-sents eh-mt-8">
        {group.map(s => (
          <div key={s.id} className="eh-sn-sent">
            <div className="eh-sn-en"><MarkedText text={s.english} marked={s.marked} /></div>
            <div className="eh-sn-zh">{s.chinese}</div>
          </div>
        ))}
      </div>
      <p className="eh-t-sm eh-muted" style={{ margin: '12px 0 0' }}>
        {dialogue ? '一问一答的几句放在一起背。' : ''}五步做完、过关 {PASS_SCORE} 分,这一组就背下来了。
        {group.some(s => s.marked) ? '橙色的是老师标的高频词。' : ''}
      </p>
    </>
  );
}

/** 侧栏: 这一组的句子。连词成句开始只列中文(英文这时候是答案) */
function SideGroup({ group, showEnglish }: { group: LearnSentence[]; showEnglish: boolean }) {
  const { playAudio } = useAudio();
  return (
    <section className="eh-side-card">
      <h3><span>这一组 <span className="eh-num">{group.length}</span> 句</span> <small>{showEnglish ? '点喇叭听' : '英文先藏起来'}</small></h3>
      <div className="eh-side-words">
        {group.map(s => (
          <div key={s.id} className="eh-sw">
            <div className="eh-grow">
              {showEnglish && <div className="eh-word eh-sn-hl"><MarkedText text={s.english} marked={s.marked} /></div>}
              <div className={showEnglish ? 'eh-m' : 'eh-sn-zhline'}>{s.chinese}</div>
            </div>
            {showEnglish && (
              <button type="button" className="eh-speak eh-sm" aria-label="听这句" onClick={() => playAudio(s.tts_text || stripDialogueDash(s.english))}>
                <EhIcon name="speaker" />
              </button>
            )}
          </div>
        ))}
      </div>
      {!showEnglish && <p className="eh-t-xs eh-muted">开口背、默写、过关时只给中文,英文在这里也不露。</p>}
    </section>
  );
}

function ExamResult({ score, wrong, total, groupNo, isLastGroup, onNext, onRetry, onRelearn }: {
  score: number; wrong: FirstResult[]; total: number; groupNo: number; isLastGroup: boolean;
  onNext: () => void; onRetry: () => void; onRelearn: () => void;
}) {
  const { playAudio } = useAudio();
  const passed = score >= PASS_SCORE;
  const tone = !passed ? 'retry' : score === 100 ? 'great' : 'good';
  return (
    <>
      <section className={`eh-result-hero eh-${tone} eh-sn-hero eh-fade`}>
        {passed && <div className="eh-confetti" />}
        <div className="eh-art"><img src={`/eh/art/result-sentence-${tone}.webp`} alt="" /></div>
        <div className="eh-score">{score}<small> 分</small></div>
        <div className="eh-sn-hero-t">
          {passed ? `过关了 · 第 ${groupNo} 组背下来了` : `还差一点,${PASS_SCORE} 分过关`}
        </div>
      </section>
      <div className="eh-stat3">
        <div className="eh-stat"><div className="eh-v">{total}</div><div className="eh-k">道题</div></div>
        <div className="eh-stat"><div className="eh-v eh-c-green">{total - wrong.length}</div><div className="eh-k">做对</div></div>
        <div className="eh-stat"><div className="eh-v">{PASS_SCORE}</div><div className="eh-k">过关线</div></div>
      </div>
      {wrong.length > 0 && (
        <section className="eh-card eh-list eh-sn-redo">
          <div className="eh-li" style={{ minHeight: 0, paddingBottom: 4 }}><h2 className="eh-h3">这几句再记一记</h2></div>
          {wrong.map(r => (
            <div key={r.sentence.id} className="eh-li">
              <div className="eh-grow">
                <div className="eh-word eh-sn-hl"><MarkedText text={r.sentence.english} marked={r.sentence.marked} /></div>
                <div className="eh-meta">{r.sentence.chinese}</div>
              </div>
              <button type="button" className="eh-speak eh-sm" aria-label="听这句"
                onClick={() => playAudio(r.sentence.tts_text || stripDialogueDash(r.sentence.english))}>
                <EhIcon name="speaker" />
              </button>
            </div>
          ))}
        </section>
      )}
      <StageDock>
        {passed ? (
          <PrimaryButton onClick={onNext}>{isLastGroup ? '最后一步:跟读整篇' : '下一组'}</PrimaryButton>
        ) : (
          <>
            <PrimaryButton onClick={onRetry}>再测一次</PrimaryButton>
            <SecondaryButton onClick={onRelearn}>这一组从头学</SecondaryButton>
          </>
        )}
      </StageDock>
    </>
  );
}
