/**
 * 单词发音: 全 App 只有一个播放器(同一时刻只响一个声音,和网页 useAudio 的全局互斥一样)。
 * 声音只出后端 Edge TTS 英式女声(/pronunciation/edge-tts),取不到就安静,不用系统自带的声音顶替
 * (见记忆「TTS只许一个声音」: 变声比静音更伤)。
 *
 * - play(word, id, rate): 放一遍。带 word_id 区分一词多音(record 名词 / 动词),和网页同一个地址。
 * - loop(word, id, gapMs): 播完一遍(ended)隔 gapMs 再放,直到 stop()。长词组不会被固定间隔拦腰掐断。
 * - stop(): 停掉正在放的和排着的循环。换词、离开页面都要调。
 */
import { apiBase } from './env'

const TTS_VERSION = 5

let ctx: InnerAudioContext | null = null
/** 每次 play / loop / stop 都换一个号,旧的回调(ended、定时器)看到号对不上就不再动 */
let token = 0
let loopTimer = 0
let onEndedCb: (() => void) | null = null
let onErrorCb: (() => void) | null = null
let onPlayCb: (() => void) | null = null
let listening = false

export function ttsUrl(word: string, wordId: number | null): string {
	const w = encodeURIComponent(word)
	if (wordId != null) return `${apiBase()}/pronunciation/edge-tts?word_id=${wordId}&word=${w}&v=${TTS_VERSION}`
	return `${apiBase()}/pronunciation/edge-tts?word=${w}&v=${TTS_VERSION}`
}

function player(): InnerAudioContext {
	if (ctx == null) {
		// iPhone 静音键打开时也要出声(学习时家长常把手机调成静音)
		// #ifdef APP-IOS || MP-WEIXIN
		try { uni.setInnerAudioOption({ obeyMuteSwitch: false }) } catch (e) { /* 有的端没有这个设置 */ }
		// #endif
		ctx = uni.createInnerAudioContext()
	}
	return ctx!
}

/** 监听挂在第一次设了 src 之后(官方示例就是这个顺序) */
function listen(c: InnerAudioContext): void {
	if (!listening) {
		listening = true
		c.onEnded(() => { const f = onEndedCb; if (f != null) f() })
		c.onError(() => { const f = onErrorCb; if (f != null) f() })
		c.onPlay(() => { const f = onPlayCb; onPlayCb = null; if (f != null) f() })
	}
}

function clearLoop(): void {
	if (loopTimer !== 0) { clearTimeout(loopTimer); loopTimer = 0 }
}

/** audible: 真开始出声时(onPlay)回调一次,在放之前就挂好 */
function startOnce(src: string, rate: number, my: number, ended: (() => void) | null, audible: (() => void) | null = null): void {
	const c = player()
	onEndedCb = () => { if (my === token && ended != null) ended() }
	onErrorCb = () => { if (my === token && ended != null) ended() }
	onPlayCb = audible == null ? null : () => { if (my === token) audible() }
	try { c.stop() } catch (e) { /* 没在放 */ }
	// #ifdef APP
	fetchLocal(src, (path: string | null) => {
		if (my !== token) return
		if (path == null) { const f = onErrorCb; if (f != null) f(); return }
		begin(c, path, rate)
	})
	// #endif
	// #ifndef APP
	begin(c, src, rate)
	// #endif
}

function begin(c: InnerAudioContext, src: string, rate: number): void {
	c.src = src
	listen(c)
	try { c.playbackRate = rate } catch (e) { /* 小程序老基础库没有 */ }
	c.play()
}

/* App 上先把声音下载到本机再放(和网页 useAudio 先 fetch 成 blob 再放一样):
 * iOS 的播放器(AVPlayer)直接放网络地址要服务器支持按段取(Range),我们的发音接口不支持,
 * 一直卡在「等待」、两分钟后报错,一个声音都出不来。下载过的记住本机路径,同一个词再放不用再下。 */
// #ifdef APP
/** 地址 → 一串数字(当文件名用,同一个地址永远同一个名字) */
function nameOf(url: string): string {
	let h = 7
	for (let i = 0; i < url.length; i++) h = (h * 31 + (url.charCodeAt(i) ?? 0)) % 2147483647
	return Math.floor(h).toFixed(0) + '-' + url.length.toFixed(0)
}
const localFiles = new Map<string, string>()
const localOrder: string[] = []
function fetchLocal(url: string, done: (path: string | null) => void): void {
	const hit = localFiles.get(url)
	if (hit != null) { done(hit); return }
	uni.downloadFile({
		url: url,
		// 一定要自己给文件名: 不给的话安卓按地址最后一段存成同一个 cache/uni-download/edge-tts,
		// 下一个词的声音会覆盖上一个,记住的路径放出来就是别的词
		filePath: uni.env.CACHE_PATH + 'eh-tts-' + nameOf(url) + '.mp3',
		success: (res: DownloadFileSuccess) => {
			if (res.statusCode != 200) { done(null); return }
			localFiles.set(url, res.tempFilePath)
			localOrder.push(url)
			if (localOrder.length > 120) { const old = localOrder.shift(); if (old != null) localFiles.delete(old) }
			done(res.tempFilePath)
		},
		fail: (_: DownloadFileFail) => { done(null) },
	})
}
// #endif

export function play(word: string, wordId: number | null, rate: number = 1): void {
	if (word === '') return
	token++
	clearLoop()
	startOnce(ttsUrl(word, wordId), rate, token, null)
}

/** 放一遍,真出声了才回调 audible(过关检测的听音题按「真听到了几次」扣次数,没出声不扣) */
export function playCounted(word: string, wordId: number | null, rate: number, audible: () => void): void {
	if (word === '') return
	token++
	clearLoop()
	startOnce(ttsUrl(word, wordId), rate, token, null, audible)
}

/**
 * 只按 word_id 放(单元考试的听音写词: 地址里不带单词,不泄露答案,和网页同一个地址)。
 * audible: 真出声了回调一次(按这个数听了几次);ended: 放完或没放出来都回调(没先 audible 就是没放出来)
 */
export function playByIdCounted(wordId: number, audible: () => void, ended: () => void): void {
	token++
	clearLoop()
	startOnce(`${apiBase()}/pronunciation/edge-tts?word_id=${wordId}&v=${TTS_VERSION}`, 1, token, ended, audible)
}

/** 放 times 遍(Infinity = 一直放到 stop),每遍播完隔 gapMs */
export function loop(word: string, wordId: number | null, gapMs: number = 1000, times: number = Infinity, rate: number = 1): void {
	if (word === '') return
	token++
	clearLoop()
	const my = token
	const src = ttsUrl(word, wordId)
	let left = times
	const once = () => {
		if (my !== token) return
		left--
		startOnce(src, rate, my, () => {
			if (my !== token || left <= 0) return
			clearLoop()
			loopTimer = setTimeout(once, gapMs)
		})
	}
	once()
}

export function stop(): void {
	token++
	clearLoop()
	onEndedCb = null
	onErrorCb = null
	onPlayCb = null
	if (ctx != null) {
		try { ctx!.stop() } catch (e) { /* 没在放 */ }
	}
}
