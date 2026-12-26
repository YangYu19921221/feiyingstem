/** 页面内字母键盘(LetterPad)用的几个 hook */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** 手指点的屏幕(手机、平板)。带鼠标 / 触控板的电脑还是原来的输入框 */
const TOUCH_QUERY = '(hover: none) and (pointer: coarse)';

export function useTouchKeyboard(): boolean {
  const read = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(TOUCH_QUERY).matches;
  const [touch, setTouch] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const m = window.matchMedia(TOUCH_QUERY);
    const on = () => setTouch(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return touch;
}

/**
 * 键盘摆出来时把这一屏定成「顶栏以下正好一屏」: 窗口高减去顶栏,写进 --eh-lp-h。
 * 上面的题目区自己滚,整页不滚,键盘就不会动。
 * 用脚本量不用 dvh: 老浏览器不认 dvh,而带 var() 的写法不认时不会退回 vh,高度直接失效。
 */
export function usePadFit(on: boolean, el: HTMLElement | null): void {
  useLayoutEffect(() => {
    if (!on || !el) return;
    window.scrollTo(0, 0);
    const fit = () => {
      const top = Math.round(el.getBoundingClientRect().top + window.scrollY);
      el.style.setProperty('--eh-lp-h', `${window.innerHeight - top}px`);
    };
    fit();
    // 原来钉在屏幕底部的浮层(摄像头小窗、发呆提醒、「有新版本」)让开键盘,见 classify-pad.css
    const kb = el.querySelector<HTMLElement>('.eh-lp');
    document.body.classList.add('eh-lp-on');
    if (kb) document.body.style.setProperty('--eh-lp-kbh', `${kb.offsetHeight}px`);
    // 顶栏高度会变(作业那一行淡出),body 跟着变高矮
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(document.body);
    window.addEventListener('resize', fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', fit);
      el.style.removeProperty('--eh-lp-h');
      document.body.classList.remove('eh-lp-on');
      document.body.style.removeProperty('--eh-lp-kbh');
    };
  }, [on, el]);
}

/** 平板接了实体键盘时照样能打(页面里没有输入框了,按键得自己接) */
export function useHardwareKeys(on: boolean, keys: {
  onType?: (ch: string) => void;
  onDelete?: () => void;
  onEnter?: () => void;
}): void {
  const ref = useRef(keys);
  useLayoutEffect(() => { ref.current = keys; });
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [role="dialog"]')) return;
      const k = ref.current;
      if (e.key === 'Enter') {
        if (!e.repeat && k.onEnter) { e.preventDefault(); k.onEnter(); }
      } else if (e.key === 'Backspace') {
        if (k.onDelete) { e.preventDefault(); k.onDelete(); }
      } else if (e.key.length === 1 && k.onType) {
        e.preventDefault();
        k.onType(e.key);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on]);
}
