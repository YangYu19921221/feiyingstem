/**
 * 分类记忆学习舞台(WordClassifyLearning)和各阶段组件之间的小通道。
 *
 * 外壳画顶栏(✕ / 在哪一单元第几组 / 第几个)和步骤条,阶段组件只画题目卡、底部按钮、电脑上的侧栏。
 * 阶段组件想让顶栏右上角写「第几个」、让步骤条那一段走到多少,调 useStageReport;不调也行(右上角空着)。
 *
 * 阶段组件按学习舞台骨架返回(fragment):
 *   <main className="eh-stage-body">…</main>
 *   <div className="eh-stage-dock">…</div>        (可选,底部主按钮)
 *   <aside className="eh-stage-side">…</aside>    (可选,电脑 ≥1100 才显示)
 * 外壳把它们排进同一个网格;不是这个骨架的旧组件照旧放在居中的一栏里。
 */
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';

export interface StageReport {
  /** 顶栏右上角「第几个」,例如 "7/20";null = 不写 */
  count?: string | null;
  /** 步骤条当前这一段走了多少(0–1) */
  progress?: number | null;
  /** 整屏结算页自己画顶栏时设 true,外壳就不画顶栏 */
  hideTop?: boolean;
  /** 阶段自己在侧栏里放了 rankBadge(今日班级词量榜),外壳就不再在右上角浮一个 */
  ownsRank?: boolean;
}

interface StageCtx {
  report: (r: StageReport) => void;
  /** 今日班级词量榜。电脑上有侧栏的阶段把它放进侧栏最上面,并报 ownsRank: true */
  rankBadge: ReactNode;
}

const noop = () => {};
export const ClassifyStageContext = createContext<StageCtx>({ report: noop, rankBadge: null });

export function useClassifyStage(): StageCtx {
  return useContext(ClassifyStageContext);
}

/** 阶段组件挂着时把自己的进度报给外壳;卸载时清掉(下一个阶段从空白开始) */
export function useStageReport(r: StageReport): void {
  const { report } = useContext(ClassifyStageContext);
  const key = `${r.count ?? ''}|${r.progress ?? ''}|${r.hideTop ? 1 : 0}|${r.ownsRank ? 1 : 0}`;
  useLayoutEffect(() => {
    report({ count: r.count ?? null, progress: r.progress ?? null, hideTop: !!r.hideTop, ownsRank: !!r.ownsRank });
    // key 已经包含了 r 的全部字段
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, report]);
  useLayoutEffect(() => () => report({}), [report]);
}

/** 窗口宽度是否 ≥ px(跨过断点才重新渲染) */
export function useMinWidth(px: number): boolean {
  const q = `(min-width: ${px}px)`;
  const read = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(q).matches;
  const [ok, setOk] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const m = window.matchMedia(q);
    const on = () => setOk(m.matches);
    m.addEventListener('change', on);
    on();
    return () => m.removeEventListener('change', on);
  }, [q]);
  return ok;
}
