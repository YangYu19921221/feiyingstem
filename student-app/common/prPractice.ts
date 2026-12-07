/**
 * 拼写 / 选择题两页共用的「取题 + 答题状态 + 做完去成绩页」(网页 hooks/usePracticeQuestions.ts + hooks/usePracticeState.ts 照搬)。
 *
 * 规矩(和网页一样):
 * - 一轮 10 题,逐题当场交学习记录(错的自动进错题本),时长只报「本题增量」(净活动秒数 − 上次已报),增量之和 = 整场实际时长;
 * - 退出时最后一题之后到离开页面那段由 prLife 补报;
 * - 最后一题做完: 交作业(百分制)→ 把成绩写进本机 pr_completion → 去 /student/completion(用 redirectTo,成绩页「返回」回到孩子来的地方);
 * - 单元 0 + 本机有 is_mistake_practice = 错题练习: 题从 mistake_practice_words 的词来,交记录走 review-records。
 */
import { createNetTimer } from './netTime'
import type { NetTimer } from './netTime'
import { createRecords, createReviewRecords, startLearning } from './learnApi'
import type { RecordItem } from './learnApi'
import { generateUnitQuiz, generateQuizFromWords } from './prApi'
import { createHomeworkSubmit } from './prHomework'
import type { HwSubmit } from './prHomework'
import { toQuestions, saveCompletion, isMistakePractice, clearMistakeFlag, mistakeWordIds } from './prModel'
import type { PrQuestion, PrWeak } from './prModel'
import { pageFor } from './nav'

export type PrPractice = {
	net: NetTimer
	hw: HwSubmit
	questions: Ref<PrQuestion[]>
	unitName: Ref<string>
	totalUnitWords: Ref<number>
	loading: Ref<boolean>
	error: Ref<string>
	currentIndex: Ref<number>
	isChecking: Ref<boolean>
	isCorrect: Ref<boolean>
	score: Ref<number>
	timeSpent: Ref<number>
	results: Ref<any[]>
	/** 页面 onLoad 里调: 记下参数并取题 */
	begin: (unitId: number, groupIndex: number, assignmentId: number, fromHomework: boolean) => void
	load: () => void
	/** 页面 onUnload 里调 */
	dispose: () => void
	recordAnswer: (correct: boolean, userAnswer: string) => void
	/** 下一题;最后一题做完去成绩页。reset 清掉页面自己的题内状态 */
	goToNext: (reset: () => void) => void
}

