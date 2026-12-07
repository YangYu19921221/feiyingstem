/**
 * 防误触(网页 hooks/useAccidentalTapGuard.ts,350ms):
 * - 换到新的一步后 350ms 内的点击忽略(上一步最后那一下点在同一个位置,会直接点穿下一步)
 * - 窗口变化(键盘弹出 / 收起、转屏)后 350ms 内的点击忽略(布局一跳,手指落在了别的按钮上)
 *
 * 用法: 每次换步调 mark(),推进型按钮的点击函数开头 if (guard.accidental()) return;
 * 页面 onResize 里调 guard.shift()。
 */
export type TapGuard = {
	mark: () => void
	shift: () => void
	accidental: () => boolean
}

export function createTapGuard(windowMs: number = 350): TapGuard {
	let shownAt = 0
	let shiftAt = 0
	return {
		mark: (): void => { shownAt = Date.now() },
		shift: (): void => { shiftAt = Date.now() },
		accidental: (): boolean => Date.now() - shownAt < windowMs || Date.now() - shiftAt < windowMs,
	}
}
