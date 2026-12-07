/**
 * 单词练习模式(拼写 / 选择 / 选词填空 / 听写 / 句子填空 / 成绩页)公共的小函数和类型。
 * 规则真源在网页: pages/{Spelling,Quiz}Practice.tsx 里的 promptOf / copyMistakeText、components/practice/{stepStates,stageKeys,PracticeLoadError}、
 * hooks/usePracticeQuestions.ts、pages/CompletionScreen.tsx。改规则先改网页,再回来对。
 */
import { posMeaningParts } from './wordMeaning'

// ---- 进度条一段 / 侧栏题号格的状态(网页 stepStates.ts) ----
// 进度条: done 绿 / miss 红 / now 橙(正在做)/ fill 橙(已经填了)/ skip 灰 / todo 浅
// 题号格: ok 绿 / no 红 / cur 橙框 / a 橙底(填了)/ mid 黄 / 空串 没做
export type PrStep = 'done' | 'miss' | 'now' | 'fill' | 'skip' | 'todo'

/** 按「对 / 错 / 没做」+ 现在第几题,画进度条 */
export function stepsFromResults(total: number, results: any[], currentIndex: number): string[] {
	const out: string[] = []
	for (let i = 0; i < total; i++) {
		const r = i < results.length ? results[i] : null
		if (r === true) out.push('done')
		else if (r === false) out.push('miss')
		else out.push(i == currentIndex ? 'now' : 'todo')
	}
	return out
}

/** 按「对 / 错 / 没做」+ 现在第几题,画侧栏题号格 */
export function cellsFromResults(results: any[], currentIndex: number, total: number): string[] {
	const out: string[] = []
	for (let i = 0; i < total; i++) {
		const r = i < results.length ? results[i] : null
		if (r === true) out.push('ok')
		else if (r === false) out.push('no')
		else out.push(i == currentIndex ? 'cur' : '')
	}
	return out
}

/** 侧栏图例一项: swatch 是颜色,'cur' = 橙框 */
export type PrLegend = { swatch: string; text: string }
/** 侧栏「刚才错的词」一项 */
export type PrSideWord = { key: string; word: string; line: string; wordId: number; speakText: string }
/** 结算页里「要多练的」一项(head 是主行;句子题时 head / mark / tail 拼成整句,mark 标绿加粗) */
export type PrResultWord = {
	key: string
	head: string
	mark: string
	tail: string
	sentence: boolean
	/** 第二行小字: line + (strike 划掉) + suffix(橙色加粗) */
	line: string
	strike: string
	suffix: string
	canSpeak: boolean
}
/** 结算页上面那几个数 */
export type PrFact = { v: string; k: string; tone: string; small: string }
/** 结算页底部按钮: kind = primary / green / ghost / text */
export type PrAction = { label: string; kind: string }

// ---- 拼写 / 选择题的题 ----
export type PrQuestion = {
	word_id: number
	word: string
	question: string
	options: string[]
	correct_answer: string
	explanation: string
	phonetic: string
	meaning: string
}

function s(v: any): string {
	return v == null ? '' : String(v)
}

/** 出题接口给的 questions → PrQuestion[](字段缺了按空处理) */
export function toQuestions(raw: any): PrQuestion[] {
	const out: PrQuestion[] = []
	if (!Array.isArray(raw)) return out
	for (const q of (raw as any[])) {
		if (q == null) continue
		const opts: string[] = []
		const ro = q['options']
		if (Array.isArray(ro)) for (const o of (ro as any[])) opts.push(String(o))
		out.push({
			word_id: Number(q['word_id'] ?? 0),
			word: s(q['word']),
			question: s(q['question']),
			options: opts,
			correct_answer: s(q['correct_answer']),
			explanation: s(q['explanation']),
			phonetic: s(q['phonetic']),
			meaning: s(q['meaning']),
		})
	}
	return out
}

/** 音标外面补 / /(已经带 / 或 [ 的不动) */
export function wrapPhonetic(p: string): string {
	const t = p.trim()
	if (t == '') return ''
	const c = t.charAt(0)
	return (c == '/' || c == '[') ? t : '/' + t + '/'
}

export type SpellPrompt = { pos: string; text: string; ipa: string }

/** 拼写题面: 后端的题是「请拼写单词: 紧邻 [/nekst tuː/]」,拆成中文和音标两块摆;拆不出来原样显示(网页 SpellingPractice.promptOf) */
export function spellPrompt(q: PrQuestion | null): SpellPrompt {
	const out: SpellPrompt = { pos: '', text: '', ipa: '' }
	if (q == null) return out
	const m = q.question.match(/^请拼写单词[:：]\s*(.+?)\s*\[(.*)\]\s*$/)
	let raw = q.meaning
	if (raw == '') raw = m != null ? m[1] : ''
	if (raw == '') raw = q.question
	raw = raw.trim()
	const parts = posMeaningParts({ meaning: raw })
	let ipaRaw = q.phonetic
	if (ipaRaw == '') ipaRaw = m != null ? m[2] : ''
	out.pos = parts.pos
	out.text = parts.text != '' ? parts.text : raw
	out.ipa = wrapPhonetic(ipaRaw)
	return out
}

