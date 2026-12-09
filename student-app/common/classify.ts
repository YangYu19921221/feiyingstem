/**
 * 分类记忆的规则(和网页版同一套,真源在网页版,改规则先改网页再回来对):
 * - 分组: pages/WordClassifyLearning.tsx getGroupSize / splitIntoGroups(小学 10 个一组,其余 20 个;单元自己设了就用单元的)
 * - 每个词给几秒、短语超时转不限时: components/classify/ClassificationPhase.tsx getClassifyTime / isPhrase
 * - 过关检测出题: components/classify/GroupExamPhase.tsx generateQuestions(英译中 3 成、中译英 3 成、听音写 2 成、看中文写 2 成)
 * - 今天已学完的组: utils/classifyDoneGroups.ts(刷新 / 重进后结算页、作业交卷仍按整单元算)
 * - 存档 key 和网页同名(classify_progress_{uid}_{unit}、classify_done_{uid}_{unit}),只是存在这台设备的 App 里
 */
import { posMeaning, posMeaningParts } from './wordMeaning'

export type Word = {
	id: number
	word: string
	phonetic: string | null
	syllables: string | null
	image_url: string | null
	meaning: string | null
	part_of_speech: string | null
	example_sentence: string | null
	example_translation: string | null
}

/** 空词(模板里要一个不为空的词占位时用) */
export const EMPTY_WORD: Word = { id: 0, word: '', phonetic: null, syllables: null, image_url: null, meaning: null, part_of_speech: null, example_sentence: null, example_translation: null }

/** 「词性 释义」(规则在 wordMeaning.ts;这里转一手,参数直接给字面量,App 端不认「结构相同就算同一种类型」) */
export function meaningOf(w: Word): string {
	return posMeaning({ part_of_speech: w.part_of_speech, meaning: w.meaning })
}

export type MeanParts = { pos: string; text: string }

export function meaningParts(w: Word): MeanParts {
	const p = posMeaningParts({ part_of_speech: w.part_of_speech, meaning: w.meaning })
	const out: MeanParts = { pos: p.pos, text: p.text }
	return out
}

export type Category = 'familiar' | 'semi' | 'unknown'

export type DictResult = {
	wordId: number
	word: string
	userInput: string
	/** 第一次就拼对 */
	isCorrect: boolean
	/** 第一次作答用时(毫秒,不含切出 App 的时间) */
	ms: number
	/** 第一次作答前问过「卡住了吗」 */
	stuck: boolean
}

function str(v: any): string | null {
	if (v == null) return null
	const s = String(v)
	return s
}

/** 接口给的 words 数组 → Word[](字段缺了按空处理) */
export function toWords(raw: any): Word[] {
	const out: Word[] = []
	if (!Array.isArray(raw)) return out
	for (const w of (raw as any[])) {
		if (w == null) continue
		out.push({
			id: Number(w['id']),
			word: String(w['word'] ?? ''),
			phonetic: str(w['phonetic']),
			syllables: str(w['syllables']),
			image_url: str(w['image_url']),
			meaning: str(w['meaning']),
			part_of_speech: str(w['part_of_speech']),
			example_sentence: str(w['example_sentence']),
			example_translation: str(w['example_translation']),
		})
	}
	return out
}

export function getGroupSize(gradeLevel: string | null, custom: number): number {
	if (custom > 0) return custom
	return gradeLevel != null && gradeLevel.indexOf('小学') >= 0 ? 10 : 20
}

export function splitIntoGroups(words: Word[], gradeLevel: string | null, custom: number): Word[][] {
	const size = getGroupSize(gradeLevel, custom)
	const groups: Word[][] = []
	for (let i = 0; i < words.length; i += size) groups.push(words.slice(i, i + size))
	return groups
}

// ---- 分类 ----
export const CLASSIFY_TIME_SHORT = 10
export const CLASSIFY_TIME_MAX = 30
export const FAMILIAR_REVIEW_EVERY = 3
export const PLAY_GAP = 1000

function wordCount(text: string): number {
	const t = text.trim()
	if (t === '') return 0
	return t.split(/\s+/).length
}

/** 单词 10 秒;多词按 9 + 3×词数,带句读至少 20,封顶 30 */
export function classifyTime(text: string): number {
	const n = wordCount(text)
	if (n <= 1) return CLASSIFY_TIME_SHORT
	const t = 9 + n * 3
	const punct = /[.!?,]/.test(text)
	return Math.min(CLASSIFY_TIME_MAX, punct ? Math.max(t, 20) : t)
}

