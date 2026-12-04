/**
 * 单元收尾: 跟读整篇。整个单元的句子连着播,当前句高亮,孩子跟着说一遍。不打分、不录音,只练流利度。
 * 可以随时「跳过」(这一步是锦上添花,不该挡住拿到「背完了」)。
 */
import { useEffect, useRef, useState } from 'react';
import type { LearnSentence } from '../../api/sentences';
import { useAudio, useAudioPlaying } from '../../hooks/useAudio';
import { stripDialogueDash } from '../../utils/sentenceCheck';
import EhIcon from '../eh/EhIcon';
import { PrimaryButton, SecondaryButton, StageDock, StageMeter } from './ui';
import MarkedText from './MarkedText';

export default function ReadAlongStage({ sentences, onDone }: { sentences: LearnSentence[]; onDone: () => void }) {
  const { playAudioLoop, stopAudio } = useAudio();
  const audioOn = useAudioPlaying();
  const [idx, setIdx] = useState(-1);          // -1 = 还没开始
  const [playing, setPlaying] = useState(false);
  const token = useRef(0);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);

  const run = async (from: number) => {
    const my = ++token.current;
    setPlaying(true);
    for (let i = from; i < sentences.length; i++) {
      if (token.current !== my) return;
      setIdx(i);
      itemRefs.current[i]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const s = sentences[i];
      await playAudioLoop(s.tts_text || stripDialogueDash(s.english), 1, 0);
      // 每句后留出跟读时间: 按词数估,至少 1.5 秒
      const words = stripDialogueDash(s.english).split(/\s+/).length;
      await new Promise(r => setTimeout(r, Math.max(1500, words * 450)));
    }
    if (token.current === my) { setPlaying(false); setIdx(sentences.length); }
  };

  const pause = () => { token.current++; stopAudio(); setPlaying(false); };
  useEffect(() => () => { token.current++; stopAudio(); }, [stopAudio]);
  const finished = idx >= sentences.length;

  return (
    <>
      <StageMeter pos={Math.max(0, Math.min(idx, sentences.length - 1))} total={sentences.length} />
      <p className="eh-sn-lead" style={{ justifyContent: 'center' }}>
        {finished ? '整个单元读完了,点「完成」看成绩。' : '整个单元连起来播一遍,每句放完跟着说。不打分。'}
      </p>
      <ol className="eh-sn-read" aria-label="这个单元的句子">
        {sentences.map((s, i) => (
          <li key={s.id} ref={el => { itemRefs.current[i] = el; }}
            className={i === idx ? 'eh-sn-now' : i < idx ? 'eh-sn-past' : undefined}
            aria-current={i === idx ? 'true' : undefined}>
            <span className="eh-sn-no">{i + 1}</span>
            <div className="eh-grow">
              <div className="eh-sn-en"><MarkedText text={s.english} marked={s.marked} /></div>
              <div className="eh-sn-zh">{s.chinese}</div>
              {i === idx && playing && (
                <div className="eh-sn-follow">
                  <EhIcon name={audioOn ? 'speaker' : 'mic'} />{audioOn ? '认真听' : '放完了,跟着说'}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      <StageDock>
        {finished ? (
          <PrimaryButton onClick={onDone}>完成</PrimaryButton>
        ) : playing ? (
          <SecondaryButton onClick={pause} dataKey="enter p">暂停</SecondaryButton>
        ) : (
          <>
            <PrimaryButton onClick={() => run(Math.max(0, idx))}>
              <EhIcon name="play" />{idx < 0 ? '开始跟读' : '接着读'}
            </PrimaryButton>
            <SecondaryButton onClick={onDone}>跳过</SecondaryButton>
          </>
        )}
      </StageDock>
    </>
  );
}
