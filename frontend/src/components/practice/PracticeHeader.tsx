import React from 'react';
import EhIcon from '../eh/EhIcon';

/**
 * 学习舞台顶栏(原型 learn/classify.html 的 .stage-top):
 * 左 ✕(先问一句再退)/ 中间「在哪一单元 · 哪种练法」+ 一行小字 / 右「第几题」;
 * 下面一条每题一段的进度(steps),可选一行作业信息(taskStrip)。
 */
interface PracticeHeaderProps {
  onClose: () => void;
  where: React.ReactNode;
  sub?: React.ReactNode;
  count?: React.ReactNode;
  /** 题号左边的小东西(选择题的「连对 3」) */
  right?: React.ReactNode;
  steps?: React.ReactNode;
  taskStrip?: React.ReactNode;
}

const PracticeHeader: React.FC<PracticeHeaderProps> = ({ onClose, where, sub, count, right, steps, taskStrip }) => (
  <header className="eh-stage-top">
    <div className="eh-line1">
      <button type="button" className="eh-icon-btn" onClick={onClose} aria-label="退出练习">
        <EhIcon name="close" />
      </button>
      <div className="eh-where">
        <span className="eh-trunc eh-pr-where-main">{where}</span>
        {sub ? <small>{sub}</small> : null}
      </div>
      <div className="eh-pr-topright">
        {right}
        <div className="eh-count eh-num">{count ?? ''}</div>
      </div>
    </div>
    {steps}
    {taskStrip ? <div className="eh-task-strip">{taskStrip}</div> : null}
  </header>
);

export default PracticeHeader;
