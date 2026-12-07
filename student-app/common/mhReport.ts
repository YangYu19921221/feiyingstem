/**
 * 两张给家长的分享图(分类学习「学习报告」、首页「今日学习报告」)决定「写什么」。
 * 照搬网页 utils/learningReport.ts + utils/todayReport.ts,一句不改;怎么画在 pages/report/*.uvue。
 *
 * 口径(和网页一样):
 * - 学习报告的分数 = 听写第一次就拼对的比例(和结算页同一个公式,没有听写记录算 100)
 * - 只写「一次就拼对 / 还要多练」,不写「已掌握」(当天拼对 ≠ 记住了)
 * - 建议全是规则写的、家长能照着做的动作,不承诺分数
 * - 名字: 姓名优先,没填用用户名,用户名带数字就不写(常是手机号,图要发到家长群)
 *
 * 学习报告的数据从分类学习页交过来(存一个本机键,报告页读一次就删),格式见下面 LEARNING_REPORT_KEY。
 */

export type ReportTier = 'excellent' | 'good' | 'keep'

/** 插画三档。门槛取结算页段位里 90 / 60 两条线 */
export function tierOf(rate: number): ReportTier {
	if (rate >= 90) return 'excellent'
	if (rate >= 60) return 'good'
	return 'keep'
}

/** 档位文字(家长的说法)。门槛 100 / 90 / 80 / 60 */
export function rankTextOf(rate: number): string {
	if (rate >= 100) return '满分'
	if (rate >= 90) return '优秀'
	if (rate >= 80) return '很棒'
	if (rate >= 60) return '不错'
	return '继续加油'
}

const VOWELS = 'aeiou'

function isSubsequence(short: string, long: string): boolean {
	if (short == '') return true
	let i = 0
	for (let j = 0; j < long.length; j++) {
		if (long.charAt(j) == short.charAt(i)) i += 1
		if (i == short.length) return true
	}
	return false
}

/** 粗分一个拼错属于哪类: case / missing / extra / order / vowel / other(说不清的不给建议) */
export function spellingIssueOf(expected: string, wrote: string): string {
	const e = expected.trim()
	const w = wrote.trim()
	if (w == '' || e == '') return 'other'
	const el = e.toLowerCase()
	const wl = w.toLowerCase()
	if (el == wl) return 'case'
	if (el.length == wl.length) {
		if (el.split('').sort().join('') == wl.split('').sort().join('')) return 'order'
		for (let i = 0; i < el.length; i += 1) {
			const a = el.charAt(i)
			const b = wl.charAt(i)
			if (a != b && !(VOWELS.indexOf(a) >= 0 && VOWELS.indexOf(b) >= 0)) return 'other'
		}
		return 'vowel'
	}
	if (wl.length < el.length && isSubsequence(wl, el)) return 'missing'
	if (wl.length > el.length && isSubsequence(el, wl)) return 'extra'
	return 'other'
}

function issueTip(issue: string, n: number, eg: string): string {
	if (issue == 'missing') return '有 ' + n + ' 个词漏了字母(' + eg + '):让孩子按音节一段一段念、一段一段写,写完再对着读一遍。'
	if (issue == 'extra') return '有 ' + n + ' 个词多写了字母(' + eg + '):写之前先完整念一遍,数一数一共几个字母。'
	if (issue == 'order') return '有 ' + n + ' 个词字母顺序写反了(' + eg + '):写完让孩子用手指着,一个字母一个字母核对。'
	if (issue == 'vowel') return '有 ' + n + ' 个词元音字母写混了(' + eg + '):多听几遍读音,注意 a、e、i、o、u 在词里怎么读。'
	return '有 ' + n + ' 个词大小写写错了(' + eg + '):人名、地名、星期、月份首字母大写,其余一般小写。'
}

/** 「n. 苹果；苹果树」→「苹果」。词库释义格式不一,只做最保守的裁剪 */
export function shortMeaning(raw: string | null): string | null {
	if (raw == null || raw == '') return null
	let m = raw.replace(/\s+/g, ' ').trim()
	// 去掉开头的词性(n. / adj. / v.&n. / vt.)
	m = m.replace(/^(?:[a-z]{1,5}\.\s*(?:[&/,，]\s*)?)+/i, '').trim()
	// 第一个义项到分隔符或下一个词性为止(词库里有「v.微笑   n.微笑；笑容」这种多词性写法)
	const parts = m.split(/[；;，,、|]|\s+[a-z]{1,5}\./i)
	m = parts.length > 0 ? parts[0].trim() : ''
	if (m == '') return null
	const chars = Array.from(m)
	return chars.length > 8 ? chars.slice(0, 8).join('') + '…' : m
}

