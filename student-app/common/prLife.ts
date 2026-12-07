/**
 * 学习舞台页面的「人还在不在」那一套(网页 FocusReminder + usePresence + 退出时补报尾巴时长,classify.uvue 同一个写法):
 * - 页面根节点 @touchstart 调 touch();30 秒没动 → nudge(顶栏下面轻提醒),60 秒没动由 net.idle 管(eh-focus 盖一层)
 * - 切出 App(onHide)封账 + 报「切出」,回来(onShow)报「回来了」并给 eh-focus 离开了多久(backAt / backMs)
 * - 15 秒一次心跳,给老师端「实时课堂」看在线
 * - 页面关掉时把还没报的净活动时长补报一次(reportTail)
 * 页面自己在 onShow / onHide / onReady / onUnload 里各调一下对应的函数(钩子必须写在页面里,别包进这里)。
 */
import { presenceBeat, presenceSwitch, reportStudyTime } from './learnApi'
import type { NetTimer } from './netTime'
import { setCamBeat } from './camPresence'

export type LifeInfo = {
	unitId: number
	unitName: string
	/** 题目取好了(没取好不发心跳) */
	ready: boolean
}

export type StageLife = {
	nudge: Ref<boolean>
	hidden: Ref<boolean>
	backAt: Ref<number>
	backMs: Ref<number>
	touch: () => void
	show: () => void
	hide: () => void
	ready: () => void
	unload: () => void
}

/**
 * net: 这页的净活动计时;info: 取最新的单元信息;beat: 发不发心跳(拼写 / 选择有,网页只有这两页接了 usePresence);
 * reportTail: 页面关掉时补报没报的时长(拼写 / 选择 / 听写 / 句子填空有;选词填空交卷时一次报完)
 */
export function createStageLife(net: NetTimer, info: () => LifeInfo, beat: boolean, reportTail: boolean): StageLife {
	const nudge = ref(false)
	const hidden = ref(false)
	const backAt = ref(0)
	const backMs = ref(0)
	let lastTouchAt = Date.now()
	let hiddenAt = 0
	let tickTimer = 0
	let beatTimer = 0

	function touch(): void {
		lastTouchAt = Date.now()
		if (nudge.value) nudge.value = false
		net.touch()
	}
	function sendBeat(): void {
		const i = info()
		if (!i.ready) return
		presenceBeat(i.unitId, i.unitName, net.idle.value, !hidden.value).catch(() => {})
	}
	function show(): void {
		if (!hidden.value) return
		hidden.value = false
		net.show()
		lastTouchAt = Date.now()
		if (hiddenAt > 0) {
			backMs.value = Date.now() - hiddenAt
			backAt.value = Date.now()
			hiddenAt = 0
		}
		presenceSwitch(false).catch(() => {})
	}
	function hide(): void {
		hidden.value = true
		hiddenAt = Date.now()
		net.hide()
		presenceSwitch(true).catch(() => {})
	}
	function ready(): void {
		if (tickTimer != 0) return
		tickTimer = setInterval(() => {
			if (!nudge.value && !hidden.value && Date.now() - lastTouchAt >= 30000 && !net.idle.value) nudge.value = true
		}, 1000)
		if (beat) {
			beatTimer = setInterval(() => { sendBeat() }, 15000)
			// 摄像头里看不到人 / 人回来了: 马上补一次心跳
			setCamBeat(() => { sendBeat() })
		}
	}
	function unload(): void {
		if (tickTimer != 0) clearInterval(tickTimer)
		if (beatTimer != 0) clearInterval(beatTimer)
		tickTimer = 0
		beatTimer = 0
		if (beat) setCamBeat(null)
		if (reportTail) {
			const tail = net.takeDelta()
			if (tail > 0) reportStudyTime(tail).catch(() => {})
		}
		net.stop()
	}
	return { nudge: nudge, hidden: hidden, backAt: backAt, backMs: backMs, touch: touch, show: show, hide: hide, ready: ready, unload: unload }
}
