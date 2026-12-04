/**
 * 单词单独练习(拼写 / 选择 / 选词填空 / 听写 / 句子填空 / 例句跟读)共用的学习舞台外壳。
 * 骨架照原型 learn/classify.html: .eh-stage > 顶栏(✕ / 在哪 / 第几题 + 进度)> .eh-stage-body 一张题卡 > .eh-stage-dock 主按钮;
 * 电脑 ≥1100 多一列 316 的侧栏(题号格、快捷键)。
 *
 * 键盘(ds/DESIGN.md「交互」): 页面按钮写 data-key,这里按键时去点它(按住不连发、组字不算、弹层开着不算、
 * 焦点在输入框里只认 Esc、焦点在按钮上的回车 / 空格让浏览器自己点)。Esc = 先问一句再退。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import EhSheet from '../eh/EhSheet';
import PracticeHeader from './PracticeHeader';
import useGoBack from '../../hooks/useGoBack';
import { isControlTarget, isFieldTarget, keyName, modalOpen } from './stageKeys';
import '../../styles/pages/practice.css';

interface PracticeStageProps {
  where: ReactNode;
  sub?: ReactNode;
  count?: ReactNode;
  right?: ReactNode;
  steps?: ReactNode;
  taskStrip?: ReactNode;
  children: ReactNode;
  dock?: ReactNode;
  side?: ReactNode;
  /** 退出前问一句时写的话;不传 = 点 ✕ 直接退(加载中、出错、结果页) */
  exitText?: ReactNode;
  /** 不传 = 返回上一页(没有上一页回学生首页) */
  onExit?: () => void;
  className?: string;
  /** 不接页面上的 data-key(页面自己的组件管键盘时) */
  noKeys?: boolean;
  /** children 自己按舞台骨架排(eh-stage-body / eh-stage-dock / eh-stage-side 或一整块自带布局的组件),外壳不再包 eh-stage-body */
  bare?: boolean;
}

export default function PracticeStage({
  where, sub, count, right, steps, taskStrip, children, dock, side,
  exitText, onExit, className = '', noKeys = false, bare = false,
}: PracticeStageProps) {
  const goBack = useGoBack('/student/dashboard');
  const rootRef = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);

  const leave = useCallback(() => {
    setAsking(false);
    if (onExit) onExit(); else goBack();
  }, [onExit, goBack]);
  const stay = useCallback(() => setAsking(false), []);
  const askExit = useCallback(() => {
    if (exitText) setAsking(true); else leave();
  }, [exitText, leave]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (modalOpen()) return;
      const k = keyName(e);
      if (k === 'escape') {
        if (exitText) { e.preventDefault(); setAsking(true); }
        return;
      }
      if (noKeys || isFieldTarget(e.target)) return;
      if ((k === 'enter' || k === 'space') && isControlTarget(e.target)) return;
      const root = rootRef.current;
      if (!root) return;
      const hit = Array.from(root.querySelectorAll<HTMLElement>('[data-key]')).find((el) => {
        const keys = (el.dataset.key || '').toLowerCase().split(/\s+/);
        if (!keys.includes(k)) return false;
        if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') return false;
        return el.getClientRects().length > 0;
      });
      if (!hit) return;
      e.preventDefault();
      hit.classList.add('eh-pressed');
      window.setTimeout(() => hit.classList.remove('eh-pressed'), 140);
      hit.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exitText, noKeys]);

  return (
    <div ref={rootRef} className={`eh-root eh-stage eh-pr-stage no-select ${className}`}>
      <PracticeHeader
        onClose={askExit}
        where={where}
        sub={sub}
        count={count}
        right={right}
        steps={steps}
        taskStrip={taskStrip}
      />
      {bare ? children : <main className="eh-stage-body">{children}</main>}
      {dock ? <div className="eh-stage-dock">{dock}</div> : null}
      {side ? <aside className="eh-stage-side" aria-label="这一轮的进度和快捷键">{side}</aside> : null}

      <EhSheet open={asking} onClose={stay} title="先退出吗?" label="确认退出">
        <div className="eh-row eh-pr-exit">
          <img src="/eh/art/result-retry.webp" alt="" />
          <p className="eh-t-sm eh-muted">{exitText}</p>
        </div>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={stay} data-autofocus>接着做</button>
        <button type="button" className="eh-btn eh-btn-text eh-block" onClick={leave}>先退出</button>
      </EhSheet>
    </div>
  );
}
