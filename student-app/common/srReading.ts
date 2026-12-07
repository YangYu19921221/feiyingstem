// 阅读理解的小工具(网页 frontend/src/pages/StudentReadingList.tsx + StudentReadingPractice.tsx 里那几个纯函数和常量的 App 版,逻辑没改)。
// 网页「重点词标橙色」用的是正则 (?<![A-Za-z])(词|词)(?![A-Za-z]) 加 matchAll;App 的 JS 引擎不一定认后行断言,
// 这里改成「前面吃一个非字母字符」的写法,切出来的段和网页一样(整词、不分大小写、长词优先)。

export const TOPICS: string[] = ['', '故事', '科学', '历史', '日常']

export type DiffItem = { v: number; label: string }
export const DIFFS: DiffItem[] = [
	{ v: 0, label: '全部' },
	{ v: 1, label: '简单' },
	{ v: 2, label: '一般' },
	{ v: 3, label: '中等' },
	{ v: 4, label: '困难' },
	{ v: 5, label: '挑战' },
]

/** 文章难度的文字(0 / 没有 = 空串) */
export function diffLabel(d: number): string {
	for (const x of DIFFS) if (x.v == d) return x.label
	return ''
}

/** 文章详情页用的难度名(下标 = 难度 1–5) */
export const DIFF_LABEL: string[] = ['', '简单', '一般', '中等', '困难', '挑战']

export const TYPE_LABEL: Record<string, string> = {
	multiple_choice: '选择题',
	true_false: '判断题',
	fill_blank: '填空题',
	short_answer: '简答题',
}

/** 文章封面(按文章 id 固定一张,筛选换了不变): art = /eh/art/xx.webp,bg = 底色 */
export type CoverItem = { art: string; bg: string }
export const COVERS: CoverItem[] = [
	{ art: '/eh/art/play.webp', bg: '#FFF5CC' },
	{ art: '/eh/art/pet-friend.webp', bg: '#E2F4FD' },
	{ art: '/eh/art/classroom.webp', bg: '#E4F8E4' },
	{ art: '/eh/art/checkin.webp', bg: '#FFE8DC' },
	{ art: '/eh/art/camera.webp', bg: '#FFF3E6' },
]

export function coverOf(id: number): CoverItem {
	return COVERS[Math.abs(id) % COVERS.length]
}

/** 「12 月 3 日截止」(不是合法日期返回空串) */
export function deadlineText(iso: string): string {
	const d = new Date(iso)
	if (isNaN(d.getTime())) return ''
	return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日截止'
}

/** 空行分段 */
export function splitParas(s: string): string[] {
	const out: string[] = []
	for (const p of s.split(/\n\s*\n/)) {
		const t = p.trim()
		if (t != '') out.push(t)
	}
	return out
}

export type KwSeg = { t: string; hl: boolean }

/** 文章里的重点词标橙色: 按词表整词匹配(不分大小写),长词优先。没有词表整段一个普通段 */
export function highlightSegs(text: string, words: string[]): KwSeg[] {
	const list: string[] = []
	for (const w of words) { const t = w.trim(); if (t != '') list.push(t) }
	if (list.length == 0) return [{ t: text, hl: false }]
	list.sort((a: string, b: string): number => b.length - a.length)
	const esc: string[] = list.map((w: string): string => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
	const re = new RegExp('(^|[^A-Za-z])(' + esc.join('|') + ')(?![A-Za-z])', 'gi')
	const out: KwSeg[] = []
	let last = 0
	let m = re.exec(text)
	while (m != null) {
		const start = m.index + m[1].length
		if (start > last) out.push({ t: text.slice(last, start), hl: false })
		out.push({ t: m[2], hl: true })
		last = start + m[2].length
		if (m[0].length == 0) re.lastIndex++
		m = re.exec(text)
	}
	if (last < text.length) out.push({ t: text.slice(last), hl: false })
	return out.length > 0 ? out : [{ t: text, hl: false }]
}

/** 单词音标补斜杠(已经带 / 或 [ 的不动) */
export function wrapIpa(p: string): string {
	const t = p.trim()
	if (t == '') return ''
	return /^[\/\[]/.test(t) ? t : '/' + t + '/'
}
