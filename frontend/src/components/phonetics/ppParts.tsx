/**
 * 音标教材三种练法(卡片写音标 / 整页写音标 / 读音标)共用的几块外壳,样子照原型
 * frontend/.impeccable/mocks/student-redesign/screens/modules/phonetic-{cards,page,read}.html。
 * 只管样子,不碰判分和状态;样式在 styles/pages/phonetic-practice.css(类名 eh-pp- 开头)。
 */
import type { ReactNode } from 'react';
import EhIcon from '../eh/EhIcon';
import EhSheet from '../eh/EhSheet';
import EhState from '../eh/EhState';
import { isVowel, segmentIpa, STRESS_MARK } from '../../utils/ipaPhonemes';

/**
 * 彩色音标: 元音橙、辅音天蓝(全站同一口径),重音符和括号灰。
 * 给 tokens(判分接口下发的音素数组)就按音素上色;只有一串字(老师填的 [bæd])就按位置切段上色,不改写法。
 */
export function PpIpa({ tokens, text, className = '' }: { tokens?: string[] | null; text?: string | null; className?: string }) {
  const segs = tokens
    ? tokens.map(t => ({ text: t, kind: t === STRESS_MARK ? 'other' as const : isVowel(t) ? 'vowel' as const : 'consonant' as const }))
    : segmentIpa(text ?? '').map(s => (s.text === STRESS_MARK ? { ...s, kind: 'other' as const } : s));
  return (
    <span className={`eh-pp-ipa ${className}`}>
      {segs.map((s, i) => (
        <span key={i} className={s.kind === 'vowel' ? 'eh-pp-v' : s.kind === 'consonant' ? 'eh-pp-c' : 'eh-pp-o'}>{s.text}</span>
      ))}
    </span>
  );
}

export interface PpStep { label: string; state: 'done' | 'now' | 'todo'; pct?: number }

/** 学习舞台顶栏: ✕(先问一句)/ 在哪 / 第几个,下面一排步骤条 */
export function PpStageTop({ onClose, where, count, steps }: {
  onClose: () => void;
  where: ReactNode;
  count?: ReactNode;
  steps?: PpStep[];
}) {
  return (
    <header className="eh-stage-top">
      <div className="eh-line1">
        <button type="button" className="eh-icon-btn" aria-label="退出" onClick={onClose}><EhIcon name="close" /></button>
        <div className="eh-where eh-trunc">{where}</div>
        <div className="eh-count eh-num" aria-live="polite">{count}</div>
      </div>
      {steps && steps.length > 0 && (
        <div className="eh-steps">
          {steps.map((s, i) => (
            <div key={i} className={`eh-s ${s.state === 'done' ? 'eh-done' : s.state === 'now' ? 'eh-now' : ''}`}>
              <i><b style={s.state === 'now' ? { width: `${Math.round((s.pct ?? 0) * 100)}%` } : undefined} /></i>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      )}
    </header>
  );
}

/** 退出前问一句。「接着」是主按钮(手快点到的多半是想接着做) */
export function PpExitSheet({ open, onStay, onLeave, text, stayLabel }: {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
  text: ReactNode;
  stayLabel: string;
}) {
  return (
    <EhSheet open={open} onClose={onStay} title="先退出吗?" label="确认退出">
      <div className="eh-row eh-pp-exit">
        <img src="/eh/art/result-retry.webp" alt="" />
        <p className="eh-t-sm eh-muted">{text}</p>
      </div>
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={onStay} data-autofocus>{stayLabel}</button>
      <button type="button" className="eh-btn eh-btn-text eh-block" onClick={onLeave}>先退出</button>
    </EhSheet>
  );
}

/** 加载: 骨架占住版面,取到了不跳 */
export function PpLoading({ onClose, where, kind }: { onClose: () => void; where: string; kind: 'cards' | 'rows' | 'read' }) {
  return (
    <div className="eh-root eh-stage eh-pp" aria-busy="true">
      <PpStageTop onClose={onClose} where={where} />
      <main className={`eh-pp-skel eh-pp-skel-${kind}`} aria-live="polite">
        {Array.from({ length: kind === 'cards' ? 9 : kind === 'rows' ? 8 : 10 }, (_, i) => <div key={i} className="eh-skel" />)}
        <p className="eh-t-sm eh-muted">正在取这一节…</p>
      </main>
    </div>
  );
}

/**
 * 出错: 写原因 + 重试(重新打开这一页)+ 返回。这一节本来就没题是「空」,不是出错
 */
export function PpError({ onClose, where, error }: { onClose: () => void; where: string; error: string }) {
  const empty = error.startsWith('这一节还没有题目');
  return (
    <div className="eh-root eh-stage eh-pp">
      <PpStageTop onClose={onClose} where={where} />
      <main className="eh-stage-body">
        {empty ? (
          <EhState
            kind="empty"
            title="这一节还没有题目"
            desc="老师还没往这一节放词,先回目录练别的节。"
            action={<button type="button" className="eh-btn eh-btn-primary" onClick={onClose}>回目录</button>}
          />
        ) : (
          <EhState
            kind="error"
            title="这一页没打开"
            desc={error}
            action={(
              <>
                <button type="button" className="eh-btn eh-btn-primary" onClick={() => window.location.reload()}>重试</button>
                <button type="button" className="eh-btn eh-btn-ghost" onClick={onClose}>返回</button>
              </>
            )}
          />
        )}
      </main>
    </div>
  );
}
