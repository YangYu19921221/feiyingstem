/**
 * 宠物包(pe)共用的小工具。全部照网页抄:
 * - 心情文案 / 事件文案 / 事件时间: frontend/src/pages/PetPage.tsx
 * - 属性中文名和图标: frontend/src/utils/typeEffectiveness.ts
 * - 没场数时的那句话: frontend/src/utils/battleTickets.ts(规则真源 backend/app/services/battle_tickets.py)
 */
import { getPetDefinition, PetSpeciesDefinition } from '@/common/petSpecies'
import { thousands, num } from '@/common/mhText'

export const FEED_COST = 5

export const TYPE_NAMES: Record<string, string> = {
	normal: '普通', fire: '火', water: '水', grass: '草', electric: '电', ice: '冰',
	fighting: '格斗', poison: '毒', ground: '地面', flying: '飞行', psychic: '超能力', bug: '虫',
	rock: '岩石', ghost: '幽灵', dragon: '龙', dark: '恶', steel: '钢', fairy: '妖精',
}

export const TYPE_ICONS: Record<string, string> = {
	normal: '⚪', fire: '🔥', water: '💧', grass: '🌱', electric: '⚡', ice: '❄️',
	fighting: '🥊', poison: '☠️', ground: '🏔️', flying: '🦅', psychic: '🔮', bug: '🐛',
	rock: '🪨', ghost: '👻', dragon: '🐉', dark: '🌑', steel: '⚙️', fairy: '🧚',
}

export function typeName(t: string): string {
	const v = TYPE_NAMES[t]
	return v != null ? v : t
}
export function typeIcon(t: string): string {
	const v = TYPE_ICONS[t]
	return v != null ? v : ''
}

export type Mood = { emoji: string; text: string }

const PET_MOODS: Record<string, Mood[]> = {
	sparkhog: [{ emoji: '⚡', text: '蒲蒲猬的绒球没电了，要充一充' }, { emoji: '⚡', text: '噼啪~状态还行' }, { emoji: '⚡', text: '绒球噼里啪啦全亮啦！' }],
	alpaca: [{ emoji: '☁️', text: '绒绒驼窝在毛里打盹' }, { emoji: '☁️', text: '软绵绵~心情不错' }, { emoji: '✨', text: '毛里的星星都在闪！' }],
	leafkoala: [{ emoji: '🌱', text: '叶团团抱着树枝在晒太阳' }, { emoji: '🌱', text: '叶子耳朵竖起来了' }, { emoji: '🌿', text: '叶子哗啦啦，活力满满！' }],
	emberham: [{ emoji: '🔥', text: '火芯仔的耳朵火苗变小了' }, { emoji: '🔥', text: '嗯，小火苗还旺' }, { emoji: '🔥', text: '火苗烧得旺旺的！' }],
	narwhee: [{ emoji: '💧', text: '小螺鲸在慢慢漂着休息' }, { emoji: '💧', text: '咕噜~还可以' }, { emoji: '💧', text: '螺旋角亮闪闪，游起来啦！' }],
	melopuff: [{ emoji: '🎵', text: '音团团在休息嗓子' }, { emoji: '🎵', text: '哼~心情还行' }, { emoji: '🎶', text: '要唱歌给你听！' }],
	cat: [{ emoji: '😺', text: '小猫正在休息，稍后再玩' }, { emoji: '😺', text: '喵~还不错' }, { emoji: '😸', text: '呼噜呼噜~超开心！' }],
	dog: [{ emoji: '🐶', text: '小狗正在补充能量' }, { emoji: '🐶', text: '汪汪！心情不错' }, { emoji: '🦮', text: '汪汪汪！超级开心！' }],
	rabbit: [{ emoji: '🐰', text: '小兔正在休息' }, { emoji: '🐰', text: '蹦蹦~还可以' }, { emoji: '🐰', text: '蹦蹦跳跳~太开心了！' }],
	dragon: [{ emoji: '🐉', text: '小龙正在积蓄力量' }, { emoji: '🐉', text: '嗯，状态还行' }, { emoji: '🔥', text: '火焰全开！状态极佳！' }],
	book_fox: [{ emoji: '🦊', text: '小狐正在休息，稍后再读' }, { emoji: '🦊', text: '嗯，今天状态不错' }, { emoji: '📚', text: '知识满满，一起看书吧！' }],
	paper_owl: [{ emoji: '🦉', text: '咕咕正在整理羽毛' }, { emoji: '🦉', text: '咕咕，继续用功' }, { emoji: '🎓', text: '满腹经纶，带你一起学！' }],
	word_turtle: [{ emoji: '🐢', text: '小龟正在慢慢恢复能量' }, { emoji: '🐢', text: '稳稳前行，状态可以' }, { emoji: '📖', text: '一步一字，厚积薄发' }],
}

