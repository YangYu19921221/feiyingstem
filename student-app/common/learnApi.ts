/**
 * 学习页要用的接口(和网页 frontend/src/api/{progress,learningRecords,homework,autopilot}.ts 同一组地址、同一套规矩)。
 * 学习记录、进度、交卷这些「丢了就白学」的走 submitReliably(先存本机再发,没网联网后自动补交)。
 */
import { get, post } from './http'
import { submitReliably } from './submitQueue'
import { go, isPorted } from './nav'
import { camBeatFlag } from './camPresence'

export type RecordItem = {
	word_id: number
	is_correct: boolean
	time_spent: number
	learning_mode: string
	user_answer: string | null
	stuck: boolean
}

function recordJson(r: RecordItem): any {
	const o: any = { word_id: r.word_id, is_correct: r.is_correct, time_spent: r.time_spent, learning_mode: r.learning_mode }
	if (r.user_answer != null && r.user_answer !== '') o['user_answer'] = r.user_answer
	if (r.stuck) o['stuck'] = true
	return o
}

export function checkinToday(): Promise<any> {
	return get<any>('/student/checkin/today')
}

export function doCheckin(): Promise<any> {
	return post<any>('/student/checkin', {})
}

/** 取这个单元要学的词。没签到时先拦下(和网页一样: 不让 /start 吃一个 403) */
export async function startLearning(unitId: number, mode: string, groupIndex: number, assignmentId: number): Promise<any> {
	let st: any = null
	try { st = await checkinToday() } catch (e) { st = null }
	if (st != null && st['checked_in'] === false) {
		throw { status: 403, code: 'need_checkin', message: '今天还没有签到,请先回到首页签到' }
	}
	const body: any = { learning_mode: mode }
	if (groupIndex > 0) body['group_index'] = groupIndex
	if (assignmentId > 0) body['assignment_id'] = assignmentId
	return post<any>('/student/units/' + unitId + '/start', body)
}

export function updateProgress(unitId: number, mode: string, index: number, completed: boolean): Promise<any> {
	return submitReliably<any>('/student/progress', {
		unit_id: unitId, learning_mode: mode, current_word_index: index, is_completed: completed,
	}, { method: 'PUT', dedupe: false, staleKey: 'progress:' + unitId + ':' + mode })
}

export function createRecords(unitId: number, mode: string, records: RecordItem[], sessionSeconds: number): Promise<any> {
	const list: any[] = []
	for (const r of records) list.push(recordJson(r))
	return submitReliably<any>('/student/records', {
		unit_id: unitId, learning_mode: mode, records: list, session_seconds: sessionSeconds,
	})
}

/** 开始做一份单词作业(会记一次尝试): 回 unit_id / learning_mode / group_index,前端照着跳学习页 */
export function startHomework(assignmentId: number): Promise<any> {
	return post<any>('/student/homework/' + assignmentId + '/start', {})
}

/** 今天这一份每日复习;withWords 带上要复习的词(第一次打开时服务器挑好存下) */
export function dailyReviewToday(withWords: boolean): Promise<any> {
	return get<any>('/student/daily-review', { query: withWords ? { words: true } : {} })
}

/** 作业 / 闯关地图点「去做」: 开始作业再跳学习页(网页 TodayQuest / StudentHomework 同一套) */
export async function openHomework(assignmentId: number, mode: string | null = null): Promise<void> {
	// 这种练法 App 里还没有页面: 不调「开始作业」(会白记一次尝试),直接说明
	if (mode != null && mode !== '' && !isPorted('/student/units/1/' + mode)) { go('/student/units/1/' + mode); return }
	const r = await startHomework(assignmentId)
	let route = '/student/units/' + r['unit_id'] + '/' + r['learning_mode'] + '?fromHomework=1&assignmentId=' + assignmentId
	const gi = r['group_index']
	if (typeof gi === 'number' && (gi as number) > 0) route += '&groupIndex=' + gi
	go(route)
}

/** 复习 / 错题练习(单元 0)交记录: /student/records 会因「单元 0 不存在」404,走这个(网页 api/memoryCurve.ts submitReviewRecords) */
export function createReviewRecords(records: RecordItem[], sessionSeconds: number): Promise<any> {
	const list: any[] = []
	for (const r of records) list.push(recordJson(r))
	return submitReliably<any>('/student/review-records', { records: list, session_seconds: sessionSeconds })
}

export function reportStudyTime(seconds: number): Promise<any> {
	return submitReliably<any>('/student/study-time', { session_seconds: Math.round(seconds) })
}

export function reportStuckWord(wordId: number, unitId: number, ms: number, outcome: string): Promise<any> {
	const body: any = { word_id: wordId, ms: ms, outcome: outcome }
	if (unitId > 0) body['unit_id'] = unitId
	return submitReliably<any>('/student/presence/stuck-word', body, { dedupe: false })
}

export function createSession(unitId: number, mode: string, totalWords: number): Promise<any> {
	return post<any>('/student/sessions', { unit_id: unitId, learning_mode: mode, total_words: totalWords })
}

export function updateSession(id: number, completed: number, correct: number, wrong: number, totalTime: number): Promise<any> {
	return submitReliably<any>('/student/sessions/' + id, {
		completed_words: completed, correct_count: correct, wrong_count: wrong, total_time: totalTime,
	}, { method: 'PUT', dedupe: false, staleKey: 'session:' + id })
}

export function submitGroupExam(unitId: number, groupIndex: number, correct: number, total: number, score: number, seconds: number): Promise<any> {
	return submitReliably<any>('/student/group-exam-record', {
		unit_id: unitId, group_index: groupIndex, correct_count: correct, total_questions: total, score: score, time_spent: seconds,
	})
}

export function autopilotAttempt(unitId: number, wordIds: number[], score: number): Promise<any> {
	return submitReliably<any>('/student/autopilot/attempt', { unit_id: unitId, word_ids: wordIds, score: score })
}

export function myHomework(): Promise<any> {
	return get<any>('/student/my-homework')
}

export function submitHomework(id: number, score: number, seconds: number, correct: number, wrong: number, total: number): Promise<any> {
	return submitReliably<any>('/student/homework/' + id + '/submit', {
		score: score, time_spent: seconds, correct_count: correct, wrong_count: wrong, total_words: total,
	})
}

export function todayReport(): Promise<any> {
	return get<any>('/student/today-report')
}

export function earnFood(score: number, total: number, mode: string): Promise<any> {
	return post<any>('/student/pet/earn-food', { score: score, total: total, mode: mode })
}

/** 记忆妙招(要花 AI 钱: 孩子点了才调,一个词全平台只生成一次) */
export function memoryHook(wordId: number): Promise<any> {
	return post<any>('/ai/memory-hook/' + wordId, {})
}

/** 心跳。这一页开着摄像头(家长同意了的孩子)时多带 no_face: 现在摄像头里看不看得到人(common/camPresence) */
export function presenceBeat(unitId: number, unitName: string, idle: boolean, visible: boolean): Promise<any> {
	const body: any = { visible: visible, idle: idle, unit_id: unitId > 0 ? unitId : null, unit_name: unitName !== '' ? unitName : null }
	const nf = camBeatFlag()
	if (nf != null) body['no_face'] = nf
	return post<any>('/student/presence/heartbeat', body)
}

export function presenceSwitch(leaving: boolean): Promise<any> {
	return post<any>('/student/presence/switch', { leaving: leaving })
}

export function myPet(): Promise<any> {
	return get<any>('/student/pet')
}

export function myClass(): Promise<any> {
	return get<any>('/student/class/my')
}

export function myStats(): Promise<any> {
	return get<any>('/student/stats')
}
