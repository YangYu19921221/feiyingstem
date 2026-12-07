/**
 * 宠物对战页(pages/pet/battle)用的纯逻辑,照网页抄:
 * - buildRoundFx / roundDuration / 场地: frontend/src/components/battle/fx.ts
 *   (每一方一回合最多挨一记;先出招的是答得快的一方;答错被反击的排在后面。时间常量在 petSpecies,与后端同值)
 * - 属性克制表: frontend/src/utils/typeEffectiveness.ts(与后端 pet_species.TYPE_CHART 一致,免疫按 ×0.5)
 * - battleTitle / weakNote / matchup / captureStatus: frontend/src/pages/PetBattlePage.tsx、components/battle/BattleEnd.tsx
 * 伤害、血量、星级全是服务端算的,这里只决定怎么演、怎么写。
 */
import { num, str, thousands } from '@/common/mhText'
import {
	getPetDefinition, getPetImage, getSkillVfxRecipe,
	EFFECT_STEP_NORMAL, EFFECT_STEP_ULTIMATE, FX_TAIL, IMPACT_AT_NORMAL, IMPACT_AT_ULTIMATE,
} from '@/common/petSpecies'

/** 战场上的一只宠物(血量 / 连对 / 大招格会随回合变,单独存) */
export type BPet = {
	petId: number
	name: string
	species: string
	level: number
	stage: number
	hp: number
	maxHp: number
	combo: number
	charges: number
}

export function parsePet(o: any): BPet {
	if (o == null) return { petId: 0, name: '', species: '', level: 1, stage: 1, hp: 0, maxHp: 1, combo: 0, charges: 0 } as BPet
	return {
		petId: num(o['pet_id']),
		name: str(o['name']),
		species: str(o['species']),
		level: num(o['level']),
		stage: num(o['evolution_stage']),
		hp: num(o['hp']),
		maxHp: Math.max(1, num(o['max_hp'])),
		combo: num(o['combo']),
		charges: num(o['ultimate_charges']),
	} as BPet
}

/** 1 = 我(画面左前方),2 = 对手(右后方) */
export type Fx = {
	id: string
	/** normal / ultimate / backfire(答错被反击) */
	kind: string
	attacker: number
	target: number
	damage: number
	hpAfter: number
	species: string
	/** dash 冲过去撞 / shot 打出一发 / burst 在对方脚下炸开 */
	mode: string
	color: string
	text: string
	skillName: string
	/** 大招切入画面用的立绘(没有是空串) */
	cutIn: string
	start: number
	impact: number
	ko: boolean
	heavy: boolean
	guarded: boolean
	/** 命中时迸散的东西(决定大招那一下是什么声音): spark / ember / bubble / leaf / wisp / star / shard / ice / petal / metal */
	particle: string
}

/** 结果一到先留一拍再起手: 孩子的眼睛要从答题区挪回战场 */
export const FX_LEAD_IN = 0.12

const ELEMENT_COLOR: Record<string, string> = {
	normal: '#ffd9a8', fire: '#ff8a3c', water: '#38d6f5', grass: '#8fdc3a', electric: '#5cc8ff', ice: '#b4f1ff',
	fighting: '#ff5a4a', poison: '#c58bff', ground: '#e08a2c', flying: '#c9eeff', psychic: '#f08cff', bug: '#b4ea4a',
	rock: '#c79a52', ghost: '#a98cff', dragon: '#8b95ff', dark: '#8ea0c0', steel: '#d7e2ee', fairy: '#ffb0d6',
}
const ELEMENT_MODE: Record<string, string> = {
	normal: 'dash', fire: 'shot', water: 'shot', grass: 'shot', electric: 'shot', ice: 'shot',
	fighting: 'dash', poison: 'shot', ground: 'dash', flying: 'dash', psychic: 'burst', bug: 'dash',
	rock: 'dash', ghost: 'burst', dragon: 'dash', dark: 'dash', steel: 'dash', fairy: 'burst',
}

const ELEMENT_PARTICLE: Record<string, string> = {
	normal: 'star', fire: 'ember', water: 'bubble', grass: 'leaf', electric: 'spark', ice: 'ice',
	fighting: 'shard', poison: 'wisp', ground: 'shard', flying: 'petal', psychic: 'star', bug: 'leaf',
	rock: 'shard', ghost: 'wisp', dragon: 'star', dark: 'wisp', steel: 'metal', fairy: 'petal',
}