export function createPractice(mode: string, modeName: string, questionType: string, questionCount: number): PrPractice {
	const net = createNetTimer()
	const hw = createHomeworkSubmit()
	const questions = ref<PrQuestion[]>([])
	const unitName = ref('')
	const totalUnitWords = ref(0)
	const loading = ref(true)
	const error = ref('')
	const currentIndex = ref(0)
	const isChecking = ref(false)
	const isCorrect = ref(false)
	const score = ref(0)
	const timeSpent = ref(0)
	const results = ref<any[]>([])

	let unitId = 0
	let groupIndex = 0
	let assignmentId = 0
	let lastRecordedSec = 0
	let wrongIdx: number[] = []
	let seq = 0
	let clock = 0
	let leaving = false

	function begin(uid: number, gi: number, aid: number, fromHomework: boolean): void {
		unitId = uid
		groupIndex = fromHomework ? gi : 0
		assignmentId = fromHomework ? aid : 0
		hw.init(uid, mode, aid, fromHomework)
		// 每秒把净活动时长同步给界面(发呆 / 切出时 net.seconds() 自然不涨)
		if (clock == 0) clock = setInterval(() => { timeSpent.value = net.seconds() }, 1000)
		load()
	}

	function dispose(): void {
		if (clock != 0) clearInterval(clock)
		clock = 0
	}

	async function fetchQuestions(mistake: boolean): Promise<PrQuestion[]> {
		if (mistake) {
			const ids = mistakeWordIds()
			if (ids == null) throw new Error('错题数据丢失')
			const r = await generateQuizFromWords(ids, questionType)
			return toQuestions(r['questions'])
		}
		const r = await generateUnitQuiz(unitId, questionCount, questionType, groupIndex, assignmentId)
		return toQuestions(r['questions'])
	}

	function load(): void {
		const my = ++seq
		loading.value = true
		error.value = ''
		questions.value = []
		if (unitId < 0) {
			loading.value = false
			error.value = '没有找到这个单元，请返回单元列表重新进入。'
			return
		}
		const flag = isMistakePractice()
		const mistake = flag && unitId == 0
		const qp = fetchQuestions(mistake)
		// 单元信息(只在非错题模式取;取不到不影响出题)
		const up: Promise<any> = mistake ? Promise.resolve(null) : startLearning(unitId, 'flashcard', groupIndex, assignmentId).catch((e: any) => null)
		Promise.all([qp, up]).then((arr: any[]) => {
			if (my != seq) return
			const qs = arr[0] as PrQuestion[]
			if (qs.length == 0) throw new Error('empty practice questions')
			questions.value = qs
			const data = arr[1]
			if (data != null) {
				const info = data['unit_info']
				if (info != null) unitName.value = String(info['name'] ?? '')
				const ws = data['words']
				totalUnitWords.value = Array.isArray(ws) ? (ws as any[]).length : 0
			}
			if (flag) clearMistakeFlag()
			results.value = new Array<any>(qs.length).fill(null)
			loading.value = false
		}).catch((e: any) => {
			if (my != seq) return
			error.value = '题目暂时没有生成出来，请检查网络后重试。'
			loading.value = false
		})
	}

	function recordAnswer(correct: boolean, userAnswer: string): void {
		isChecking.value = true
		isCorrect.value = correct
		const next = results.value.slice()
		next[currentIndex.value] = correct
		results.value = next
		if (correct) score.value = score.value + 1
		else wrongIdx.push(currentIndex.value)

		// 实时提交学习记录(错题会自动进入错题集)
		const q = questions.value[currentIndex.value]
		if (q != null && q.word_id > 0) {
			// 只上报本题增量耗时(本次累计 − 上次已记录),所有增量之和 = 整场实际时长
			const now = net.seconds()
			const deltaSec = Math.max(0, now - lastRecordedSec)
			lastRecordedSec = now
			const rec: RecordItem = {
				word_id: q.word_id, is_correct: correct, time_spent: deltaSec * 1000, learning_mode: mode,
				// 答错时的真实输入(拼写模式携带),拼写错误诊断的数据源
				user_answer: !correct && userAnswer != '' ? userAnswer : null, stuck: false,
			}
			// 静默失败,不影响答题体验(没网时已进本机补交队列)
			if (unitId <= 0) createReviewRecords([rec], deltaSec).catch(() => {})
			else createRecords(unitId, mode, [rec], deltaSec).catch(() => {})
		}
	}

	function goToNext(reset: () => void): void {
		if (currentIndex.value < questions.value.length - 1) {
			currentIndex.value = currentIndex.value + 1
			isChecking.value = false
			isCorrect.value = false
			reset()
			return
		}
		if (leaving) return
		leaving = true
		const total = questions.value.length
		// 作业模式: 完成即交卷(百分制),让作业状态 / 最佳分 / 尝试次数更新
		hw.submit({ score: (score.value / Math.max(total, 1)) * 100, timeSpent: timeSpent.value, correct: score.value, total: total }).catch(() => {})
		const weak: PrWeak[] = []
		for (const idx of wrongIdx) {
			const q = questions.value[idx]
			weak.push({ word: q.word, meaning: q.question, attempts: 1 })
		}
		saveCompletion({
			mode: mode, modeName: modeName, score: score.value, total: total, timeSpent: timeSpent.value, weakWords: weak,
			unitId: unitId, unitName: unitName.value, totalUnitWords: totalUnitWords.value,
		})
		// redirectTo: 成绩页「返回」要回到孩子来的地方(单元列表 / 作业),不能回到这一页 —— 回到这一页会重新出题
		uni.redirectTo({ url: pageFor('/student/completion') })
	}

	return {
		net: net, hw: hw, questions: questions, unitName: unitName, totalUnitWords: totalUnitWords, loading: loading, error: error,
		currentIndex: currentIndex, isChecking: isChecking, isCorrect: isCorrect, score: score, timeSpent: timeSpent, results: results,
		begin: begin, load: load, dispose: dispose, recordAnswer: recordAnswer, goToNext: goToNext,
	}
}
