/**
 * 例句跟读(2026-10-24): 单词单元「基础巩固 → 跟读」/ 老师布置的「例句跟读」作业
 *
 * 一轮 8 句: 看例句 → 自动放原声 → 按大圆钮跟读 → 说完放自己的录音、再放原声对比 → 下一句。
 * 当场只判「真的开口、说够时长」(useSpeechRecorder 的 VAD,与开口背同口径),孩子看不到对错 ——
 * 识别还没拿真人录音验证过(用户 10-24 定),对错先只给老师看。
 * 录音保留 14 天,本班老师能回放(页面上写明「老师会听」)。不发金币、不进掌握度。
 * 录不了音(没麦克风/拒绝权限/http 打开)时不卡人: 写明原因,改成「跟着念一遍」后继续,不上传。
 *
 * 版式 2026-12-04 换成「折纸课桌」(原型 learn/read-aloud.html): 学习舞台顶栏(✕ / 在哪 / 第几句 + 每句一段),
 * 中间一张例句卡(目标词标橙、三步提示),底部大圆录音钮在拇指够得着的地方;电脑右边题号格 + 快捷键(空格录 / 停,回车下一句)。
 * 多了一个「这句先跳过」: 没听清时孩子声音小或环境吵会一直「再读一次」出不去;跳过的不算读过、不上传,结束时标出来。
 * 一轮读完没有分数,就地列出每一句读没读(不走统一结算页)。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { getReadAloudRound, uploadReadAloud, type ReadAloudRound } from '../api/readAloud';
import { reportStudyTime } from '../api/learningRecords';
import { useAudio, useAudioPlaying } from '../hooks/useAudio';
import { getRecorderBlocker, useSpeechRecorder } from '../hooks/useSpeechRecorder';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import useGoBack from '../hooks/useGoBack';
import useNetActiveTime from '../hooks/useNetActiveTime';
import { currentHomeworkAssignmentId } from '../utils/homeworkGroup';
import { findBlankRange } from '../utils/blankSentence';
import { minSpeechMs } from '../utils/sentenceCheck';
import { getErrorMessage } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import PracticeStage from '../components/practice/PracticeStage';
import PracticeStatus from '../components/practice/PracticeStatus';
import PracticeLoadError from '../components/practice/PracticeLoadError';
import ProgressDots from '../components/practice/ProgressDots';
import { Kbd, SideKeysCard, SideMapCard } from '../components/practice/SideCards';
import type { MapCell, StepState } from '../components/practice/stepStates';
import '../styles/pages/practice.css';

type Phase = 'ready' | 'recording' | 'tooShort' | 'heard';

const STEPS = ['听原声', '大声读', '对比'] as const;
/** 录音时音量条每一格的高度(px),按音量点亮前几格 */
const METER = [8, 18, 26, 14, 20, 10, 6];

/** 例句里把这个单词标出来(变形也认得: helps / went),找不到就原样显示 */
function SentenceWithWord({ sentence, word }: { sentence: string; word: string }) {
  const r = findBlankRange(sentence, word);
  if (!r) return <>{sentence}</>;
  return (
    <>
      {sentence.slice(0, r.start)}
      <mark className="eh-pr-hl">{sentence.slice(r.start, r.end)}</mark>
      {sentence.slice(r.end)}
    </>
  );
}