// ---------------------------------------------------------------- 场地

export const ARENA_IMAGE: Record<string, string> = {
	meadow: '/battle-arena/meadow.jpg', volcano: '/battle-arena/volcano.jpg', snow: '/battle-arena/snow.jpg',
	beach: '/battle-arena/beach.jpg', moon: '/battle-arena/moon.jpg', storm: '/battle-arena/storm.jpg',
	canyon: '/battle-arena/canyon.jpg', sky: '/battle-arena/sky.jpg',
}
export const ARENA_NAME: Record<string, string> = {
	meadow: '青草原', volcano: '熔岩地', snow: '极光雪原', beach: '浅滩', moon: '月光林地',
	storm: '雷暴高地', canyon: '红岩峡谷', sky: '云上神殿',
}
const ELEMENT_ARENA: Record<string, string> = {
	normal: 'meadow', grass: 'meadow', bug: 'meadow', fairy: 'meadow',
	fire: 'volcano', dragon: 'volcano', ice: 'snow', water: 'beach',
	ghost: 'moon', dark: 'moon', psychic: 'moon', poison: 'moon',
	electric: 'storm', steel: 'storm', ground: 'canyon', rock: 'canyon', fighting: 'canyon', flying: 'sky',
}

function arenaOfElement(el: string): string {
	const a = ELEMENT_ARENA[el]
	return a != null ? a : 'meadow'
}

/** 这一场在哪儿打: 闯关用那一关所在的区域;别的按双方属性各对应一块,按对战编号挑(同一场每次进来是同一块) */
export function arenaFor(battle: any, mySpecies: string, oppSpecies: string): string {
	const trial = battle['trial']
	if (trial != null) {
		const a = str(trial['arena'])
		if (ARENA_IMAGE[a] != null) return a
	}
	const pair = [arenaOfElement(getPetDefinition(mySpecies).element), arenaOfElement(getPetDefinition(oppSpecies).element)]
	return pair[Math.abs(num(battle['id'])) % 2]
}

// ---------------------------------------------------------------- 属性克制

const SUPER: Record<string, string[]> = {
	normal: [], fire: ['grass', 'ice', 'bug', 'steel'], water: ['fire', 'ground', 'rock'], grass: ['water', 'ground', 'rock'],
	electric: ['water', 'flying'], ice: ['grass', 'ground', 'flying', 'dragon'], fighting: ['normal', 'ice', 'rock', 'dark', 'steel'],
	poison: ['grass', 'fairy'], ground: ['fire', 'electric', 'poison', 'rock', 'steel'], flying: ['grass', 'fighting', 'bug'],
	psychic: ['fighting', 'poison'], bug: ['grass', 'psychic', 'dark'], rock: ['fire', 'ice', 'flying', 'bug'],
	ghost: ['psychic', 'ghost'], dragon: ['dragon'], dark: ['psychic', 'ghost'], steel: ['ice', 'rock', 'fairy'],
	fairy: ['fighting', 'dragon', 'dark'],
}
const WEAK: Record<string, string[]> = {
	normal: ['rock', 'steel'], fire: ['fire', 'water', 'rock', 'dragon'], water: ['water', 'grass', 'dragon'],
	grass: ['fire', 'grass', 'poison', 'flying', 'bug', 'dragon', 'steel'], electric: ['electric', 'grass', 'dragon'],
	ice: ['fire', 'water', 'ice', 'steel'], fighting: ['poison', 'flying', 'psychic', 'bug', 'fairy'],
	poison: ['poison', 'ground', 'rock', 'ghost'], ground: ['grass', 'bug'], flying: ['electric', 'rock', 'steel'],
	psychic: ['psychic', 'steel'], bug: ['fire', 'fighting', 'poison', 'flying', 'ghost', 'steel', 'fairy'],
	rock: ['fighting', 'ground', 'steel'], ghost: ['dark'], dragon: ['steel'], dark: ['fighting', 'dark', 'fairy'],
	steel: ['fire', 'water', 'electric', 'steel'], fairy: ['fire', 'poison', 'steel'],
}
const IMMUNE: Record<string, string[]> = {
	normal: ['ghost'], fighting: ['ghost'], poison: ['steel'], ground: ['flying'], psychic: ['dark'],
	ghost: ['normal'], dragon: ['fairy'], electric: ['ground'],
}

