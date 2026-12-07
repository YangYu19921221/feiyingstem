/**
 * 音标视频移动水印的纯函数(网页 components/phonetics/watermarkGeometry.ts 的副本: 落点 / 打码 / 时间串)。
 * 「被藏了就暂停」的检查(looksTampered)是网页 DOM 才有的,App 里水印是原生视图、用户删不掉,所以没带过来。
 */

/**
 * 画面分 3×3,水印在除正中间以外的 8 格里轮流跳。正中间多半是老师的脸和口型(音标课要看口型),不挡它;
 * 四周 8 格已经让「裁掉一块再录」裁不干净。y 最大 80 左右: 最下面一截是原生播放控件。
 */
const XS: number[] = [6, 50, 94]
const YS: number[] = [10, 45, 80]
const CELLS: number[] = [0, 1, 2, 3, 5, 6, 7, 8]

export type Spot = { cell: number; x: number; y: number }

export function clamp(v: number, lo: number, hi: number): number {
	return Math.min(hi, Math.max(lo, v))
}

/** 下一个落点: 8 格里挑一格,不和上一格重复(上一格 -1 = 第一次),再加一点随机偏移 */
export function nextSpot(prevCell: number): Spot {
	const pool: number[] = CELLS.filter((c: number): boolean => c !== prevCell)
	const cell = pool[Math.min(pool.length - 1, Math.floor(Math.random() * pool.length))]
	const x = clamp(XS[cell % 3] + (Math.random() - 0.5) * 16, 0, 100)
	const y = clamp(YS[Math.floor(cell / 3)] + (Math.random() - 0.5) * 16, 4, 84)
	return { cell: cell, x: x, y: y }
}

/**
 * 7 位以上的连续数字(多半是手机号当用户名)中间打码: 画面要被录走的,手机号不能跟着流出去。
 * 11 位以上留前 3 后 4,短的留前 2 后 2 —— 7 位留 3+4 等于一位没藏。
 */
export function maskLongDigits(s: string): string {
	return s.replace(/\d{7,}/g, (m: string): string => (m.length >= 11
		? m.substring(0, 3) + '****' + m.substring(m.length - 4)
		: m.substring(0, 2) + '****' + m.substring(m.length - 2)))
}

function p2(n: number): string { return n < 10 ? '0' + n : String(n) }

/** 月-日 时:分(流出去能对上访问日志里是哪一次看的) */
export function clock(): string {
	const d = new Date()
	return p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes())
}
