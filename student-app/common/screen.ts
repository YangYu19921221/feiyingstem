/**
 * 屏幕分档,每一页都按这一份排版,分界线和网页版一模一样(frontend/src/styles/eh.css、todayQuest.css):
 * - phone  宽 < 700: 手机竖着,闯关地图用竖版。
 * - tablet 700–1099: 平板竖放 / 小平板横放,地图用横版。
 * - wide   ≥ 1100: 大平板横放,地图右边再放一栏卡片。
 * - 导航: 宽 < 900 在底部,≥ 900 变成左边 96px 竖栏(网页版 eh-tabbar 的 900 那条线;iPad 竖放 820 宽仍在底部)。
 * 手机横过来时(短边 < 500)仍按 phone 排,不然 390 高的屏幕会套上平板的版式。
 *
 * 尺寸一律写 px 不写 rpx: rpx 按屏幕宽等比放大,到 iPad 上字和按钮会变成手机上的两倍。
 * iPad 分屏 / 安卓平板多窗口时窗口会变大小,refreshScreen 在 onShow 和窗口变化时重算。
 */
export type Tier = 'phone' | 'tablet' | 'wide'

export type ScreenState = {
	width: number
	height: number
	tier: Tier
	/** 内容区顶上要空出多少(状态栏;小程序还要避开右上角的胶囊按钮) */
	topInset: number
	/** 小程序右上角胶囊按钮左边到屏幕右边的距离(顶栏右侧别放东西);App 是 0 */
	capsuleRight: number
	bottomInset: number
	landscape: boolean
	/** 导航在不在左边(宽 ≥ 900) */
	rail: boolean
	/** 左边竖栏导航的宽度(导航在底部时为 0) */
	railWidth: number
}

export const RAIL_WIDTH = 96
export const TABBAR_HEIGHT = 64

export const screen = reactive<ScreenState>({
	width: 375,
	height: 667,
	tier: 'phone',
	topInset: 20,
	capsuleRight: 0,
	bottomInset: 0,
	landscape: false,
	rail: false,
	railWidth: 0,
})

export function tierOf(width: number, height: number): Tier {
	const shortSide = Math.min(width, height)
	if (shortSide < 500) return 'phone'
	if (width >= 1100) return 'wide'
	if (width >= 700) return 'tablet'
	return 'phone'
}

export function refreshScreen(): void {
	const w = uni.getWindowInfo()
	// 页面刚打开那一下安卓上 windowWidth 偶尔是 0(开发时直接打开分类记忆页量到过),退回屏幕宽
	const ww = w.windowWidth > 0 ? w.windowWidth : w.screenWidth
	const wh = w.windowHeight > 0 ? w.windowHeight : w.screenHeight
	screen.width = ww
	screen.height = wh
	screen.tier = tierOf(ww, wh)
	screen.landscape = ww > wh
	screen.rail = ww >= 900 && Math.min(ww, wh) >= 500
	screen.railWidth = screen.rail ? RAIL_WIDTH : 0
	let top = w.statusBarHeight
	let capsule = 0
	// #ifdef MP-WEIXIN
	try {
		const m = uni.getMenuButtonBoundingClientRect()
		if (m != null && m.bottom > 0) {
			top = m.bottom + 6
			capsule = w.windowWidth - m.left + 8
		}
	} catch (e) { /* 拿不到胶囊位置就只避开状态栏 */ }
	// #endif
	screen.topInset = top
	screen.capsuleRight = capsule
	const insets = w.safeAreaInsets
	screen.bottomInset = insets != null ? insets.bottom : 0
}

let listening = false
/** App.uvue 启动时调一次: 窗口大小变了(转屏、分屏)就重算 */
export function watchScreen(): void {
	refreshScreen()
	if (listening) return
	listening = true
	try {
		uni.onWindowResize(() => { refreshScreen() })
	} catch (e) { /* 有的端没有这个监听,靠每页 onShow 重算 */ }
}

/** 内容区(去掉左边竖栏)的宽度 */
export function contentWidth(): number {
	return screen.width - screen.railWidth
}

/** 页面左右留白(网页版 .eh-page: 手机 16,≥ 900 是 36) */
export function pagePad(): number {
	return screen.width >= 900 ? 36 : 16
}

/** 页面顶上留白(网页版 .eh-page 14 / 28 + 首页 .eh-home 10 / 20,这里只放 .eh-page 那一份) */
export function pageTop(): number {
	return screen.width >= 900 ? 28 : 14
}

/** 内容最宽 1180(网页版 .eh-page max-width),大平板横放时两边留白 */
export function pageInner(): number {
	return Math.min(1180, contentWidth()) - pagePad() * 2
}