/** 进攻方属性打防守方的倍率(免疫按 ×0.5,和后端一致) */
export function effectiveness(attacker: string, defender: string): number {
	const im = IMMUNE[attacker]
	if (im != null && im.includes(defender)) return 0.5
	const s = SUPER[attacker]
	if (s != null && s.includes(defender)) return 2
	const w = WEAK[attacker]
	if (w != null && w.includes(defender)) return 0.5
	return 1
}

export function multText(n: number): string {
	if (Math.floor(n) == n) return '×' + n.toFixed(1)
	return '×' + (Math.round(n * 100) / 100)
}

export type Matchup = { emoji: string; text: string; tone: string }

/** 克制提示那一行(倍率不一定是 2 / 0.5,按大于 1 / 小于 1 判) */
export function matchupOf(mine: number, theirs: number): Matchup {
	const up = mine > 1
	const down = mine < 1
	const oppUp = theirs > 1
	const oppDown = theirs < 1
	if (up && oppDown) return { emoji: '💪', text: '你占优势!', tone: 'green' } as Matchup
	if (down && oppUp) return { emoji: '⚠️', text: '对手占优势!', tone: 'red' } as Matchup
	if (up) return { emoji: '💥', text: '属性克制!你的攻击伤害 ' + multText(mine), tone: 'green' } as Matchup
	if (oppUp) return { emoji: '🛡️', text: '被克制了!对手的攻击伤害 ' + multText(theirs), tone: 'orange' } as Matchup
	if (down) return { emoji: '🛡️', text: '你的攻击效果不好…', tone: 'yellow' } as Matchup
	if (oppDown) return { emoji: '💪', text: '对手攻击效果不好', tone: 'emerald' } as Matchup
	return { emoji: '⚖️', text: '势均力敌', tone: 'gray' } as Matchup
}

// ---------------------------------------------------------------- 一回合的招式

type Side = {
	damage: number
	ult: boolean
	text: string
	time: number
	hpAfter: number
	species: string
	stage: number
	stance: string
	guarded: boolean
	/** 试过念咒语没念对 */
	fizzled: boolean
}

function sideOf(result: any, p: string, pet: BPet): Side {
	const spell = result[p + '_spell']
	const t = result[p + '_time_ms']
	return {
		damage: num(result[p + '_damage']),
		ult: result[p + '_used_ultimate'] === true,
		text: str(result[p + '_type_text']),
		time: t == null ? 99999 : num(t),
		hpAfter: num(result[p + '_hp_after']),
		species: pet.species,
		stage: pet.stage,
		stance: str(result[p + '_stance']),
		guarded: result[p + '_guarded'] === true,
		fizzled: spell != null && spell['ok'] === false,
	} as Side
}

type Draft = { fx: Fx; order: number }

/**
 * 这一回合怎么演。p1 / p2 是结算前的两只宠物(服务端的 player1 / player2),iAmP1 = 我是不是 player1。
 * 返回的 attacker / target 已经换成画面上的 1(我)/ 2(对手)。
 */
