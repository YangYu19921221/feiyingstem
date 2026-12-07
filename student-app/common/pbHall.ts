/**
 * 对战大厅(pb)用的几个小工具,照网页抄:
 * - whenText / secondsLeft: frontend/src/pages/PetBattleHallPage.tsx(ShadowChallenge 的 when 和 whenText 是同一套)
 * - weekText: frontend/src/components/pet/ClassBossCard.tsx
 */
import { parseServerTime } from '@/common/peModel'

function pad2(n: number): string { return n < 10 ? '0' + n : '' + n }

/** 今天 10:30 / 昨天 19:05 / 12 月 1 日(取不到时间给空串) */
export function whenText(iso: any): string {
	if (iso == null || typeof iso != 'string' || (iso as string) == '') return ''
	const t = parseServerTime(iso as string)
	if (isNaN(t.getTime())) return ''
	const hm = pad2(t.getHours()) + ':' + pad2(t.getMinutes())
	const now = new Date()
	const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
	const b = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()
	const diff = Math.round((a - b) / 86400000)
	if (diff <= 0) return '今天 ' + hm
	if (diff == 1) return '昨天 ' + hm
	return (t.getMonth() + 1) + ' 月 ' + t.getDate() + ' 日'
}

/** 邀请还有几秒过期;没有过期时间给 -1(网页是 null) */
export function secondsLeft(iso: any, now: number): number {
	if (iso == null || typeof iso != 'string' || (iso as string) == '') return -1
	const t = parseServerTime(iso as string)
	if (isNaN(t.getTime())) return -1
	return Math.max(0, Math.round((t.getTime() - now) / 1000))
}

/** 「11 月 10 日 – 16 日」 */
export function weekText(start: any, end: any): string {
	if (start == null || end == null || typeof start != 'string' || typeof end != 'string') return ''
	const s = start as string
	const e = end as string
	if (s == '' || e == '') return ''
	const a = s.substring(5).split('-').map((x: string): number => Number(x))
	const b = e.substring(5).split('-').map((x: string): number => Number(x))
	if (a.length < 2 || b.length < 2) return ''
	for (const v of a) { if (isNaN(v)) return '' }
	for (const v of b) { if (isNaN(v)) return '' }
	return a[0] == b[0] ? (a[0] + ' 月 ' + a[1] + ' 日 – ' + b[1] + ' 日') : (a[0] + ' 月 ' + a[1] + ' 日 – ' + b[0] + ' 月 ' + b[1] + ' 日')
}
