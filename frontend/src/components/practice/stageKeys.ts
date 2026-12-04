/**
 * 学习舞台的键盘规矩(原型 ds/DESIGN.md「交互 · 键盘」):
 * 按住不连发、输入法组字时不算、弹层开着时只认弹层里的键;焦点在按钮上时回车 / 空格交给浏览器自己点它。
 * 页面里的按钮写 data-key="enter" / "1 a" / "space",舞台(PracticeStage)按键时去点它 ——
 * 点的是同一个 onClick,防误跳(350ms)那些判断照样生效。
 */

/** 有没有弹层开着(退出确认、出声解锁、发呆提醒…都带 aria-modal) */
export function modalOpen(): boolean {
  return !!document.querySelector('[aria-modal="true"]');
}

/** 按键发生在输入框里(输入框自己管回车,舞台不插手) */
export function isFieldTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/** 按键发生在按钮 / 链接上(回车、空格浏览器会自己点它,舞台再点一次就是两下) */
export function isControlTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return !!el.closest('button, a[href], [role="button"], summary');
}

/** 键名统一成小写;空格叫 space */
export function keyName(e: KeyboardEvent): string {
  if (e.key === ' ' || e.key === 'Spacebar') return 'space';
  return e.key.toLowerCase();
}

/** 答错时手机震一下(安卓支持,iPhone 网页不支持就不震) */
export function vibrateWrong(): void {
  try {
    navigator.vibrate?.(30);
  } catch {
    /* 不支持就不震 */
  }
}

/** 后端那句「今天还没有签到,请先回到首页签到」(学习入口 /units/{id}/start 回的 403) */
export function looksLikeNeedCheckin(msg: unknown): boolean {
  return typeof msg === 'string' && msg.includes('签到');
}
