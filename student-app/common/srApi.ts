// 句子背诵 + 阅读理解的接口(网页 frontend/src/api/sentences.ts 学生端那几个 + frontend/src/api/reading.ts 学生端那几个的 App 版)。
// 网页用 axios,App 用 common/http.ts(出错统一变成中文 ApiError);首答 / 过关走 submitReliably(断网自动补交,和网页同一个办法)。
// 开口背先上传 wav,再按本次录音 id 等待核对结果。
import { get, post } from './http'
import { submitReliably } from './submitQueue'
import { apiBase } from './env'
import { getToken } from './auth'

// ===================== 句子背诵 =====================

export type SrBook = {
	id: number
	name: string
	description: string | null
	grade_level: string | null
	volume: string | null
	cover_color: string
	cover_url: string | null
	is_public: boolean
	unit_count: number
	sentence_count: number
}

export type SrUnit = {
	id: number
	book_id: number
	unit_number: number
	name: string
	description: string | null
	order_index: number
	sentence_count: number
}

export type LearnSentence = {
	id: number
	english: string
	/** 带 # 的高频词标记(I #like# apples.),没标为 null */
	marked: string | null
	chinese: string
	tts_text: string | null
	/** 以破折号开头的对话行;同一段对话服务端已放进同一组 */
	is_dialogue: boolean
	/** 过关检测「关键词填空」挖的词(功能词和缩写不挖),可能为空 */
	key_word: string | null
}

export type LearnUnit = {
	unit_id: number
	unit_name: string
	book_name: string
	/** 服务端切好的组(按句长 + 对话不拆),App 别自己再切 */
	groups: LearnSentence[][]
	/** 断点: 已过关的组数 */
	groups_passed: number
	completed: boolean
}

export type SentenceAnswerIn = {
	sentence_id: number
	/** arrange / dictation / exam */
	stage: string
	is_correct: boolean
	/** 只有答错时带(老师看孩子写成了什么) */
	answer?: string
}

export function listSentenceBooks(): Promise<SrBook[]> {
	return get<SrBook[]>('/sentences/books')
}

export function listSentenceUnits(bookId: number): Promise<SrUnit[]> {
	return get<SrUnit[]>('/sentences/books/' + bookId + '/units')
}

export function getLearnUnit(unitId: number): Promise<LearnUnit> {
	return get<LearnUnit>('/student/sentences/units/' + unitId + '/learn')
}

/** 首答上报(走可靠队列,断网关页下次补交;幂等键防重复) */
export function submitSentenceRecords(unitId: number, answers: SentenceAnswerIn[], sessionSeconds: number): Promise<any> {
	return submitReliably<any>('/student/sentences/records', { unit_id: unitId, answers: answers, session_seconds: Math.round(sessionSeconds) })
}

export function submitSentenceGroupPass(unitId: number, groupIndex: number, score: number): Promise<any> {
	return submitReliably<any>('/student/sentences/units/' + unitId + '/group-pass', { group_index: groupIndex, score: score })
}

const speechUrl = '/student/sentences/speech'

function uploadSentenceSpeech(unitId: number, sentenceId: number, path: string): Promise<number> {
	return new Promise<number>((resolve) => {
		try {
			uni.uploadFile({
				url: apiBase() + speechUrl,
				filePath: path,
				name: 'audio',
				formData: { unit_id: String(unitId), sentence_id: String(sentenceId) },
				header: { Authorization: 'Bearer ' + getToken() },
				timeout: 20000,
				success: (res: UploadFileSuccess) => {
					if (res.statusCode != 200) { resolve(0); return }
					try {
						const body: any = JSON.parse(res.data as string)
						const id = body['id']
						resolve(typeof id == 'number' && id > 0 ? id as number : 0)
					} catch (e) { resolve(0) }
				},
				fail: (_: UploadFileFail) => { resolve(0) },
			})
		} catch (e) {
			resolve(0)
		}
	})
}

type SpeechResult = { id: number; unit_id: number; sentence_id: number; status: string; passed: boolean | null }

/** null = 没拿到有效判定,和背错区别显示。离开页面即停止查结果。 */
export async function checkSentenceSpeech(unitId: number, sentenceId: number, path: string, active: () => boolean): Promise<boolean | null> {
	const id = await uploadSentenceSpeech(unitId, sentenceId, path)
	if (id <= 0) return null
	const deadline = Date.now() + 45000
	while (active() && Date.now() < deadline) {
		await new Promise<void>((resolve) => { setTimeout(() => resolve(), 1000) })
		if (!active()) return null
		try {
			const r = await get<SpeechResult>(speechUrl + '/' + id, { timeout: 5000 })
			if (r.id !== id || r.unit_id !== unitId || r.sentence_id !== sentenceId) return null
			if (r.status == 'done' && (r.passed === true || r.passed === false)) return r.passed
			if (r.status != 'pending') return null
		} catch (e) { return null }
	}
	return null
}

// ===================== 阅读理解 =====================

export type StudentPassageListItem = {
	id: number
	title: string
	topic: string | null
	difficulty: number
	grade_level: string | null
	word_count: number
	question_count: number
	cover_image: string | null
	is_assigned: boolean
	is_started: boolean
	is_completed: boolean
	best_score: number | null
	attempts_count: number
	deadline: string | null
}

export type VocabularyItem = {
	id: number
	word: string
	meaning: string | null
	phonetic: string | null
	context: string | null
	position: number | null
	is_key_vocabulary: boolean
}

export type QuestionOption = {
	id: number
	option_text: string
	option_label: string
	is_correct: boolean
	order_index: number
}

export type ReadingQuestion = {
	id: number
	passage_id: number
	/** multiple_choice | true_false | fill_blank | short_answer */
	question_type: string
	question_text: string
	order_index: number
	points: number
	options: QuestionOption[]
}

export type ReadingPassageDetail = {
	id: number
	title: string
	content: string
	content_translation: string | null
	difficulty: number
	grade_level: string | null
	word_count: number
	topic: string | null
	vocabularies: VocabularyItem[]
	questions: ReadingQuestion[]
}

export type QuestionResult = {
	question_id: number
	is_correct: boolean
	user_answer: string
	correct_answer: string
	explanation: string | null
	points: number
	earned_points: number
}

export type ReadingAttemptResult = {
	attempt_id: number
	score: number
	total_points: number
	percentage: number
	is_passed: boolean
	question_results: QuestionResult[]
}

export type PassageFilter = { topic: string; difficulty: number; onlyAssigned: boolean }

export function getStudentPassages(f: PassageFilter): Promise<StudentPassageListItem[]> {
	const query: Record<string, string | number | boolean | null> = {}
	if (f.topic != '') query['topic'] = f.topic
	if (f.difficulty > 0) query['difficulty'] = f.difficulty
	if (f.onlyAssigned) query['only_assigned'] = true
	return get<StudentPassageListItem[]>('/student/reading/passages', { query: query })
}

export function getPassageDetail(passageId: number): Promise<ReadingPassageDetail> {
	return get<ReadingPassageDetail>('/student/reading/passages/' + passageId)
}

export function submitReadingAttempt(passageId: number, answers: { question_id: number; answer: string }[], timeSpent: number): Promise<ReadingAttemptResult> {
	return post<ReadingAttemptResult>('/student/reading/submit', { passage_id: passageId, answers: answers, time_spent: timeSpent })
}