/** 播放中的小波形(纯装饰) */
function Bars({ on }: { on: boolean }) {
  return (
    <span className={`eh-pr-bars${on ? ' eh-pr-on' : ''}`} aria-hidden="true"><i /><i /><i /></span>
  );
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function ReadAloudPractice() {
  const { unitId } = useParams<{ unitId: string }>();
  const unit = Number(unitId);
  const goBack = useGoBack('/student/dashboard');
  const assignmentId = useMemo(() => currentHomeworkAssignmentId(), []);
  const { playAudio, stopAudio } = useAudio();
  const audioPlaying = useAudioPlaying();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const reduced = useMemo(() => prefersReducedMotion(), []);

  const [round, setRound] = useState<ReadAloudRound | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>('ready');
  const [done, setDone] = useState(false);
  const [readIds, setReadIds] = useState<Set<number>>(() => new Set());
  // 「这句先跳过」的: 不算读过、不上传,结束时标出来
  const [skippedIds, setSkippedIds] = useState<Set<number>>(() => new Set());
  const [minePlaying, setMinePlaying] = useState(false);
  const mineRef = useRef<HTMLAudioElement | null>(null);
  const mineUrlRef = useRef<string | null>(null);

  const cur = round?.items[idx];
  const rec = useSpeechRecorder(cur ? Math.max(5000, minSpeechMs(cur.sentence) * 4) : 5000);
  const blocker = useMemo(() => getRecorderBlocker(), []);
  const micBroken = !!blocker || !!rec.error;

  // 学习时长: 与其它学习页同口径(净活动时长,发呆/切屏不计)
  const { takeDelta } = useNetActiveTime();
  const reportDelta = useCallback(() => {
    const d = takeDelta();
    if (d > 0) reportStudyTime(d).catch(() => {});
  }, [takeDelta]);
  const reportRef = useRef(reportDelta);
  useEffect(() => { reportRef.current = reportDelta; }, [reportDelta]);
  useEffect(() => () => reportRef.current(), []);

  const stopMine = () => {
    mineRef.current?.pause();
    mineRef.current = null;
    setMinePlaying(false);
  };
  const freeMine = () => {
    stopMine();
    if (mineUrlRef.current) URL.revokeObjectURL(mineUrlRef.current);
    mineUrlRef.current = null;
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await getReadAloudRound(unit, assignmentId);
      setRound(r);
      setIdx(0);
      setPhase('ready');
      setDone(false);
      setReadIds(new Set());
      setSkippedIds(new Set());
    } catch (e) {
      setError(getErrorMessage(e, '跟读暂时没有加载出来'));
    } finally {
      setLoading(false);
    }
  }, [unit, assignmentId]);
  useEffect(() => { void load(); }, [load]);

  // 换句: 自动放一遍原声(先听再读)
  useEffect(() => {
    if (!cur) return;
    markShown();
    const t = setTimeout(() => playAudio(cur.sentence), 300);
    return () => clearTimeout(t);
  }, [cur, playAudio, markShown]);

  // 离开页面停录音、停声音、释放录音 blob。依赖不能写整个 rec(每次渲染都是新对象,见 SpeakStage);
  // 这里直接动 ref,不调 setState(组件已卸载)
  const stopRec = rec.stop;
  useEffect(() => () => {
    stopRec();
    stopAudio();
    mineRef.current?.pause();
    if (mineUrlRef.current) URL.revokeObjectURL(mineUrlRef.current);
  }, [stopRec, stopAudio]);

  /** 放孩子自己的录音;then 给了就接着放原声对比 */
  const playMine = (then?: string) => {
    const url = mineUrlRef.current;
    if (!url) return;
    stopAudio();
    stopMine();
    const a = new Audio(url);
    mineRef.current = a;
    setMinePlaying(true);
    a.onended = () => {
      if (mineRef.current !== a) return;
      mineRef.current = null;
      setMinePlaying(false);
      if (then) setTimeout(() => playAudio(then), 300);
    };
    a.play().catch(() => { setMinePlaying(false); if (then) playAudio(then); });
  };

  const playOriginal = () => {
    if (!cur) return;
    stopMine();
    playAudio(cur.sentence);
  };

  const start = async () => {
    if (!cur || isAccidentalTap()) return;
    stopAudio();     // 先掐掉原声,不然麦克风把它收进去(录到两遍)
    freeMine();
    setPhase('recording');
    const r = await rec.record();
    if (!r) { setPhase('ready'); return; }
    if (r.hadSpeech && r.speechMs >= minSpeechMs(cur.sentence)) {
      setPhase('heard');
      setReadIds((s) => new Set(s).add(cur.word_id));
      // 之前跳过、这次又回来读上了(只有「再读」能回到同一句,这里保险起见去掉跳过标记)
      setSkippedIds((s) => { if (!s.has(cur.word_id)) return s; const n = new Set(s); n.delete(cur.word_id); return n; });
      uploadReadAloud(unit, cur.word_id, r.blob, assignmentId).catch(() => {});
      mineUrlRef.current = URL.createObjectURL(r.blob);
      playMine(cur.sentence);
    } else {
      setPhase('tooShort');
    }
  };

  const advance = () => {
    if (!round) return;
    stopAudio();
    freeMine();
    if (idx + 1 >= round.items.length) {
      setDone(true);
      markShown();   // 「再读一轮」和最后一句的「下一句」在同一个位置
      reportRef.current();
    } else {
      setPhase('ready');
      setIdx(idx + 1);
    }
  };

  const next = () => {
    if (!round || isAccidentalTap()) return;
    advance();
  };

  /** 没听清时这句先跳过: 不算读过、不上传 */
  const skip = () => {
    if (!cur || isAccidentalTap()) return;
    setSkippedIds((s) => new Set(s).add(cur.word_id));
    advance();
  };

  const again = () => {
    if (isAccidentalTap()) return;
    void load();
  };

  const where = `${round?.unit_name ?? '本单元'} · 例句跟读`;

  if (loading) {
    return <PracticeStatus kind="loading" where={where} loadingText="正在准备句子…" onBack={() => goBack()} />;
  }
  if (error || !round) {
    return <PracticeLoadError title="跟读没打开" message={error || '请稍后重试'} onRetry={() => void load()} where={where} />;
  }
  if (round.items.length === 0) {
    return (
      <PracticeStatus
        kind="empty"
        where={where}
        title="这个单元还没有能跟读的例句"
        message="先去练分类或听写吧。"
        onBack={() => goBack()}
      />
    );
  }

  const total = round.items.length;
  const readCount = readIds.size;
  const taskStrip = assignmentId
    ? <>📌 老师布置的例句跟读 · 读满 {total} 句就算完成</>
    : undefined;

  /** 这一句算不算念过: 录上了;录不了音时跟着念、往下走了的也算 */
  const wasRead = (id: number, i: number) =>
    readIds.has(id) || (!skippedIds.has(id) && micBroken && (done || i < idx));

  const stepStates: StepState[] = round.items.map((it, i) => {
    if (skippedIds.has(it.word_id)) return 'skip';
    if (readIds.has(it.word_id) || (!done && i < idx) || (done && wasRead(it.word_id, i))) return 'done';
    if (!done && i === idx) return 'now';
    return 'todo';
  });
  const stepLabel = done
    ? `${total} 句读了 ${readCount} 句${skippedIds.size ? `,${skippedIds.size} 句跳过` : ''}`
    : `一轮 ${total} 句,读了 ${readCount} 句,正在读第 ${idx + 1} 句`;
  const steps = <ProgressDots total={total} currentIndex={idx} states={stepStates} label={stepLabel} />;

  if (done) {
    const skippedNums = round.items
      .map((it, i) => (skippedIds.has(it.word_id) ? i + 1 : 0))
      .filter(Boolean);
    const allSkipped = readCount === 0 && skippedNums.length === total;
    const head = allSkipped
      ? `${total} 句都先跳过了,换个安静点的地方再读一轮吧`
      : micBroken && readCount === 0
        ? `跟着原声念了 ${total - skippedNums.length} 句`
        : `大声读了 ${readCount} 句`;
    const skipNote = skippedNums.length === 0 || allSkipped
      ? ''
      : skippedNums.length <= 3
        ? ` · 第 ${skippedNums.join('、')} 句跳过了`
        : ` · ${skippedNums.length} 句跳过了`;
    return (
      <PracticeStage
        where={where}
        count={`${total}/${total}`}
        steps={steps}
        taskStrip={taskStrip}
        onExit={() => goBack()}
        dock={(
          <div className="eh-col eh-gap-4">
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={again}>
              再读一轮 <span className="eh-kbd">↵</span>
            </button>
            <button type="button" className="eh-btn eh-btn-text" onClick={() => goBack()}>返回单元</button>
          </div>
        )}
      >
        <article className="eh-qcard eh-pr-card eh-col eh-gap-12 eh-fade" role="status">
          <div className="eh-row eh-gap-12 eh-pr-donehead">
            <img src="/eh/art/result-sentence-good.webp" alt="" />
            <div>
              <h1 className="eh-h1" style={{ margin: 0 }}>这一轮读完了!</h1>
              <div className="eh-t-sm eh-muted">{head}{skipNote}</div>
            </div>
          </div>
          <div>
            {round.items.map((it, i) => {
              const skipped = skippedIds.has(it.word_id);
              const ok = !skipped && wasRead(it.word_id, i);
              return (
                <div className="eh-pr-rl" key={it.word_id}>
                  <span className={`eh-pr-c${ok ? '' : ' eh-pr-no'}`} aria-label={ok ? '读了' : skipped ? '跳过了' : '没读'}>
                    {ok ? '✓' : '–'}
                  </span>
                  <span className={ok ? undefined : 'eh-muted'}>
                    <SentenceWithWord sentence={it.sentence} word={it.word} />
                    {skipped && <span className="eh-t-xs"> (跳过了)</span>}
                  </span>
                </div>
              );
            })}
          </div>
          {readCount > 0 && (
            <p className="eh-pr-privacy"><span aria-hidden="true">🔒</span><span>老师会听你的录音,保留 {round.keep_days} 天后自动删除</span></p>
          )}
        </article>
      </PracticeStage>
    );
  }

  const item = cur!;
  const last = idx + 1 >= total;
  // 录不了音时原声已经放过,现在该跟着念(第 2 步)
  const step = phase === 'heard' ? 2 : phase === 'ready' && !micBroken ? 0 : 1;
  const nextLabel = last ? '读完这一轮' : '下一句';
  const recError = blocker || rec.error || '';

  const exitText = readCount > 0
    ? `已经读过的 ${readCount} 句录音传给老师了。${assignmentId ? `作业要读满 ${total} 句才算完成,` : ''}下次进来会先给你没读过的句子。`
    : micBroken
      ? '这一轮没有录音,退出后下次从头读。'
      : '这一轮还没读,现在退出不会留下录音。';

  let dock: ReactNode;
  if (micBroken) {
    dock = (
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={next}>
        念完了,{nextLabel} <span className="eh-kbd">↵</span>
      </button>
    );
  } else if (phase === 'heard') {
    dock = (
      <div className="eh-col eh-gap-8">
        <p className="eh-pr-heardok" role="status"><b aria-hidden="true">✓</b>读完啦!先放你读的,再放原声,听听哪里不一样</p>
        <div className="eh-pr-heardrow">
          <button type="button" className="eh-btn eh-btn-ghost" onClick={start} aria-label="再读一遍">
            <EhIcon name="history" />再读
          </button>
          <button type="button" className="eh-btn eh-btn-primary eh-lg" data-key="enter" onClick={next}>
            {nextLabel} <span className="eh-kbd">↵</span>
          </button>
        </div>
      </div>
    );
  } else {
    const recording = phase === 'recording';
    const lit = Math.round(rec.level * METER.length);
    dock = (
      <div className="eh-pr-micwrap">
        {recording ? (
          <div className="eh-pr-meter" aria-hidden="true">
            {METER.map((h, i) => (
              <i key={i} className={i < lit ? undefined : 'eh-pr-off'} style={{ height: h }} />
            ))}
          </div>
        ) : null}
        <button
          type="button"
          className={`eh-pr-mic${recording ? ' eh-pr-rec' : ''}`}
          data-key="space"
          onClick={recording ? () => rec.stop() : start}
          aria-label={recording ? '读完了,停止录音' : phase === 'tooShort' ? '再读一次' : '按一下,大声读'}
        >
          <span
            className="eh-pr-halo"
            aria-hidden="true"
            style={recording && !reduced ? { transform: `scale(${1 + rec.level * 0.9})` } : undefined}
          />
          {recording ? <span className="eh-pr-stop" aria-hidden="true" /> : <EhIcon name="mic" />}
        </button>
        <div className="eh-pr-miclabel" role={recording ? 'status' : undefined}>
          {recording ? '在听你读…' : phase === 'tooShort' ? '再读一次' : '按一下,大声读'}
        </div>
        {recording ? (
          <p className="eh-pr-micsub">读完会自动停,也可以点一下</p>
        ) : phase === 'tooShort' ? (
          <p className="eh-pr-micsub eh-pr-warnsub" role="status">没听清,声音大一点,把整句读完</p>
        ) : (
          <p className="eh-pr-micsub">你的录音会给老师听,保留 {round.keep_days} 天后自动删除</p>
        )}
        {phase === 'tooShort' && (
          <button type="button" className="eh-btn eh-btn-text" onClick={skip}>这句先跳过</button>
        )}
      </div>
    );
  }

  const mapCells: MapCell[] = round.items.map((it, i) => {
    if (i === idx) return 'cur';
    if (skippedIds.has(it.word_id)) return 'mid';
    if (readIds.has(it.word_id) || (micBroken && i < idx)) return 'a';
    return '';
  });

  const side = (
    <>
      <SideMapCard
        title={`这一轮 ${total} 句`}
        small={`读了 ${readCount} 句`}
        cells={mapCells}
        legend={[
          { swatch: 'var(--orange-soft)', text: '读过' },
          ...(skippedIds.size ? [{ swatch: 'var(--yellow-soft)', text: '跳过' }] : []),
          { swatch: 'var(--paper-2)', text: '还没读' },
          { swatch: 'cur', text: '现在' },
        ]}
        note="只看有没有大声读完,不打分"
      />
      <SideKeysCard rows={micBroken ? [
        <><Kbd>↵</Kbd> 下一句</>,
        <><Kbd>Esc</Kbd> 先退出(会先问一句)</>,
      ] : [
        <><Kbd>空格</Kbd> 开始 / 停止录音</>,
        <><Kbd>↵</Kbd> 下一句</>,
        <><Kbd>Esc</Kbd> 先退出(会先问一句)</>,
      ]} />
    </>
  );

  return (
    <PracticeStage
      where={where}
      count={`${idx + 1}/${total}`}
      steps={steps}
      taskStrip={taskStrip}
      dock={dock}
      side={side}
      exitText={exitText}
      onExit={() => goBack()}
    >
      <article key={item.word_id} className="eh-qcard eh-pr-card eh-col eh-gap-16 eh-fade" aria-label="这一句">
        <div className="eh-row eh-between eh-wrap eh-gap-8">
          <span className="eh-chip eh-orange eh-lg eh-word"><span aria-hidden="true">📖</span> {item.word}</span>
          <ol className="eh-pr-three" aria-label="跟读三步">
            {STEPS.map((s, i) => (
              <li key={s} style={{ display: 'contents' }}>
                <span
                  className={`eh-pr-st${i < step ? ' eh-pr-ok' : i === step ? ' eh-pr-on' : ''}`}
                  aria-current={i === step ? 'step' : undefined}
                >
                  {i < step ? '✓' : i + 1} {s}
                </span>
                {i < STEPS.length - 1 && <span aria-hidden="true">›</span>}
              </li>
            ))}
          </ol>
        </div>

        <p className="eh-pr-rsent"><SentenceWithWord sentence={item.sentence} word={item.word} /></p>
        {item.translation && <p className="eh-pr-rzh">{item.translation}</p>}

        <p className="eh-pr-now" role="status">
          {audioPlaying && !minePlaying && phase !== 'recording' ? <><Bars on />正在放原声…</> : null}
        </p>

        <div className="eh-pr-pills">
          <button type="button" className="eh-pr-pill eh-pr-sky" onClick={playOriginal} disabled={phase === 'recording'}>
            <EhIcon name="speaker" />听原声
          </button>
          {phase === 'heard' && (
            <button type="button" className="eh-pr-pill eh-pr-mine eh-fade" onClick={() => (minePlaying ? stopMine() : playMine())}>
              <Bars on={minePlaying} />{minePlaying ? '正在放我读的' : '听我读的'}
            </button>
          )}
        </div>

        {micBroken && (
          <div className="eh-pr-warn" role="status">
            <img className="eh-permart" src="/eh/art/perm-mic.webp" alt="" />
            <span>
              录不了音:{recError}。
              <small>
                {recError.includes('权限')
                  ? '在地址栏左边点 🔒 → 麦克风 → 允许,刷新这一页就好。'
                  : ''}
                这次先跟着原声大声念一遍,再往下。
              </small>
            </span>
          </div>
        )}
      </article>
    </PracticeStage>
  );
}
