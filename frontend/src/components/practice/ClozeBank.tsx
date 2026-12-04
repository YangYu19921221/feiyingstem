import type { ReactNode } from 'react';
import type { ClozeBankWord } from '../../api/cloze';

/**
 * 选词填空的共享词库(原型 learn/fillblank.html 的 .bank)。每个词只能用一次,被填进句子后在这里划掉打勾。
 * 点一个还没用的词 → 填入当前选中的空格。
 *
 * 手机和 1099 以下钉在主按钮上面(variant="dock",拇指够得着,填第 5 句不用滑回顶上挑词);
 * 电脑上放进右边侧栏(variant="side",侧栏卡片本身就是框,这里不再画框)。
 */
export default function ClozeBank({
  bank, usedIds, onPick, disabled, variant = 'dock', head,
}: {
  bank: ClozeBankWord[];
  usedIds: Set<number>;
  onPick: (wordId: number) => void;
  disabled: boolean;
  variant?: 'dock' | 'side';
  /** 词库上面那一行(「词库 · 现在填第 3 句」「还剩 2 个词」);侧栏里不传 */
  head?: [ReactNode, ReactNode];
}) {
  return (
    <div className={`eh-pr-bank${variant === 'side' ? ' eh-pr-side' : ' eh-pr-dockbank'}`} role="group" aria-label="词库">
      {head && (
        <div className="eh-pr-head">
          <span>{head[0]}</span>
          <span>{head[1]}</span>
        </div>
      )}
      <div className="eh-pr-words">
        {bank.map((b) => {
          const used = usedIds.has(b.word_id);
          return (
            <button
              key={b.word_id}
              type="button"
              onClick={() => !used && !disabled && onPick(b.word_id)}
              disabled={used || disabled}
              className={`eh-pr-bw${used ? ' eh-pr-used' : ''}`}
              aria-label={used ? `${b.word},已经用了` : `把 ${b.word} 填进去`}
            >
              {used && <span aria-hidden="true">✓ </span>}
              {b.word}
            </button>
          );
        })}
      </div>
    </div>
  );
}
