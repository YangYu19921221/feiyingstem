/**
 * 第 1 步 听读: 句子循环播放,中英文都显示。
 * 「会读了」进下一句;「再听听」放到本轮最后再来一遍。不打分、不上报。
 * 对话行(同组相邻的一问一答)连着显示上一句,孩子知道这句是在回答什么。
 */
import { useEffect, useMemo } from 'react';
import type { LearnSentence } from '../../api/sentences';
import { useAudio, useAudioPlaying } from '../../hooks/useAudio';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { stripDialogueDash } from '../../utils/sentenceCheck';
import EhIcon from '../eh/EhIcon';
import { useRoundQueue } from './useRoundQueue';
import { StageDock, StageLead, StageMeter } from './ui';
import MarkedText from './MarkedText';

export default function ListenStage({ items, onDone }: { items: LearnSentence[]; onDone: () => void }) {
  const q = useRoundQueue(items);
  const { playAudioLoop, stopAudio } = useAudio();
  const playing = useAudioPlaying();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const cur = q.current;

  // 对话: 上一句(同组里紧挨着、也是对话行)给个上下文
  const prev = useMemo(() => {
    if (!cur?.is_dialogue) return null;
    const i = items.findIndex(s => s.id === cur.id);
    return i > 0 && items[i - 1].is_dialogue ? items[i - 1] : null;
  }, [cur, items]);

  useEffect(() => {
    if (!cur) return;
    markShown();
    // 循环放 3 遍,每遍之间 1.2 秒留给孩子跟着念
    playAudioLoop(cur.tts_text || stripDialogueDash(cur.english), 3, 1200);
    return () => stopAudio();
  }, [cur, playAudioLoop, stopAudio, markShown]);

  useEffect(() => { if (q.done) onDone(); }, [q.done, onDone]);
  if (!cur) return null;

  const go = (ok: boolean) => { if (isAccidentalTap()) return; stopAudio(); q.answer(ok); };

  return (
    <>
      <StageMeter pos={q.pos} total={q.total} />
      <section key={`${cur.id}-${q.round}`} className="eh-qcard eh-sn-card eh-sn-center eh-fade">
        <StageLead hint="跟着读几遍,会读了再往下" round={q.round} />
        {prev && (
          <div className="eh-sn-prev eh-mt-12">
            <span className="eh-word"><MarkedText text={prev.english} marked={prev.marked} /></span>
            <span className="eh-t-sm eh-muted">{prev.chinese}</span>
          </div>
        )}
        <div className="eh-mt-12">
          <span className={`eh-sn-loop ${playing ? 'eh-sn-on' : ''}`}>
            <EhIcon name="speaker" />{playing ? '正在放,认真听' : '轮到你,跟着读一遍'}
          </span>
        </div>
        <p className="eh-sn-en eh-mt-16" style={{ margin: '16px 0 0' }}><MarkedText text={cur.english} marked={cur.marked} /></p>
        <p className="eh-sn-zh eh-mt-8" style={{ margin: '8px 0 0' }}>{cur.chinese}</p>
        <div className="eh-sn-speak-row">
          <button
            type="button"
            className="eh-speak eh-lg"
            aria-label="再放一遍"
            data-key="r"
            onClick={() => playAudioLoop(cur.tts_text || stripDialogueDash(cur.english), 1, 0)}
          >
            <EhIcon name="speaker" />
          </button>
        </div>
        <p className="eh-t-xs eh-faint" style={{ margin: '8px 0 0' }}>点喇叭再放一遍</p>
      </section>
      <StageDock>
        <div className="eh-grid-2">
          <button type="button" className="eh-btn eh-btn-ghost eh-lg" onClick={() => go(false)}>再听听</button>
          <button type="button" className="eh-btn eh-btn-primary eh-lg" data-key="enter" onClick={() => go(true)}>
            会读了<span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
          </button>
        </div>
      </StageDock>
    </>
  );
}
