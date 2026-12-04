import React from 'react';
import { SideKeysCard, SideMapCard, SideWordsCard, type SideWord } from './SideCards';
import { cellsFromResults } from './stepStates';

/**
 * 拼写 / 选择题电脑右边那一栏(原型 learn/spelling.html、quiz.html 的 .stage-side):
 * 这一轮 N 题的题号格(对 / 错 / 现在)、刚才错的词(带喇叭,写成了什么)、键盘就能做。
 * 正在做的那题不写单词 —— 侧栏一直看得见,写了就是把答案摆在旁边。
 */
interface PracticeSidePanelProps {
  results: (boolean | null)[];
  currentIndex: number;
  total: number;
  /** 题号格下面一行小字(最多连对几题之类) */
  note?: React.ReactNode;
  wrongs?: SideWord[];
  wrongsTitle?: React.ReactNode;
  keys: React.ReactNode[];
}

const PracticeSidePanel: React.FC<PracticeSidePanelProps> = ({
  results, currentIndex, total, note, wrongs = [], wrongsTitle = '刚才错的', keys,
}) => {
  const right = results.filter((r) => r === true).length;
  const wrong = results.filter((r) => r === false).length;
  return (
    <>
      <SideMapCard
        title={`这一轮 ${total} 题`}
        small={`对 ${right} · 错 ${wrong}`}
        cells={cellsFromResults(results, currentIndex, total)}
        legend={[
          { swatch: 'var(--green-soft)', text: '对' },
          { swatch: 'var(--coral-soft)', text: '错' },
          { swatch: 'cur', text: '现在' },
        ]}
        note={note}
      />
      <SideWordsCard title={wrongsTitle} small={wrongs.length > 1 ? `${wrongs.length} 个` : undefined} items={wrongs} />
      <SideKeysCard rows={keys} />
    </>
  );
};

export default PracticeSidePanel;