export function isPhrase(text: string): boolean {
	return wordCount(text) >= 2
}

// ---- 过关检测 ----
export type QType = 'en_to_cn' | 'cn_to_en' | 'listening' | 'spelling'

export type ExamQuestion = {
	id: number
	type: QType
	word: Word
	prompt: string
	options: string[]
	correctAnswer: string
}

/** 过关检测做错的一题(成绩页列出来) */
/** 过关检测错的一题。pos / meaning / phonetic / qtype / wordId: 成绩页「这几个再看一眼」把英文、音标、中文一起摆出来(网页 12-08 同一改动) */
export type ExamWrong = { id: number; word: string; syllables: string | null; correctAnswer: string; userAnswer: string;
	pos: string; meaning: string; phonetic: string | null; qtype: string; wordId: number }
/** 过关检测交卷结果(网页 GroupExamPhase 算分那段: 分数 = 对的题 ÷ 总题数,四舍五入) */
export type ExamResult = { score: number; correct: number; total: number; seconds: number; wrong: ExamWrong[] }

function shuffled<T>(arr: T[]): T[] {
	const a = arr.slice()
	a.sort((x: T, y: T): number => (Math.random() - 0.5 > 0 ? 1 : -1))
	return a
}

export function generateQuestions(words: Word[]): ExamQuestion[] {
	const list = shuffled<Word>(words)
	const allMeanings: string[] = []
	for (const w of words) {
		const m = meaningOf(w)
		if (m !== '') allMeanings.push(m)
	}
	const allWords: string[] = []
	for (const w of words) allWords.push(w.word)

	const n = list.length
	const enToCn = Math.round(n * 0.3)
	const cnToEn = Math.round(n * 0.3)
	const listening = Math.round(n * 0.2)
	const spelling = n - enToCn - cnToEn - listening
	let types: QType[] = []
	for (let i = 0; i < enToCn; i++) types.push('en_to_cn')
	for (let i = 0; i < cnToEn; i++) types.push('cn_to_en')
	for (let i = 0; i < listening; i++) types.push('listening')
	for (let i = 0; i < spelling; i++) types.push('spelling')
	types = shuffled<QType>(types)

	const out: ExamQuestion[] = []
	for (let i = 0; i < list.length; i++) {
		const w = list[i]
		const type: QType = i < types.length ? types[i] : 'en_to_cn'
		let prompt = ''
		let correct = ''
		let options: string[] = []
		if (type === 'en_to_cn') {
			prompt = w.word
			correct = meaningOf(w)
			const d = shuffled<string>(allMeanings.filter((m: string): boolean => m !== correct)).slice(0, 3)
			d.push(correct)
			options = shuffled<string>(d)
		} else if (type === 'cn_to_en') {
			prompt = meaningOf(w)
			correct = w.word
			const d = shuffled<string>(allWords.filter((x: string): boolean => x !== w.word)).slice(0, 3)
			d.push(correct)
			options = shuffled<string>(d)
		} else if (type === 'listening') {
			correct = w.word
		} else {
			prompt = meaningOf(w)
			correct = w.word
		}
		out.push({ id: i, type, word: w, prompt, options, correctAnswer: correct })
	}
	return out
}

// ---- 本机存档 ----
function readJson(key: string): any {
	try {
		const raw = uni.getStorageSync(key)
		if (typeof raw === 'string' && raw !== '') return JSON.parse(raw)
	} catch (e) { /* 读不出来当没有 */ }
	return null
}

export function writeJson(key: string, v: any): void {
	try { uni.setStorageSync(key, JSON.stringify(v)) } catch (e) { /* 存不下就算了 */ }
}

export function loadJson(key: string): any {
	return readJson(key)
}

export function removeKey(key: string): void {
	try { uni.removeStorageSync(key) } catch (e) { /* ignore */ }
}

export function localDay(): string {
	const d = new Date()
	const mm = (d.getMonth() + 1).toString().padStart(2, '0')
	const dd = d.getDate().toString().padStart(2, '0')
	return d.getFullYear() + '-' + mm + '-' + dd
}

export type DoneGroup = {
	groupIndex: number
	wordIds: number[]
	dictationResults: DictResult[]
	classifyResults: any[]
	seconds: number
	day: string
}

