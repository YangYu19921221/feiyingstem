/**
 * 网页版的地址 → App 里的页面。闯关地图、作业这些数据里带的是网页地址(/student/units/12/spelling),
 * 统一从这里换成 App 页面;还没搬过来的页面先进「还在做」那一页,写清楚是哪一页。
 *
 * 搬好一页就在 PORTED 里加一行(网页地址的规则 → App 页面路径)。
 * 网页靠 location.state 带过去的东西(作业 id、第几组…),App 里写成地址后面的参数:
 * go('/student/units/12/spelling?assignmentId=5&groupIndex=2&fromHomework=1'),参数原样接到 App 页面地址后面。
 */
type Rule = { test: RegExp; page: (m: RegExpMatchArray) => string }

const PORTED: Rule[] = [
	{ test: /^\/student\/(dashboard)?$/, page: (m: RegExpMatchArray): string => '/pages/main/main' },
	{ test: /^\/student\/(learn|play|me)$/, page: (m: RegExpMatchArray): string => '/pages/main/main?tab=' + m[1] },
	{ test: /^\/student\/units\/(\d+)\/(classify|flashcard)$/, page: (m: RegExpMatchArray): string => '/pages/classify/classify?unitId=' + m[1] },
	{ test: /^\/student\/books\/(\d+)\/units$/, page: (m: RegExpMatchArray): string => '/pages/units/book?bookId=' + m[1] },
	{ test: /^\/student\/books\/(\d+)\/progress$/, page: (m: RegExpMatchArray): string => '/pages/units/progress?bookId=' + m[1] },
	{ test: /^\/student\/homework$/, page: (m: RegExpMatchArray): string => '/pages/units/homework' },
	{ test: /^\/student\/assignments$/, page: (m: RegExpMatchArray): string => '/pages/units/assignments' },
	{ test: /^\/student\/memory-curve$/, page: (m: RegExpMatchArray): string => '/pages/review/memory-curve' },
	{ test: /^\/student\/mistake-book$/, page: (m: RegExpMatchArray): string => '/pages/review/mistake-book' },
	{ test: /^\/student\/mistake-challenge$/, page: (m: RegExpMatchArray): string => '/pages/review/mistake-challenge' },
	{ test: /^\/student\/units\/(\d+)\/(spelling|quiz|fillblank|dictation|sentencefill|read-aloud)$/, page: (m: RegExpMatchArray): string => '/pages/practice/' + m[2] + '?unitId=' + m[1] },
	{ test: /^\/student\/units\/(\d+)\/exam$/, page: (m: RegExpMatchArray): string => '/pages/exam/exam?unitId=' + m[1] },
	{ test: /^\/student\/exam\/result\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/exam/result?paperId=' + m[1] },
	{ test: /^\/student\/completion$/, page: (m: RegExpMatchArray): string => '/pages/practice/completion' },
	{ test: /^\/student\/phonetics$/, page: (m: RegExpMatchArray): string => '/pages/phonetics/hub' },
	{ test: /^\/student\/phonetics\/textbook$/, page: (m: RegExpMatchArray): string => '/pages/phonetics/lessons' },
	{ test: /^\/student\/phonetics\/textbook\/(\d+)\/(cards|fill|read)$/, page: (m: RegExpMatchArray): string => '/pages/phonetics/' + m[2] + '?lessonId=' + m[1] },
	{ test: /^\/student\/phonetics\/listening\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/phonetics/listening?setId=' + m[1] },
	{ test: /^\/student\/sentences$/, page: (m: RegExpMatchArray): string => '/pages/sentences/books' },
	{ test: /^\/student\/sentences\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/sentences/units?bookId=' + m[1] },
	{ test: /^\/student\/sentences\/(\d+)\/(\d+)\/learn$/, page: (m: RegExpMatchArray): string => '/pages/sentences/learn?bookId=' + m[1] + '&unitId=' + m[2] },
	{ test: /^\/student\/picture-book$/, page: (m: RegExpMatchArray): string => '/pages/picture-book/shelf' },
	{ test: /^\/student\/picture-books\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/picture-book/reader?bookId=' + m[1] },
	{ test: /^\/student\/reading$/, page: (m: RegExpMatchArray): string => '/pages/reading/list' },
	{ test: /^\/student\/reading\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/reading/practice?passageId=' + m[1] },
	{ test: /^\/student\/leaderboard$/, page: (m: RegExpMatchArray): string => '/pages/me/leaderboard' },
	{ test: /^\/student\/achievements$/, page: (m: RegExpMatchArray): string => '/pages/me/achievements' },
	{ test: /^\/student\/analytics$/, page: (m: RegExpMatchArray): string => '/pages/me/analytics' },
	{ test: /^\/student\/join-class$/, page: (m: RegExpMatchArray): string => '/pages/me/join-class' },
	// ?for=phonetic 原样接到后面(开通音标视频的那套文案和跳转)
	{ test: /^\/student\/pet$/, page: (m: RegExpMatchArray): string => '/pages/pet/pet' },
	// ?tab=history|stats 原样带过去
	{ test: /^\/student\/pet\/battle-hall$/, page: (m: RegExpMatchArray): string => '/pages/pet/hall' },
	{ test: /^\/student\/pet\/battle\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/pet/battle?id=' + m[1] },
	{ test: /^\/student\/pet\/heal$/, page: (m: RegExpMatchArray): string => '/pages/pet/heal' },
	{ test: /^\/subscription\/redeem$/, page: (m: RegExpMatchArray): string => '/pages/me/redeem' },
	{ test: /^\/student\/paper-quiz$/, page: (m: RegExpMatchArray): string => '/pages/tasks/paper-quiz' },
	{ test: /^\/student\/catchup$/, page: (m: RegExpMatchArray): string => '/pages/tasks/catchup' },
	{ test: /^\/student\/placement$/, page: (m: RegExpMatchArray): string => '/pages/tasks/placement' },
	{ test: /^\/student\/school-exams$/, page: (m: RegExpMatchArray): string => '/pages/tasks/school-exams' },
	{ test: /^\/student\/homework-check$/, page: (m: RegExpMatchArray): string => '/pages/tasks/homework-check' },
	{ test: /^\/student\/tutor$/, page: (m: RegExpMatchArray): string => '/pages/tutor/tutor' },
	{ test: /^\/student\/competition$/, page: (m: RegExpMatchArray): string => '/pages/practice/competition' },
	{ test: /^\/pk\/lobby$/, page: (m: RegExpMatchArray): string => '/pages/pk/lobby' },
	{ test: /^\/pk\/arena\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/pk/arena?id=' + m[1] },
	{ test: /^\/student\/live$/, page: (m: RegExpMatchArray): string => '/pages/live/home' },
	{ test: /^\/student\/handwriting$/, page: (m: RegExpMatchArray): string => '/pages/handwriting/hub' },
	{ test: /^\/student\/units\/(\d+)\/handwriting$/, page: (m: RegExpMatchArray): string => '/pages/handwriting/dictate?unitId=' + m[1] },
	{ test: /^\/student\/units\/(\d+)\/handwriting-sheet$/, page: (m: RegExpMatchArray): string => '/pages/handwriting/sheet?unitId=' + m[1] },
	{ test: /^\/student\/live\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/live/watch?id=' + m[1] },
	{ test: /^\/student\/materials\/(\d+)$/, page: (m: RegExpMatchArray): string => '/pages/live/material?id=' + m[1] },
]

/** 网页地址对应的中文名,「还在做」那一页上写 */
const NAMES: [RegExp, string][] = [
	[/^\/student\/units\/\d+\/(classify|flashcard)/, '分类记忆'],
	[/^\/student\/units\/\d+\/spelling/, '拼写练习'],
	[/^\/student\/units\/\d+\/dictation/, '听写练习'],
	[/^\/student\/units\/\d+\/fillblank/, '选词填空'],
	[/^\/student\/units\/\d+\/quiz/, '选择练习'],
	[/^\/student\/units\/\d+\/sentencefill/, '句子填空'],
	[/^\/student\/units\/\d+\/exam/, '单元测试'],
	[/^\/student\/units\/\d+\/read-aloud/, '例句跟读'],
	[/^\/student\/units\/\d+\/handwriting-sheet/, '默写纸'],
	[/^\/student\/units\/\d+\/handwriting/, '纸笔听写'],
	[/^\/student\/books\/\d+\/progress/, '书本进度'],
	[/^\/student\/books\/\d+/, '书本单元'],
	[/^\/student\/assignments/, '教材任务'],
	[/^\/student\/homework/, '我的作业'],
	[/^\/student\/memory-curve/, '记忆曲线'],
	[/^\/student\/mistake/, '错题本'],
	[/^\/student\/phonetics/, '音标'],
	[/^\/student\/sentences/, '句子背诵'],
	[/^\/student\/picture-book/, '绘本'],
	[/^\/student\/reading/, '阅读理解'],
	[/^\/student\/grammar/, '句子积木'],
	[/^\/student\/handwriting/, '纸笔听写'],
	[/^\/student\/competition/, '单词竞赛'],
	[/^\/student\/paper-quiz/, '今日小卷'],
	[/^\/student\/school-exams/, '学校考卷'],
	[/^\/student\/homework-check/, '作业批改'],
	[/^\/student\/tutor/, '问小鹰老师'],
	[/^\/student\/live/, '线上课堂'],
	[/^\/student\/catchup/, '查缺补漏'],
	[/^\/student\/pet/, '宠物'],
	[/^\/pk/, 'PK 对战'],
	[/^\/student\/leaderboard/, '排行榜'],
	[/^\/student\/achievements/, '成就'],
	[/^\/student\/analytics/, '学习数据'],
	[/^\/student\/join-class/, '加入班级'],
	[/^\/subscription\/redeem/, '兑换码'],
	[/^review$/, '今日复习'],
]

export function nameOf(route: string): string {
	for (const [re, name] of NAMES) {
		if (re.test(route)) return name
	}
	return '这一页'
}

/** 带参数才分得出的页面(网页一页里用 ?view= 切的「下一层」,App 里是单独一页) */
const QUERY_PAGES: [RegExp, string][] = [
	[/^\/student\/pet\?view=catalog/, '/pages/pet/catalog'],
	[/^\/student\/pet\?view=rank/, '/pages/pet/rank'],
]

export function pageFor(route: string): string {
	for (const [re, page] of QUERY_PAGES) {
		if (re.test(route)) return page
	}
	const qi = route.indexOf('?')
	const pathOnly = qi >= 0 ? route.substring(0, qi) : route
	const extra = qi >= 0 ? route.substring(qi + 1) : ''
	for (const r of PORTED) {
		const m = pathOnly.match(r.test)
		if (m != null) {
			const page = r.page(m)
			if (extra === '') return page
			return page + (page.indexOf('?') >= 0 ? '&' : '?') + extra
		}
	}
	return '/pages/soon/soon?name=' + encodeURIComponent(nameOf(pathOnly))
}

/** 这个网页地址在 App 里有没有页面了(还没搬的会进「还在做」那一页) */
export function isPorted(route: string): boolean {
	return pageFor(route).indexOf('/pages/soon/soon') !== 0
}

/** 打开网页版地址对应的 App 页面 */
export function go(route: string): void {
	const url = pageFor(route)
	// 首页(四个 tab)只留一份: 从子页面回首页某一格时把页面栈清掉,不再叠一个首页
	if (url.indexOf('/pages/main/main') === 0) { uni.reLaunch({ url: url }); return }
	uni.navigateTo({ url: url })
}

export function back(): void {
	const pages = getCurrentPages()
	if (pages.length > 1) uni.navigateBack({})
	else uni.reLaunch({ url: '/pages/main/main' })
}
