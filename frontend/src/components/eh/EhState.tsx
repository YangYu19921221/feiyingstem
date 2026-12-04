import { type ReactNode } from 'react';
import { errorArtFor } from '../../utils/ehArt';

/**
 * 空 / 出错 / 锁着 / 加载。规则(原型 DESIGN.md「状态」):
 * 出错必须写原因 + 重试,**不准出错时显示成「还没有内容」**;锁着的写为什么锁、怎么开。
 */
const ART = { empty: '/eh/art/empty.webp', error: '/eh/art/error.webp', locked: '/eh/art/locked.webp' } as const;

export default function EhState({ kind, title, desc, action, art }: {
  kind: 'empty' | 'error' | 'locked' | 'loading';
  title?: ReactNode;
  desc?: ReactNode;
  action?: ReactNode;
  art?: string;
}) {
  if (kind === 'loading') {
    return (
      <div className="eh-state" aria-live="polite">
        <div className="eh-skel" style={{ width: '100%', height: 72 }} />
        <div className="eh-skel" style={{ width: '100%', height: 72 }} />
        <p>{title || '正在取…'}</p>
      </div>
    );
  }
  return (
    <div className="eh-state" role={kind === 'error' ? 'alert' : undefined}>
      <img src={art || (kind === 'error' ? errorArtFor(`${typeof title === 'string' ? title : ''} ${typeof desc === 'string' ? desc : ''}`) : ART[kind])} alt="" />
      {title && <div className="eh-h2">{title}</div>}
      {desc && <p>{desc}</p>}
      {action && <div className="eh-row eh-gap-8 eh-wrap" style={{ justifyContent: 'center', marginTop: 8 }}>{action}</div>}
    </div>
  );
}
