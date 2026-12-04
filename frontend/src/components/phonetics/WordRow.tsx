/**
 * 一个词条一行:单词 + 音标格 + 释义
 *
 * 版面照纸质教材:一页 20 个词并排,同韵的词(bad/babe/bade)看得见地排在一起,
 * 拼读规律自己就浮出来了 —— 这正是拼读节要教的东西。
 * 一次只显示一个词反而把规律藏起来了。
 *
 * 2026-12 换成学生端新设计(折纸课桌)的样子,样式在 styles/pages/phonetic-practice.css(eh-pp-row)。
 * 只被整页写音标(PhoneticFillBlank)用。
 */
import type { ReactNode } from 'react';
import AnswerSlots from './AnswerSlots';
import { PpIpa } from './ppParts';

interface Props {
  index: number;
  word: string;
  meaning?: string | null;
  slots: (string | null)[];
  editable: number[];
  /** 该行是否为当前作答行 */
  active: boolean;
  /** 当前光标格(仅 active 行有效) */
  cursor: number;
  correct?: (boolean | null)[];
  answerDisplay?: string | null;
  onFocusRow: () => void;
  onSlotClick: (i: number) => void;
  /** 单词后面的小标签(第二遍「只填元音」/「第二遍对」) */
  tag?: ReactNode;
  /** 第二遍写对的行用黄底,和一遍就对的绿底分开 */
  second?: boolean;
}

export default function WordRow({
  index, word, meaning, slots, editable, active, cursor,
  correct, answerDisplay, onFocusRow, onSlotClick, tag, second = false,
}: Props) {
  const judged = correct?.some(v => v != null);
  const allRight = judged && correct?.every(v => v !== false);
  // 选中 / 判对 / 判错只给一种样子(以前两个底色类同时写,判错的那一行被点中后看不出选中了)
  const tone = active ? 'is-cur' : !judged ? '' : allRight ? (second ? 'is-mid' : 'is-ok') : 'is-bad';
  // 判过的格子只在错了的那一行里标红绿;全对的行收成一排彩色音标,像纸上批了个勾
  const showPlain = judged && allRight && !active;

  return (
    <div onClick={onFocusRow} className={`eh-pp-row ${tone}`}>
      <span className="eh-pp-no eh-num">{index + 1}</span>

      <div className="eh-pp-wm">
        <div className="eh-pp-w eh-word" title={word}>{word}{tag}</div>
        {meaning && <div className="eh-pp-m" title={meaning}>{meaning}</div>}
      </div>

      <div className="eh-pp-rslots">
        {showPlain ? (
          <PpIpa tokens={slots.map(s => s ?? '')} className="eh-pp-rdone" />
        ) : (
          <AnswerSlots
            skin="eh"
            slots={slots}
            editable={editable}
            cursor={active ? cursor : -1}
            correct={correct}
            onSlotClick={onSlotClick}
            compact
          />
        )}
        {/* 第二遍还错才显示答案 */}
        {answerDisplay && (
          <span className="eh-pp-ans"><small>正确</small><PpIpa text={answerDisplay} /></span>
        )}
      </div>

      <span className="eh-pp-mk" aria-hidden>{judged ? (allRight ? '✓' : '') : ''}</span>
    </div>
  );
}
