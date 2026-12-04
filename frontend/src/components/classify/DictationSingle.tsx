/**
 * PK 里的单题听写(看中文写英文;拼错了照着正确写法抄 N 遍)。
 * 样子(2026-12-04 按「折纸课桌」): 一张题目卡,上面题型角标 + 剩几秒 + 一条倒计时;抄写时把正确写法摆大。
 * 逻辑没动: 倒计时只是给孩子看(服务器说了算)、回车直接交、空的不交。样式在 styles/pages/classify-steps.css(.eh-cs-single)。
 */
import { useEffect, useRef, useState } from 'react';
import { imeSafeInputProps } from '../../utils/noSuggestInput';
import '../../styles/pages/classify-steps.css';

interface DictationSingleProps {
  word: { id: number; word: string; translation: string };
  onAnswer: (text: string, timeSpentMs: number) => void;
  disabled?: boolean;
  /** Server-side timeout in ms; UI countdown only — server is source of truth. */
  timeoutMs?: number;
  /** 左上角题型标签,如 听写 / 过关 */
  label?: string;
  /** 抄写态:还需连续抄对几遍(>0 时显示"再抄N遍"并揭示正确词) */
  copiesLeft?: number;
}

export default function DictationSingle({
  word,
  onAnswer,
  disabled = false,
  timeoutMs = 60_000,
  label = '听写',
  copiesLeft = 0,
}: DictationSingleProps) {
  const [text, setText] = useState('');
  const [remaining, setRemaining] = useState(timeoutMs);
  const startRef = useRef<number>(Date.now());

  useEffect(() => {
    setText('');
    startRef.current = Date.now();
    setRemaining(timeoutMs);
    const timer = window.setInterval(() => {
      setRemaining(Math.max(0, timeoutMs - (Date.now() - startRef.current)));
    }, 200);
    return () => window.clearInterval(timer);
  }, [word.id, timeoutMs, copiesLeft]);

  const submit = () => {
    if (disabled || !text.trim()) return;
    onAnswer(text.trim(), Date.now() - startRef.current);
  };

  // ---------- 下面只管样子 ----------
  const secs = Math.ceil(remaining / 1000);
  const low = secs <= 10;
  const copying = copiesLeft > 0;

  return (
    <div className="eh-root eh-cs eh-cs-single">
      <article className="eh-qcard eh-cs-card">
        <div className="eh-cs-qhead">
          <span className={`eh-chip ${copying ? 'eh-orange' : 'eh-sky'}`}>{copying ? '抄写巩固' : label}</span>
          <span className={`eh-cs-clock${low ? ' is-low' : ''}`} role="timer" aria-label={`还剩 ${secs} 秒`}>
            剩 <span className="eh-num">{secs}</span> 秒
          </span>
        </div>
        <div className={`eh-timer${low ? ' is-low' : ''}`} aria-hidden="true">
          <i style={{ width: `${timeoutMs > 0 ? (remaining / timeoutMs) * 100 : 0}%` }} />
        </div>

        {copying ? (
          <div className="eh-cs-prompt">
            {/* 抄写态: 揭示正确词,要求连续抄对 N 遍 */}
            <div className="eh-cs-copyword">{word.word}</div>
            <p className="eh-cs-hint">拼错啦,照着再抄对 <b className="eh-num eh-c-orange">{copiesLeft}</b> 遍就过</p>
          </div>
        ) : (
          <div className="eh-cs-prompt">
            <div className="eh-cs-prompt-cn">{word.translation}</div>
          </div>
        )}

        <input
          {...imeSafeInputProps()}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          disabled={disabled}
          autoFocus
          aria-label={copying ? `照着 ${word.word} 再抄一遍` : `写出「${word.translation}」的英文`}
          className="eh-field eh-cs-answer"
          placeholder={copying ? '照着上面再写一遍' : '写出英文'}
        />
        <button
          type="button"
          onClick={submit}
          disabled={disabled || !text.trim()}
          className="eh-btn eh-btn-primary eh-block eh-lg"
        >
          交这一题
        </button>
      </article>
    </div>
  );
}