export function getPetMood(species: string, happiness: number, hunger: number): Mood {
	const d = getPetDefinition(species)
	let moods = PET_MOODS[species]
	if (moods == null) {
		moods = [
			{ emoji: '😢', text: d.stages[1].name + '有点没精神' },
			{ emoji: d.emoji, text: '状态不错，继续成长' },
			{ emoji: d.emoji, text: '活力满满，准备出发！' },
		]
	}
	const avg = (happiness + hunger) / 2
	if (avg < 30) return moods[0]
	if (avg < 70) return moods[1]
	return moods[2]
}

export function friendlyPetEvent(detail: string | null, eventType: string): string {
	const original = detail != null && detail != '' ? detail : eventType
	if (/太久没喂食|挨饿受伤|好久没喂|饿.*受伤/.test(original)) return '伙伴进入休息状态，可通过练习逐步恢复'
	if (/背单词可以治疗/.test(original)) return original.replace('背单词可以治疗它', '练习可以帮助伙伴恢复')
	return original
}

/** 后端存的是 UTC、不带时区: 补 Z 再按本机时间 */
export function parseServerTime(s: string): Date {
	return new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z')
}
function pad2(n: number): string { return n < 10 ? '0' + n : '' + n }

/** 事件时间: 今天 10:20 / 昨天 19:05 / 11月3日 */
export function eventTime(iso: string): string {
	const d = parseServerTime(iso)
	if (isNaN(d.getTime())) return ''
	const now = new Date()
	const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
	const b = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
	const diff = Math.round((a - b) / 86400000)
	const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes())
	if (diff == 0) return '今天 ' + hm
	if (diff == 1) return '昨天 ' + hm
	return (d.getMonth() + 1) + '月' + d.getDate() + '日'
}

/** 养成页传说那一行 */
export function legendGoalText(c: any): string {
	const learned = num(c['learned_words'])
	const legend = num(c['legend_words'])
	const semi = num(c['semi_legend_words'])
	if (learned >= legend) return '你已达成 ' + thousands(legend) + ' 词门槛,顶级传说都可以收服了'
	if (learned >= semi) return '已学 ' + thousands(learned) + ' 词 · 准传说已解锁,再学 ' + thousands(legend - learned) + ' 词可收服玉兔、麒麟这些顶级传说'
	return '已学 ' + thousands(learned) + ' 词 · 还差 ' + thousands(semi - learned) + ' 词现身第一只传说'
}

/** 领养 / 图鉴的属性筛选 */
export type FilterItem = { id: string; label: string }
export const ADOPT_FILTERS: FilterItem[] = [
	{ id: 'all', label: '全部' }, { id: 'fire', label: '火' }, { id: 'water', label: '水' }, { id: 'grass', label: '草' },
	{ id: 'electric', label: '电' }, { id: 'psychic', label: '超能' }, { id: 'dragon', label: '龙' }, { id: 'other', label: '其他' },
]
const FEATURED = ['fire', 'water', 'grass', 'electric', 'psychic', 'dragon']

export function matchesSpecies(d: PetSpeciesDefinition, filter: string, query: string, withDesc: boolean): boolean {
	const okFilter = filter == 'all' || d.element == filter || (filter == 'other' && FEATURED.indexOf(d.element) < 0)
	if (!okFilter) return false
	const kw = query.trim().toLowerCase()
	if (kw == '') return true
	if (d.label.toLowerCase().indexOf(kw) >= 0) return true
	if (withDesc && d.description.toLowerCase().indexOf(kw) >= 0) return true
	for (const st of d.stages) {
		if (st.name.toLowerCase().indexOf(kw) >= 0) return true
	}
	return false
}

/** 没场数时按钮旁边那句话。有场数 / 不限场数返回 '' */
export function ticketBlockReason(t: any | null): string {
	if (t == null || t['enabled'] !== true) return ''
	const left = t['left'] != null ? num(t['left']) : 1
	if (left > 0) return ''
	if (t['capped'] === true) return '今天的 ' + num(t['cap']) + ' 场都打完了,明天再来'
	const sources = (t['sources'] ?? []) as any[]
	for (const s of sources) {
		if (s['more'] === true) return '今天的场数用完了。' + (s['label'] as string).replace(' +', ',加 ')
	}
	return '今天的场数用完了,明天再来'
}
