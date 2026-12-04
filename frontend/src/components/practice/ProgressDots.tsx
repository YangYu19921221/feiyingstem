import React from 'react';
import type { StepState } from './stepStates';

/**
 * 顶栏下面那条「每题一段」的进度(原型 learn/spelling.html 的 .steps.q):
 * 绿 = 对、红 = 错、橙 = 正在做 / 已经填了、灰 = 跳过、浅 = 还没做。
 * 原来顶上一排小圆点 + 右上正确率 + 电脑右边一整栏答题进度,三处各说一遍;现在合成这一条。
 *
 * 传 results(true 对 / false 错 / null 没做)就按「答题」口径画;要别的口径(填了、跳过)直接传 states。
 */
interface ProgressDotsProps {
  total: number;
  results?: (boolean | null)[];
  currentIndex: number;
  states?: StepState[];
  /** 读屏念的那一句;不传按「第几题,对几个错几个」现拼 */
  label?: string;
}

const CLASS: Record<StepState, string> = {
  done: 'eh-done',
  miss: 'eh-pr-miss',
  now: 'eh-now',
  fill: 'eh-pr-fill',
  skip: 'eh-pr-skip',
  todo: '',
};

const ProgressDots: React.FC<ProgressDotsProps> = ({ total, results, currentIndex, states, label }) => {
  const cells: StepState[] = states ?? Array.from({ length: total }, (_, i) => {
    const r = results?.[i];
    if (r === true) return 'done';
    if (r === false) return 'miss';
    return i === currentIndex ? 'now' : 'todo';
  });
  const right = cells.filter((c) => c === 'done').length;
  const wrong = cells.filter((c) => c === 'miss').length;
  const said = label ?? `${total} 题,正在做第 ${Math.min(currentIndex + 1, total)} 题${right + wrong > 0 ? `,对 ${right} 题,错 ${wrong} 题` : ''}`;
  return (
    <div
      className="eh-steps eh-pr-q"
      role="img"
      aria-label={said}
      style={cells.length > 16 ? ({ '--pr-gap': '3px' } as React.CSSProperties) : undefined}
    >
      {cells.map((c, i) => (
        <div key={i} className={`eh-s ${CLASS[c]}`}><i><b /></i></div>
      ))}
    </div>
  );
};

export default ProgressDots;
