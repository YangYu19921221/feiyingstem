import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import EhIcon from './EhIcon';

/**
 * 底部弹层(电脑上居中)。portal 到 body: 放在有 transform / backdrop-filter 的祖先里,fixed 会被困住。
 * Esc 关;焦点进弹层、关了还回去;点遮罩关(dismissible=false 时不关)。
 */
export default function EhSheet({ open, onClose, title, children, dismissible = true, label }: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  dismissible?: boolean;
  label?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => {
      const f = box.current?.querySelector<HTMLElement>('[data-autofocus], input, textarea, button:not([aria-label="关闭"])');
      (f || box.current)?.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) { e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      prev?.focus?.();
    };
  }, [open, dismissible, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="eh-root eh-scrim" onClick={(e) => { if (dismissible && e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="eh-bsheet eh-fade" role="dialog" aria-modal="true" aria-label={label || (typeof title === 'string' ? title : undefined)} tabIndex={-1}>
        <div className="eh-grab" />
        {(title || dismissible) && (
          <div className="eh-row eh-between" style={{ marginBottom: 6 }}>
            <h2 className="eh-h2">{title}</h2>
            {dismissible && <button type="button" className="eh-icon-btn" aria-label="关闭" onClick={onClose}><EhIcon name="close" /></button>}
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}
