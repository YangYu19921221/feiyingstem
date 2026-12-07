// 句子背诵共用的常量 / 过关检测出题 / 「错的放到本轮最后」队列 / 高频词标记切段
// (网页 frontend/src/components/sentence/{constants,buildQuestions,useRoundQueue,MarkedText}.ts(x) 的 App 版,逻辑一行没改,
//  只是 React hook 换成了 createRoundQueue 工厂函数。判分工具在 srCheck.ts(网页 utils/sentenceCheck.ts 的原样副本)。)
import { makeCloze, shuffleChunks, stripDialogueDash } from './srCheck'
import type { LearnSentence } from './srApi'

/** 每组五步的名字(舞台顶栏的步骤条) */
export const STEP_NAMES: string[] = ['听读', '连词成句', '开口背', '默写', '过关检测']
/** 过关线,与后端 student/sentence_learning.PASS_SCORE、分类学习 VictoryScreen 同值 */
export const PASS_SCORE = 80
/** 每组五步(选书 / 选单元页的介绍;名字和舞台步骤条一致,只是「过关检测」简写成「过关」) */
export const SENTENCE_FLOW: string[] = ['听读', '连词成句', '开口背', '默写', '过关']

/** 每一步开始前那张过渡卡上的说明(网页 SentenceLearning.STEP_DESC) */
export const STEP_DESC: string[] = [
	'句子会循环播放,跟着读。会读了点「会读了」,没把握就「再听听」。',
	'看中文、听录音,把打乱的词块按顺序点出来。',
	'只看中文,凭记忆把英文大声说出来,说完会放原句给你对照。',
	'看中文,把英文整句写出来。大小写和标点不用管,写错的词会标出来。',
	'每句一道题,题型不一样,每题只答一次。' + PASS_SCORE + ' 分过关。',
]

/** 结果块下面那三个数(tone: green / orange / 空串) */
export type SrStat = { v: string; k: string; tone: string }

/** 这句话要读出来的文字: 老师填的发音文本优先,没填按英文(去掉对话破折号) */
export function sentenceText(s: LearnSentence): string {
	const t = s.tts_text
	if (t != null && t != '') return t
	return stripDialogueDash(s.english)
}

// ---- 过关检测出题(网页 buildQuestions.ts) ----
export type Question = { sentence: LearnSentence; type: string }

/** 出题: 打乱句序,题型轮流分配;挖不出关键词的句子不出填空,组里不到 3 句不出选择(选项太少) */
export function buildQuestions(items: LearnSentence[], rand: () => number = Math.random): Question[] {
	const order = shuffleChunks(items, rand)
	const cycle: string[] = ['arrange', 'cloze', 'choice', 'dictation']
	const offset = Math.floor(rand() * cycle.length)
	return order.map((s: LearnSentence, i: number): Question => {
		let type = cycle[(i + offset) % cycle.length]
		if (type == 'cloze' && makeCloze(s.english, s.key_word) == null) type = 'dictation'
		if (type == 'choice' && items.length < 3) type = 'arrange'
		return { sentence: s, type: type }
	})
}

// ---- 一轮队列(网页 useRoundQueue.ts) ----
/**
 * 句子背诵各阶段共用的「错的放到本轮最后,一轮全对才结束」(与分类学习的听写/分类同口径):
 * - 每句只有第一次作答进 firstResults(上报掌握度用);重练轮只是练,不再记
 * - 做错的句子在本轮末尾再来一遍,直到某一轮没有错的
 */
export type FirstResult = { sentence: LearnSentence; isCorrect: boolean; answer: string }

export type RoundQueue = {
	queue: Ref<LearnSentence[]>
	pos: Ref<number>
	round: Ref<number>
	done: Ref<boolean>
	current: Ref<LearnSentence | null>
	total: Ref<number>
	/** 记这一句的结果并前进。返回 true = 整个阶段结束 */
	answer: (isCorrect: boolean, userAnswer: string) => boolean
	firstResults: () => FirstResult[]
}

export function createRoundQueue(items: LearnSentence[]): RoundQueue {
	const queue = ref<LearnSentence[]>(items)
	const pos = ref(0)
	const round = ref(1)
	const done = ref(items.length == 0)
	let wrongThisRound: LearnSentence[] = []
	const first = new Map<number, FirstResult>()

	const current = computed((): LearnSentence | null => (pos.value < queue.value.length ? queue.value[pos.value] : null))
	const total = computed((): number => queue.value.length)

	function answer(isCorrect: boolean, userAnswer: string): boolean {
		const s = current.value
		if (s == null) return true
		if (!first.has(s.id)) first.set(s.id, { sentence: s, isCorrect: isCorrect, answer: userAnswer })
		if (!isCorrect) wrongThisRound.push(s)
		if (pos.value + 1 < queue.value.length) { pos.value = pos.value + 1; return false }
		const again = wrongThisRound
		if (again.length == 0) { done.value = true; return true }
		wrongThisRound = []
		queue.value = again
		pos.value = 0
		round.value = round.value + 1
		return false
	}

	function firstResults(): FirstResult[] {
		const out: FirstResult[] = []
		first.forEach((r: FirstResult) => { out.push(r) })
		return out
	}

	return { queue: queue, pos: pos, round: round, done: done, current: current, total: total, answer: answer, firstResults: firstResults }
}

// ---- 带 # 的高频词标记(网页 MarkedText.tsx) ----
export type MarkPart = { t: string; hl: boolean }

/**
 * 句子切成「普通 / 高频词」几段(`I #like# apples.` → I / like(高亮)/ apples.)。
 * marked 为空时整句一段。对话破折号由 stripDash 决定要不要去掉。
 */
export function markParts(text: string, marked: string | null, stripDash: boolean): MarkPart[] {
	const src = (marked != null && marked != '') ? marked : text
	const shown = stripDash ? stripDialogueDash(src) : src
	if (marked == null || marked == '') return [{ t: shown, hl: false }]
	const segs = shown.split('#')
	const out: MarkPart[] = []
	for (let i = 0; i < segs.length; i++) {
		if (segs[i] == '') continue
		out.push({ t: segs[i], hl: i % 2 == 1 })
	}
	return out
}