export function buildRoundFx(result: any, p1: BPet, p2: BPet, iAmP1: boolean): Fx[] {
	const s1 = sideOf(result, 'player1', p1)
	const s2 = sideOf(result, 'player2', p2)
	const round = num(result['round_number'])
	const drafts: Draft[] = []
	const pairs: number[][] = [[1, 2], [2, 1]]
	for (const pair of pairs) {
		const a = pair[0]
		const t = pair[1]
		const atk = a == 1 ? s1 : s2
		const def = t == 1 ? s1 : s2
		const attack = atk.damage > 0 ? atk.damage : 0
		const selfHit = def.damage < 0 ? -def.damage : 0
		if (attack + selfHit <= 0) continue
		const kind = attack > 0 ? (atk.ult ? 'ultimate' : 'normal') : 'backfire'
		const d0 = getPetDefinition(atk.species)
		const el = d0.element
		const recipe = getSkillVfxRecipe(atk.species)
		const attackerSide = (a == 1) == iAmP1 ? 1 : 2
		const target = (t == 1) == iAmP1 ? 1 : 2
		const isUlt = kind == 'ultimate'
		const heavy = kind == 'normal' && atk.stance == 'heavy'
		const guarded = attack > 0 && def.guarded
		const quick = kind == 'normal' && target == 2 && atk.time < 5000 ? '快答加成' : ''
		const fizzled = kind == 'normal' && target == 2 && atk.fizzled
		let text = ''
		if (kind == 'backfire') {
			text = target == 1 ? (def.stance == 'heavy' ? '重击打空,被反击' : '答错,被反击') : '对手答错,趁机反击'
		} else {
			const parts: string[] = []
			const all: string[] = [
				fizzled ? '咒语没念对' : '',
				atk.text,
				heavy ? '重击' : '',
				guarded ? (target == 1 ? '防住了一部分' : '被防住一部分') : '',
				quick,
			]
			for (const x of all) if (x != '' && parts.length < 2) parts.push(x)
			if (parts.length > 0) text = parts.join(' · ')
			else if (selfHit > 0 && target == 1) text = '答错,多挨一下'
		}
		const color = isUlt ? recipe.color : (ELEMENT_COLOR[el] ?? '#ffd9a8')
		const fx: Fx = {
			id: round + '-' + a,
			kind: kind,
			attacker: attackerSide,
			target: target,
			damage: attack + selfHit,
			hpAfter: Math.max(0, def.hpAfter),
			species: atk.species,
			mode: ELEMENT_MODE[el] ?? 'dash',
			color: color,
			text: text,
			skillName: isUlt ? d0.ultimate.name : '',
			cutIn: isUlt ? getPetImage(atk.species, atk.stage) : '',
			start: 0,
			impact: 0,
			ko: def.hpAfter <= 0,
			heavy: heavy,
			guarded: guarded,
			particle: isUlt && recipe.particle != null ? recipe.particle! : (ELEMENT_PARTICLE[el] ?? 'star'),
		} as Fx
		// 真正的攻击按答题快慢排,答错被反击的排最后;一样快时我先出手
		const order = (kind == 'backfire' ? 1000000 : 0) + atk.time + (attackerSide == 1 ? 0 : 0.5)
		drafts.push({ fx: fx, order: order } as Draft)
	}
	drafts.sort((x: Draft, y: Draft): number => x.order - y.order)
	let t0 = FX_LEAD_IN
	const out: Fx[] = []
	for (const d of drafts) {
		const isUlt = d.fx.kind == 'ultimate'
		d.fx.start = t0
		d.fx.impact = t0 + (isUlt ? IMPACT_AT_ULTIMATE : IMPACT_AT_NORMAL)
		t0 += isUlt ? EFFECT_STEP_ULTIMATE : EFFECT_STEP_NORMAL
		out.push(d.fx)
	}
	return out
}

/** 这一回合的招式一共演多久(秒);没有招式是 0 */
export function roundDuration(fx: Fx[]): number {
	if (fx.length == 0) return 0
	const last = fx[fx.length - 1]
	return last.start + (last.kind == 'ultimate' ? EFFECT_STEP_ULTIMATE : EFFECT_STEP_NORMAL) + FX_TAIL
}

/** 招式的声音(网页 fx.ts fxCues): 什么时候响什么,秒,相对这一记起手 */
export type Cue = { at: number; name: string }

const PARTICLE_SOUND: Record<string, string> = {
	spark: 'zap', ember: 'roar', bubble: 'splash', ice: 'shimmer', star: 'shimmer', petal: 'shimmer',
	metal: 'shimmer', leaf: 'swish', wisp: 'swish', shard: 'roar',
}

