/**
 * 学习助手出的单词练习卡(听发音拼写 / 看中文拼写)。
 *
 * 10-27 起答案只在服务器(services/tutor_quiz): 卡上只有 word_id(放发音)、中文和字母数,
 * 交了服务器判分,判完给出正确拼写,再请小鹰老师点评(onSubmitted → 页面接着问一句,不扣次数)。
 * 不计分、不进学习记录(聊天里随手练,算进掌握度会变成刷分入口)。
 * 10-27 之前出的旧卡没有 quiz_id、带着 word: 照旧网页当场判。
 * 2026-12 新设计「折纸课桌」: 只换了样子(styles/pages/tutor.css 的 eh-tu-icard),判分和交卷没动。
 */
import { memo, useState } from 'react';
import EhIcon from '../eh/EhIcon';
import { useAudio } from '../../hooks/useAudio';
import { noSuggestInputProps } from '../../utils/noSuggestInput';
import { submitQuiz, type PracticeItem, type QuizItemResult, type QuizResult } from '../../api/tutor';
import { getErrorMessage } from '../../utils/errorMessage';
import { toast } from '../Toast';

const norm = (s: string) => s.trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');

export type QuizSubmitted = { quizId: number; score: number; total: number; feedback: boolean; free: boolean };

function PracticeCard({ mode, items, quizId, result, onSubmitted }: {
  mode: 'listen' | 'meaning';
  items: PracticeItem[];
  quizId?: number;
  result?: QuizResult;
  onSubmitted?: (r: QuizSubmitted) => void;
}) {
  const { playAudio } = useAudio();
  const [answers, setAnswers] = useState<string[]>(() => items.map((_, i) => String(result?.answers?.[i] ?? '')));
  const [graded, setGraded] = useState<QuizItemResult[] | null>(() => result?.results ?? null);
  const [busy, setBusy] = useState(false);
  const checked = graded !== null;

  const say = (it: PracticeItem) => {
    if (it.word) void playAudio(it.word);
    else if (it.word_id != null) void playAudio('', 1, it.word_id);
  };

  const check = async () => {
    if (busy) return;
    if (!quizId) {
      // 旧卡: 网页当场判
      setGraded(items.map((it, i) => ({ ok: norm(answers[i]) === norm(it.word || ''), your: answers[i], answer: it.word || '' })));
      return;
    }
    setBusy(true);
    try {
      const r = await submitQuiz(quizId, answers);
      setGraded(r.results);
      if (r.first) onSubmitted?.({ quizId, score: r.score, total: r.total, feedback: r.feedback, free: r.free });
    } catch (e) {
      toast.error(getErrorMessage(e, '没交上去,再点一次'));
    } finally {
      setBusy(false);
    }
  };

  const right = graded ? graded.filter((g) => g.ok).length : 0;

  return (
    <div className="eh-tu-icard">
      <p className="eh-tu-icard-t">
        {mode === 'listen' ? '听发音,写单词' : '看中文,写单词'}
        <span> · 共 {items.length} 个</span>
      </p>
      <ol className="eh-tu-prows">
        {items.map((it, i) => {
          const g = graded?.[i];
          return (
            <li key={`${it.word_id ?? it.word}-${i}`} className="eh-tu-prow">
              <span className="eh-tu-prow-n eh-num">{i + 1}</span>
              {mode === 'listen' ? (
                <span className="eh-tu-prow-q">
                  <button
                    type="button"
                    onClick={() => say(it)}
                    className="eh-speak eh-sm"
                    aria-label={`听第 ${i + 1} 个单词`}
                  >
                    <EhIcon name="speaker" />
                  </button>
                  {it.letters ? <span className="eh-tu-prow-len">{it.letters} 个字母</span> : null}
                </span>
              ) : (
                <span className="eh-tu-prow-mean">
                  {it.meaning}
                  {it.letters ? <small>{it.letters} 个字母</small> : null}
                </span>
              )}
              {/* 输入框占满剩下的宽度;判完的正确拼写放在下一行,不挤输入框 */}
              <div className="eh-tu-prow-a">
                <div className="eh-tu-prow-in">
                  <input
                    {...noSuggestInputProps()}
                    value={answers[i]}
                    disabled={checked || busy}
                    onChange={(e) => setAnswers((a) => a.map((v, j) => (j === i ? e.target.value : v)))}
                    aria-label={`第 ${i + 1} 个单词的拼写`}
                    className={`eh-field eh-tu-in ${g ? (g.ok ? 'eh-ok' : 'eh-no') : ''}`}
                  />
                  {g && (g.ok
                    ? <span className="eh-tu-mark eh-ok" role="img" aria-label="对了">✓</span>
                    : <span className="eh-tu-mark eh-no" role="img" aria-label="不对">✗</span>)}
                </div>
                {g && (
                  <p className={`eh-tu-right-ans ${g.ok ? 'eh-ok' : 'eh-no'}`}>
                    {!g.ok && <span>正确: <b>{g.answer}</b></span>}
                    {it.word_id != null && (
                      <button type="button" onClick={() => void playAudio(g.answer, 1, it.word_id)}
                        className="eh-tu-listen"
                        aria-label={`听 ${g.answer} 的发音`}>
                        <EhIcon name="speaker" /> {g.ok ? g.answer : '听'}
                      </button>
                    )}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="eh-tu-foot">
        {!checked ? (
          <button
            type="button"
            onClick={() => { void check(); }}
            disabled={busy || answers.every((a) => !a.trim())}
            className="eh-btn eh-btn-primary eh-sm eh-block"
          >
            {busy ? '在交…' : quizId ? '交给小鹰老师看' : '看看对不对'}
          </button>
        ) : (
          <>
            <span className="eh-tu-score">对了 <b>{right}</b> / <b>{items.length}</b></span>
            <button
              type="button"
              onClick={() => { setAnswers(items.map(() => '')); setGraded(null); }}
              className="eh-btn eh-btn-ghost eh-sm"
            >
              再写一遍
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default memo(PracticeCard);
