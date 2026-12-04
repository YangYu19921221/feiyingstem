/**
 * 句子背诵各阶段共用的小组件(2026-12 换成「折纸课桌」学习舞台的样子,逻辑没动)。
 *
 * 舞台骨架(原型 screens/modules/sentence-learn.html): 页面 SentenceLearning 画 .eh-stage-top / .eh-stage-body / .eh-stage-dock / .eh-stage-side,
 * 各阶段组件只画题卡;主按钮和「第几句」用 portal 放进页面留好的位置(StageDock / StageMeter)——
 * 这样过关检测里套着的连词卡、默写卡也能把按钮放到底部同一个位置,页面不用跟着每一题重渲染。
 */
import { useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { StageSlotsContext } from './stage';
import { SENTENCE_FLOW } from './constants';

/** 主按钮放进底部 dock(没有舞台时原地画) */
export function StageDock({ children }: { children: ReactNode }) {
  const { dock } = useContext(StageSlotsContext);
  if (!dock) return null;
  return createPortal(children, dock);
}

/** 这一步做到第几句: 顶栏右边写数字,步骤条里当前那一段按比例走 */
export function StageMeter({ pos, total }: { pos: number; total: number }) {
  const { count, bar } = useContext(StageSlotsContext);
  const shown = Math.min(pos + 1, total);
  return (
    <>
      {count && createPortal(<span className="eh-num">{shown}/{total}</span>, count)}
      {bar && createPortal(<b style={{ width: `${(pos / Math.max(total, 1)) * 100}%` }} />, bar)}
    </>
  );
}

/** 题卡顶上一行提示;重练轮写「再练一轮」 */
export function StageLead({ hint, round, children }: { hint: ReactNode; round?: number; children?: ReactNode }) {
  return (
    <p className="eh-sn-lead">
      {round && round > 1 ? <span className="eh-chip eh-orange">再练一轮 · 只练刚才错的</span> : null}
      <span>{hint}</span>
      {children}
    </p>
  );
}

export function PrimaryButton({ children, onClick, disabled, dataKey = 'enter' }: {
  children: ReactNode; onClick: () => void; disabled?: boolean; dataKey?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-key={disabled ? undefined : dataKey}
      className="eh-btn eh-btn-primary eh-block eh-lg">
      {children}
      {!disabled && dataKey === 'enter' && <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>}
    </button>
  );
}

export function SecondaryButton({ children, onClick, disabled, dataKey }: {
  children: ReactNode; onClick: () => void; disabled?: boolean; dataKey?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-key={disabled ? undefined : dataKey}
      className="eh-btn eh-btn-ghost eh-block eh-lg">
      {children}
    </button>
  );
}

/** 逐词标注: 写对的正常显示,写错/漏写的标红 */
export function WordMarks({ words }: { words: { text: string; ok: boolean }[] }) {
  return (
    <p className="eh-sn-mine">
      {words.map((w, i) => (
        <span key={i}>
          <span className={w.ok ? undefined : 'eh-sn-x'}>{w.text}</span>{i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </p>
  );
}

/** 阶段之间的过渡卡: 告诉孩子刚做完什么、下一步做什么(「开始」按钮由页面放进 dock) */
export function StepIntro({ step, title, desc, children }: { step: number; title: string; desc: string; children?: ReactNode }) {
  return (
    <section className="eh-qcard eh-sn-card eh-fade" aria-live="polite">
      <div className="eh-sn-intro-step">第 {step} 步</div>
      <h2 className="eh-h2 eh-mt-4" style={{ fontSize: 22 }}>{title}</h2>
      <p className="eh-t-md eh-muted eh-mt-8" style={{ marginBottom: 0, lineHeight: 1.7 }}>{desc}</p>
      {children}
    </section>
  );
}

export function SentenceFlow() {
  return (
    <div className="eh-sn-flow" aria-label="每组五步: 听读、连词成句、开口背、默写、过关">
      {SENTENCE_FLOW.map((s, i) => (
        <span key={s} className="eh-sn-fs">
          {i > 0 && <em aria-hidden>→</em>}
          <b>{s}</b>
        </span>
      ))}
    </div>
  );
}