export type QuizPrompt = { pos: string; text: string; ask: string }

/** 选择题面: 后端的题是「'确实;真正地' 的英文是?」,中文拆出来放大;拆不出来原样显示(网页 QuizPractice.promptOf) */
export function quizPrompt(q: PrQuestion | null): QuizPrompt {
	const out: QuizPrompt = { pos: '', text: '', ask: '' }
	if (q == null) return out
	const m = q.question.match(/^['‘"“](.+)['’"”]\s*的英文是[?？]?$/)
	if (m == null && q.meaning == '') { out.text = q.question; return out }
	let raw = m != null ? m[1] : ''
	if (raw == '') raw = q.meaning
	const parts = posMeaningParts({ meaning: raw.trim() })
	out.pos = parts.pos
	out.text = parts.text
	out.ask = '选出它的英文'
	return out
}

/** 照着写时写错了: 说清楚是哪一格(按字母数,不数空格)(网页 SpellingPractice.copyMistakeText) */
export function copyMistakeText(input: string, answer: string): string {
	const t = input.trim()
	let i = 0
	while (i < answer.length && i < t.length && t.charAt(i) == answer.charAt(i)) i++
	const ord = (k: number): number => answer.slice(0, k + 1).replace(/ /g, '').length
	if (i < answer.length && i < t.length) {
		if (answer.charAt(i) == ' ') return '第 ' + ord(i - 1) + ' 个字母后面要空一格'
		if (t.charAt(i) == ' ') return '第 ' + ord(i) + ' 个字母前面多打了一个空格'
		return '第 ' + ord(i) + ' 个字母写成了 ' + t.charAt(i) + ',应该是 ' + answer.charAt(i)
	}
	if (t.length < answer.length) return '还少写了 ' + answer.slice(t.length).replace(/ /g, '').length + ' 个字母'
	return '多写了 ' + (t.length - answer.length) + ' 个字母'
}

function pad2(n: number): string {
	return n < 10 ? '0' + n : String(n)
}

/** 03:07 这种(网页 usePracticeState.formatTime) */
export function fmtClock(sec: number): string {
	return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60)
}

/** 成绩页的「3分12秒 / 45秒」(网页 CompletionScreen.formatTime) */
export function fmtSpent(sec: number): string {
	if (sec <= 0) return '未计时'
	const m = Math.floor(sec / 60)
	const r = sec % 60
	return m > 0 ? m + '分' + r + '秒' : r + '秒'
}

/** 页面参数(字符串)转整数,不是数就是 0 */
export function intArg(v: any): number {
	if (typeof v !== 'string') return 0
	const n = parseInt(v as string)
	return isNaN(n) ? 0 : n
}

// ---- 错题练习(单元 0): 词表由错题本写进本机,和网页 sessionStorage 同名的键 ----
export const MISTAKE_WORDS_KEY = 'mistake_practice_words'
export const MISTAKE_FLAG_KEY = 'is_mistake_practice'

export function isMistakePractice(): boolean {
	try { return uni.getStorageSync(MISTAKE_FLAG_KEY) === 'true' } catch (e) { return false }
}

export function clearMistakeFlag(): void {
	try { uni.removeStorageSync(MISTAKE_FLAG_KEY) } catch (e) { /* 没有就算了 */ }
}

/** 错题本带来的词 id;读不到 / 格式不对返回 null(页面报「错题数据丢失」) */
export function mistakeWordIds(): number[] | null {
	let raw: any = null
	try { raw = uni.getStorageSync(MISTAKE_WORDS_KEY) } catch (e) { raw = null }
	if (typeof raw !== 'string' || raw == '') return null
	let list: any = null
	try { list = JSON.parse(raw as string) } catch (e) { return null }
	if (!Array.isArray(list)) return null
	const ids: number[] = []
	for (const w of (list as any[])) {
		if (w != null && w['word_id'] != null) ids.push(Number(w['word_id']))
	}
	return ids
}

// ---- 成绩页的数据(网页靠 location.state 带,App 写进本机 pr_completion 再跳) ----
export type PrWeak = { word: string; meaning: string; attempts: number }
export type PrCompletion = {
	mode: string
	modeName: string
	score: number
	total: number
	timeSpent: number
	weakWords: PrWeak[]
	unitId: number
	unitName: string
	totalUnitWords: number
}

export const COMPLETION_KEY = 'pr_completion'

export function saveCompletion(d: PrCompletion): void {
	try { uni.setStorageSync(COMPLETION_KEY, JSON.stringify(d)) } catch (e) { /* 存不下就算了,成绩页会写「还没有练习成绩」 */ }
}

/** 成绩页 onLoad 取一次,取完就删(不会在下次直接打开时显示旧成绩) */
export function takeCompletion(): PrCompletion | null {
	let raw: any = null
	try { raw = uni.getStorageSync(COMPLETION_KEY) } catch (e) { raw = null }
	try { uni.removeStorageSync(COMPLETION_KEY) } catch (e) { /* 没有就算了 */ }
	if (typeof raw !== 'string' || raw == '') return null
	let o: any = null
	try { o = JSON.parse(raw as string) } catch (e) { return null }
	if (o == null) return null
	const weak: PrWeak[] = []
	const ww = o['weakWords']
	if (Array.isArray(ww)) {
		for (const w of (ww as any[])) weak.push({ word: s(w['word']), meaning: s(w['meaning']), attempts: Number(w['attempts'] ?? 0) })
	}
	return {
		mode: s(o['mode']), modeName: s(o['modeName']), score: Number(o['score'] ?? 0), total: Number(o['total'] ?? 0),
		timeSpent: Number(o['timeSpent'] ?? 0), weakWords: weak, unitId: Number(o['unitId'] ?? 0), unitName: s(o['unitName']),
		totalUnitWords: Number(o['totalUnitWords'] ?? 0),
	}
}

// ---- 出错话术(网页 PracticeLoadError / stageKeys) ----
/** 后端那句「今天还没有签到,请先回到首页签到」(学习入口 /units/{id}/start 回的 403) */
export function looksLikeNeedCheckin(msg: string): boolean {
	return msg.indexOf('签到') >= 0
}

/** 没取到题目时给孩子看的原因(网页 PracticeLoadError.plainReason;App 的报错已经是中文,只把几句换成练习页上更具体的说法) */
export function plainReason(message: string): string {
	if (message == '没有权限打开') return '这个单元现在还打不开,问问老师。'
	if (message == '没找到要的内容') return '没找到这个单元,可能已经被老师换掉了。'
	if (message == '网络连不上,检查一下网络') return '网络好像断了,连上网再试一次。'
	if (message.indexOf('timeout') >= 0 || message.indexOf('网络太慢') == 0) return '网络太慢,没等到题目,再试一次。'
	return message
}

// ---- 选词填空(网页 api/cloze.ts) ----
export type PrBankWord = { word_id: number; word: string }
export type PrClozeItem = {
	word_id: number
	/** 该空正确答案 = 句子里原来的那个词形(helps / went),词库里显示的也是它 */
	answer: string
	/** 单词本里的原形(help / go);和 answer 一样或空串 = 没变形 */
	base: string
	/** 含 ______ 的英文句 */
	sentence: string
	translation: string
	phonetic: string
	meaning: string
}
export type PrCloze = { unit_name: string; bank: PrBankWord[]; items: PrClozeItem[] }

export function toCloze(raw: any): PrCloze {
	const out: PrCloze = { unit_name: '', bank: [], items: [] }
	if (raw == null) return out
	out.unit_name = s(raw['unit_name'])
	const b = raw['bank']
	if (Array.isArray(b)) for (const w of (b as any[])) out.bank.push({ word_id: Number(w['word_id'] ?? 0), word: s(w['word']) })
	const it = raw['items']
	if (Array.isArray(it)) {
		for (const x of (it as any[])) {
			out.items.push({
				word_id: Number(x['word_id'] ?? 0), answer: s(x['answer']), base: s(x['base']), sentence: s(x['sentence']),
				translation: s(x['translation']), phonetic: s(x['phonetic']), meaning: s(x['meaning']),
			})
		}
	}
	return out
}

/** 句子里要的不是原形(helps / went)。老后端没给 base 时当作没变 */
export function isInflected(it: PrClozeItem): boolean {
	return it.base != '' && it.base.toLowerCase() != it.answer.toLowerCase()
}

/** 答错时手机震一下(网页 stageKeys.vibrateWrong;不支持就不震) */
export function vibrateWrong(): void {
	try { uni.vibrateShort({}) } catch (e) { /* 不支持就不震 */ }
}

/** 学习舞台中间那一列里,放题卡的宽(pr-stage: 有侧栏的大平板 720,否则 760 封顶、左右各留 16) */
export function stageBodyW(screenW: number, hasSide: boolean): number {
	if (hasSide && screenW >= 1100) return 720
	return Math.min(760, screenW) - 32
}

// ---- 句子填空(网页 components/classify/SentenceFillPhase.tsx) ----
/** 一个词第一轮的结果(结算页回顾用) */
export type PrFillResult = {
	wordId: number
	word: string
	userInput: string
	isCorrect: boolean
	/** 例句与空里该填的形式 */
	sentence: string
	expected: string
}
