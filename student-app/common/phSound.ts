/**
 * 音标页面的声音: 单词发音(后端 Edge TTS 同一个声音)、48 个音标本身的声音(静态 mp3,/phonemes/*.mp3)、
 * 老师指定的发音(raw=1 逐字合成)、听力每题的读音(要登录头)、读音标的录音回放(要登录头)。
 * 全 App 同一时刻只响一个声音: 放之前先停 audio.ts 那个播放器。
 *
 * 和网页 useAudio 一样的规矩:
 * - 取不到就安静,不用系统自带的声音顶(记忆「TTS只许一个声音」)。
 * - App 上先下载到本机再放(iOS 的播放器直接放网络地址要服务器支持按段取,我们的发音接口不支持);
 *   下载时自己给文件名,同一个地址永远同一个文件,放过的记住本机路径。
 * - sound.key 是「现在在放哪一个」的标记(页面用它让对应的喇叭亮、转),sound.playing 是有没有在出声。
 */
import { apiBase, asset } from './env'
import { getToken } from './auth'
import { ttsUrl, stop as stopWord } from './audio'
import { phonemeAudioUrl } from './phIpa'

export const sound = reactive({ playing: false, key: '', failed: false })

let ctx: InnerAudioContext | null = null
let token = 0
let bound = false
/** 这一次放完(放完 / 出错)要做的事,只对当次有效 */
let endCb: (() => void) | null = null
const localFiles = new Map<string, string>()

function nameOf(url: string): string {
	let h = 7
	for (let i = 0; i < url.length; i++) h = (h * 31 + (url.charCodeAt(i) ?? 0)) % 2147483647
	return Math.floor(h).toFixed(0) + '-' + url.length.toFixed(0)
}

function player(): InnerAudioContext {
	if (ctx == null) {
		// iPhone 静音键打开时也要出声
		// #ifdef APP-IOS || MP-WEIXIN
		try { uni.setInnerAudioOption({ obeyMuteSwitch: false }) } catch (e) { /* 有的端没有这个设置 */ }
		// #endif
		ctx = uni.createInnerAudioContext()
	}
	return ctx!
}

function fireEnd(): void {
	const f = endCb
	endCb = null
	if (f != null) f()
}

function bind(c: InnerAudioContext): void {
	if (bound) return
	bound = true
	c.onPlay(() => { sound.playing = true })
	c.onEnded(() => { sound.playing = false; sound.key = ''; fireEnd() })
	c.onError(() => { sound.playing = false; sound.key = ''; sound.failed = true; fireEnd() })
	c.onStop(() => { sound.playing = false })
}

/** 下载到本机(App)再回调本机路径;失败回调 null */
function fetchLocal(url: string, authed: boolean, done: (path: string | null) => void): void {
	const hit = localFiles.get(url)
	if (hit != null) { done(hit); return }
	const header: any = {}
	if (authed) header['Authorization'] = 'Bearer ' + getToken()
	uni.downloadFile({
		url: url,
		header: header,
		// 一定要自己给文件名: 不给的话下一个声音会覆盖上一个
		filePath: uni.env.CACHE_PATH + 'eh-ph-' + nameOf(url) + '.mp3',
		success: (res: DownloadFileSuccess) => {
			if (res.statusCode != 200) { done(null); return }
			// 登录接口的声音每个孩子不一样(听力每题读音带登录头),只在本次打开期间记住
			localFiles.set(url, res.tempFilePath)
			done(res.tempFilePath)
		},
		fail: (_: DownloadFileFail) => { done(null) },
	})
}

function start(url: string, key: string, authed: boolean, rate: number, done: (() => void) | null = null): void {
	stopWord()
	token++
	const my = token
	const c = player()
	bind(c)
	endCb = done
	try { c.stop() } catch (e) { /* 没在放 */ }
	sound.key = key
	sound.playing = false
	sound.failed = false
	// #ifdef APP
	// 打进安装包的(音标键的声音,见 env.asset)本来就在本机,直接放
	if (url.startsWith('/static/')) {
		c.src = url
		try { c.playbackRate = rate } catch (e) { /* 老基础库没有 */ }
		c.play()
		return
	}
	fetchLocal(url, authed, (path: string | null) => {
		if (my !== token) return
		if (path == null) { sound.key = ''; sound.failed = true; fireEnd(); return }
		c.src = path
		try { c.playbackRate = rate } catch (e) { /* 老基础库没有 */ }
		c.play()
	})
	// #endif
	// #ifndef APP
	c.src = url
	try { c.playbackRate = rate } catch (e) { /* 老基础库没有 */ }
	c.play()
	// #endif
}

/** 一个单词的发音(带 word_id 区分一词多音) */
export function playWordSound(word: string, wordId: number | null, key: string = '', rate: number = 1, done: (() => void) | null = null): void {
	if (word === '') { if (done != null) done(); return }
	start(ttsUrl(word, wordId), key, false, rate, done)
}

/** 老师指定的发音(逐字合成这段文字,cede → seed),和网页 rawTtsUrl 同一个地址 */
export function playRawSound(text: string, key: string = '', done: (() => void) | null = null): void {
	if (text === '') { if (done != null) done(); return }
	start(apiBase() + '/pronunciation/edge-tts?raw=1&word=' + encodeURIComponent(text), key, false, 1, done)
}

/** 音标键的声音(静态 mp3,从线上 / 本机 8023 取) */
export function playPhonemeSound(k: string): void {
	const p = phonemeAudioUrl(k)
	if (p == null) return
	start(asset(p), 'ph:' + k, false, 1)
}

/** 要登录头才能取的声音(听力每题的读音、读音标的录音回放) */
export function playAuthedSound(url: string, key: string = '', done: (() => void) | null = null): void {
	start(url, key, true, 1, done)
}

/** 本机文件(孩子刚录的音): 不用下载,直接放 */
export function playLocalSound(path: string, key: string = '', done: (() => void) | null = null): void {
	stopWord()
	token++
	const c = player()
	bind(c)
	endCb = done
	try { c.stop() } catch (e) { /* 没在放 */ }
	sound.key = key
	sound.playing = false
	c.src = path
	c.play()
}

export function stopSound(): void {
	token++
	endCb = null
	sound.playing = false
	sound.key = ''
	if (ctx != null) {
		try { ctx!.stop() } catch (e) { /* 没在放 */ }
	}
}

/** 键盘一打开就把 48 个音都取回来(点键时马上有声音),一次取 4 个,别把网络占满 */
export function preloadPhonemes(keys: string[]): void {
	// #ifdef APP
	const urls: string[] = []
	for (const k of keys) {
		const p = phonemeAudioUrl(k)
		if (p == null) continue
		const u = asset(p)
		if (!u.startsWith('/static/')) urls.push(u)
	}
	let next = 0
	const worker = (): void => {
		if (next >= urls.length) return
		const u = urls[next]
		next++
		fetchLocal(u, false, (_: string | null) => { worker() })
	}
	for (let i = 0; i < 4; i++) worker()
	// #endif
}

/** 提前把一批要登录头才能取的读音(听力一页的每题)下到本机,点喇叭不用等;一次取 3 个 */
export function preloadAuthed(urls: string[]): void {
	// #ifdef APP
	let next = 0
	const worker = (): void => {
		if (next >= urls.length) return
		const u = urls[next]
		next++
		fetchLocal(u, true, (_: string | null) => { worker() })
	}
	for (let i = 0; i < 3; i++) worker()
	// #endif
}
