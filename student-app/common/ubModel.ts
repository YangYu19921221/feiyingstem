/**
 * 「书本单元 + 作业」这一包(前缀 ub)用到的纯函数,不碰网络、不碰界面。逻辑和文案一字不差照网页:
 * - 一本书的单元列表 / 选练法: frontend/src/pages/UnitSelector.tsx
 * - 书的进度: frontend/src/pages/BookProgressDetail.tsx
 * - 全部任务的排法: frontend/src/components/studentTasks/taskModel.ts(buildTasks)
 * - 教材任务的排法和文案: frontend/src/components/studentTasks/bookTaskModel.ts
 * - 还没开放的任务哪天开: frontend/src/utils/openDay.ts
 * 网页那几份改了,这里跟着改。
 *
 * 和网页不一样的只有一处: 日期不用 toLocaleDateString(App 的 js 引擎不一定带中文日期格式),
 * 按网页 zh-CN 出来的样子手写(「12/5」「12/5 09:03」「12月5日」「2026年12月5日」)。
 * 后端时间: completed_at / assigned_at 是 UTC 不带 Z(parseUtc);deadline / available_from 是北京墙上时间(parseLocal)。
 */
import { shortBook } from './questModel'

export { shortBook }

export type Tone = 'orange' | 'sky' | 'green' | 'navy' | 'yellow' | 'coral' | 'gray' | 'amber' | 'rose' | ''

export type Chip = { text: string; tone?: string }

// ======================================================================
// 日期
// ======================================================================

const DT_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?/
const TZ_RE = /([zZ]|[+-]\d\d:?\d\d)$/

/** 拆 2026-12-05T09:03:00(.000000) 成数字;拆不出来返回 null */
function partsOf(s: string): number[] | null {
	const m = s.match(DT_RE)
	if (m == null) return null
	const ms = m[7] != null ? Math.floor(Number(('' + m[7] + '000').substring(0, 3))) : 0
	return [Number(m[1]), Number(m[2]) - 1, Number(m[3]), m[4] != null ? Number(m[4]) : 0, m[5] != null ? Number(m[5]) : 0, m[6] != null ? Number(m[6]) : 0, ms]
}

/** 北京墙上时间(不带时区)当本地时间解析(和网页 new Date(s) 一样) */
export function parseLocal(s: string | null | undefined): Date | null {
	if (s == null || s === '') return null
	const str = String(s)
	if (TZ_RE.test(str)) {
		const d0 = new Date(str)
		return isNaN(d0.getTime()) ? null : d0
	}
	const p = partsOf(str)
	if (p == null) {
		const d1 = new Date(str)
		return isNaN(d1.getTime()) ? null : d1
	}
	const d = new Date(p[0], p[1], p[2], p[3], p[4], p[5], p[6])
	return isNaN(d.getTime()) ? null : d
}

/** 后端 UTC 不带 Z 的时间(completed_at / assigned_at) */
export function parseUtc(s: string | null | undefined): Date | null {
	if (s == null || s === '') return null
	const str = String(s)
	if (TZ_RE.test(str)) {
		const d0 = new Date(str)
		return isNaN(d0.getTime()) ? null : d0
	}
	const p = partsOf(str)
	if (p == null) return null
	const d = new Date(Date.UTC(p[0], p[1], p[2], p[3], p[4], p[5], p[6]))
	return isNaN(d.getTime()) ? null : d
}

function pad2(n: number): string {
	return (n < 10 ? '0' : '') + n
}

