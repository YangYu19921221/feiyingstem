/**
 * 单词练习模式(拼写 / 选择 / 选词填空 / 听写 / 句子填空 / 成绩页)要用、learnApi.ts 里还没有的接口。
 * 地址和网页 frontend/src/api/{cloze,achievements,pet,sentenceFillReport}.ts 同一组;
 * 出题接口网页走裸 axios,这里走 http.ts 的 post(自带登录头、出错翻成中文)。
 */
import { post } from './http'
import { submitReliably } from './submitQueue'

/** 单元出题: 拼写 / 选择(question_type = spelling / choice)。groupIndex、assignmentId 是 0 就不带 */
export function generateUnitQuiz(unitId: number, count: number, questionType: string, groupIndex: number, assignmentId: number): Promise<any> {
	const body: any = { unit_id: unitId, question_count: count, question_type: questionType }
	if (groupIndex > 0) body['group_index'] = groupIndex
	if (assignmentId > 0) body['assignment_id'] = assignmentId
	return post<any>('/ai/generate-unit-quiz', body)
}

/** 错题练习(单元 0): 按错题本里的词出题 */
export function generateQuizFromWords(wordIds: number[], questionType: string): Promise<any> {
	return post<any>('/ai/generate-quiz-from-words', {
		word_ids: wordIds, question_count: Math.min(wordIds.length, 20), question_type: questionType,
	})
}

/** 选词填空: 一个词库 + 几句话 */
export function generateUnitCloze(unitId: number, blankCount: number, groupIndex: number, assignmentId: number): Promise<any> {
	const body: any = { unit_id: unitId, blank_count: blankCount }
	if (groupIndex > 0) body['group_index'] = groupIndex
	if (assignmentId > 0) body['assignment_id'] = assignmentId
	return post<any>('/ai/generate-unit-cloze', body)
}

/** 成绩页进来查一次成就(有新的就解锁并返回) */
export function checkAchievements(mode: string, score: number, total: number, timeSpent: number | null): Promise<any> {
	const body: any = { mode: mode, score: score, total: total }
	if (timeSpent != null) body['time_spent'] = timeSpent
	return post<any>('/achievements/check', body)
}

/** 喂宠物一次(用 5 份粮) */
export function feedPet(): Promise<any> {
	return post<any>('/student/pet/feed', {})
}

/** 句子填空: 第一次写错之后「看提示改对了 / 还是看了答案」(只给老师的填句学情用) */
export function reportFillRetry(wordId: number, unitId: number, fixed: boolean, secondAnswer: string): Promise<any> {
	const body: any = { word_id: wordId, fixed: fixed }
	if (unitId > 0) body['unit_id'] = unitId
	if (secondAnswer != '') body['second_answer'] = secondAnswer
	return submitReliably<any>('/student/sentencefill/retry', body)
}
