/**
 * 单元考试(网页 api/unitExam.ts + pages/UnitExam.tsx / UnitExamResult.tsx 里的几个小算法)。
 * 出卷 GET /student/exam/generate/{unitId}(从作业进来带 assignment_id,「只能从作业进入」的作业靠它放行),
 * 交卷 POST /student/exam/submit。答案只在服务器: 下发的题没有答案,交卷靠签名的 exam_id,一份卷只交一次。
 * 成绩页不另调接口: 网页是交卷页 navigate 时把 result 带过去,App 这边放在这个文件的一个变量里(setExamResult / takeExamResult),
 * 成绩页 onLoad 取走;刷新(热重载)以后就没有了,和网页刷新成绩页一样写「没有找到这次考试成绩」。
 * 学习建议 GET /student/exam/result/{paperId}/ai-analysis 要调 AI(花钱),点了「整理学习建议」才去取。
 */
import { get, post } from './http'

export const EXAM_TYPE_LABELS = new Map<string, string>([
	['en_to_cn', '英译中'], ['cn_to_en', '中译英'],
	['listening', '听写'], ['spelling', '拼写填空'],
	['sentence_fill', '例句填空'],
])
export function typeLabel(t: string): string {
	const v = EXAM_TYPE_LABELS.get(t)
	return v != null ? v : t
}

export type ExamQuestion = {
	id: number
	type: string
	wordId: number
	prompt: string
	options: string[]
	hint: string
	wordLength: number
	score: number
}

export type ExamData = {
	examId: string
	paperId: number
	unitName: string
	totalScore: number
	timeLimit: number
	questionCount: number
	questions: ExamQuestion[]
}

export type ExamDetail = {
	questionId: number
	type: string
	userAnswer: string
	correctAnswer: string
	isCorrect: boolean
	score: number
	maxScore: number
	wordId: number
}

export type ExamTypeStat = { type: string; total: number; correct: number }

export type ExamResult = {
	paperId: number
	score: number
	maxScore: number
	accuracy: number
	grade: string
	correctCount: number
	totalQuestions: number
	timeSpent: number
	typeStats: ExamTypeStat[]
	details: ExamDetail[]
	wrongWordIds: number[]
}

/** 交卷页带给成绩页的: 成绩 + 单元 + 每题的题面(不含答案,逐题回顾里写「哪道题」) */
export type ExamHandoff = {
	result: ExamResult
	unitId: number
	unitName: string
	prompts: Map<number, string[]>
}

export type AIWrongWord = { word: string; meaning: string; questionType: string; correctAnswer: string }
export type AIAnalysis = {
	errorPatterns: string[][]
	wrongWords: AIWrongWord[]
	suggestions: string[]
}

function num(v: any): number {
	if (v == null) return 0
	const n = Number(v)
	return isNaN(n) ? 0 : n
}
function str(v: any): string { return v == null ? '' : ('' + v) }
function arr(v: any): any[] { return Array.isArray(v) ? (v as any[]) : ([] as any[]) }

function parseQuestion(q: any): ExamQuestion {
	const opts: string[] = []
	for (const o of arr(q['options'])) opts.push(str(o))
	return {
		id: num(q['id']), type: str(q['type']), wordId: num(q['word_id']), prompt: str(q['prompt']),
		options: opts, hint: str(q['hint']), wordLength: num(q['word_length']), score: num(q['score']),
	}
}

export function generateExam(unitId: number, assignmentId: number): Promise<ExamData> {
	const q = assignmentId > 0 ? ('?assignment_id=' + assignmentId) : ''
	return get<any>('/student/exam/generate/' + unitId + q).then((d): ExamData => {
		const qs: ExamQuestion[] = []
		for (const q of arr(d['questions'])) qs.push(parseQuestion(q))
		return {
			examId: str(d['exam_id']), paperId: num(d['paper_id']), unitName: str(d['unit_name']),
			totalScore: num(d['total_score']), timeLimit: num(d['time_limit']), questionCount: num(d['question_count']),
			questions: qs,
		}
	})
}

