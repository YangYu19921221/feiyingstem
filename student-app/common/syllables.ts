/**
 * 单词按音节上色、音标按音节分块。和网页版两个组件同一套规则:
 * - wordSegments  ← frontend/src/components/ColoredWord.tsx(syllables 字段 "coun#try" / "look at" 定分段,字符取自 word)
 *   颜色按网页分类卡 / 听写的换法(classify.css .eh-cl-bigword:橙 → 蓝 → 绿 → 金,第 5 个起再从橙开始)
 * - ipaSyllables  ← frontend/src/components/ColoredPhonetic.tsx(一个音节一块底色,元音大而深、辅音小而浅,重音标在左上)
 * 这两个在网页上是组件不是纯逻辑文件,所以没走 check-shared 的副本核对;改了网页那边要回来对一下。
 */

export type Segment = { text: string; color: string }

/** 网页 SYLLABLE_COLORS 六个(orange / sky / emerald / violet / rose / amber)在学习页上换成的颜色 */
const SYL_COLORS = ['#E2541A', '#1585C2', '#23934A', '#B8860B', '#E2541A', '#1585C2']
export const WORD_INK = '#2B2118'

function isLetter(ch: string): boolean {
	return /[a-zA-Z]/.test(ch)
}

/** 没有 syllables 时整词一段、深色字(网页 ColoredWord 不上色) */
export function wordSegments(word: string, syllables: string | null): Segment[] {
	if (syllables == null || syllables === '') return [{ text: word, color: WORD_INK }]
	const groups = syllables.split(' ')
	const out: Segment[] = []
	let colorIndex = 0
	let cursor = 0
	for (let gi = 0; gi < groups.length; gi++) {
		if (gi > 0) {
			if (cursor < word.length && word[cursor] === ' ') cursor++
			out.push({ text: ' ', color: WORD_INK })
		}
		const group = groups[gi]
		const parts = group.indexOf('#') >= 0 ? group.split('#') : [group]
		const isLastGroup = gi === groups.length - 1
		for (let pi = 0; pi < parts.length; pi++) {
			const color = SYL_COLORS[colorIndex % SYL_COLORS.length]
			colorIndex++
			const isLastPart = pi === parts.length - 1
			let end = cursor + parts[pi].length
			if (isLastPart && isLastGroup) {
				end = word.length
			} else {
				while (end < word.length && word[end] !== ' ' && !isLetter(word[end])) end++
			}
			const slice = word.slice(cursor, end)
			cursor = end
			if (slice !== '') out.push({ text: slice, color })
		}
	}
	return out
}

// ---------- 音标 ----------
const DIPHTHONGS = ['aɪə', 'aʊə', 'aɪ', 'eɪ', 'ɔɪ', 'aʊ', 'əʊ', 'ɪə', 'eə', 'ʊə', 'oʊ']
const AFFRICATES = ['tʃ', 'dʒ', 'ʤ', 'ʧ', 'ts', 'dz']
const LONG_VOWELS = ['iː', 'uː', 'ɑː', 'ɔː', 'ɜː', 'əː', 'eː', 'oː']
const MULTI: string[] = [...DIPHTHONGS, ...LONG_VOWELS, ...AFFRICATES].sort((a, b) => b.length - a.length)
const VOWELS = new Set<string>(['æ', 'ɪ', 'ʊ', 'ɒ', 'ʌ', 'ə', 'ɛ', 'ɔ', 'i', 'u', 'e', 'o', 'a', 'ɑ', 'ɜ', 'ɐ'])
const CONSONANTS = new Set<string>(['p', 'b', 't', 'd', 'k', 'g', 'f', 'v', 'θ', 'ð', 's', 'z', 'ʃ', 'ʒ', 'h', 'ɹ',
	'm', 'n', 'ŋ', 'l', 'r', 'w', 'j', 'x', 'ɡ', 'ɾ', 'ʔ', 'ɫ'])

