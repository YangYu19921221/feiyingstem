/**
 * 第 3 步 开口背: 看中文,凭记忆把英文说出来。
 *
 * VAD 只拦静音和明显过短的录音,用本次后台转写的核对结果决定是否继续。不计入掌握度。
 * 对话行: 系统先说上一句(问句),孩子说这一句(答句)。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { checkSentenceSpeech, type LearnSentence } from '../../api/sentences';
import { useAudio } from '../../hooks/useAudio';
import { getRecorderBlocker, useSpeechRecorder } from '../../hooks/useSpeechRecorder';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { minSpeechMs, stripDialogueDash } from '../../utils/sentenceCheck';
import EhIcon from '../eh/EhIcon';
import { PrimaryButton, SecondaryButton, StageDock, StageLead, StageMeter } from './ui';
import MarkedText from './MarkedText';

type Phase = 'ready' | 'recording' | 'tooShort' | 'checking' | 'missed' | 'failed' | 'passed';

/** 音量条: 几根高低不一的竖条跟着音量涨落(只是看着在听,不判对错) */
const BARS = [0.35, 0.7, 1, 0.55, 0.85, 0.4, 0.65];

export default function SpeakStage({ items, unitId, onDone }: { items: LearnSentence[]; unitId: number; onDone: () => void }) {
  const [idx, setIdx] = useState(0);
  const cur = items[idx];
  const { playAudio, stopAudio } = useAudio();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  // 上限按句长给(长句 5 秒不够),VAD 说完 600ms 静音自动停
  const rec = useSpeechRecorder(cur ? Math.max(5000, minSpeechMs(cur.english) * 3) : 5000);
  const [phase, setPhase] = useState<Phase>('ready');
  const blocker = useMemo(() => getRecorderBlocker(), []);
  const attempt = useRef<AbortController | null>(null);

  const prev = useMemo(() => {
    if (!cur?.is_dialogue) return null;
    return idx > 0 && items[idx - 1].is_dialogue ? items[idx - 1] : null;
  }, [cur, idx, items]);

  // 换句时回到「准备」: 在点「下一句」的同一个事件里改,不放进 effect(effect 里同步 setState 会多渲染一轮)
  useEffect(() => {
    if (!cur) return;
    markShown();
    // 对话: 先把问句说给孩子听
    if (prev) { const t = setTimeout(() => playAudio(prev.tts_text || stripDialogueDash(prev.english)), 300); return () => clearTimeout(t); }
  }, [cur, prev, playAudio, markShown]);

  // 只在离开这一步时停录音。⚠️ 依赖不能写 rec(整个对象每次渲染都是新的):那样一开录、
  // 音量条一刷新就触发清理 → 立刻 stop → 每次都判「没听清」(浏览器实测复现过)
  const stopRec = rec.stop;
  useEffect(() => () => {
    attempt.current?.abort();
    stopRec();
    stopAudio();
  }, [stopRec, stopAudio]);

  useEffect(() => {
    if (phase !== 'passed' || !cur) return;
    const timer = setTimeout(() => playAudio(cur.tts_text || stripDialogueDash(cur.english)), 200);
    return () => clearTimeout(timer);
  }, [phase, cur, playAudio]);
  if (!cur) return null;

  const playOriginal = () => playAudio(cur.tts_text || stripDialogueDash(cur.english));

  const canSpeak = !blocker && ['ready', 'tooShort', 'missed', 'failed'].includes(phase);
  const start = async () => {
    if (!canSpeak || attempt.current || isAccidentalTap()) return;
    const controller = new AbortController();
    attempt.current = controller;
    stopAudio();   // 先掐掉正在放的问句,不然麦克风把它收进去
    setPhase('recording');
    try {
      const r = await rec.record();
      if (controller.signal.aborted) return;
      if (!r) { setPhase('ready'); return; }
      if (!r.hadSpeech || r.speechMs < minSpeechMs(cur.english, 250)) {
        setPhase('tooShort');
        return;
      }
      setPhase('checking');
      const passed = await checkSentenceSpeech(unitId, cur.id, r.blob, controller.signal);
      if (controller.signal.aborted) return;
      setPhase(passed === true ? 'passed' : passed === false ? 'missed' : 'failed');
    } catch {
      if (!controller.signal.aborted) setPhase('failed');
    } finally {
      attempt.current = null;
    }
  };

  const next = () => {
    if (phase !== 'passed' || isAccidentalTap()) return;
    stopAudio();
    if (idx + 1 >= items.length) onDone(); else { setPhase('ready'); setIdx(idx + 1); }
  };

  const words = stripDialogueDash(cur.english).split(/\s+/).filter(Boolean);

  return (
    <>
      <StageMeter pos={idx} total={items.length} />
      <section key={cur.id} className="eh-qcard eh-sn-card eh-sn-center eh-fade">
        <StageLead hint={prev ? '听老师问,你来回答' : '看中文,把英文大声说出来'} />
        {prev && (
          <button type="button" className="eh-sn-prev eh-mt-12" disabled={phase === 'recording' || phase === 'checking'}
            onClick={() => playAudio(prev.tts_text || stripDialogueDash(prev.english))}>
            <EhIcon name="speaker" />
            <span className="eh-word">{stripDialogueDash(prev.english)}</span>
          </button>
        )}
        <div className="eh-sn-zh eh-sn-big eh-mt-12">{cur.chinese}</div>

        {phase === 'passed' ? (
          <div className="eh-sn-heard eh-fade" role="status">
            <span className="eh-chip eh-green">背对了</span>
            <p className="eh-sn-en" style={{ margin: '4px 0 0' }}><MarkedText text={cur.english} marked={cur.marked} /></p>
          </div>
        ) : (
          <div className="eh-sn-hidden-en">
            {words.slice(0, 8).map((w, i) => <i key={i} style={{ width: Math.min(64, 14 + w.length * 7) }} />)}
            <span>英文先藏起来了,凭记忆说</span>
          </div>
        )}

        {phase === 'recording' && (
          <div className="eh-sn-meter" aria-hidden>
            {BARS.map((h, i) => <i key={i} style={{ height: `${Math.max(6, Math.round(32 * h * Math.min(1, rec.level * 1.6)))}px` }} />)}
          </div>
        )}
        {(canSpeak || phase === 'recording') && (
          <button
            type="button"
            className={`eh-sn-mic ${phase === 'recording' ? 'eh-sn-rec' : ''}`}
            style={{ marginTop: phase === 'recording' ? 12 : 22 }}
            aria-label={phase === 'recording' ? '说完了' : '开始说'}
            onClick={() => (phase === 'recording' ? rec.stop() : void start())}
          >
            <EhIcon name="mic" />
          </button>
        )}
        {phase === 'recording' && <div className="eh-b eh-mt-12" role="status">在听你说… 说完点一下</div>}
        {phase === 'ready' && !blocker && !rec.error && <div className="eh-t-sm eh-muted eh-mt-12">点话筒,开始说</div>}
        {phase === 'checking' && <div className="eh-b eh-mt-12" role="status">正在核对这句话…</div>}
        {phase === 'missed' && <div className="eh-warnline eh-sn-warn" role="status">和原句没对上，听一遍再背吧</div>}
        {phase === 'failed' && <div className="eh-warnline eh-sn-warn" role="status">这次没能核对，请稍后再试</div>}
        {phase === 'tooShort' && <div className="eh-warnline eh-sn-warn" role="status">没听清,声音大一点,把整句说完</div>}
        {(blocker || rec.error) && (
          <div className="eh-warnline eh-sn-warn eh-row eh-gap-8" role="status">
            <img className="eh-permart" src="/eh/art/perm-mic.webp" alt="" />
            <span>{blocker || rec.error}</span>
          </div>
        )}
      </section>
      <StageDock>
        {phase === 'passed' ? (
          <>
            <SecondaryButton onClick={playOriginal} dataKey="r"><EhIcon name="speaker" />再听一遍原句</SecondaryButton>
            <PrimaryButton onClick={next}>{idx + 1 >= items.length ? '这一步完成' : '下一句'}</PrimaryButton>
          </>
        ) : phase === 'recording' ? (
          <SecondaryButton onClick={() => rec.stop()} dataKey="enter">说完了</SecondaryButton>
        ) : phase === 'checking' ? (
          <SecondaryButton onClick={stopAudio} disabled>核对中…</SecondaryButton>
        ) : (
          <>
            {(phase === 'missed' || blocker) && <SecondaryButton onClick={playOriginal} dataKey="r">听原句</SecondaryButton>}
            {canSpeak && <PrimaryButton onClick={start}>
              <EhIcon name="mic" />{phase === 'ready' && !rec.error ? '按一下,开始说' : '再说一次'}
            </PrimaryButton>}
          </>
        )}
      </StageDock>
    </>
  );
}
