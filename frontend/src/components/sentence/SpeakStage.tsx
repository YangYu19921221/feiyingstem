/**
 * 第 3 步 开口背: 看中文,凭记忆把英文说出来。
 *
 * 不用语音识别、不自评(用户 10-11 定): 只判「真的开口了、说够了长度」(useSpeechRecorder 的 VAD),
 * 说完播一遍原声给孩子对照,然后下一句。不打分、不上报掌握度 —— 记对错的是后面的默写和过关检测。
 * 对话行: 系统先说上一句(问句),孩子说这一句(答句)。
 * 录不了音(没麦克风/权限被拒/http 打开)时不卡人: 写明原因,改成「心里默念一遍」后继续。
 * 说够长度的录音顺手传给后台转写(10-11): 孩子不等结果、上传失败静默,转写结果只在老师端学生详情里看。
 */
import { useEffect, useMemo, useState } from 'react';
import { uploadSentenceSpeech, type LearnSentence } from '../../api/sentences';
import { useAudio } from '../../hooks/useAudio';
import { getRecorderBlocker, useSpeechRecorder } from '../../hooks/useSpeechRecorder';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { minSpeechMs, stripDialogueDash } from '../../utils/sentenceCheck';
import EhIcon from '../eh/EhIcon';
import { PrimaryButton, SecondaryButton, StageDock, StageLead, StageMeter } from './ui';
import MarkedText from './MarkedText';

type Phase = 'ready' | 'recording' | 'tooShort' | 'heard';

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
  const micBroken = !!blocker || !!rec.error;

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
  useEffect(() => () => { stopRec(); stopAudio(); }, [stopRec, stopAudio]);
  if (!cur) return null;

  const playOriginal = () => playAudio(cur.tts_text || stripDialogueDash(cur.english));

  const start = async () => {
    if (isAccidentalTap()) return;
    stopAudio();   // 先掐掉正在放的问句,不然麦克风把它收进去
    setPhase('recording');
    const r = await rec.record();
    if (!r) { setPhase('ready'); return; }               // 录音失败,rec.error 会显示原因
    if (r.hadSpeech && r.speechMs >= minSpeechMs(cur.english)) {
      setPhase('heard');
      uploadSentenceSpeech(unitId, cur.id, r.blob).catch(() => {});
      setTimeout(playOriginal, 200);                     // 说完放原声对照
    } else {
      setPhase('tooShort');
    }
  };

  const next = () => {
    if (isAccidentalTap()) return;
    stopAudio();
    if (idx + 1 >= items.length) onDone(); else { setPhase('ready'); setIdx(idx + 1); }
  };

  const canSpeak = !micBroken && (phase === 'ready' || phase === 'tooShort');
  const words = stripDialogueDash(cur.english).split(/\s+/).filter(Boolean);

  return (
    <>
      <StageMeter pos={idx} total={items.length} />
      <section key={cur.id} className="eh-qcard eh-sn-card eh-sn-center eh-fade">
        <StageLead hint={prev ? '听老师问,你来回答' : '看中文,把英文大声说出来'} />
        {prev && (
          <button type="button" className="eh-sn-prev eh-mt-12" onClick={() => playAudio(prev.tts_text || stripDialogueDash(prev.english))}>
            <EhIcon name="speaker" />
            <span className="eh-word">{stripDialogueDash(prev.english)}</span>
          </button>
        )}
        <div className="eh-sn-zh eh-sn-big eh-mt-12">{cur.chinese}</div>

        {phase === 'heard' ? (
          <div className="eh-sn-heard eh-fade">
            <span className="eh-chip eh-green">说完了</span>
            <div className="eh-t-sm eh-muted eh-mt-8">原句,听听和你说的一样吗</div>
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
        {phase === 'ready' && !micBroken && <div className="eh-t-sm eh-muted eh-mt-12">点话筒,开始说</div>}
        {phase === 'tooShort' && <div className="eh-warnline eh-sn-warn" role="status">没听清,声音大一点,把整句说完</div>}
        {micBroken && (
          <div className="eh-warnline eh-sn-warn eh-row eh-gap-8" role="status">
            <img className="eh-permart" src="/eh/art/perm-mic.webp" alt="" />
            <span>{blocker || rec.error}。这一步先在心里默念一遍,再往下。</span>
          </div>
        )}
      </section>
      <StageDock>
        {phase === 'heard' || micBroken ? (
          <>
            {micBroken && phase !== 'heard' && <SecondaryButton onClick={playOriginal} dataKey="r">听原句</SecondaryButton>}
            {phase === 'heard' && (
              <button type="button" className="eh-btn eh-btn-ghost eh-block" data-key="r" onClick={playOriginal}>
                <EhIcon name="speaker" />再听一遍原句
              </button>
            )}
            <PrimaryButton onClick={next}>{idx + 1 >= items.length ? '这一步完成' : '下一句'}</PrimaryButton>
          </>
        ) : phase === 'recording' ? (
          <SecondaryButton onClick={() => rec.stop()} dataKey="enter">说完了</SecondaryButton>
        ) : (
          <PrimaryButton onClick={start}>
            <EhIcon name="mic" />{phase === 'tooShort' ? '再说一次' : '按一下,开始说'}
          </PrimaryButton>
        )}
      </StageDock>
    </>
  );
}
