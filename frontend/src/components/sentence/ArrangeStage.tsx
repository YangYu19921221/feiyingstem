/**
 * 第 2 步 连词成句: 看中文、听录音,把打乱的词块按顺序点出来。
 * 点错不立刻判(孩子会边点边改),点满了才判;错了标出第一个放错的位置,重排。
 * 首答(第一次点满时对不对)进掌握度,stage='arrange'。
 */
import { useEffect, useMemo, useState } from 'react';
import type { LearnSentence } from '../../api/sentences';
import { useAudio } from '../../hooks/useAudio';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { arrangeChunks, arrangeIsCorrect, compareTokens, shuffleChunks, stripDialogueDash } from '../../utils/sentenceCheck';
import EhIcon from '../eh/EhIcon';
import { useRoundQueue, type FirstResult } from './useRoundQueue';
import { PrimaryButton, StageDock, StageLead, StageMeter } from './ui';

export default function ArrangeStage({ items, onDone }: {
  items: LearnSentence[]; onDone: (first: FirstResult[]) => void;
}) {
  const q = useRoundQueue(items);
  const cur = q.current;
  useEffect(() => { if (q.done) onDone(q.firstResults()); }, [q.done, onDone, q]);
  if (!cur) return null;
  return (
    <>
      <StageMeter pos={q.pos} total={q.total} />
      <div key={`${cur.id}-${q.round}-${q.pos}`} className="eh-fade">
        <ArrangeCard sentence={cur} round={q.round} onFinish={(ok, ans) => q.answer(ok, ans)} />
      </div>
    </>
  );
}

/** 一张连词卡。过关检测里也复用(那里只答一次,不重排) */
export function ArrangeCard({ sentence, onFinish, single = false, round }: {
  sentence: LearnSentence;
  /** isCorrect = 第一次点满时对不对;single 模式下点满即结束 */
  onFinish: (isCorrect: boolean, answer: string) => void;
  single?: boolean;
  round?: number;
}) {
  const { playAudio } = useAudio();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const chunks = useMemo(() => arrangeChunks(sentence.english), [sentence.english]);
  // 词块带下标,相同的词(两个 I)也能区分
  const shuffled = useMemo(() => shuffleChunks(chunks.map((t, i) => ({ t, i }))), [chunks]);
  const [picked, setPicked] = useState<number[]>([]);
  const [verdict, setVerdict] = useState<null | 'ok' | 'wrong'>(null);
  const [firstVerdict, setFirstVerdict] = useState<null | boolean>(null);
  const [firstAnswer, setFirstAnswer] = useState('');

  useEffect(() => {
    markShown();
    const t = setTimeout(() => playAudio(sentence.tts_text || stripDialogueDash(sentence.english)), 300);
    return () => clearTimeout(t);
  }, [sentence, playAudio, markShown]);

  const pickedWords = picked.map(i => chunks[i]);
  const full = picked.length === chunks.length;

  // 点满自动判
  useEffect(() => {
    if (!full || verdict) return;
    const ok = arrangeIsCorrect(pickedWords, sentence.english);
    setVerdict(ok ? 'ok' : 'wrong');
    if (firstVerdict === null) { setFirstVerdict(ok); setFirstAnswer(pickedWords.join(' ')); }
    if (single) onFinish(ok, pickedWords.join(' '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  // 第一个放错的位置(比对口径一致: 标点、大小写不算)
  const wrongAt = useMemo(() => {
    if (verdict !== 'wrong') return -1;
    for (let k = 0; k < pickedWords.length; k++) {
      if (compareTokens(pickedWords[k]).join(' ') !== compareTokens(chunks[k]).join(' ')) return k;
    }
    return -1;
  }, [verdict, pickedWords, chunks]);

  const pick = (i: number) => {
    if (verdict || isAccidentalTap()) return;
    setPicked(p => [...p, i]);
  };
  const undo = () => { if (!verdict) setPicked(p => p.slice(0, -1)); };
  const retry = () => { if (isAccidentalTap()) return; setPicked([]); setVerdict(null); markShown(); };
  const left = chunks.length - picked.length;

  return (
    <section className="eh-qcard eh-sn-card">
      <div className="eh-sn-row">
        <div className="eh-grow eh-sn-zh eh-sn-big">{sentence.chinese}</div>
        <button type="button" className="eh-speak eh-sm" aria-label="再听一遍" data-key="r"
          onClick={() => playAudio(sentence.tts_text || stripDialogueDash(sentence.english))}>
          <EhIcon name="speaker" />
        </button>
      </div>
      <div className="eh-mt-8">
        <StageLead hint={single ? '听一听,按顺序点出词块,点满就交' : '看中文、听录音,把词块按顺序点出来'} round={round} />
      </div>
      {/* 已排的 */}
      <div className={`eh-sn-line eh-mt-12 ${verdict === 'ok' ? 'eh-sn-ok' : verdict === 'wrong' ? 'eh-sn-no' : ''}`} aria-label="排好的句子">
        {pickedWords.map((w, k) => (
          <span key={k} className={`eh-sn-tile ${k === wrongAt ? 'eh-sn-bad' : 'eh-sn-on'}`}>{w}</span>
        ))}
        {picked.length === 0 && <span className="eh-sn-line-ph">点下面的词块</span>}
      </div>
      {verdict === 'wrong' && (
        <div className="eh-fb eh-no eh-mt-12" role="status">
          <div className="eh-title">从第 <span className="eh-num">{wrongAt + 1}</span> 个词开始顺序不对</div>
          {!single && <div className="eh-t-md">正确的是:<b className="eh-word">{stripDialogueDash(sentence.english)}</b></div>}
        </div>
      )}
      {verdict === 'ok' && !single && (
        <div className="eh-fb eh-ok eh-mt-12" role="status"><div className="eh-title"><span className="eh-done-ico" aria-hidden>✓</span>排对了!</div></div>
      )}
      {/* 待选的 */}
      {!verdict && (
        <div className="eh-sn-tray eh-mt-12" aria-label="还没用的词块">
          {shuffled.map(({ t, i }) => (
            <button key={i} type="button" disabled={picked.includes(i)} onClick={() => pick(i)}
              className={`eh-sn-tile ${picked.includes(i) ? 'eh-sn-used' : ''}`}>
              {t}
            </button>
          ))}
        </div>
      )}
      {!single && !verdict && (
        <button type="button" className="eh-btn eh-btn-text eh-sm eh-sn-undo" onClick={undo} disabled={picked.length === 0} data-key="backspace">
          <EhIcon name="back" />退一步
        </button>
      )}
      {!single && (
        <StageDock>
          {!verdict && <button type="button" className="eh-btn eh-block eh-lg" disabled>还有 <span className="eh-num">{left}</span> 块没放</button>}
          {verdict === 'wrong' && <PrimaryButton onClick={retry}>照着正确的再排一次</PrimaryButton>}
          {verdict === 'ok' && (
            <PrimaryButton onClick={() => { if (!isAccidentalTap()) onFinish(firstVerdict ?? true, firstAnswer); }}>下一句</PrimaryButton>
          )}
        </StageDock>
      )}
    </section>
  );
}
