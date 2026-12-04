/** 句子背诵舞台: 页面留给各阶段组件的位置(portal 目标)和键盘。组件放 ui.tsx。 */
import { createContext, useEffect, type RefObject } from 'react';

export interface StageSlots {
  /** 顶栏右边「第几句」 */
  count: HTMLElement | null;
  /** 步骤条里当前这一步的进度 */
  bar: HTMLElement | null;
  /** 底部主按钮的位置 */
  dock: HTMLElement | null;
}
export const StageSlotsContext = createContext<StageSlots>({ count: null, bar: null, dock: null });

/**
 * 舞台的键盘(原型 DESIGN.md「交互 · 键盘」): 按钮写 data-key="enter" / "r" / "1 a",按键时去点它 ——
 * 点的是同一个 onClick,防误跳(350ms)照样生效。按住不连发、输入法组字不算、弹层开着不算;
 * 焦点在输入框里只认 Esc(输入框自己管回车);焦点在按钮上的回车 / 空格交给浏览器自己点。
 */
export function useStageKeys(root: RefObject<HTMLElement | null>, onEscape: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const k = e.key === ' ' ? 'space' : e.key.toLowerCase();
      if (k === 'escape') { e.preventDefault(); onEscape(); return; }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if ((k === 'enter' || k === 'space') && t?.closest?.('button, a[href], [role="button"]')) return;
      const el = root.current;
      if (!el) return;
      const hit = Array.from(el.querySelectorAll<HTMLElement>('[data-key]')).find((b) => {
        if (!(b.dataset.key || '').toLowerCase().split(/\s+/).includes(k)) return false;
        if (b.matches(':disabled') || b.getAttribute('aria-disabled') === 'true') return false;
        return b.getClientRects().length > 0;
      });
      if (!hit) return;
      e.preventDefault();
      hit.classList.add('eh-pressed');
      window.setTimeout(() => hit.classList.remove('eh-pressed'), 140);
      hit.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [root, onEscape]);
}
