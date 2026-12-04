/**
 * 小鹰老师出的语法 / 句子小题(2026-10-27,后端 services/tutor_quiz):
 * 选择题 / 句子填空 / 连词成句。发下来的没有答案,交了服务器判分,判完显示正确答案和一句为什么,
 * 再请小鹰老师点评(onSubmitted → 页面接着问一句,不扣次数)。不计分、不进学习记录。
 *
 * 连词成句: 点下面的词按顺序放上去,点上面的词放回去(不用拖,小学生在平板上拖不准)。
 * 2026-12 新设计「折纸课桌」: 只换了样子(styles/pages/tutor.css),判分和交卷没动。
 */
import { memo, useState } from 'react';
import EhIcon from '../eh/EhIcon';
import { useAudio } from '../../hooks/useAudio';
import { noSuggestInputProps } from '../../utils/noSuggestInput';
import { submitQuiz, type QuizItem, type QuizItemResult, type QuizResult } from '../../api/tutor';
import { getErrorMessage } from '../../utils/errorMessage';
import { toast } from '../Toast';
import type { QuizSubmitted } from './PracticeCard';

type Ans = string | number | null;

function initAnswer(it: QuizItem, prev: Ans | undefined): Ans {
  if (prev !== undefined && prev !== null && prev !== '') return prev;
  return it.type === 'choice' ? null : '';
}

/** 连词成句: 已选的词在 tokens 里的下标(同一个词出现两次也分得清) */
function OrderInput({ tokens, value, disabled, onChange }: {
  tokens: string[]; value: number[]; disabled: boolean; onChange: (v: number[]) => void;
}) {
  return (
    <div>
      <div className="eh-tu-order" aria-label="排好的句子">
        {value.length === 0 && <span className="eh-tu-order-ph">点下面的词,按顺序排成一句话</span>}
        {value.map((ti, k) => (
          <button key={`${ti}-${k}`} type="button" disabled={disabled}
            onClick={() => onChange(value.filter((_, j) => j !== k))}
            className="eh-tu-tok eh-tu-tok-on">
            {tokens[ti]}
          </button>
        ))}
      </div>
      {!disabled && (
        <div className="eh-tu-toks">
          {tokens.map((t, ti) => (value.includes(ti) ? null : (
            <button key={ti} type="button" onClick={() => onChange([...value, ti])}
              className="eh-tu-tok eh-tu-tok-off">
              {t}
            </button>
          )))}
        </div>
      )}
    </div>
  );
}

