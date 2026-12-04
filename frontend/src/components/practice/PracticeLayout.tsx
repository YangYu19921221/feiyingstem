import React from 'react';
import { useLocation } from 'react-router-dom';
import PracticeStage from './PracticeStage';
import PracticeStatus from './PracticeStatus';
import ProgressDots from './ProgressDots';
import PracticeSidePanel from './PracticeSidePanel';
import type { SideWord } from './SideCards';

/**
 * 拼写 / 选择题的学习舞台(原型 learn/spelling.html、quiz.html):
 * 顶栏 ✕ + 「单元 · 练法」+ 一行小字(正确率 · 用时)+ 第几题,下面每题一段的进度;
 * 中间一张题卡(children),底部主按钮(dock),电脑右边题号格 / 刚才错的词 / 快捷键。
 * 从作业进来时顶栏下面多一条作业信息。
 */
interface PracticeLayoutProps {
  children: React.ReactNode;
  /** 「七上 Unit 3 · 拼写练习」 */
  where: React.ReactNode;
  /** 顶栏小字(正确率 · 用时) */
  sub?: React.ReactNode;
  /** 题号左边的小东西(选择题的「连对 3」) */
  right?: React.ReactNode;
  total: number;
  results: (boolean | null)[];
  currentIndex: number;
  dock?: React.ReactNode;
  /** 侧栏: 刚才错的词、快捷键、题号格下面的小字 */
  wrongs?: SideWord[];
  /** 侧栏「刚才错的」那张卡的标题(选择题写「刚才选错的」) */
  wrongsTitle?: React.ReactNode;
  keys: React.ReactNode[];
  sideNote?: React.ReactNode;
  /** 退出前问一句写的话 */
  exitText?: React.ReactNode;
  loading?: boolean;
  loadingText?: string;
}

const PracticeLayout: React.FC<PracticeLayoutProps> = ({
  children, where, sub, right, total, results, currentIndex, dock,
  wrongs, wrongsTitle, keys, sideNote, exitText, loading, loadingText = '正在准备题目…',
}) => {
  const state = useLocation().state as { fromHomework?: boolean; groupIndex?: unknown } | null;

  if (loading) {
    return <PracticeStatus kind="loading" where={where} loadingText={loadingText} />;
  }

  const group = typeof state?.groupIndex === 'number' ? state.groupIndex : null;
  const taskStrip = state?.fromHomework
    ? <><span aria-hidden="true">📌</span><span>老师布置的作业{group ? ` · 第 ${group} 组` : ''} · 做完这 {total} 题就自动交卷</span></>
    : undefined;

  return (
    <PracticeStage
      where={where}
      sub={sub}
      right={right}
      count={total > 0 ? `${Math.min(currentIndex + 1, total)}/${total}` : ''}
      steps={<ProgressDots total={total} results={results} currentIndex={currentIndex} />}
      taskStrip={taskStrip}
      dock={dock}
      exitText={exitText}
      side={(
        <PracticeSidePanel
          results={results}
          currentIndex={currentIndex}
          total={total}
          note={sideNote}
          wrongs={wrongs}
          wrongsTitle={wrongsTitle}
          keys={keys}
        />
      )}
    >
      {children}
    </PracticeStage>
  );
};

export default PracticeLayout;