/** 图上写的孩子名字(见文件头) */
export function reportChildName(fullName: string | null, username: string | null): string {
	const f = fullName != null ? fullName.trim() : ''
	if (f != '') return f
	const u = username != null ? username.trim() : ''
	return u != '' && !/\d/.test(u) ? u : ''
}

const WEEKDAY = '日一二三四五六'

export function dateTextOf(d: Date): string {
	return (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + WEEKDAY.charAt(d.getDay())
}

export type ReportWord = { id: number; word: string; meaning: string | null }
export type WeakWord = { id: number; word: string; meaning: string | null; wrote: string | null }

/** 从拼错的词里挑最常见的一类错误给一条建议;一类都认不出就不给(今日学习报告也用) */
export function spellingTip(weak: WeakWord[]): string | null {
	const kinds = ['missing', 'extra', 'order', 'vowel', 'case']
	const counts: number[] = [0, 0, 0, 0, 0]
	const firsts: (WeakWord | null)[] = [null, null, null, null, null]
	// 网页按 Map 的插入顺序比较「谁更多」,数一样时先出现的那类赢;这里记下每类第一次出现的位置照样比
	const order: number[] = [-1, -1, -1, -1, -1]
	let seen = 0
	for (const w of weak) {
		if (w.wrote == null || w.wrote == '') continue
		const issue = spellingIssueOf(w.word, w.wrote!)
		const k = kinds.indexOf(issue)
		if (k < 0) continue
		if (counts[k] == 0) { firsts[k] = w; order[k] = seen; seen++ }
		counts[k] = counts[k] + 1
	}
	let best = -1
	for (let k = 0; k < kinds.length; k++) {
		if (counts[k] == 0) continue
		if (best < 0 || counts[k] > counts[best] || (counts[k] == counts[best] && order[k] < order[best])) best = k
	}
	if (best < 0) return null
	const f = firsts[best]!
	return issueTip(kinds[best], counts[best], '如 ' + f.word + ' 写成了 ' + f.wrote)
}

// =================== 分类学习「学习报告」 ===================

/**
 * 分类学习页 → 学习报告页交数据用的本机键。分类学习页在孩子点「生成学习报告」时写一次,
 * 报告页 onLoad 读一次就删(不留在本机,下一次点进来一定是新的)。值是 JSON 字符串:
 * {
 *   v: 1,
 *   bookName: string,              // unit_info.book_name,可空串
 *   unitName: string,              // unit_info.name
 *   progressText: string | null,   // 「第 2/4 组」「第 1–3 组(共 4 组)」「4 组全部学完」;只有一组时 null
 *   orgName: string | null,        // unit_info.org_name,落款用
 *   words: [{ id, word, meaning }],               // 这次学的全部词(多组合并),meaning 是词库原样的释义
 *   dictation: [{ wordId, isCorrect, userInput }], // 听写第一次作答(和结算页同一份)
 *   elapsedSeconds: number,        // 净学习秒数(和结算页「学习用时」同一个数)
 *   at: number                     // 生成时刻(毫秒),图上的日期按它写
 * }
 * 孩子的名字不放进来,报告页自己按本机登录的用户取。
 */
export const LEARNING_REPORT_KEY = 'eh_learning_report'

export type DictItem = { wordId: number; isCorrect: boolean; userInput: string }

export type LearningInput = {
	childName: string
	bookName: string
	unitName: string
	progressText: string | null
	words: ReportWord[]
	dictation: DictItem[]
	elapsedSeconds: number
	at: Date
}

export type LearningReport = {
	childName: string
	bookName: string | null
	unitName: string
	progressText: string | null
	dateText: string
	rate: number
	tier: ReportTier
	rankText: string
	totalWords: number
	dictTotal: number
	firstTryCorrect: number
	minutes: number
	mastered: ReportWord[]
	weak: WeakWord[]
	suggestions: string[]
}

/** 分类学习页调: 把这次的数据存进本机,再 navigateTo('/pages/report/learning') */
export function saveLearningReportInput(bookName: string, unitName: string, progressText: string | null, orgName: string | null,
	words: ReportWord[], dictation: DictItem[], elapsedSeconds: number): void {
	const payload = {
		v: 1,
		bookName: bookName,
		unitName: unitName,
		progressText: progressText,
		orgName: orgName,
		words: words,
		dictation: dictation,
		elapsedSeconds: elapsedSeconds,
		at: Date.now(),
	}
	uni.setStorageSync(LEARNING_REPORT_KEY, JSON.stringify(payload))
}

export type LearningPayload = { input: LearningInput; orgName: string | null }

/** 报告页调: 读一次就删。没有 / 坏了给 null */
export function takeLearningReportInput(childName: string): LearningPayload | null {
	const raw = uni.getStorageSync(LEARNING_REPORT_KEY)
	uni.removeStorageSync(LEARNING_REPORT_KEY)
	if (typeof raw != 'string' || (raw as string) == '') return null
	let o: any | null = null
	try { o = JSON.parse(raw as string) } catch (e) { return null }
	if (o == null) return null
	const words: ReportWord[] = []
	const ws = o['words']
	if (Array.isArray(ws)) {
		for (const w of (ws as any[])) {
			if (w == null) continue
			const m = w['meaning']
			words.push({ id: Number(w['id']), word: String(w['word'] ?? ''), meaning: typeof m == 'string' ? (m as string) : null } as ReportWord)
		}
	}
	const dict: DictItem[] = []
	const ds = o['dictation']
	if (Array.isArray(ds)) {
		for (const d of (ds as any[])) {
			if (d == null) continue
			dict.push({ wordId: Number(d['wordId']), isCorrect: d['isCorrect'] === true, userInput: String(d['userInput'] ?? '') } as DictItem)
		}
	}
	const pt = o['progressText']
	const org = o['orgName']
	const at = Number(o['at'] ?? 0)
	return {
		input: {
			childName: childName,
			bookName: String(o['bookName'] ?? ''),
			unitName: String(o['unitName'] ?? ''),
			progressText: typeof pt == 'string' ? (pt as string) : null,
			words: words,
			dictation: dict,
			elapsedSeconds: Number(o['elapsedSeconds'] ?? 0),
			at: at > 0 ? new Date(at) : new Date(),
		} as LearningInput,
		orgName: typeof org == 'string' && (org as string) != '' ? (org as string) : null,
	} as LearningPayload
}

export function buildLearningReport(input: LearningInput): LearningReport {
	const seen: number[] = []
	const words: ReportWord[] = []
	for (const w of input.words) {
		if (seen.indexOf(w.id) >= 0) continue
		seen.push(w.id)
		words.push(w)
	}
	const mastered: ReportWord[] = []
	const weak: WeakWord[] = []
	for (const w of words) {
		let r: DictItem | null = null
		for (const d of input.dictation) { if (d.wordId == w.id) { r = d; break } }
		const meaning = shortMeaning(w.meaning)
		if (r != null && !r.isCorrect) {
			const wrote = r.userInput.trim()
			weak.push({ id: w.id, word: w.word, meaning: meaning, wrote: wrote != '' && wrote != w.word ? wrote : null } as WeakWord)
		} else {
			// 每组的词都会进听写;取不到首答的(理论上没有)按没错处理,不冤枉孩子
			mastered.push({ id: w.id, word: w.word, meaning: meaning } as ReportWord)
		}
	}
	const dictTotal = input.dictation.length
	let firstTryCorrect = 0
	for (const d of input.dictation) if (d.isCorrect) firstTryCorrect++
	// 与结算页 overallRate 同一个公式(含「没有听写记录算 100」)
	const rate = dictTotal > 0 ? Math.round((firstTryCorrect / dictTotal) * 100) : 100
	const tier = tierOf(rate)

	const suggestions: string[] = []
	if (weak.length == 0) {
		suggestions.push('这次 ' + words.length + ' 个词全部第一次就拼对了,可以好好夸夸孩子。')
		suggestions.push('学过的词隔一天、隔一周各复习一次,忘得会慢很多。')
	} else {
		if (tier == 'excellent') suggestions.push('今天状态很好,' + rate + '% 的词第一次就拼对了,值得夸一夸。')
		else if (tier == 'good') suggestions.push('大部分词已经会了,剩下 ' + weak.length + ' 个词再练一两次会熟很多。')
		else suggestions.push('这一课的词对孩子有点难,建议分两三次复习,每次少练几个,别要求一次全对,多鼓励。')
		suggestions.push('今晚花 5 分钟:您念「还要多练」里的中文,让孩子写出英文,对照这张图检查。')
		const tip = spellingTip(weak)
		suggestions.push(tip != null ? tip : '拼错的词会进孩子的错题集,学生端首页「错题集」里可以再练。')
	}
	const bn = input.bookName.trim()
	const pt = input.progressText != null ? input.progressText!.trim() : ''
	return {
		childName: input.childName.trim(),
		bookName: bn != '' ? bn : null,
		unitName: input.unitName.trim(),
		progressText: pt != '' ? pt : null,
		dateText: dateTextOf(input.at),
		rate: rate,
		tier: tier,
		rankText: rankTextOf(rate),
		totalWords: words.length,
		dictTotal: dictTotal,
		firstTryCorrect: firstTryCorrect,
		minutes: Math.max(1, Math.round(input.elapsedSeconds / 60)),
		mastered: mastered,
		weak: weak,
		suggestions: suggestions,
	} as LearningReport
}

function weakListText(weak: WeakWord[]): string {
	const list: string[] = []
	for (const w of weak) {
		list.push(w.word + (w.meaning != null ? ' ' + w.meaning : '') + (w.wrote != null ? '(写成 ' + w.wrote + ')' : ''))
	}
	return list.join(';')
}

/** 文字版(图存不下来、或家长那边看图不方便时复制发送)。与图同一份数据,不另算 */
export function learningReportText(r: LearningReport, orgName: string | null): string {
	const head = r.childName != '' ? '【' + r.childName + '的学习报告】' : '【今日学习报告】'
	const whereParts: string[] = []
	if (r.bookName != null) whereParts.push(r.bookName!)
	if (r.unitName != '') whereParts.push(r.unitName)
	if (r.progressText != null) whereParts.push(r.progressText!)
	const lines: string[] = [
		head + r.dateText,
		whereParts.join(' · '),
		'得分 ' + r.rate + ' 分(' + r.rankText + '):学了 ' + r.totalWords + ' 个词,听写一次拼对 ' + r.firstTryCorrect + '/' + r.dictTotal + ',专注学习 ' + r.minutes + ' 分钟。',
	]
	if (r.weak.length > 0) lines.push('还要多练(' + r.weak.length + ' 个):' + weakListText(r.weak))
	else lines.push('这次没有拼错的词。')
	lines.push('给家长的建议:')
	for (let i = 0; i < r.suggestions.length; i++) lines.push((i + 1) + '. ' + r.suggestions[i])
	if (orgName != null && orgName != '') lines.push('—— ' + orgName)
	return lines.filter((s: string): boolean => s != '').join('\n')
}

// =================== 今日学习报告(GET /student/today-report,口径见后端 services/today_report.py) ===================

export type TodayTask = {
	id: number
	/** word = 单词作业(有分数);sentence / phonetic_video / daily_review 等没有分数 */
	kind: string
	unitName: string
	groupIndex: number
	status: string
	bestScore: number
	line: string
	sub: string
}

export type TodayReport = {
	childName: string
	dateText: string
	tier: ReportTier
	todayTotal: number
	todayDone: number
	allDone: boolean
	tasks: TodayTask[]
	wordsLearned: number
	minutes: number
	scoredWords: number
	neverWrong: number
	weakTotal: number
	weak: WeakWord[]
	suggestions: string[]
}

function n(v: any): number {
	if (typeof v == 'number') return v as number
	if (typeof v == 'string') { const x = parseFloat(v as string); return isNaN(x) ? 0 : x }
	return 0
}
function s(v: any): string {
	if (typeof v == 'string') return v as string
	if (v == null) return ''
	return String(v)
}

/** 分类学习结算页「学习报告」能不能生成: 今天开放的任务全部达标才给;今天没布置任务 = 照常给(网页 learningReportGate) */
export function learningReportLeft(data: any): number {
	const total = n(data['today_total'])
	if (total == 0 || data['all_done'] == true) return 0
	return Math.max(1, total - n(data['today_done']))
}

export function buildTodayReport(data: any, childName: string, at: Date): TodayReport {
	const rawTasks: any[] = Array.isArray(data['tasks']) ? (data['tasks'] as any[]) : ([] as any[])
	// 档位(配色/插画)按今天这几份单词任务的平均得分;句子/音标/复习作业没有分数,不拿 0 分去拉低平均
	let sum = 0
	let cnt = 0
	for (const t of rawTasks) {
		if (t['is_today'] == true && s(t['kind']) == 'word') { sum += n(t['best_score']); cnt++ }
	}
	const rate = cnt > 0 ? Math.round(sum / cnt) : 100
	const weak: WeakWord[] = []
	const rawWeak: any[] = Array.isArray(data['weak']) ? (data['weak'] as any[]) : ([] as any[])
	for (const w of rawWeak) {
		const m = w['meaning']
		const wr = w['wrote']
		weak.push({ id: 0, word: s(w['word']), meaning: shortMeaning(typeof m == 'string' ? (m as string) : null), wrote: typeof wr == 'string' && (wr as string) != '' ? (wr as string) : null } as WeakWord)
	}
	const todayTotal = n(data['today_total'])
	const todayDone = n(data['today_done'])
	const weakTotal = n(data['weak_total'])
	let doneCount = 0
	for (const t of rawTasks) if (s(t['status']) == 'completed') doneCount++

	const suggestions: string[] = []
	suggestions.push('今天老师布置的 ' + todayTotal + ' 份任务孩子都完成了' + (doneCount > todayDone ? ',还补做了之前的任务' : '') + ',可以好好夸一夸。')
	if (weakTotal > 0) {
		suggestions.push('睡前花 5 分钟:您念「还要多练」里的中文,让孩子写出英文,对照这张图检查。')
		const tip = spellingTip(weak)
		suggestions.push(tip != null ? tip : '答错的词会进孩子的错题集,学生端首页「错题集」里可以再练。')
	} else {
		suggestions.push('学过的词隔一天、隔一周各复习一次,忘得会慢很多。')
	}

	const tasks: TodayTask[] = []
	for (const t of rawTasks) {
		const gi = n(t['group_index'])
		const bits: string[] = [s(t['book_name'])]
		if (s(t['location_type']) == 'home') bits.push('在家做')
		if (t['is_today'] != true) bits.push('补做')
		const ct = s(t['completed_time'])
		if (ct != '') bits.push(ct + ' 完成')
		tasks.push({
			id: n(t['id']), kind: s(t['kind']), unitName: s(t['unit_name']), groupIndex: gi,
			status: s(t['status']), bestScore: n(t['best_score']),
			line: s(t['unit_name']) + (gi > 0 ? ' · 第 ' + gi + ' 组' : ''),
			sub: bits.join(' · '),
		} as TodayTask)
	}
	return {
		childName: childName.trim(),
		dateText: dateTextOf(at),
		tier: tierOf(rate),
		todayTotal: todayTotal,
		todayDone: todayDone,
		allDone: data['all_done'] == true,
		tasks: tasks,
		wordsLearned: n(data['words_learned']),
		minutes: Math.max(1, Math.round(n(data['study_seconds']) / 60)),
		scoredWords: n(data['scored_words']),
		neverWrong: n(data['never_wrong']),
		weakTotal: weakTotal,
		weak: weak,
		suggestions: suggestions,
	} as TodayReport
}

export function todayReportText(r: TodayReport, orgName: string | null): string {
	const head = r.childName != '' ? '【' + r.childName + '的今日学习报告】' : '【今日学习报告】'
	const lines: string[] = [
		head + r.dateText,
		'今天的 ' + r.todayTotal + ' 份任务全部完成:学了 ' + r.wordsLearned + ' 个词,学习 ' + r.minutes + ' 分钟。',
	]
	for (let i = 0; i < r.tasks.length; i++) {
		const t = r.tasks[i]
		lines.push((i + 1) + '. ' + t.line + '(' + t.sub + (t.status == 'completed' && t.kind == 'word' ? ' · ' + t.bestScore + ' 分' : '') + ')')
	}
	if (r.weakTotal > 0) {
		const more = r.weakTotal > r.weak.length ? ' 等 ' + r.weakTotal + ' 个' : ''
		lines.push('还要多练:' + weakListText(r.weak) + more)
	} else if (r.scoredWords > 0) {
		lines.push('今天做过的 ' + r.scoredWords + ' 个词一次都没错。')
	}
	lines.push('给家长的建议:')
	for (let i = 0; i < r.suggestions.length; i++) lines.push((i + 1) + '. ' + r.suggestions[i])
	if (orgName != null && orgName != '') lines.push('—— ' + orgName)
	return lines.join('\n')
}
