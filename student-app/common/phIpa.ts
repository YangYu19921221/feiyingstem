/**
 * 音标页面共用的小工具: 键盘上有哪些键、每个音的声音地址、答案格起始状态、按账号记的偏好、时间显示。
 * 音素表本身(PHONEME_GROUPS / isVowel / segmentIpa)在 common/ipaPhonemes.ts(网页版的副本,规则真源在网页)。
 */
import { PHONEME_GROUPS, STRESS_MARK, isVowel, phonemeAudioUrl, segmentIpa } from './ipaPhonemes'
import { getUser } from './auth'

/** 每个音标单独的发音文件地址(/phonemes/xx.mp3?v=2,网页 public 目录里的静态文件,用 asset() 取);没有的返回 null */
export { phonemeAudioUrl }

export type PhKey = { k: string; group: string }

/** 键盘上的键(重音符不放: 题目里已经印好)= 辅音 28 个 + 元音 21 个,每行 7 个正好排满 */
function buildKeys(): PhKey[] {
	const out: PhKey[] = []
	for (const g of PHONEME_GROUPS) {
		for (const k of g.keys) {
			if (k !== STRESS_MARK) out.push({ k: k, group: g.label })
		}
	}
	return out
}
export const ALL_KEYS: PhKey[] = buildKeys()
export const CONSONANT_KEYS: PhKey[] = ALL_KEYS.filter((x: PhKey): boolean => !isVowel(x.k))
export const VOWEL_KEYS: PhKey[] = ALL_KEYS.filter((x: PhKey): boolean => isVowel(x.k))

export { STRESS_MARK, isVowel }

/** 一道题的起始格子: 重音格印好 ˈ 且不可编辑,其余全空 */
export function initialSlots(slotCount: number, stressAt: number[] | null): { slots: (string | null)[]; editable: number[] } {
	const stress: number[] = stressAt != null ? stressAt : []
	const slots: (string | null)[] = []
	const editable: number[] = []
	for (let i = 0; i < slotCount; i++) {
		if (stress.indexOf(i) >= 0) {
			slots.push(STRESS_MARK)
		} else {
			slots.push(null)
			editable.push(i)
		}
	}
	return { slots: slots, editable: editable }
}

/** 一个音素是辅音还是元音(给颜色用): v 元音橙 / c 辅音蓝 / o 其他灰 */
export function phonemeKind(p: string): string {
	if (p === STRESS_MARK) return 'o'
	return isVowel(p) ? 'v' : 'c'
}

// ---------------- 按账号记的偏好(一台平板几个孩子轮着用,不共用一个键) ----------------

function uid(): string {
	const u = getUser()
	return u != null ? String(u.id) : 'anon'
}

/** 读偏好;从没存过返回 null(存过的空串也是存过) */
export function readPref(name: string): string | null {
	const v = uni.getStorageSync('ph.' + name + '.' + uid())
	if (typeof v !== 'string' || v === '') return null
	return v.substring(1)
}
export function savePref(name: string, value: string): void {
	// 前面加一个字符,这样「存过的空串」和「没存过」分得开
	uni.setStorageSync('ph.' + name + '.' + uid(), 'v' + value)
}

// ---------------- 显示 ----------------

/** 秒 → 3:20 */
export function fmtClock(sec: number): string {
	const s = Math.max(0, Math.floor(sec))
	const r = s % 60
	return Math.floor(s / 60) + ':' + (r < 10 ? '0' : '') + r
}

export function formatDuration(sec: number | null): string {
	if (sec == null || sec <= 0) return ''
	const m = Math.floor(sec / 60)
	const s = Math.round(sec % 60)
	return m + ':' + (s < 10 ? '0' : '') + s
}

/** 「我看到了几成」(0~1): 按看到过的最远处算,不是累计时长;视频时长没记下来就不显示(返回 0) */
export function watchedFrac(dur: number | null, maxPos: number): number {
	const d = dur != null ? dur : 0
	if (d <= 0 || !(maxPos > 0)) return 0
	return Math.min(1, maxPos / d)
}

/** 彩色音标的一段: kind = vowel 元音橙 / consonant 辅音蓝 / other 灰(重音符、括号) */
export type PhSeg = { text: string; kind: string }

/** 网页 PpIpa: tokens(判分接口下发的音素数组)有就按音素上色;只有一串字(老师填的 [bæd])就按位置切段上色,不改写法 */
export function ipaSegs(tokens: string[] | null, text: string | null): PhSeg[] {
	const out: PhSeg[] = []
	if (tokens != null) {
		for (const t of tokens) {
			out.push({ text: t, kind: t === STRESS_MARK ? 'other' : (isVowel(t) ? 'vowel' : 'consonant') })
		}
		return out
	}
	if (text == null || text === '') return out
	for (const sg of segmentIpa(text)) {
		out.push({ text: sg.text, kind: sg.text === STRESS_MARK ? 'other' : sg.kind })
	}
	return out
}

// ---------------- 「音标怎么打」演示: 第一次打开键盘自动放一遍,按账号记已看 ----------------

/** 页面上: const { showHowTo, checkFirst, closeHowTo } = useHowTo();键盘的「怎么打?」发 help 事件时页面把 showHowTo 设 true */
export function useHowTo(): { showHowTo: Ref<boolean>; checkFirst: () => void; closeHowTo: () => void } {
	const showHowTo = ref(false)
	function checkFirst(): void {
		if (readPref('ipa_howto_seen') == null) showHowTo.value = true
	}
	function closeHowTo(): void {
		savePref('ipa_howto_seen', '1')
		showHowTo.value = false
	}
	return { showHowTo: showHowTo, checkFirst: checkFirst, closeHowTo: closeHowTo }
}
