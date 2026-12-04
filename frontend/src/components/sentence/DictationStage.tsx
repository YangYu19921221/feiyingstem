/**
 * 第 4 步 默写: 看中文 + 听录音,打出整句。
 * 逐词比对(大小写/标点/撇号/对话破折号/常见缩写不算错),只标写错和漏写的词。
 * 写错 → 照着正确的抄一遍(1 遍,分类学习是 3 遍;句子长,抄 3 遍是体力活不是记忆),这句放到本轮最后再默。
 * 首答进掌握度,stage='dictation',写错的原文一并上报给老师看。
 */
import { useEffect, useRef, useState } from 'react';
import type { LearnSentence } from '../../api/sentences';
import { useAudio } from '../../hooks/useAudio';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { imeSafeInputProps } from '../../utils/noSuggestInput';
import { checkSentence, stripDialogueDash, type WordDiff } from '../../utils/sentenceCheck';
import EhIcon from '../eh/EhIcon';
import { useRoundQueue, type FirstResult } from './useRoundQueue';
import { PrimaryButton, StageDock, StageLead, StageMeter, WordMarks } from './ui';

export default function DictationStage({ items, onDone }: {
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
        <DictationCard sentence={cur} round={q.round} onFinish={(ok, ans) => q.answer(ok, ans)} />
      </div>
    </>
  );
}

/** 一张默写卡。过关检测里复用(single: 交一次就结束,不抄写) */
export function DictationCard({ sentence, onFinish, single = false, autoPlay = true, round }: {
  sentence: LearnSentence;
  onFinish: (isCorrect: boolean, answer: string) => void;
  single?: boolean;
  autoPlay?: boolean;
  round?: number;
}) {
  const { playAudio } = useAudio();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState('');
  const [result, setResult] = useState<null | { ok: boolean; words: WordDiff[]; answer: string }>(null);
  const [copying, setCopying] = useState(false);
  const target = stripDialogueDash(sentence.english);

  useEffect(() => {
    markShown();
    const t1 = autoPlay ? setTimeout(() => playAudio(sentence.tts_text || target), 300) : undefined;
    const t2 = setTimeout(() => inputRef.current?.focus(), 200);
    return () => { if (t1) clearTimeout(t1); clearTimeout(t2); };
  }, [sentence, target, autoPlay, playAudio, markShown]);

  const submit = () => {
    if (!input.trim() || isAccidentalTap()) return;
    if (copying) {
      if (checkSentence(input, sentence.english).isCorrect) onFinish(false, result?.answer ?? input);
      return;
    }
    const r = checkSentence(input, sentence.english);
    setResult({ ok: r.isCorrect, words: r.words, answer: input });
    markShown();
    if (single) { onFinish(r.isCorrect, input); return; }
    if (!r.isCorrect) { setCopying(true); setInput(''); setTimeout(() => inputRef.current?.focus(), 50); }
  };

  const copyOk = copying && checkSentence(input, sentence.english).isCorrect;
  const showWrong = !!result && !result.ok && !single;

  return (
    <section className="eh-qcard eh-sn-card">
      <div className="eh-sn-row">
        <button type="button" className="eh-speak eh-sm" aria-label="播放" data-key="r" onClick={() => playAudio(sentence.tts_text || target)}>
          <EhIcon name="speaker" />
        </button>
        <div className="eh-grow eh-sn-zh eh-sn-big">{sentence.chinese}</div>
      </div>
      <div className="eh-mt-8">
        <StageLead hint={single ? '看中文,把英文整句写出来 · 大小写和标点不用管' : '看中文、听录音,把英文整句写出来 · 大小写和标点不用管'} round={round} />
      </div>
      {showWrong && result && (
        <div className="eh-fade">
          <div className="eh-sn-label">你写的</div>
          <p className="eh-sn-mine" style={{ color: 'var(--ink-2)' }}>{result.answer}</p>
          <div className="eh-sn-label">正确的(标红的词写错或漏了)</div>
          <WordMarks words={result.words} />
          <div className="eh-fb eh-no eh-mt-12" role="status">
            <div className="eh-title">照着正确的抄一遍</div>
            <div className="eh-t-sm">抄对了才往下,这一句等会儿再默一次。</div>
          </div>
        </div>
      )}
      {result?.ok && !single && (
        <div className="eh-fb eh-ok eh-mt-12" role="status"><div className="eh-title"><span className="eh-done-ico" aria-hidden>✓</span>全对!</div></div>
      )}
      <input
        {...imeSafeInputProps()}
        ref={inputRef}
        value={input}
        onChange={e => setInput(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) { if (result?.ok) onFinish(true, result.answer); else submit(); } }}
        disabled={!!result?.ok}
        placeholder={copying ? '照着上面抄一遍' : '在这里写英文'}
        aria-label="写出英文句子"
        className="eh-field eh-sn-input"
      />
      {copying && <p className={`eh-sn-copyhint ${copyOk ? 'eh-sn-good' : ''}`}>{copyOk ? '抄对了,按回车或点「抄好了」' : '大小写和标点不用管'}</p>}
      {(!single || !result) && (
        <StageDock>
          {result?.ok && !single
            ? <PrimaryButton onClick={() => { if (!isAccidentalTap()) onFinish(true, result.answer); }}>下一句</PrimaryButton>
            : <PrimaryButton onClick={submit} disabled={!input.trim()}>{copying ? '抄好了' : single ? '交这一题' : '写好了'}</PrimaryButton>}
        </StageDock>
      )}
    </section>
  );
}
