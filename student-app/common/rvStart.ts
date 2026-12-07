/**
 * 开始一次复习(网页 utils/startReview.ts): 把要复习的词写进本机,跳分类记忆的复习流程(单元 0)。
 * 首页「今日复习」、记忆曲线页共用这一份 —— 两处各写一遍,字段漏一个复习页就读不出释义。
 * 键名和网页 sessionStorage 一样: review_practice_words / is_review_practice / review_snapshot。
 */
import { initStagesIfMissing } from './rvTier'
import { go } from './nav'

export function startReviewSession(words: any[]): void {
	if (words.length === 0) return
	// 没有本机档位记录的词按 mastery_level 定起点,答对从正确档位升而不是总从 0 开始
	const seeds: any[] = []
	for (const w of words) seeds.push({ id: w['word_id'], mastery_level: w['mastery_level'] ?? 0 })
	initStagesIfMissing(seeds)
	const data: any[] = []
	let i = 0
	for (const w of words) {
		const meaning = typeof w['meaning'] === 'string' ? (w['meaning'] as string) : ''
		const pos = typeof w['part_of_speech'] === 'string' ? (w['part_of_speech'] as string) : ''
		const ex = typeof w['example_sentence'] === 'string' ? (w['example_sentence'] as string) : ''
		const exT = typeof w['example_translation'] === 'string' ? (w['example_translation'] as string) : ''
		data.push({
			id: w['word_id'],
			word: w['word'],
			phonetic: w['phonetic'] ?? '',
			meaning: meaning,
			part_of_speech: pos,
			example_sentence: ex,
			example_translation: exT,
			difficulty: w['difficulty'],
			syllables: w['syllables'] ?? '',
			audio_url: '',
			image_url: '',
			tags: [],
			definitions: meaning != '' ? [{ id: 0, part_of_speech: pos, meaning: meaning, example_sentence: ex, example_translation: exT, is_primary: true }] : [],
			order_index: i,
		})
		i++
	}
	const snap: any[] = []
	for (const w of words) snap.push({ id: w['word_id'], level: w['mastery_level'] ?? 0 })
	uni.setStorageSync('review_practice_words', JSON.stringify(data))
	uni.setStorageSync('is_review_practice', 'true')
	// 复习前快照: 背完回复习页时对比,给「刚复习 N 个、X 个记得更牢」的正反馈
	uni.setStorageSync('review_snapshot', JSON.stringify(snap))
	go('/student/units/0/classify')
}
