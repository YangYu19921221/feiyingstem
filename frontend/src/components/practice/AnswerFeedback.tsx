import React from 'react';
import EhIcon from '../eh/EhIcon';
import ColoredWord from '../ColoredWord';
import { useAudio } from '../../hooks/useAudio';
import '../../styles/pages/practice.css';

/**
 * 答完一题的对错说明(原型 .fb.ok / .fb.no,从底部推上来)。
 * 拼写 / 选择题把它放进舞台底部(hideNext,「下一题」由页面放在主按钮的位置);
 * 错题本(MistakePractice)还按原来的用法,自己带「下一题」按钮。
 */
interface AnswerFeedbackProps {
  isCorrect: boolean;
  word: string;
  phonetic?: string;
  meaning?: string;
  correctAnswer: string;
  userAnswer?: string;
  onNext: () => void;
  isLast: boolean;
  syllables?: string;
  /** 不传按对错写「答对了!」/「答错了」 */
  title?: React.ReactNode;
  /** 释义下面再加一行(「这个词进了错题本」) */
  note?: React.ReactNode;
  /** 页面自己在主按钮位置放「下一题」时传 true */
  hideNext?: boolean;
  /** 颜色另说(拼错后照着写够了遍数: 算没拼对,但用绿色收尾) */
  tone?: 'ok' | 'no';
  className?: string;
  /** 一词多音时按 id 读对的那个 */
  wordId?: number;
}

const AnswerFeedback: React.FC<AnswerFeedbackProps> = ({
  isCorrect,
  word,
  phonetic,
  meaning,
  correctAnswer,
  userAnswer,
  onNext,
  isLast,
  syllables,
  title,
  note,
  hideNext = false,
  tone,
  className = '',
  wordId,
}) => {
  const { playAudio } = useAudio();
  const phon = phonetic ? (phonetic.startsWith('/') || phonetic.startsWith('[') ? phonetic : `/${phonetic}/`) : '';

  const box = (
    <section role="status" aria-live="polite" className={`eh-fb ${(tone ?? (isCorrect ? 'ok' : 'no')) === 'ok' ? 'eh-ok' : 'eh-no'} eh-pr-fb ${className}`}>
      {/* eh.css 的 .eh-title 是 flex,不包一层的话标题里的「」和单词会各自成一块、换行时散开 */}
      <div className="eh-title"><span>{title ?? (isCorrect ? '答对了!' : '答错了')}</span></div>
      <div className="eh-pr-wordline">
        <span className="eh-word">
          {syllables ? <ColoredWord word={word} syllables={syllables} /> : word}
        </span>
        {phon && <span className="eh-ipa">{phon}</span>}
        <button type="button" className="eh-speak eh-sm" onClick={() => playAudio(word, 1, wordId)} aria-label={`听 ${word}`}>
          <EhIcon name="speaker" />
        </button>
      </div>
      {meaning && <p className="eh-t-sm eh-muted">{meaning}</p>}
      {!isCorrect && userAnswer && !title && (
        <p className="eh-t-sm">
          你的答案 <span className="eh-strike eh-word">{userAnswer}</span> · 正确答案 <b className="eh-word eh-c-green">{correctAnswer}</b>
        </p>
      )}
      {note && <p className="eh-t-sm eh-muted">{note}</p>}
    </section>
  );

  if (hideNext) return box;

  return (
    <div className="eh-root eh-col eh-gap-8" style={{ marginTop: 16 }}>
      {box}
      <button type="button" onClick={onNext} className={`eh-btn ${isCorrect ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-lg`}>
        {isLast ? '查看结果' : '下一题'}
      </button>
    </div>
  );
};

export default AnswerFeedback;