export const DONE_KEY_PREFIX = 'classify_done_'

function toDictResults(raw: any): DictResult[] {
	const out: DictResult[] = []
	if (!Array.isArray(raw)) return out
	for (const r of (raw as any[])) {
		if (r == null) continue
		out.push({
			wordId: Number(r['wordId']),
			word: String(r['word'] ?? ''),
			userInput: String(r['userInput'] ?? ''),
			isCorrect: r['isCorrect'] === true,
			ms: Number(r['ms'] ?? 0),
			stuck: r['stuck'] === true,
		})
	}
	return out
}

export function parseDictResults(raw: any): DictResult[] {
	return toDictResults(raw)
}

export function loadDoneGroups(key: string): DoneGroup[] {
	const v = readJson(key)
	const out: DoneGroup[] = []
	if (!Array.isArray(v)) return out
	for (const e of (v as any[])) {
		if (e == null) continue
		const ids: number[] = []
		const rawIds = e['wordIds']
		if (Array.isArray(rawIds)) for (const id of (rawIds as any[])) ids.push(Number(id))
		out.push({
			groupIndex: Number(e['groupIndex']),
			wordIds: ids,
			dictationResults: toDictResults(e['dictationResults']),
			classifyResults: Array.isArray(e['classifyResults']) ? (e['classifyResults'] as any[]) : [],
			seconds: Math.max(0, Number(e['seconds'] ?? 0)),
			day: String(e['day'] ?? ''),
		})
	}
	return out
}

export function saveDoneGroups(key: string, list: DoneGroup[]): void {
	if (key === '') return
	writeJson(key, list)
}

export function upsertDoneGroup(list: DoneGroup[], entry: DoneGroup): DoneGroup[] {
	const out = list.filter((e: DoneGroup): boolean => e.groupIndex !== entry.groupIndex)
	out.push(entry)
	out.sort((a: DoneGroup, b: DoneGroup): number => a.groupIndex - b.groupIndex)
	return out
}

/** 只接紧挨着当前组往前、连续、今天的、词表对得上的那一段(换设备有缺口就不跨过去拼) */
export function pickRestorableGroups(list: DoneGroup[], groupWordIds: number[][], current: number, today: string): { groups: DoneGroup[]; seconds: number; current: DoneGroup | null } {
	const valid = new Map<number, DoneGroup>()
	for (const e of list) {
		if (e.day !== today) continue
		if (e.groupIndex < 0 || e.groupIndex >= groupWordIds.length) continue
		const ids = groupWordIds[e.groupIndex]
		if (ids.length !== e.wordIds.length) continue
		let same = true
		for (let i = 0; i < ids.length; i++) if (ids[i] !== e.wordIds[i]) { same = false; break }
		if (same) valid.set(e.groupIndex, e)
	}
	const groups: DoneGroup[] = []
	for (let gi = current - 1; gi >= 0; gi--) {
		const e = valid.get(gi)
		if (e == null) break
		groups.unshift(e)
	}
	let seconds = 0
	for (const g of groups) seconds += g.seconds
	const cur = valid.get(current)
	return { groups, seconds, current: cur != null ? cur : null }
}

/** 扫掉不是今天的组存档(共用设备上学到一半没结算的单元会一直留着) */
export function pruneStaleDoneGroups(today: string): void {
	try {
		const info = uni.getStorageInfoSync()
		for (const k of info.keys) {
			if (!k.startsWith(DONE_KEY_PREFIX)) continue
			const list = loadDoneGroups(k)
			if (!list.some((e: DoneGroup): boolean => e.day === today)) removeKey(k)
		}
	} catch (e) { /* ignore */ }
}

/** 清掉这个单元的组内存档和分类轮次存档(key 前缀相同的 _g*_round) */
export function clearProgressKeys(progressKey: string): void {
	if (progressKey === '') return
	removeKey(progressKey)
	try {
		const info = uni.getStorageInfoSync()
		for (const k of info.keys) if (k.startsWith(progressKey + '_g')) removeKey(k)
	} catch (e) { /* ignore */ }
}

/** 字母数(不算空格) */
export function letterCount(word: string): number {
	return word.replace(/\s+/g, '').length
}

export function fmtClock(s: number): string {
	const v = Math.max(0, Math.round(s))
	return Math.floor(v / 60) + ':' + (v % 60).toString().padStart(2, '0')
}
