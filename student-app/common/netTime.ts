/**
 * 净活动时长(和网页 frontend/src/hooks/useNetActiveTime.ts 同一个口径):
 * - 相邻两次操作间隔 < 60 秒 → 整段算在学;≥ 60 秒 → 整段算发呆,一秒都不计(含判定前那 60 秒)
 * - App 切到后台 / 锁屏 → 立即封账,回来才重新起算
 * - 读数(seconds / takeDelta)不封账,只返回「已封账 + 当前待定段」(读的时候封账会把发呆切碎全算成在学)
 *
 * 页面上: 根节点 @touchstart、输入框 @input 都调 touch();onShow / onHide 调 show / hide。
 * idle 为 true 时页面盖一层「还在吗」,分类的倒计时和循环发音也停(人不在,单词不该被一个个判陌生)。
 */
export const IDLE_MS = 60000

export type NetTimer = {
	idle: Ref<boolean>
	touch: () => void
	seconds: () => number
	takeDelta: () => number
	hide: () => void
	show: () => void
	stop: () => void
}

export function createNetTimer(): NetTimer {
	const idle = ref(false)
	let committed = 0
	let anchor = Date.now()
	let hidden = false
	let reported = 0
	let timer = 0
	let lastTouch = 0

	function pending(): number {
		if (hidden || idle.value) return 0
		const gap = Date.now() - anchor
		return gap > 0 && gap < IDLE_MS ? gap : 0
	}
	function commit(): void {
		committed += pending()
		anchor = Date.now()
	}
	function goIdle(): void {
		commit()
		idle.value = true
	}
	function arm(): void {
		if (timer !== 0) clearTimeout(timer)
		timer = setTimeout(() => { timer = 0; goIdle() }, IDLE_MS)
	}
	function touch(): void {
		const now = Date.now()
		if (!idle.value && now - lastTouch < 800) return
		lastTouch = now
		commit()
		if (idle.value) {
			idle.value = false
			anchor = now
		}
		arm()
	}
	function seconds(): number {
		return Math.round((committed + pending()) / 1000)
	}
	function takeDelta(): number {
		const net = seconds()
		const d = Math.max(0, net - reported)
		reported = Math.max(reported, net)
		return d
	}
	function hide(): void {
		if (hidden) return
		commit()
		hidden = true
		if (timer !== 0) { clearTimeout(timer); timer = 0 }
		idle.value = true
	}
	function show(): void {
		if (!hidden) return
		hidden = false
		anchor = Date.now()
		idle.value = false
		lastTouch = 0
		touch()
	}
	function stop(): void {
		if (timer !== 0) { clearTimeout(timer); timer = 0 }
	}
	arm()
	return { idle, touch, seconds, takeDelta, hide, show, stop }
}