type PType = 'vowel' | 'consonant' | 'stress' | 'delimiter' | 'space'
export type Phoneme = { text: string; vowel: boolean }
export type IpaSyllable = {
	phonemes: Phoneme[]
	stress: 'none' | 'primary' | 'secondary'
	/** 第几块(定颜色) */
	tone: IpaTone
}
export type IpaTone = { bg: string; stressBg: string; border: string; vowel: string; cons: string }

/** 网页 Tailwind 那六组(-50 底 / -200 边 / -600 元音 / -400 辅音 / -100 重读底) */
const IPA_TONES: IpaTone[] = [
	{ bg: '#FFF7ED', stressBg: '#FFEDD5', border: '#FED7AA', vowel: '#EA580C', cons: '#FB923C' },
	{ bg: '#F0F9FF', stressBg: '#E0F2FE', border: '#BAE6FD', vowel: '#0284C7', cons: '#38BDF8' },
	{ bg: '#ECFDF5', stressBg: '#D1FAE5', border: '#A7F3D0', vowel: '#059669', cons: '#34D399' },
	{ bg: '#F5F3FF', stressBg: '#EDE9FE', border: '#DDD6FE', vowel: '#7C3AED', cons: '#A78BFA' },
	{ bg: '#FFF1F2', stressBg: '#FFE4E6', border: '#FECDD3', vowel: '#E11D48', cons: '#FB7185' },
	{ bg: '#FFFBEB', stressBg: '#FEF3C7', border: '#FDE68A', vowel: '#D97706', cons: '#FBBF24' },
]

function classify(text: string): PType {
	if (text.length > 1) {
		for (const ch of Array.from(text)) if (VOWELS.has(ch)) return 'vowel'
		return 'consonant'
	}
	if (VOWELS.has(text)) return 'vowel'
	if (CONSONANTS.has(text)) return 'consonant'
	if (text === 'ˈ' || text === 'ˌ') return 'stress'
	if (text === '/' || text === '[' || text === ']' || text === '(' || text === ')') return 'delimiter'
	if (text === ' ' || text === '.' || text === '-') return 'space'
	return 'consonant'
}

export function ipaSyllables(phonetic: string | null): IpaSyllable[] {
	if (phonetic == null || phonetic === '') return []
	const chars = Array.from(phonetic)
	const ps: { text: string; type: PType }[] = []
	let i = 0
	while (i < chars.length) {
		const rest = chars.slice(i).join('')
		let hit = ''
		for (const mp of MULTI) {
			if (rest.startsWith(mp)) { hit = mp; break }
		}
		if (hit !== '') {
			ps.push({ text: hit, type: classify(hit) })
			i += Array.from(hit).length
		} else {
			ps.push({ text: chars[i], type: classify(chars[i]) })
			i++
		}
	}
	const raw: { phonemes: { text: string; type: PType }[]; stress: 'none' | 'primary' | 'secondary' }[] = []
	let cur: { text: string; type: PType }[] = []
	let stress: 'none' | 'primary' | 'secondary' = 'none'
	for (const p of ps) {
		if (p.type === 'delimiter') continue
		if (p.type === 'space') {
			if (cur.length > 0) { raw.push({ phonemes: cur, stress }); cur = []; stress = 'none' }
			continue
		}
		if (p.type === 'stress') {
			if (cur.length > 0) { raw.push({ phonemes: cur, stress }); cur = [] }
			stress = p.text === 'ˌ' ? 'secondary' : 'primary'
			continue
		}
		if (p.type === 'vowel') {
			let hasVowel = false
			for (const x of cur) if (x.type === 'vowel') hasVowel = true
			if (hasVowel) {
				const lastC = cur.length > 0 && cur[cur.length - 1].type === 'consonant' ? cur.pop() : null
				if (cur.length > 0) { raw.push({ phonemes: cur, stress }); stress = 'none' }
				cur = lastC != null ? [lastC] : []
			}
		}
		cur.push(p)
	}
	if (cur.length > 0) raw.push({ phonemes: cur, stress })
	return raw.map((s, si) => ({
		phonemes: s.phonemes.map(p => ({ text: p.text, vowel: p.type === 'vowel' })),
		stress: s.stress,
		tone: IPA_TONES[si % IPA_TONES.length],
	}))
}
