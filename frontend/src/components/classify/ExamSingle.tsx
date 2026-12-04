/**
 * 单题选择(过关检测样子的一道四选一)。2026-12-04 查过: 现在没有页面用到它,留着备用。
 * 样子按「折纸课桌」: 一张题目卡 + 四个选项(选中挂橙边);逻辑没动: 选了就交、只认第一次点的。
 */
import { useEffect, useRef, useState } from 'react';
import '../../styles/pages/classify-steps.css';

interface ExamOption {
  text: string;
}

interface ExamSingleProps {
  question: {
    word_id: number;
    prompt: string;
    options: ExamOption[];
    correct_index: number;
  };
  onAnswer: (selectedIndex: number, timeSpentMs: number) => void;
  disabled?: boolean;
}

export default function ExamSingle({ question, onAnswer, disabled = false }: ExamSingleProps) {
  const startRef = useRef<number>(Date.now());
  const [chosen, setChosen] = useState<number | null>(null);

  useEffect(() => {
    startRef.current = Date.now();
    setChosen(null);
  }, [question.word_id]);

  const pick = (idx: number) => {
    if (disabled || chosen !== null) return;
    setChosen(idx);
    onAnswer(idx, Date.now() - startRef.current);
  };

  // ---------- 下面只管样子 ----------
  return (
    <div className="eh-root eh-cs eh-cs-single">
      <article className="eh-qcard eh-cs-card">
        <div className="eh-cs-qhead">
          <span className="eh-chip eh-navy">过关检测</span>
        </div>
        <div className="eh-cs-prompt">
          <div className="eh-cs-prompt-cn">{question.prompt}</div>
        </div>
        <div className="eh-opts eh-cs-opts" role="group" aria-label="选一个答案">
          {question.options.map((opt, i) => (
            <button
              key={i}
              type="button"
              disabled={disabled || chosen !== null}
              onClick={() => pick(i)}
              aria-pressed={chosen === i}
              className={`eh-opt${chosen === i ? ' eh-pick' : ''}`}
            >
              <span className="eh-letter">{String.fromCharCode(65 + i)}</span>
              <span className="eh-cs-opt-text">{opt.text}</span>
            </button>
          ))}
        </div>
      </article>
    </div>
  );
}
