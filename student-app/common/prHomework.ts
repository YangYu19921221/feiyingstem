/**
 * 练习做完交作业(网页 hooks/useHomeworkSubmit.ts,拼写 / 选择 / 选词 / 填句共用)。
 *
 * 交给哪一份: 从「老师布置的任务 / 我的作业」进来时地址带的 assignmentId(fromHomework=1)优先;
 * 没带(孩子自己从书本点进同一单元同一种练法)就找这个单元这种练法还没做完、已经开放的作业,做完一样算。
 * 成绩和金币的提示在 submit 里弹(和网页同一句话)。
 */
import { myHomework, submitHomework } from './learnApi'
import { errStatus } from './http'

export type HwInput = {
	/** 百分制 */
	score: number
	timeSpent: number
	correct: number
	total: number
}

export type HwSubmit = {
	/** 要交给哪一份作业(0 = 没有) */
	submitId: () => number
	/** 页面 onLoad 里调一次: navId 是地址带来的作业 id(没有传 0) */
	init: (unitId: number, mode: string, navId: number, fromHomework: boolean) => void
	/** 交一次;没有要交的作业返回 null;交成功返回接口的响应 */
	submit: (r: HwInput) => Promise<any | null>
}

export function createHomeworkSubmit(): HwSubmit {
	let navAssignment = 0
	let unitTaskId = 0

	function init(unitId: number, mode: string, navId: number, fromHomework: boolean): void {
		navAssignment = fromHomework && navId > 0 ? navId : 0
		if (navAssignment > 0 || unitId <= 0) return
		myHomework().then((all: any) => {
			if (!Array.isArray(all)) return
			for (const h of (all as any[])) {
				const st = String(h['status'] ?? '')
				// 明天才开放的那份不能今天交
				if (Number(h['unit_id']) == unitId && String(h['learning_mode'] ?? '') == mode && h['is_locked'] != true && (st == 'pending' || st == 'in_progress')) {
					unitTaskId = Number(h['id'])
					return
				}
			}
			unitTaskId = 0
		}).catch(() => {})
	}

	function submitId(): number {
		return navAssignment > 0 ? navAssignment : unitTaskId
	}

	async function submit(r: HwInput): Promise<any | null> {
		const id = submitId()
		if (id <= 0) return null
		try {
			const res = await submitHomework(id, Math.max(0, Math.min(100, Math.round(r.score))), Math.max(1, Math.round(r.timeSpent)), r.correct, Math.max(0, r.total - r.correct), r.total)
			const passed = res['is_passed'] == true
			const sc = Number(res['score'] ?? 0)
			uni.showToast({ title: passed ? ('🎉 作业达标!得分 ' + sc) : ('作业已提交,得分 ' + sc + '(目标未达,还可再试 ' + Number(res['remaining_attempts'] ?? 0) + ' 次)'), icon: 'none', duration: 2500 })
			if (res['coin_awarded'] == true) {
				setTimeout(() => { uni.showToast({ title: '🪙 今天的任务全部完成,金币 +1!', icon: 'none', duration: 2500 }) }, 2600)
			} else if (passed) {
				// 达标但没发币: 说清为什么(补做 / 已发过 / 还差几份 / 手动模式),免得又去问老师
				const hint = res['coin_hint']
				const msg = hint != null ? String(hint['message'] ?? '') : ''
				if (msg != '') setTimeout(() => { uni.showToast({ title: '🪙 ' + msg, icon: 'none', duration: 3000 }) }, 2600)
			}
			return res
		} catch (e) {
			// 网络 / 服务器故障: 成绩已进本地补交队列,联网后自动送达
			const st = errStatus(e)
			if (st == 0 || st >= 500) uni.showToast({ title: '📡 网络不稳,成绩已保存,恢复后会自动提交', icon: 'none', duration: 2500 })
			return null
		}
	}

	return { submitId: submitId, init: init, submit: submit }
}