function QuizCard({ quizId, topic, items, result, onSubmitted }: {
  quizId: number;
  topic: string | null;
  items: QuizItem[];
  result?: QuizResult;
  onSubmitted?: (r: QuizSubmitted) => void;
}) {
  const { playAudio } = useAudio();
  const [answers, setAnswers] = useState<Ans[]>(() => items.map((it, i) => initAnswer(it, result?.answers?.[i])));
  // 连词成句的选择单独存下标;交卷时拼成句子
  const [orders, setOrders] = useState<number[][]>(() => items.map(() => []));
  const [graded, setGraded] = useState<QuizItemResult[] | null>(() => result?.results ?? null);
  const [busy, setBusy] = useState(false);
  const checked = graded !== null;

  const finalAnswers = (): Ans[] => items.map((it, i) => (
    it.type === 'order' ? (orders[i].length ? orders[i].map((ti) => it.tokens[ti]).join(' ') : String(answers[i] ?? '')) : answers[i]
  ));
  const filled = finalAnswers().some((a) => a !== null && String(a).trim() !== '');

  const check = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ans = finalAnswers();
      const r = await submitQuiz(quizId, ans);
      setAnswers(ans);
      setGraded(r.results);
      if (r.first) onSubmitted?.({ quizId, score: r.score, total: r.total, feedback: r.feedback, free: r.free });
    } catch (e) {
      toast.error(getErrorMessage(e, '没交上去,再点一次'));
    } finally {
      setBusy(false);
    }
  };

  const retry = () => {
    setAnswers(items.map((it) => initAnswer(it, undefined)));
    setOrders(items.map(() => []));
    setGraded(null);
  };

  const right = graded ? graded.filter((g) => g.ok).length : 0;

  return (
    <div className="eh-tu-icard">
      <p className="eh-tu-icard-t">
        小练习{topic ? `: ${topic}` : ''}
        <span> · 共 {items.length} 题</span>
      </p>
      <ol className="eh-tu-qitems">
        {items.map((it, i) => {
          const g = graded?.[i];
          return (
            <li key={i} className="eh-tu-qitem">
              <p className="eh-tu-qq">
                <span className="eh-tu-qn eh-num">{i + 1}.</span>
                <span className="eh-tu-qtext">{it.question}</span>
                {g && (g.ok
                  ? <span className="eh-tu-mark eh-ok" role="img" aria-label="对了">✓</span>
                  : <span className="eh-tu-mark eh-no" role="img" aria-label="不对">✗</span>)}
              </p>
              {it.type === 'choice' && (
                <div className="eh-tu-qopts" role="radiogroup" aria-label={`第 ${i + 1} 题的选项`}>
                  {it.options.map((o, oi) => {
                    const picked = answers[i] === oi;
                    const isRight = g && o === g.answer;
                    const isWrongPick = g && picked && !g.ok;
                    return (
                      <button key={oi} type="button" role="radio" aria-checked={picked} disabled={checked || busy}
                        onClick={() => setAnswers((a) => a.map((v, j) => (j === i ? oi : v)))}
                        className={`eh-opt ${isRight ? 'eh-right' : isWrongPick ? 'eh-wrong' : picked ? 'eh-pick' : g ? 'eh-dim' : ''}`}>
                        <span className="eh-letter">{isRight ? '✓' : 'ABCD'[oi]}</span>
                        <span className="eh-word">{o}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {it.type === 'fill' && (
                <input
                  {...noSuggestInputProps()}
                  value={String(answers[i] ?? '')}
                  disabled={checked || busy}
                  onChange={(e) => setAnswers((a) => a.map((v, j) => (j === i ? e.target.value : v)))}
                  aria-label={`第 ${i + 1} 题的空里填什么`}
                  placeholder="空里填什么"
                  className={`eh-field eh-tu-in ${g ? (g.ok ? 'eh-ok' : 'eh-no') : ''}`}
                />
              )}
              {it.type === 'order' && (checked ? (
                <p className={`eh-tu-ordered ${g?.ok ? 'eh-ok' : 'eh-no'}`}>
                  {g?.your || '没排'}
                </p>
              ) : (
                <OrderInput tokens={it.tokens} value={orders[i]} disabled={busy}
                  onChange={(v) => setOrders((o) => o.map((x, j) => (j === i ? v : x)))} />
              ))}
              {g && (!g.ok || g.explain) && (
                <div className="eh-mt-8">
                  {!g.ok && (
                    <p className="eh-tu-right-ans eh-no" style={{ marginTop: 0 }}>
                      正确: <b>{g.answer}</b>
                      {/[A-Za-z]/.test(g.answer) && (
                        <button type="button" onClick={() => void playAudio(g.answer)}
                          className="eh-tu-listen"
                          aria-label={`听 ${g.answer}`}>
                          <EhIcon name="speaker" /> 听
                        </button>
                      )}
                    </p>
                  )}
                  {g.explain && <p className="eh-tu-explain">{g.explain}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="eh-tu-foot">
        {!checked ? (
          <button type="button" onClick={() => { void check(); }} disabled={busy || !filled}
            className="eh-btn eh-btn-primary eh-sm eh-block">
            {busy ? '在交…' : '交给小鹰老师'}
          </button>
        ) : (
          <>
            <span className="eh-tu-score">对了 <b>{right}</b> / <b>{items.length}</b></span>
            <button type="button" onClick={retry}
              className="eh-btn eh-btn-ghost eh-sm">
              再做一遍
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default memo(QuizCard);
