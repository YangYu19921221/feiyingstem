/**
 * 音标教材三种练法共用的几个小函数(不是组件,单独放一个文件: 和组件放一起会让开发时的热更新失效)。
 */
import type { MouseEvent } from 'react';
import { segmentIpa } from '../../utils/ipaPhonemes';

/** 音标字数(决定大字要不要收一档)。重音符、括号不算 */
export const ipaLength = (text: string) => segmentIpa(text).reduce((n, s) => n + (s.kind === 'other' ? 0 : s.text.length), 0);

/**
 * 鼠标 / 手指点按钮时不让按钮拿走焦点: 页面在 window 上听回车(= 主按钮),
 * 焦点停在刚点过的音标键上时,一下回车会既「点那个键」又「交卷」。用 Tab 走过来的照常能拿焦点
 */
export const keepFocusOff = (e: MouseEvent) => {
  if ((e.target as HTMLElement).closest('button, [role="button"]')) e.preventDefault();
};

/** 焦点在按钮 / 可点的格子上: 回车交给浏览器去点它,页面不再另做一遍 */
export const isControl = (t: EventTarget | null) =>
  !!(t instanceof HTMLElement && t.closest('button, [role="button"], a[href]'));
