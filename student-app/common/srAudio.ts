/**
 * 句子背诵 / 阅读用的「放完才往下」的发音播放器(网页 hooks/useAudio 的 playAudio / playAudioLoop 返回 Promise,放完才 resolve;
 * App 的 common/audio.ts 只有「放一遍 / 循环」没有放完的回调,跟读整篇和听读要等放完,所以这里另写一份)。
 *
 * - 声音和 common/audio.ts 同一个后端 Edge TTS 英式女声(ttsUrl 同一个地址),失败就安静,不用系统自带的声音顶。
 * - 任何一次新的播放 / srStop 都会让上一次作废: 上一次的 Promise 会马上 resolve(调用方自己用 token 判断还要不要往下走),
 *   所以「换一句」「点暂停」「离开页面」都不会让 await 的循环悬着。
 * - 开始放之前先把 common/audio.ts 那个播放器停掉(全 App 同一时刻只响一个声音)。
 * - iOS 的播放器直接放网络地址要服务器支持按段取(Range),发音接口不支持,所以 App 上先下载到本机再放(和 audio.ts 一样)。
 */
import { ttsUrl, stop as stopWordAudio } from './audio'

/** playing: 真在出声(听读页「正在放,认真听 / 轮到你,跟着读一遍」那个小标签用) */
export const srSound = reactive({ playing: false })

let ctx: InnerAudioContext | null = null
let token = 0
let wired = false
let onEnd: (() => void) | null = null
let onFail: (() => void) | null = null
let onStart: (() => void) | null = null
let pendingDone: (() => void) | null = null
let sleepTimer = 0
let sleepDone: (() => void) | null = null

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

/** 监听挂在第一次设了 src 之后(和 audio.ts 一样) */
function wire(c: InnerAudioContext): void {
	if (wired) return
	wired = true
	c.onEnded(() => { const f = onEnd; if (f != null) f() })
	c.onError(() => { const f = onFail; if (f != null) f() })
	c.onPlay(() => { const f = onStart; if (f != null) f() })
}

// #ifdef APP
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
		// 文件名一定要自己给(和 audio.ts 同一个理由),前缀和 audio.ts 的分开,两边的缓存互不覆盖
		filePath: uni.env.CACHE_PATH + 'eh-sr-' + nameOf(url) + '.mp3',
		success: (res: DownloadFileSuccess) => {
			if (res.statusCode != 200) { done(null); return }
			localFiles.set(url, res.tempFilePath)
			localOrder.push(url)
			if (localOrder.length > 80) { const old = localOrder.shift(); if (old != null) localFiles.delete(old) }
			done(res.tempFilePath)
		},
		fail: (_: DownloadFileFail) => { done(null) },
	})
}
// #endif

function clearSleep(): void {
	if (sleepTimer != 0) { clearTimeout(sleepTimer); sleepTimer = 0 }
	const f = sleepDone
	sleepDone = null
	if (f != null) f()
}

/** 新开一次顶层动作(放一句 / 循环 / 停): 让上一次作废,返回这一次的号 */
function startAction(): number {
	token++
	clearSleep()
	const f = pendingDone
	pendingDone = null
	srSound.playing = false
	if (ctx != null) { try { ctx!.stop() } catch (e) { /* 没在放 */ } }
	stopWordAudio()
	if (f != null) f()
	return token
}

/** 放一遍,放完(或失败)resolve。my 是这次动作的号,号对不上说明已经被顶掉 */
function playRaw(text: string, my: number): Promise<void> {
	return new Promise<void>((resolve) => {
		if (my !== token || text == '') { resolve(); return }
		const finish = () => {
			if (my !== token) return
			srSound.playing = false
			pendingDone = null
			resolve()
		}
		pendingDone = resolve
		onEnd = finish
		onFail = finish
		onStart = () => { if (my === token) srSound.playing = true }
		const c = player()
		const url = ttsUrl(text, null)
		const go = (src: string) => {
			if (my !== token) return
			c.src = src
			wire(c)
			try { c.playbackRate = 1 } catch (e) { /* 小程序老基础库没有 */ }
			c.play()
		}
		// #ifdef APP
		fetchLocal(url, (path: string | null) => {
			if (my !== token) return
			if (path == null) { finish(); return }
			go(path)
		})
		// #endif
		// #ifndef APP
		go(url)
		// #endif
	})
}

function sleep(ms: number, my: number): Promise<void> {
	return new Promise<void>((resolve) => {
		if (my !== token) { resolve(); return }
		sleepDone = resolve
		sleepTimer = setTimeout(() => {
			sleepTimer = 0
			sleepDone = null
			resolve()
		}, ms)
	})
}

/** 放一遍,放完 resolve(被顶掉 / 失败也 resolve) */
export function srPlayOnce(text: string): Promise<void> {
	const my = startAction()
	return playRaw(text, my)
}

/** 放 times 遍,每遍之间隔 gapMs(听读: 3 遍,隔 1.2 秒留给孩子跟着念);全放完或被顶掉才 resolve */
export async function srLoop(text: string, times: number, gapMs: number): Promise<void> {
	const my = startAction()
	for (let i = 0; i < times; i++) {
		if (my !== token) return
		await playRaw(text, my)
		if (my !== token) return
		if (i < times - 1) await sleep(gapMs, my)
	}
}

/** 停掉正在放的和排着的(换句、开始录音、离开页面都要调) */
export function srStop(): void {
	startAction()
}
