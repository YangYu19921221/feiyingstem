/**
 * 第 5 步 过关检测: 每句一题,题型轮着出(连词成句 / 关键词填空 / 听音选中文 / 看中文默写),80 分过关。
 * 每题只答一次、不重练;首答进掌握度(stage='exam',**只有这一步推进记忆曲线**)。
 * 不计时: 句子长短差很多,倒计时只会逼孩子乱填。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LearnSentence } from '../../api/sentences';
import { useAudio } from '../../hooks/useAudio';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { imeSafeInputProps } from '../../utils/noSuggestInput';
import { clozeIsCorrect, makeCloze, shuffleChunks, stripDialogueDash } from '../../utils/sentenceCheck';
import EhIcon from '../eh/EhIcon';
import { ArrangeCard } from './ArrangeStage';
import { DictationCard } from './DictationStage';
import type { FirstResult } from './useRoundQueue';
import { PrimaryButton, StageDock, StageMeter } from './ui';
import { PASS_SCORE } from './constants';
import { buildQuestions } from './buildQuestions';

export default function ExamStage({ items, onDone }: {
  items: LearnSentence[];
  onDone: (score: number, first: FirstResult[]) => void;
}) {
  const questions = useMemo(() => buildQuestions(items), [items]);
  const [idx, setIdx] = useState(0);
  const results = useRef<FirstResult[]>([]);
  const [pending, setPending] = useState<null | boolean>(null);   // 已答、等「下一题」
  const { isAccidentalTap, markShown } = useAccidentalTapGuard();
  const q = questions[idx];

  const answered = (isCorrect: boolean, answer: string) => {
    if (pending !== null) return;
    results.current.push({ sentence: q.sentence, isCorrect, answer });
    setPending(isCorrect);
    markShown();
  };
  const next = () => {
    if (isAccidentalTap()) return;
    setPending(null);
    if (idx + 1 >= questions.length) {
      const correct = results.current.filter(r => r.isCorrect).length;
      onDone(Math.round((correct / questions.length) * 100), results.current);
    } else {
      setIdx(idx + 1);
    }
  };

  if (!q) return null;
  const typeName = { arrange: '连词成句', cloze: '填关键词', choice: '听音选意思', dictation: '看中文默写' }[q.type];

  return (
    <>
      <StageMeter pos={idx} total={questions.length} />
      <div key={idx} className="eh-fade eh-col eh-gap-12 eh-sn-exam" data-sentence-id={q.sentence.id}>
        <div className="eh-row eh-between">
          <span className="eh-chip eh-navy">{typeName}</span>
          <span className="eh-t-xs eh-muted">过关线 <span className="eh-num">{PASS_SCORE}</span> 分 · 每题只答一次</span>
        </div>
        {q.type === 'arrange' && <ArrangeCard sentence={q.sentence} single onFinish={answered} />}
        {q.type === 'dictation' && <DictationCard sentence={q.sentence} single autoPlay={false} onFinish={answered} />}
        {q.type === 'cloze' && <ClozeCard sentence={q.sentence} onFinish={answered} />}
        {q.type === 'choice' && <ChoiceCard sentence={q.sentence} pool={items} onFinish={answered} />}
        {pending !== null && (
          <div className={`eh-fb ${pending ? 'eh-ok' : 'eh-no'}`} role="status">
            <div className="eh-title">{pending ? <><span className="eh-done-ico" aria-hidden>✓</span>答对了</> : '答错了'}</div>
            {!pending && <div className="eh-t-md">正确的是:<b className="eh-word">{stripDialogueDash(q.sentence.english)}</b></div>}
          </div>
        )}
      </div>
      {pending !== null && (
        <StageDock>
          <PrimaryButton onClick={next}>{idx + 1 >= questions.length ? '看成绩' : '下一题'}</PrimaryButton>
        </StageDock>
      )}
    </>
  );
}

function ClozeCard({ sentence, onFinish }: { sentence: LearnSentence; onFinish: (ok: boolean, ans: string) => void }) {
  const cloze = makeCloze(sentence.english, sentence.key_word)!;
  const [input, setInput] = useState('');
  const [done, setDone] = useState(false);
  const submit = () => {
    if (!input.trim() || done) return;
    setDone(true);
    onFinish(clozeIsCorrect(input, cloze.answer), input);
  };
  return (
    <section className="eh-qcard eh-sn-card">
      <div className="eh-sn-zh">{sentence.chinese}</div>
      <p className="eh-sn-en" style={{ margin: '10px 0 0' }}>
        {cloze.before}
        <span className="eh-sn-blank">{done ? cloze.answer : ' '}</span>
        {cloze.after}
      </p>
      <input {...imeSafeInputProps()} value={input} disabled={done} autoFocus aria-label="填空"
        onChange={e => setInput(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) submit(); }}
        placeholder={`填一个词(${cloze.answer.length} 个字母,首字母 ${cloze.answer[0]})`}
        className="eh-field eh-sn-input" />
      {!done && (
        <StageDock>
          <PrimaryButton onClick={submit} disabled={!input.trim()}>交这一题</PrimaryButton>
        </StageDock>
      )}
    </section>
  );
}

const LETTERS = ['A', 'B', 'C', 'D'];

function ChoiceCard({ sentence, pool, onFinish }: { sentence: LearnSentence; pool: LearnSentence[]; onFinish: (ok: boolean, ans: string) => void }) {
  const { playAudio } = useAudio();
  const options = useMemo(() => shuffleChunks([
    sentence.chinese,
    ...shuffleChunks(pool.filter(s => s.id !== sentence.id && s.chinese !== sentence.chinese)).slice(0, 3).map(s => s.chinese),
  ]), [sentence, pool]);
  const [picked, setPicked] = useState<string | null>(null);
  const text = sentence.tts_text || stripDialogueDash(sentence.english);
  // 只听不看: 这题考的是听懂,英文不显示
  useEffect(() => { const t = setTimeout(() => playAudio(text), 300); return () => clearTimeout(t); }, [text, playAudio]);
  return (
    <section className="eh-qcard eh-sn-card">
      <div className="eh-sn-row">
        <button type="button" className="eh-speak eh-lg" aria-label="再听一遍" data-key="r" onClick={() => playAudio(text)}>
          <EhIcon name="speaker" />
        </button>
        <div className="eh-grow">
          <div className="eh-h3" style={{ fontSize: 17 }}>听到的这句是什么意思?</div>
          <div className="eh-t-sm eh-muted eh-mt-4">只听不看,点喇叭再听一遍</div>
        </div>
      </div>
      <div className="eh-opts eh-mt-16" role="group" aria-label="选意思">
        {options.map((opt, i) => {
          const isRight = picked !== null && opt === sentence.chinese;
          const isWrong = picked === opt && opt !== sentence.chinese;
          const dim = picked !== null && !isRight && !isWrong;
          return (
            <button key={opt} type="button" disabled={picked !== null}
              data-key={`${i + 1} ${LETTERS[i].toLowerCase()}`}
              onClick={() => { setPicked(opt); onFinish(opt === sentence.chinese, opt); }}
              className={`eh-opt ${isRight ? 'eh-right' : isWrong ? 'eh-wrong' : dim ? 'eh-dim' : ''}`}>
              <span className="eh-letter">{isRight ? '✓' : isWrong ? '✗' : LETTERS[i]}</span>
              <span className="eh-grow">{opt}</span>
              {picked === null && <span className="eh-kbd eh-hide-m" aria-hidden>{i + 1}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
