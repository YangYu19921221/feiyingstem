/**
 * 「书本单元 + 作业」这一包要调的接口(和网页 frontend/src/api/{progress,homework,contentHomework,assignments,dailyReview}.ts、
 * utils/checkin.ts 同一组地址)。签到 / 我的作业用 common/learnApi.ts 里现成的。
 */
import { get, post, errCode, errText } from './http'

/** 一本书的单元进度(单元列表、书的进度两页共用) */
export function bookProgress(bookId: number): Promise<any> {
	return get<any>('/student/books/' + bookId + '/progress')
}

/** 开始做作业(会记一次尝试;后端没签到回 need_checkin) */
export function startHomework(assignmentId: number): Promise<any> {
	return post<any>('/student/homework/' + assignmentId + '/start', {})
}

/** 一份单词作业的尝试记录 */
export function homeworkAttempts(assignmentId: number): Promise<any> {
	return get<any>('/student/homework/' + assignmentId + '/attempts')
}

/** 句子 / 音标 / 复习 / 跟读 / 小卷作业 */
export function myContentHomework(): Promise<any> {
	return get<any>('/student/content-homework')
}

/** 教材任务: 老师 / 学校分配给孩子的书和单元 */
export function myAssignments(): Promise<any> {
	return get<any>('/student/my-assignments')
}

/** 今天这一份每日复习做到第几个 */
export function dailyReview(): Promise<any> {
	return get<any>('/student/daily-review')
}

/** 后端说「今天还没签到」(作业开始回的 need_checkin;学习入口那句老文案也认) */
export function isNeedCheckin(e: any): boolean {
	if (errCode(e) == 'need_checkin') return true
	return errText(e, '').indexOf('签到') >= 0
}

export const NEED_CHECKIN_TIP = '今天还没签到,签到后才能做作业'

/**
 * 开始作业成功后去学习页: 网页 navigate(`/student/units/${unit_id}/${learning_mode}`, { state: { fromHomework, assignmentId, groupIndex } }),
 * App 把 state 写成地址参数(groupIndex 没有就不带)。
 */
export function homeworkRoute(result: any, assignmentId: number): string {
	let url = '/student/units/' + result['unit_id'] + '/' + result['learning_mode'] + '?assignmentId=' + assignmentId + '&fromHomework=1'
	const g = result['group_index']
	if (g != null && Number(g) > 0) url += '&groupIndex=' + g
	return url
}

/** 句子 / 音标 / 复习作业去哪: 视频带 openVideoId 直接打开那一节,别的带 fromContentHomework */
export function contentRoute(h: any): string {
	const route = String(h['route'] ?? '')
	const sep = route.indexOf('?') >= 0 ? '&' : '?'
	if (h['kind'] === 'phonetic_video') return route + sep + 'openVideoId=' + h['target_id']
	return route + sep + 'fromContentHomework=' + h['homework_id']
}