export function fxCues(fx: Fx): Cue[] {
	if (fx.kind == 'ultimate') {
		return [
			{ at: 0, name: 'cutin' } as Cue,
			{ at: 0.25, name: 'charge' } as Cue,
			{ at: 1.4, name: PARTICLE_SOUND[fx.particle] ?? 'swish' } as Cue,
			{ at: IMPACT_AT_ULTIMATE, name: 'hitHeavy' } as Cue,
		]
	}
	if (fx.kind == 'backfire') {
		return [{ at: 0.1, name: 'whoosh' } as Cue, { at: IMPACT_AT_NORMAL, name: 'backfire' } as Cue]
	}
	return [
		{ at: 0.12, name: fx.mode == 'dash' ? 'whoosh' : 'shot' } as Cue,
		{ at: IMPACT_AT_NORMAL, name: fx.guarded ? 'guard' : (fx.heavy ? 'hitHeavy' : 'hit') } as Cue,
	]
}

// ---------------------------------------------------------------- 文案

/** 对手是电脑(练习赛 / 闯关 / 同学的影子): 不用等对手进场 */
export function vsComputer(b: any): boolean {
	return str(b['mode']) == 'ai' || b['trial'] != null || b['shadow'] != null
}

/** 进场画面最上面那行: 这一场是什么 */
export function battleTitle(b: any): string {
	const trial = b['trial']
	if (trial != null) return str(trial['title']) + (trial['boss'] === true ? ' · 打赢它,开下一个区域' : '')
	const shadow = b['shadow']
	if (shadow != null) return '挑战 ' + str(shadow['owner_name']) + ' 的影子'
	return str(b['mode']) == 'ai' ? '练习赛' : '对战'
}

/** 守关专考孩子自己错过的词: 开打前告诉他 */
export function weakNote(b: any): string {
	const trial = b['trial']
	if (trial == null || trial['boss'] !== true) return ''
	const n = num(trial['weak_words'])
	if (n <= 0) return ''
	return '守关考的是你自己错过的词: 这一场有 ' + n + ' 个'
}

export type Capture = { tone: string; title: string; detail: string }

/** 结算页收服那一块(真人对战才有) */
export function captureStatus(result: any, myId: number): Capture | null {
	const c = result['capture']
	if (c == null) return null
	const success = c['success'] === true
	const name = str(c['pet_name'])
	if (success && num(c['winner_id']) == myId) {
		return { tone: 'emerald', title: '收服成功!' + name + ' 加入了你的队伍', detail: '等级、进化阶段和培养状态全部保留。' } as Capture
	}
	if (success && num(c['loser_id']) == myId) {
		return {
			tone: 'red',
			title: '你的 ' + name + ' 被对方收服了',
			detail: c['loser_has_no_pets'] === true ? '当前已经没有伙伴,再学习 2000 个不同单词即可重新领养。' : '系统已自动派出队伍中等级最高的伙伴。',
		} as Capture
	}
	if (num(c['winner_id']) != myId) return null
	const req = num(c['required_words'])
	const need = req > 0 ? thousands(req) : '更多'
	const reason = str(c['reason'])
	if (reason == 'escaped') return { tone: 'amber', title: name + ' 挣脱了收服光环', detail: '本次 ' + num(c['chance']) + '% 收服判定未成功。' } as Capture
	if (reason == 'slot_locked') return { tone: 'gray', title: '收服光环暂时无法使用', detail: '先累计学习 ' + need + ' 个不同单词,解锁新的队伍名额。' } as Capture
	if (reason == 'duplicate_species') return { tone: 'gray', title: '没有放出收服光环', detail: '你的队伍里已经有这个伙伴家族。' } as Capture
	if (reason == 'roster_full') return { tone: 'gray', title: '队伍已满', detail: '最多同时拥有 5 只普通伙伴,本次无法收服。' } as Capture
	if (reason == 'legend_words_locked') return { tone: 'gray', title: name + ' 是传说伙伴', detail: '需要累计学会 ' + need + ' 个不同单词才能收服它。' } as Capture
	if (reason == 'legend_slot_locked') return { tone: 'gray', title: '传说专属格还没开启', detail: '先累计学习 ' + need + ' 个不同单词,解锁下一个传说名额。' } as Capture
	if (reason == 'legend_roster_full') return { tone: 'gray', title: '传说队伍已满', detail: '最多同时拥有 2 只传说伙伴,本次无法收服。' } as Capture
	return null
}

/** 出招的中文名 */
export function stanceName(st: string): string {
	if (st == 'heavy') return '重击'
	if (st == 'guard') return '防守'
	return ''
}
