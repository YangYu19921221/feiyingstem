/**
 * 音标模块(视频 / 教材目录 / 卡片写音标 / 整页写音标 / 读音标 / 音标听力)要用的接口和类型。
 * 地址和网页 frontend/src/api/{phonetics,phoneticPractice,phoneticReading,phoneticListening,phoneticReport}.ts 同一组;
 * 走 http.ts 的 get / post(自带登录头,出错翻成中文)。
 *
 * ⚠️ 答案不在前端: 判分走服务端,完整答案只在「这张卡已结束」时下发(规则见 CLAUDE.md「音标」那几段)。
 */
import { get, post } from './http'
import { apiBase } from './env'

// ================= 音标视频 =================

export type PhVideo = {
	id: number
	title: string
	description: string | null
	phonetic_symbol: string | null
	/** basic / vowel / consonant / other */
	category: string
	lecturer: string | null
	cover_image: string | null
	duration_seconds: number | null
	has_lite: boolean
	locked: boolean
	place_locked: boolean
	my_position_seconds: number
	my_max_position_seconds: number
	my_completed: boolean
}

export type PhMaterial = { id: number; title: string; page_count: number }

export type PhWatchSummary = {
	total_videos: number
	videos_started: number
	videos_completed: number
	total_watch_seconds: number
}

export type PhQuestion = {
	id: number
	content: string
	position_seconds: number | null
	answer: string | null
	answered_by_name: string | null
	is_public: boolean
	is_mine: boolean
	asker_name: string | null
}

/** 「全校通用」在筛选状态里的取值(空串已被「全部」占用) */
export const NO_LECTURER = ' none'
export const CATEGORY_ORDER: string[] = ['basic', 'vowel', 'consonant', 'other']
export const CATEGORY_LABELS: Record<string, string> = { basic: '入门总览', vowel: '元音', consonant: '辅音', other: '其他' }
/** 提问正文上限(和后端 services/video_question 同值) */
export const MAX_QUESTION_LEN = 500
/** 心跳周期(秒),和后端 video_watch.HEARTBEAT_SEC 同值 */
export const WATCH_HEARTBEAT_SEC = 30

export function listVideos(): Promise<PhVideo[]> {
	return get<PhVideo[]>('/phonetics/videos')
}
export function videoDetail(id: number): Promise<PhVideo> {
	return get<PhVideo>('/phonetics/videos/' + id)
}
export function myWatchSummary(): Promise<PhWatchSummary> {
	return get<PhWatchSummary>('/phonetics/my-watch-summary')
}
export function myAnsweredCount(): Promise<any> {
	return get<any>('/phonetics/my-questions/answered-count')
}
export function listVideoMaterials(videoId: number): Promise<PhMaterial[]> {
	return get<PhMaterial[]>('/phonetics/videos/' + videoId + '/materials')
}
export function listQuestions(videoId: number): Promise<PhQuestion[]> {
	return get<PhQuestion[]>('/phonetics/videos/' + videoId + '/questions')
}
export function askQuestion(videoId: number, content: string, positionSeconds: number): Promise<PhQuestion> {
	const body: any = { content: content }
	if (positionSeconds > 0) body['position_seconds'] = positionSeconds
	return post<PhQuestion>('/phonetics/videos/' + videoId + '/questions', body)
}
/** 换一张只能播这一个视频的两小时票据(播放地址里放它,不放整站会话)。⚠️ 次卡会在这一步扣天数,页面只在真要播时才调 */
export function fetchVideoTicket(videoId: number): Promise<any> {
	return get<any>('/phonetics/videos/' + videoId + '/ticket')
}
/** 预加载下一节用的票(绝不扣次卡: 今天要扣的后端回 409 不签) */
export function fetchPrefetchTicket(videoId: number): Promise<any> {
	return get<any>('/phonetics/videos/' + videoId + '/ticket', { query: { prefetch: 1 } })
}
export function reportWatchProgress(id: number, seconds: number, position: number, duration: number | null): Promise<any> {
	const body: any = { seconds: seconds, position: position }
	if (duration != null) body['duration'] = duration
	return post<any>('/phonetics/videos/' + id + '/progress', body)
}
/** 相对地址 → 绝对地址(后端给的是 /api/v1/...) */
export function mediaUrl(rel: string): string {
	if (rel.startsWith('http')) return rel
	return apiBase().replace(/\/api\/v1\/?$/, '') + rel
}

// ================= 教材目录 + 写音标(卡片 / 整页) =================

export type PhItem = {
	id: number
	word: string
	meaning: string | null
	slot_count: number
	stress_at: number[]
}
export type PhLesson = {
	id: number
	code: string
	title: string
	highlight: string[]
	video_id: number | null
	items: PhItem[]
}
export type PhLessonBrief = {
	id: number
	code: string
	title: string
	item_count: number
	removed_count: number
	has_video: boolean
	highlight: string[]
	mastered_count: number
	last_practiced_at: string | null
}
export type PhBook = { id: number; name: string; lessons: PhLessonBrief[] }

export type PhCheck = {
	all_correct: boolean
	per_slot: (boolean | null)[]
	wrong_indexes: number[]
	next_blanks: number[]
	answer_display: string | null
	prefill: (string | null)[] | null
	answer_tokens: string[] | null
	tts_text: string | null
}
export type PhPageItem = {
	item_id: number
	all_correct: boolean
	per_slot: (boolean | null)[]
	wrong_indexes: number[]
	next_blanks: number[]
	answer_display: string | null
	prefill: (string | null)[] | null
}
export type PhPageResult = { right_count: number; total: number; results: PhPageItem[] }