export function submitExam(examId: string, answers: UTSJSONObject[], timeSpent: number): Promise<ExamResult> {
	return post<any>('/student/exam/submit', { exam_id: examId, answers: answers, time_spent: timeSpent }).then((d): ExamResult => {
		const details: ExamDetail[] = []
		for (const x of arr(d['details'])) {
			details.push({
				questionId: num(x['question_id']), type: str(x['type']), userAnswer: str(x['user_answer']),
				correctAnswer: str(x['correct_answer']), isCorrect: x['is_correct'] === true,
				score: num(x['score']), maxScore: num(x['max_score']), wordId: num(x['word_id']),
			})
		}
		const stats: ExamTypeStat[] = []
		const ts = d['type_stats']
		if (ts != null && typeof ts == 'object') {
			const o = ts as UTSJSONObject
			for (const k of Object.keys(o)) {
				const s = o[k] as any
				stats.push({ type: k, total: num(s['total']), correct: num(s['correct']) })
			}
		}
		const wrong: number[] = []
		for (const w of arr(d['wrong_word_ids'])) wrong.push(num(w))
		return {
			paperId: num(d['paper_id']), score: num(d['score']), maxScore: num(d['max_score']), accuracy: num(d['accuracy']),
			grade: str(d['grade']) != '' ? str(d['grade']) : 'D', correctCount: num(d['correct_count']),
			totalQuestions: num(d['total_questions']), timeSpent: num(d['time_spent']),
			typeStats: stats, details: details, wrongWordIds: wrong,
		}
	})
}

export function getExamAIAnalysis(paperId: number): Promise<AIAnalysis> {
	return get<any>('/student/exam/result/' + paperId + '/ai-analysis').then((d): AIAnalysis => {
		const pats: string[][] = []
		const ep = d['error_patterns']
		if (ep != null && typeof ep == 'object') {
			const o = ep as UTSJSONObject
			for (const k of Object.keys(o)) pats.push([k, str(o[k])])
		}
		const words: AIWrongWord[] = []
		for (const w of arr(d['wrong_words'])) {
			words.push({ word: str(w['word']), meaning: str(w['meaning']), questionType: str(w['question_type']), correctAnswer: str(w['correct_answer']) })
		}
		const tips: string[] = []
		const an = d['analysis']
		if (an != null && typeof an == 'object') for (const t of arr((an as UTSJSONObject)['suggestions'])) tips.push(str(t))
		return { errorPatterns: pats, wrongWords: words, suggestions: tips }
	})
}

// ---- 交卷页 → 成绩页 ----
let handoff: ExamHandoff | null = null
export function setExamResult(h: ExamHandoff): void { handoff = h }
/** 成绩页取: 只认这一份卷子的(paperId 对不上 = 不是刚交的这份) */
export function takeExamResult(paperId: number): ExamHandoff | null {
	const h = handoff
	if (h == null || h.result.paperId != paperId) return null
	return h
}

// ---- 成绩页的几个小算法(和网页 UnitExamResult 一样) ----
/** 等级 → 小鹰图 + 一句话 */
export function gradeArt(grade: string): string {
	if (grade == 'A') return '/eh/art/result-choice-great.webp'
	if (grade == 'B' || grade == 'C') return '/eh/art/result-choice-good.webp'
	return '/eh/art/result-choice-retry.webp'
}
export function gradeText(grade: string): string {
	if (grade == 'A') return '太棒了'
	if (grade == 'B') return '很不错'
	if (grade == 'C') return '继续加油'
	return '需要多练习'
}
/** 下一级要的正确率(和后端判等级同一组数: A ≥90 / B ≥80 / C ≥60) */
export function nextGrade(grade: string): string[] | null {
	if (grade == 'B') return ['A', '90']
	if (grade == 'C') return ['B', '80']
	if (grade == 'D') return ['C', '60']
	return null
}
/** 再对几题能到 line%;到不了给 0 */
export function needMore(correct: number, total: number, line: number): number {
	for (let c = correct + 1; c <= total; c += 1) {
		if (Math.round((c / total) * 1000) / 10 >= line) return c - correct
	}
	return 0
}
export function formatSpent(s: number): string {
	const sec = Math.max(0, Math.round(s))
	const r = sec % 60
	return Math.floor(sec / 60) + ':' + (r < 10 ? '0' + r : '' + r)
}
export function formatClock(s: number): string {
	const m = Math.floor(s / 60)
	const r = s % 60
	return (m < 10 ? '0' + m : '' + m) + ':' + (r < 10 ? '0' + r : '' + r)
}
/** 「第 7、13 题」;太多就写前几个 + 等 N 题 */
export function listQuestionNumbers(indexes: number[], max: number): string {
	const shown: string[] = []
	for (let i = 0; i < indexes.length && i < max; i++) shown.push('' + (indexes[i] + 1))
	const s = shown.join('、')
	return indexes.length > max ? ('第 ' + s + ' 等 ' + indexes.length + ' 题') : ('第 ' + s + ' 题')
}
/** 例句填空: 句子按 ______ 切开(两个以上下划线算一个空) */
export function splitGap(prompt: string): string[] {
	return prompt.split(/_{2,}/)
}
