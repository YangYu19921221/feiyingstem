/**
 * 宠物对战的音效(网页 frontend/src/utils/battleSfx.ts)。
 * 网页是在浏览器里用 Web Audio 现合成的,App 上没有 Web Audio,所以把网页那 27 个声音原样录成了文件:
 * static/sfx/battle/*.mp3(由网页的合成代码在浏览器里离线渲染出来,整体音量 ×2,好让手机外放听得见;
 * 声音之间的大小关系和网页一样)。网页改了某个声音的合成参数,要重新录一遍。
 *
 * 规矩和网页一样:
 * - 开关按设备记(本机存储 pet_battle_sfx_muted),默认开。对战页顶栏右上角有开关。
 * - 只管音效。单词发音仍走 common/audio.ts(Edge TTS 那一个声音),两边各用各的播放器,互不打断。
 * - App 不用「点过屏幕才解锁」那一步。
 */

export const SFX_NAMES: string[] = [
	'tap', 'arm', 'ready', 'whoosh', 'shot', 'hit', 'hitHeavy', 'backfire', 'cutin', 'charge',
	'zap', 'roar', 'splash', 'shimmer', 'swish', 'ko', 'correct', 'wrong', 'tick', 'beep', 'go',
	'victory', 'defeat', 'draw', 'enter', 'switch', 'guard',
]

const MUTE_KEY = 'pet_battle_sfx_muted'

/** 同一个声音最多同时响两份(一回合里两记普通攻击挨得很近) */
const COPIES = 2

type Slot = { ctx: InnerAudioContext; busy: boolean; at: number }

const pool = new Map<string, Slot[]>()
let muted = readMuted()
let optionSet = false

function readMuted(): boolean {
	try {
		const v = uni.getStorageSync(MUTE_KEY)
		return v == '1'
	} catch (e) {
		return false
	}
}

export function isBattleSfxMuted(): boolean {
	return muted
}

export function setBattleSfxMuted(value: boolean): void {
	muted = value
	try { uni.setStorageSync(MUTE_KEY, value ? '1' : '0') } catch (e) { /* 存不了就只在这次打开期间生效 */ }
	if (value) stopAll()
}

function newSlot(name: string): Slot {
	if (!optionSet) {
		optionSet = true
		// iPhone 静音键打开时也要出声(和单词发音同一个设置)
		// #ifdef APP-IOS || MP-WEIXIN
		try { uni.setInnerAudioOption({ obeyMuteSwitch: false }) } catch (e) { /* 有的端没有这个设置 */ }
		// #endif
	}
	const c = uni.createInnerAudioContext()
	c.src = '/static/sfx/battle/' + name + '.mp3'
	c.autoplay = false
	const slot: Slot = { ctx: c, busy: false, at: 0 }
	c.onEnded(() => { slot.busy = false })
	c.onError(() => { slot.busy = false })
	c.onStop(() => { slot.busy = false })
	return slot
}

/** 进对战页时调一次: 把常用的声音先建好(第一次响就不会慢半拍) */
export function preloadBattleSfx(): void {
	for (const n of SFX_NAMES) {
		if (!pool.has(n)) pool.set(n, [newSlot(n)])
	}
}

/** 现在响一声。静音 / 播放器出错时什么都不做 */
export function playBattleSfx(name: string): void {
	if (muted) return
	if (SFX_NAMES.indexOf(name) < 0) return
	try {
		let found = pool.get(name)
		if (found == null) {
			found = [newSlot(name)]
			pool.set(name, found!)
		}
		const slots = found!
		let free = -1
		for (let i = 0; i < slots.length; i++) {
			if (!slots[i].busy) { free = i; break }
		}
		if (free < 0 && slots.length < COPIES) {
			slots.push(newSlot(name))
			free = slots.length - 1
		}
		if (free < 0) {
			// 都在响: 停掉最早开始的那份重新放
			free = 0
			for (let i = 1; i < slots.length; i++) if (slots[i].at < slots[free].at) free = i
			slots[free].ctx.stop()
		}
		const slot = slots[free]
		slot.busy = true
		slot.at = Date.now()
		slot.ctx.seek(0)
		slot.ctx.play()
	} catch (e) {
		/* 放不出来不影响对战 */
	}
}

function stopAll(): void {
	for (const n of SFX_NAMES) {
		const slots = pool.get(n)
		if (slots == null) continue
		for (const s of slots) {
			try { if (s.busy) s.ctx.stop() } catch (e) { /* 已经停了 */ }
			s.busy = false
		}
	}
}

/** 离开对战页时调: 播放器都销毁掉 */
export function releaseBattleSfx(): void {
	for (const n of SFX_NAMES) {
		const slots = pool.get(n)
		if (slots == null) continue
		for (const s of slots) {
			try { s.ctx.destroy() } catch (e) { /* 已经没了 */ }
		}
	}
	pool.clear()
}