function day0(d: Date): number {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** that 比 now 晚几天(按日历日算,今天 = 0) */
export function dayDiff(that: Date, now: Date): number {
	return Math.round((day0(that) - day0(now)) / 86400000)
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六']

/** 网页 toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) → 「12/5」 */
export function monthDaySlash(d: Date): string {
	return (d.getMonth() + 1) + '/' + d.getDate()
}

/** 网页 toLocaleString('zh-CN', { month, day, hour, minute: 'numeric' }) → 「12/5 09:03」 */
export function monthDayTime(d: Date): string {
	return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
}

/** 网页 toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' }) → 「12月5日」 */
export function monthDayLong(d: Date): string {
	return (d.getMonth() + 1) + '月' + d.getDate() + '日'
}

/** 网页 toLocaleDateString('zh-CN', { year, month: 'long', day }) → 「2026年12月5日」 */
export function fullDateLong(d: Date): string {
	return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'
}

/**
 * 未开放任务的开放日文案(网页 utils/openDay.ts formatOpenDay): 今天 / 明天 / 12月8日(周一)。
 * 入参是后端给的北京墙上时间字符串(available_from),按本地解析。
 */
export function formatOpenDay(availableFrom: string | null | undefined): string {
	const open = parseLocal(availableFrom)
	if (open == null) return ''
	const diff = dayDiff(open, new Date())
	if (diff <= 0) return '今天'
	if (diff === 1) return '明天'
	return (open.getMonth() + 1) + '月' + open.getDate() + '日(周' + WEEK[open.getDay()] + ')'
}

// ======================================================================
// 一本书: 单元列表 / 选练法 / 书的进度(UnitSelector.tsx、BookProgressDetail.tsx)
// ======================================================================

/** 按每天多少个新词估「还要几天」(网页就是 10) */
export const DAILY_GOAL = 10

export const MODE_LABELS: Record<string, string> = {
	flashcard: '分类记忆', classify: '分类记忆', dictation: '听写', sentencefill: '填句', 'read-aloud': '跟读',
	quiz: '测试', spelling: '拼写', fillblank: '选词', handwriting: '纸笔听写', exam: '单元考试',
}
export const MODE_EMOJI: Record<string, string> = {
	flashcard: '🧠', classify: '🧠', dictation: '🎧', sentencefill: '🧩', 'read-aloud': '🗣️',
	quiz: '📋', spelling: '✍️', fillblank: '🔤', handwriting: '📷', 'handwriting-sheet': '🖨️', exam: '🏁',
}
export const MODE_TONE: Record<string, string> = {
	flashcard: 'orange', classify: 'orange', dictation: 'sky', sentencefill: 'yellow', 'read-aloud': 'green',
	quiz: 'navy', spelling: 'sky', fillblank: 'yellow', handwriting: 'amber', exam: 'navy',
}

export type UbMode = { key: string; name: string; desc: string }
export type UbModeGroup = { title: string; hint: string; cols: number; modes: UbMode[] }

/** cols: 4 = 手机两列、≥ 640 四列;3 = 三列;2 = 两列(网页 eh-bk-4 / eh-bk-3 / eh-bk-2) */
export const MODE_GROUPS: UbModeGroup[] = [
	{
		title: '基础巩固', hint: '分类做完再来巩固', cols: 4, modes: [
			{ key: 'dictation', name: '听写', desc: '听音写词' },
			{ key: 'sentencefill', name: '填句', desc: '例句里填一个词' },
			{ key: 'read-aloud', name: '跟读', desc: '跟着读例句' },
			{ key: 'quiz', name: '测试', desc: '看词选意思' },
		],
	},
	{
		title: '进阶挑战', hint: '想更准的时候', cols: 3, modes: [
			{ key: 'spelling', name: '拼写', desc: '看中文拼单词' },
			{ key: 'fillblank', name: '选词', desc: '选对的那个词' },
			{ key: 'exam', name: '单元考试', desc: '整个单元考一遍' },
		],
	},
	{
		title: '纸笔', hint: '写在纸上,拍照批改', cols: 2, modes: [
			{ key: 'handwriting', name: '手写听写', desc: '写完拍照批改' },
			{ key: 'handwriting-sheet', name: '打印默写纸', desc: '听写版 / 自默版' },
		],
	},
]

/** 单元名本身就以 Unit 开头(如「Unit 3: Smart Learning」)时不再重复拼一遍 */
export function unitTitle(u: any): string {
	const name = String(u['unit_name'] ?? '')
	if (/^\s*unit\b/i.test(name)) return name
	return 'Unit ' + u['unit_number'] + ' · ' + name
}

/** 选练法弹层里「学了 x」: 60 秒以上写「N分M秒」 */
export function formatStudySeconds(s: number): string {
	if (!s) return '--'
	return s >= 60 ? (Math.floor(s / 60) + '分' + (s % 60) + '秒') : (s + '秒')
}

export function fixed0(n: any): string {
	return Number(n ?? 0).toFixed(0)
}

// ======================================================================
// 全部任务(taskModel.ts)
// ======================================================================

// 和首页地图同一套叫法(网页 taskModel.ts WORD_MODE;改名字几处一起改)
export const WORD_MODE: Record<string, { title: string; icon: string; tone: string }> = {
	classify: { title: '分类记忆', icon: '🧠', tone: 'orange' },
	// flashcard 路由也是分类记忆页,名字跟孩子点进去看到的一致
	flashcard: { title: '分类记忆', icon: '🧠', tone: 'orange' },
	spelling: { title: '拼写练习', icon: '✍️', tone: 'sky' },
	dictation: { title: '听写练习', icon: '🎧', tone: 'sky' },
	fillblank: { title: '选词填空', icon: '🧩', tone: 'green' },
	quiz: { title: '选择练习', icon: '🎯', tone: 'navy' },
	sentencefill: { title: '句子填空', icon: '🧩', tone: 'green' },
	exam: { title: '单元测试', icon: '🏁', tone: 'navy' },
	handwriting: { title: '纸笔听写', icon: '✏️', tone: 'sky' },
	'read-aloud': { title: '例句跟读', icon: '🎤', tone: 'coral' },
}

// verb 是按钮上的字,doneText 是做完了写什么
export const CONTENT_KIND: Record<string, { label: string; icon: string; tone: string; verb: string; doneText: string; auto: string }> = {
	sentence: { label: '句子背诵', icon: '💬', tone: 'sky', verb: '去背', doneText: '背完了', auto: '每组都过关就算完成' },
	phonetic_video: { label: '音标视频', icon: '🎬', tone: 'coral', verb: '去看', doneText: '看完了', auto: '看完自动算完成' },
	daily_review: { label: '今日复习', icon: '🔁', tone: 'green', verb: '去复习', doneText: '做完了', auto: '做完自动算完成' },
	read_aloud: { label: '例句跟读', icon: '🎤', tone: 'coral', verb: '去跟读', doneText: '读完了', auto: '读够了自动算完成' },
	phonetic_listening: { label: '音标听力', icon: '👂', tone: 'coral', verb: '去听', doneText: '做完了', auto: '每题都做完就算完成' },
	phonetic_write: { label: '写音标', icon: '🔤', tone: 'coral', verb: '去写', doneText: '写完了', auto: '这一节都写完就算完成' },
	phonetic_read: { label: '读音标', icon: '🗣️', tone: 'coral', verb: '去读', doneText: '读完了', auto: '这一节都读过就算完成' },
	paper_quiz: { label: '今日小卷', icon: '📝', tone: 'navy', verb: '去做', doneText: '做完了', auto: '做完自动算完成' },
}

const TUTOR = '小鹰老师'

/** 「今天 07:55」「昨天 19:40」「12月1日 19:40」 */
export function whenText(d: Date | null, now: Date): string {
	if (d == null) return ''
	const diff = dayDiff(d, now)
	const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes())
	if (diff === 0) return '今天 ' + hm
	if (diff === -1) return '昨天 ' + hm
	if (diff === -2) return '前天 ' + hm
	return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hm
}

function daysToSunday(now: Date): number {
	return (7 - now.getDay()) % 7
}

/** 截止时间怎么说: 当天 24 点(= 第二天 0 点)写「今晚 24 点前」,和地图一样 */
export function deadlineText(dl: Date, now: Date): string {
	const midnight = dl.getHours() === 0 && dl.getMinutes() === 0
	// 0 点截止的往回退一分钟再看是哪一天(当日任务的截止是第二天 0 点)
	const end = midnight ? new Date(dl.getTime() - 60000) : dl
	const diff = dayDiff(end, now)
	const at = midnight ? '24 点' : (pad2(dl.getHours()) + ':' + pad2(dl.getMinutes()))
	if (diff === 0) return midnight ? '今晚 24 点前' : ('今天 ' + at + ' 前')
	if (diff === 1) return '明天 ' + at + ' 前'
	if (diff === 2) return '后天 ' + at + ' 前'
	if (diff > 0 && diff <= daysToSunday(now)) return '周' + WEEK[end.getDay()] + ' ' + at + ' 前'
	return (end.getMonth() + 1) + '月' + end.getDate() + '日 ' + at + ' 前'
}

/** 还剩多久(原页面的倒计时) */
export function leftText(dl: Date, now: Date): string {
	const ms = dl.getTime() - now.getTime()
	if (ms <= 0) return '到时间了'
	const min = Math.floor(ms / 60000)
	if (min < 60) return '还剩 ' + Math.max(1, min) + ' 分钟'
	const h = Math.floor(min / 60)
	if (h < 24) return '还剩 ' + h + ' 小时'
	const d = Math.floor(h / 24)
	const rest = h % 24
	return rest > 0 ? ('还剩 ' + d + ' 天 ' + rest + ' 小时') : ('还剩 ' + d + ' 天')
}

/** 秒数 → [['18','分'],['32','秒']];单位用小一号的字 */
export function timeParts(seconds: number): string[][] {
	const s = Math.max(0, Math.round(seconds ?? 0))
	const m = Math.floor(s / 60)
	const r = s % 60
	if (m === 0) return [[String(r), '秒']]
	return r > 0 ? [[String(m), '分'], [String(r), '秒']] : [[String(m), '分']]
}

export function timeText(seconds: number): string {
	let out = ''
	for (const p of timeParts(seconds)) out += p[0] + p[1]
	return out
}

/** 小鹰老师派的作业的标题: 「小鹰老师 · 补漏 · Unit 3 第2组 · 第1轮」;不是就返回 null */
export function parseTutorTitle(title: string): any | null {
	const parts = String(title ?? '').split(' · ').map((x: string): string => x.trim())
	if (parts[0] !== TUTOR) return null
	let i = 1
	let kind = 'normal'
	if (parts[1] === '补漏') { kind = 'gap'; i = 2 } else if (parts[1] === '加练') { kind = 'extra'; i = 2 }
	if (parts.length === 2 && /复习/.test(parts[1])) kind = 'review'
	return { kind: kind, where: parts[i] ?? '', tail: parts[i + 1] ?? '' }
}

export const GROUP_TITLE: Record<string, string> = {
	today: '今天做完',
	week: '这周做完',
	later: '之后做完',
	nodl: '不限时间',
}

function oldChip(assigned: Date | null, now: Date): Chip | null {
	if (assigned == null) return null
	const diff = dayDiff(assigned, now)
	if (diff >= 0) return null
	const when = diff === -1 ? '昨天' : (diff === -2 ? '前天' : ((assigned.getMonth() + 1) + '月' + assigned.getDate() + '日'))
	return { text: when + '布置的,还没做完', tone: 'orange' }
}

function groupOf(deadline: Date | null, now: Date): string {
	if (deadline == null) return 'nodl'
	const midnight = deadline.getHours() === 0 && deadline.getMinutes() === 0
	const end = midnight ? new Date(deadline.getTime() - 60000) : deadline
	const diff = dayDiff(end, now)
	if (diff <= 0) return 'today'
	if (diff <= daysToSunday(now)) return 'week'
	return 'later'
}

function deadlineChip2(deadline: Date, now: Date): Chip {
	const g = groupOf(deadline, now)
	if (g === 'today') return { text: deadlineText(deadline, now), tone: 'orange' }
	return { text: deadlineText(deadline, now) + ' · ' + leftText(deadline, now), tone: deadline.getTime() - now.getTime() < 3 * 86400000 ? 'orange' : '' }
}

/** 一份单词作业 → 清单里的一件(网页 wordItem) */
function wordItem(h: any, now: Date): any {
	const lm = String(h['learning_mode'] ?? '')
	const mode = WORD_MODE[lm] ?? { title: lm, icon: '📘', tone: 'orange' }
	const tt = parseTutorTitle(String(h['title'] ?? ''))
	const teacher = String(h['teacher_name'] ?? '')
	const tutor = tt != null || teacher.indexOf(TUTOR) >= 0
	const gi = h['group_index']
	const group = gi != null && Number(gi) > 0 ? (' · 第 ' + gi + ' 组') : ''
	const book = shortBook(String(h['book_name'] ?? ''))
	const unitName = String(h['unit_name'] ?? '')

	let title = ''
	let meta = ''
	if (tt != null) {
		title = mode.title + ' · ' + (tt['where'] !== '' ? tt['where'] : (unitName + group))
		meta = book
	} else {
		const raw = String(h['title'] ?? '')
		title = raw !== '' ? raw : (mode.title + ' · ' + unitName + group)
		const parts: string[] = [mode.title, book]
		if (title.indexOf(unitName) < 0) parts.push(unitName + group)
		meta = parts.join(' · ')
	}

	const chips: Chip[] = []
	if (tt != null && tt['kind'] === 'gap') chips.push({ text: '补以前没学牢的', tone: 'sky' })
	else if (tt != null && tt['kind'] === 'extra') chips.push({ text: '加练 · 不算今天的任务' })
	else if (tutor) chips.push({ text: '小鹰老师排的', tone: 'orange' })
	else chips.push({ text: (teacher !== '' ? teacher : '老师') + '布置' })
	if (tt != null && /^第\s*\d+\s*轮$/.test(tt['tail'])) chips.push({ text: String(tt['tail']).replace(/第\s*(\d+)\s*轮/, '第 $1 轮') })
	else if (tt != null && tt['tail'] === '新词') chips.push({ text: '新词' })

	const locked = h['is_locked'] === true
	const deadline = parseLocal(h['deadline'])
	const fromLocal = parseLocal(h['available_from'])
	const assigned = fromLocal != null ? fromLocal : parseUtc(h['assigned_at'])
	const status = String(h['status'] ?? '')
	const isDone = status === 'completed' || status === 'graded'
	const missed = status === 'overdue' ? 'overdue' : (status === 'failed' ? 'failed' : '')
	const bucket = locked ? 'locked' : (isDone ? 'done' : (missed !== '' ? 'missed' : 'todo'))
	const old = bucket === 'todo' && (status === 'pending' || status === 'in_progress') && assigned != null && dayDiff(assigned, now) < 0
	const attempts = Number(h['attempts_count'] ?? 0)
	const target = Number(h['target_score'] ?? 0)

	// 还没做过的不画「目标 / 最好 / 尝试 / 用时」那一排(都是 0),目标分写进标签(和地图同一个叫法)
	if ((bucket === 'todo' || bucket === 'locked') && attempts === 0) {
		chips.push({ text: tutor ? ('过关线 ' + target) : ('目标 ' + target + ' 分') })
	}
	if (bucket === 'todo' && deadline != null) chips.push(deadlineChip2(deadline, now))
	if (old) { const c = oldChip(assigned, now); if (c != null) chips.push(c) }
	if (bucket === 'locked') chips.push({ text: '🔒 ' + formatOpenDay(h['available_from']) + '开放' })
	if (bucket === 'done' && Number(h['best_score'] ?? 0) >= target) chips.push({ text: '达标了', tone: 'green' })
	if (bucket === 'missed') {
		chips.push(missed === 'overdue'
			? { text: '过了截止时间', tone: 'coral' }
			: { text: h['max_attempts'] + ' 次都用完了,没到' + (tutor ? '过关线' : '目标分'), tone: 'yellow' })
	}
	if (h['location_type'] === 'home') chips.push({ text: '🏠 在家做 · 不发金币' })
	if (h['is_contest'] === true) chips.push({ text: '🏆 比赛:只算这里的词', tone: 'yellow' })
	if (h['entry_mode'] === 'homework_only') chips.push({ text: '🔒 只能从这里进入', tone: 'navy' })

	const rank: Record<string, number> = { in_progress: 1, pending: 2, overdue: 3, completed: 4, failed: 5 }
	const desc = String(h['description'] ?? '').trim()
	return {
		key: 'w' + h['id'],
		type: 'word',
		hw: h,
		ct: null,
		title: title,
		meta: meta,
		icon: mode.icon,
		tone: mode.tone,
		chips: chips,
		note: desc !== '' ? { who: tutor ? TUTOR : (teacher !== '' ? teacher : '老师'), text: desc } : null,
		bucket: bucket,
		group: bucket === 'todo' ? groupOf(deadline, now) : '',
		deadline: deadline,
		openDay: locked ? formatOpenDay(h['available_from']) : '',
		openAt: fromLocal,
		doneAt: isDone ? parseUtc(h['completed_at']) : null,
		tutor: tutor,
		old: old,
		missed: missed,
		assignedToday: assigned != null && dayDiff(assigned, now) === 0,
		statusRank: rank[status] ?? 999,
		assignedAt: assigned != null ? assigned.getTime() : 0,
	}
}

/** 一份句子 / 音标 / 复习 / 跟读 / 小卷作业 → 清单里的一件(网页 contentItem) */
function contentItem(c: any, now: Date): any {
	const kind = String(c['kind'] ?? '')
	const k = CONTENT_KIND[kind] ?? { label: String(c['kind_label'] ?? ''), icon: '📘', tone: 'orange', verb: '去完成', doneText: '做完了', auto: '学完自动算完成' }
	const tt = parseTutorTitle(String(c['title'] ?? ''))
	const teacher = String(c['teacher_name'] ?? '')
	const tutor = tt != null || teacher.indexOf(TUTOR) >= 0
	const targetName = String(c['target_name'] ?? '')
	const kindLabel = String(c['kind_label'] ?? '')
	let title = ''
	let meta = ''
	if (tt != null) {
		title = k.label
		meta = targetName
	} else {
		const raw = String(c['title'] ?? '')
		title = raw !== '' ? raw : (kindLabel + ' · ' + targetName)
		meta = title.indexOf(targetName) >= 0 ? kindLabel : (kindLabel + ' · ' + targetName)
	}
	const chips: Chip[] = [{ text: tutor ? '小鹰老师排的' : ((teacher !== '' ? teacher : '老师') + '布置'), tone: tutor ? 'orange' : '' }]
	const deadline = parseLocal(c['deadline'])
	const from = parseLocal(c['available_from'])
	const status = String(c['status'] ?? '')
	const bucket = status === 'locked' ? 'locked' : (status === 'completed' ? 'done' : (status === 'overdue' ? 'missed' : 'todo'))
	const old = bucket === 'todo' && from != null && dayDiff(from, now) < 0
	if (bucket === 'todo' && deadline != null) chips.push(deadlineChip2(deadline, now))
	if (old) { const ch = oldChip(from, now); if (ch != null) chips.push(ch) }
	if (bucket === 'locked') chips.push({ text: '🔒 ' + formatOpenDay(c['available_from']) + '开放' })
	if (bucket === 'missed') chips.push({ text: '过了截止时间', tone: 'coral' })
	const desc = String(c['description'] ?? '').trim()
	return {
		key: 'c' + c['id'],
		type: 'content',
		hw: null,
		ct: c,
		title: title,
		meta: meta,
		icon: k.icon,
		tone: k.tone,
		chips: chips,
		note: desc !== '' ? { who: tutor ? TUTOR : (teacher !== '' ? teacher : '老师'), text: desc } : null,
		bucket: bucket,
		group: bucket === 'todo' ? groupOf(deadline, now) : '',
		deadline: deadline,
		openDay: bucket === 'locked' ? formatOpenDay(c['available_from']) : '',
		openAt: from,
		doneAt: bucket === 'done' ? parseUtc(c['completed_at']) : null,
		tutor: tutor,
		old: old,
		missed: bucket === 'missed' ? 'overdue' : '',
		assignedToday: from != null && dayDiff(from, now) === 0,
		statusRank: 2,
		assignedAt: from != null ? from.getTime() : 0,
	}
}

/** 原页面的排序: 今天布置的在前 → 进行中在待开始前 → 截止早的在前(有截止的在前)→ 新布置的在前 */
function byPriority(a: any, b: any): number {
	if (a['assignedToday'] !== b['assignedToday']) return a['assignedToday'] === true ? -1 : 1
	if (a['statusRank'] !== b['statusRank']) return a['statusRank'] - b['statusRank']
	const ad = a['deadline'] as Date | null
	const bd = b['deadline'] as Date | null
	if (ad != null && bd != null) {
		const d = ad.getTime() - bd.getTime()
		if (d !== 0) return d
	} else if (ad != null && bd == null) return -1
	else if (ad == null && bd != null) return 1
	return b['assignedAt'] - a['assignedAt']
}

function timeOf(d: any, fallback: number): number {
	return d != null ? (d as Date).getTime() : fallback
}

/**
 * 两种作业排进同一张清单(网页 buildTasks)。返回:
 * groups(今天做完 / 这周做完 / 之后做完 / 不限时间,空的组不出现)、locked、done、missed、
 * todoCount(现在真能做的,不含还没开放的)、todayCount、oldCount、doneToday、todayDeadline。
 */
export function buildTasks(homework: any[], content: any[] | null, now: Date): any {
	const all: any[] = []
	for (const h of homework) all.push(wordItem(h, now))
	if (content != null) for (const c of content) all.push(contentItem(c, now))
	const todo = all.filter((t: any): boolean => t['bucket'] === 'todo').sort(byPriority)
	const order = ['today', 'week', 'later', 'nodl']
	const groups: any[] = []
	for (const key of order) {
		const items = todo.filter((t: any): boolean => t['group'] === key)
		if (items.length > 0) groups.push({ key: key, items: items })
	}
	const locked = all.filter((t: any): boolean => t['bucket'] === 'locked')
		.sort((a: any, b: any): number => timeOf(a['openAt'], 0) - timeOf(b['openAt'], 0))
	const done = all.filter((t: any): boolean => t['bucket'] === 'done')
		.sort((a: any, b: any): number => timeOf(b['doneAt'], 0) - timeOf(a['doneAt'], 0))
	const missed = all.filter((t: any): boolean => t['bucket'] === 'missed')
		.sort((a: any, b: any): number => timeOf(b['deadline'], b['assignedAt']) - timeOf(a['deadline'], a['assignedAt']))
	let today: any[] = []
	for (const g of groups) if (g['key'] === 'today') today = g['items']
	let todayDeadline: Date | null = null
	for (const t of today) {
		const dl = t['deadline'] as Date | null
		if (dl != null && (todayDeadline == null || dl.getTime() < todayDeadline.getTime())) todayDeadline = dl
	}
	let oldCount = 0
	for (const t of todo) if (t['old'] === true) oldCount++
	let doneToday = 0
	for (const t of done) if (t['doneAt'] != null && dayDiff(t['doneAt'] as Date, now) === 0) doneToday++
	return {
		groups: groups,
		locked: locked,
		done: done,
		missed: missed,
		todoCount: todo.length,
		todayCount: today.length,
		oldCount: oldCount,
		doneToday: doneToday,
		todayDeadline: todayDeadline,
	}
}

// ======================================================================
// 教材任务(bookTaskModel.ts)
// ======================================================================

export function getDaysUntilDeadline(deadline: any): number | null {
	if (deadline == null || deadline === '') return null
	const d = parseLocal(String(deadline))
	if (d == null) return null
	return Math.ceil((d.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
}

/** 「2026年5月22日」(网页 formatDate) */
export function formatDate(s: any): string {
	const d = parseLocal(s != null ? String(s) : '')
	return d != null ? fullDateLong(d) : ''
}

function deadlineMs(a: any): number {
	const d = a['deadline'] != null ? parseLocal(String(a['deadline'])) : null
	return d != null ? d.getTime() : Number.POSITIVE_INFINITY
}

/** 原页面的分组: 没学完的在前、学了一点的在前、截止早的在前;「先学」= 学过一点或 3 天内截止 */
export function groupAssignments(list: any[]): any {
	const ordered = list.slice().sort((a: any, b: any): number => {
		const ac = a['is_completed'] === true
		const bc = b['is_completed'] === true
		if (ac !== bc) return ac ? 1 : -1
		const ap = Number(a['progress_percentage'] ?? 0) > 0
		const bp = Number(b['progress_percentage'] ?? 0) > 0
		if (ap !== bp) return ap ? -1 : 1
		const ad = deadlineMs(a)
		const bd = deadlineMs(b)
		if (ad === bd) return 0
		return ad < bd ? -1 : 1
	})
	const active = ordered.filter((a: any): boolean => a['is_completed'] !== true)
	const priority = active.filter((a: any): boolean => {
		const days = getDaysUntilDeadline(a['deadline'])
		return Number(a['progress_percentage'] ?? 0) > 0 || (days != null && days <= 3)
	})
	const ids: number[] = []
	for (const a of priority) ids.push(Number(a['id']))
	return {
		priority: priority,
		other: active.filter((a: any): boolean => ids.indexOf(Number(a['id'])) < 0),
		completed: ordered.filter((a: any): boolean => a['is_completed'] === true),
	}
}

/** 点「继续学」去哪: 分配到单元的直接定位到那个单元 */
export function assignmentPath(a: any): string {
	const uid = a['unit_id']
	return uid != null && Number(uid) > 0
		? ('/student/books/' + a['book_id'] + '/units?focus=' + uid)
		: ('/student/books/' + a['book_id'] + '/units')
}

function isUnitScope(a: any): boolean {
	return a['scope_type'] === 'unit' || a['scope_type'] === 'group'
}

export function scopeText(a: any): string {
	if (!isUnitScope(a)) return '整本教材'
	const un = a['unit_number'] != null ? String(a['unit_number']) : '?'
	const name = a['unit_name'] != null && String(a['unit_name']) !== '' ? (' · ' + a['unit_name']) : ''
	const g = a['scope_type'] === 'group' && a['group_index'] != null && Number(a['group_index']) > 0 ? (' · 第 ' + a['group_index'] + ' 组') : ''
	return 'Unit ' + un + name + g
}

export function scopeShort(a: any): string {
	if (!isUnitScope(a)) return '整本'
	const un = a['unit_number'] != null ? String(a['unit_number']) : '?'
	const g = a['scope_type'] === 'group' && a['group_index'] != null && Number(a['group_index']) > 0 ? (' 第 ' + a['group_index'] + ' 组') : ''
	return 'Unit ' + un + g
}

/** 谁给的: 管理员开的书 teacher_name 是管理员姓名,写成「X老师分配」孩子会以为是任课老师布置的 */
export function assignerText(a: any): string {
	if (a['assigner_role'] === 'admin') return '平台开通'
	if (a['assigner_role'] === 'org_admin') return '学校开通'
	const t = String(a['teacher_name'] ?? '')
	return (t !== '' ? t : '老师') + '分配'
}

export function bookDeadlineChip(a: any): Chip | null {
	if (a['deadline'] == null || a['deadline'] === '') return null
	const days = getDaysUntilDeadline(a['deadline'])
	const isOverdue = days != null && days < 0
	const isUrgent = days != null && days >= 0 && days <= 3
	if (isOverdue) return { text: '已到截止时间', tone: 'orange' }
	if (isUrgent) return { text: '还剩 ' + days + ' 天', tone: 'orange' }
	return { text: '截止 ' + formatDate(a['deadline']), tone: '' }
}

/** 兑换卡状态: 包月卡剩几天、次卡还能学几天(学习当天才扣) */
export function grantChip(a: any): Chip | null {
	if (a['grant_type'] === 'period' && a['days_left'] != null) {
		const d = Number(a['days_left'])
		return { text: '📅 包月还剩 ' + d + ' 天', tone: d <= 3 ? 'coral' : 'sky' }
	}
	if (a['grant_type'] === 'times' && a['times_left'] != null) {
		const t = Number(a['times_left'])
		return { text: '🎫 还能学 ' + t + ' 天' + (a['used_today'] === true ? '(今天用过了)' : ''), tone: t <= 3 ? 'coral' : 'navy' }
	}
	return null
}

export function pctOf(a: any): number {
	return Math.max(0, Math.min(100, Math.floor(Number(a['progress_percentage'] ?? 0))))
}

export function jacketBook(a: any): any {
	return { name: a['book_name'], grade_level: a['book_grade_level'], volume: a['book_volume'], series: a['book_series'] }
}

export function buttonText(a: any, short: boolean): string {
	if (a['is_completed'] === true) return '学完了'
	if (Number(a['progress_percentage'] ?? 0) > 0) return short ? '继续学' : '继续学习'
	return short ? '开始学' : '开始学习'
}

// ======================================================================
// 颜色(chip / 小格 的底色和字色,和网页 eh.css 同一套)
// ======================================================================

const SOFT: Record<string, string> = {
	orange: '#FFE8DC', sky: '#E2F4FD', green: '#E4F8E4', yellow: '#FFF5CC', coral: '#FFE6E6', navy: '#E6EEFA',
	rose: '#FFE6EC', amber: '#FFF1D6',
}
const DEEP: Record<string, string> = {
	orange: '#C2410C', sky: '#0A6FA3', green: '#1B7A34', yellow: '#8A5A00', coral: '#C62828', navy: '#1F3F75',
}

/** chip 底色(没有颜色 / gray = 浅米底) */
export function chipBg(tone: string | null | undefined): string {
	return tone != null && DEEP[tone] != null ? SOFT[tone] : '#FFF3E6'
}
/** chip 字色(没有颜色 / gray = 次要文字色) */
export function chipFg(tone: string | null | undefined): string {
	return tone != null && DEEP[tone] != null ? DEEP[tone] : '#6B5848'
}
/** 小格(eh-tile-ico)底色 */
export function tileBg(tone: string | null | undefined): string {
	return tone != null && SOFT[tone] != null ? SOFT[tone] : '#FFE8DC'
}
