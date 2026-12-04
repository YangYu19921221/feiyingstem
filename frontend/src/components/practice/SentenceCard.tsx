import type { ClozeItem } from '../../api/cloze';

type Phase = 'loading' | 'filling' | 'checked';

/**
 * 一句选词填空(原型 learn/fillblank.html 的 .sl 一行)。把句子按 ______ 切开,空格处是可以点的填空位。
 * filling: 点空格选中 / 把填好的词拿回词库;checked: 按对错着色,错的写出正确答案。
 * 几句放在同一张题卡里,一句一行(原来每句一张卡,手机上一屏只放得下三句)。
 */
export default function SentenceCard({
  index, item, fillWord, isActive, phase, correct, onClick,
}: {
  index: number;
  item: ClozeItem;
  fillWord: string;
  isActive: boolean;
  phase: Phase;
  correct: boolean;
  onClick: () => void;
}) {
  const parts = item.sentence.split('______');
  const checked = phase === 'checked';
  const n = index + 1;

  const blank = () => {
    if (checked) {
      return (
        <span className={`eh-pr-blank ${correct ? 'eh-pr-ok' : 'eh-pr-no'}`}>
          {fillWord || '?'}
        </span>
      );
    }
    const label = fillWord
      ? `第 ${n} 空,填了 ${fillWord},点一下拿回词库`
      : isActive ? `第 ${n} 空,正在选` : `第 ${n} 空,还没填,点一下选它`;
    return (
      <button
        type="button"
        onClick={onClick}
        data-blank={index}
        className={`eh-pr-blank${fillWord ? ' eh-pr-filled' : ''}${isActive ? ' eh-pr-active' : ''}`}
        aria-label={label}
        aria-pressed={isActive}
      >
        {fillWord || '?'}
      </button>
    );
  };

  return (
    <div className="eh-pr-sl">
      <span className="eh-pr-n">{n}</span>
      <div>
        <div className="eh-pr-en">
          {parts.map((part, i) => (
            <span key={i}>
              {part}
              {i < parts.length - 1 && blank()}
            </span>
          ))}
        </div>
        {/* 中文翻译,帮助理解,不直接给答案 */}
        {item.translation && <div className="eh-pr-zh">{item.translation}</div>}
        {/* 判分后: 答错时给出正确答案 */}
        {checked && !correct && (
          <div className="eh-pr-fix">
            正确答案:<span className="eh-word">{item.answer}</span>{item.meaning ? `(${item.meaning})` : ''}
          </div>
        )}
      </div>
      {checked ? (
        <span className={`eh-pr-mk ${correct ? 'eh-pr-ok' : 'eh-pr-no'}`} aria-label={correct ? '对' : '错'}>
          {correct ? '✓' : '✗'}
        </span>
      ) : <span aria-hidden="true" />}
    </div>
  );
}