export function listBooks(): Promise<PhBook[]> {
	return get<PhBook[]>('/phonetic-practice/books')
}
export function fetchLesson(lessonId: number): Promise<PhLesson> {
	return get<PhLesson>('/phonetic-practice/lessons/' + lessonId)
}
/** 卡片版: 一张卡一次判 */
export function checkItem(itemId: number, passNumber: number, submitted: (string | null)[], durationMs: number): Promise<PhCheck> {
	return post<PhCheck>('/phonetic-practice/check', { item_id: itemId, pass_number: passNumber, submitted: submitted, duration_ms: durationMs })
}
/** 整页版: 一页 20 个词一次交卷(attemptId 是幂等键,弱网连点两次不重复记账) */
export function checkPage(lessonId: number, passNumber: number, answers: { item_id: number; submitted: (string | null)[] }[], durationMs: number, attemptId: string): Promise<PhPageResult> {
	return post<PhPageResult>('/phonetic-practice/check-page', {
		lesson_id: lessonId, pass_number: passNumber, answers: answers, duration_ms: durationMs, attempt_id: attemptId,
	})
}

// ================= 读音标 =================

export type PhReadItem = {
	id: number
	phonetic: string
	meaning: string | null
	word_reveal: string
	tts_text: string | null
}
export type PhReadLesson = { id: number; code: string; title: string; items: PhReadItem[] }
export type PhMyReading = { id: number; item_id: number; phonetic: string; word: string }
export type PhJudge = {
	verdict: string
	heard: string | null
	error_code: string | null
	error_hint: string | null
	grade: string | null
	reason: string | null
	reading_id: number | null
}

export function fetchReadingLesson(lessonId: number): Promise<PhReadLesson> {
	return get<PhReadLesson>('/phonetic-practice/lessons/' + lessonId + '/reading')
}
export function fetchMyReadings(lessonId: number): Promise<PhMyReading[]> {
	return get<PhMyReading[]>('/phonetic-practice/lessons/' + lessonId + '/my-readings')
}
export function markSelfPass(readingId: number): Promise<any> {
	return post<any>('/phonetic-practice/readings/' + readingId + '/self-pass', {})
}
/** 读音标录音回放地址(要带登录头下载,见 phSound.playAuthed) */
export function readingAudioPath(readingId: number): string {
	return apiBase() + '/phonetic-practice/readings/' + readingId + '/audio'
}

// ================= 音标听力 =================

export type PhListenSet = { id: number; title: string; item_count: number; done_count: number; right_count: number }
export type PhListenGroup = { id: number; name: string; sets: PhListenSet[] }
export type PhListenItem = { id: number; hint: string | null; slot_count: number; stress_at: number[]; has_audio: boolean }
export type PhListenQ = { id: number; title: string; book_name: string; items: PhListenItem[] }
export type PhListenAnswer = { word: string; phonetic_tokens: string[]; phonetic: string; meaning: string | null }
export type PhListenCheck = {
	item_id: number
	all_correct: boolean
	word_ok: boolean
	phonetic_ok: boolean
	per_slot: (boolean | null)[]
	wrong_indexes: number[]
	finished: boolean
	next_blanks: number[]
	prefill: (string | null)[] | null
	answer: PhListenAnswer | null
}

export function listListeningSets(): Promise<PhListenGroup[]> {
	return get<PhListenGroup[]>('/phonetic-practice/listening/sets')
}
export function getListeningSet(id: number): Promise<PhListenQ> {
	return get<PhListenQ>('/phonetic-practice/listening/sets/' + id)
}
export function checkListening(itemId: number, passNumber: number, word: string, phonetic: (string | null)[], giveUp: boolean, durationMs: number): Promise<PhListenCheck> {
	const body: any = { item_id: itemId, pass_number: passNumber, word: word, phonetic: phonetic, duration_ms: durationMs }
	if (giveUp) body['give_up'] = true
	return post<PhListenCheck>('/phonetic-practice/listening/check', body)
}
export function checkListeningPage(setId: number, passNumber: number, answers: any[], durationMs: number): Promise<any> {
	return post<any>('/phonetic-practice/listening/check-page', { set_id: setId, pass_number: passNumber, answers: answers, duration_ms: durationMs })
}
/** 听力每题的读音(老师录音或系统读),要带登录头下载,单词不出现在地址里 */
export function listeningAudioPath(item: PhListenItem): string {
	return apiBase() + '/phonetic-practice/listening/items/' + item.id + '/' + (item.has_audio ? 'audio' : 'tts')
}

// ================= 我的音标学习报告(简版) =================

export type PhReport = {
	days: number
	active_days: number
	minutes: number
	write: { words: number; first_right: number }
	read: { words: number; green: number }
	listen: { items: number; first_right: number }
	practice: { phoneme: string; right: number; seen: number; lesson: { id: number; code: string } | null; words: string[] }[]
	advice: { text: string }[]
	has_data: boolean
}
export const REPORT_DAYS: { v: number; label: string }[] = [
	{ v: 7, label: '近 7 天' }, { v: 30, label: '近 30 天' }, { v: 90, label: '近 90 天' }, { v: 0, label: '全部' },
]
export function myPhoneticReport(days: number): Promise<PhReport> {
	return get<PhReport>('/phonetic-practice/report/me', { query: { days: days } })
}
export function pct(a: number, b: number): string {
	return b > 0 ? Math.round(a / b * 100) + '%' : '—'
}
