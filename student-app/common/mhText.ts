/**
 * 「我的」这一包(排行 / 成就 / 学习数据 / 金币 / 学习报告 / 改账号)共用的小工具。
 * 只放纯函数,不碰界面。
 */

/** 一段带粗体的文字切成几截: 网页里 <b>…</b> 的地方这里写成 **…**,模板里一截一个 <text> */
export type RichSeg = { t: string; b: boolean }

export function rich(s: string): RichSeg[] {
	const out: RichSeg[] = []
	const parts = s.split('**')
	for (let i = 0; i < parts.length; i++) {
		const p = parts[i]
		if (p == '') continue
		out.push({ t: p, b: i % 2 == 1 } as RichSeg)
	}
	return out
}

export function pad2(n: number): string {
	return n < 10 ? '0' + n : '' + n
}

/** 后端时间串(不带时区的按北京时间写的)取「月-日 时:分」: 和网页 created_at.slice(5, 16).replace('T', ' ') 一样 */
export function mdhm(s: any): string {
	if (typeof s != 'string') return ''
	const str = s as string
	if (str.length < 16) return str
	return str.substring(5, 16).replace('T', ' ')
}

/** 本机今天的「M月D日」 */
export function todayCn(): string {
	const d = new Date()
	return (d.getMonth() + 1) + '月' + d.getDate() + '日'
}

// 常见复姓,打码时保留完整姓氏(「欧阳同学」而不是「欧同学」)。和网页 utils/livePrivacy.ts 同一份
const COMPOUND_SURNAMES = [
	'欧阳', '司马', '上官', '诸葛', '慕容', '司徒', '令狐', '皇甫',
	'长孙', '宇文', '东方', '尉迟', '公孙', '夏侯', '申屠', '呼延', '轩辕',
]

/** 直播打码: 全名 → 「杨同学」;拼音 / 英文名取首字母(「W同学」);空名兜底「同学」。和网页 maskName 一样 */
export function maskName(name: any): string {
	const n = typeof name == 'string' ? (name as string).trim() : ''
	if (n == '') return '同学'
	if (/[一-龥]/.test(n)) {
		for (const s of COMPOUND_SURNAMES) {
			if (n.startsWith(s)) return s + '同学'
		}
		return n.substring(0, 1) + '同学'
	}
	return n.substring(0, 1).toUpperCase() + '同学'
}

/** 直播打码开关存本机(和网页同名键 live_privacy_mode,'1' = 开) */
const PRIVACY_KEY = 'live_privacy_mode'
export function isLivePrivacyOn(): boolean {
	return uni.getStorageSync(PRIVACY_KEY) === '1'
}
export function setLivePrivacy(on: boolean): void {
	uni.setStorageSync(PRIVACY_KEY, on ? '1' : '0')
}

/** 数字取整后加千分位(网页 toLocaleString 的样子) */
export function thousands(n: number): string {
	const v = Math.round(n)
	const neg = v < 0
	let s = String(Math.abs(v))
	let out = ''
	while (s.length > 3) {
		out = ',' + s.substring(s.length - 3) + out
		s = s.substring(0, s.length - 3)
	}
	return (neg ? '-' : '') + s + out
}

/** 接口给的数字字段: 不是数字就当 0 */
export function num(v: any): number {
	if (typeof v == 'number') return v as number
	if (typeof v == 'string') {
		const n = parseFloat(v as string)
		return isNaN(n) ? 0 : n
	}
	return 0
}

export function str(v: any): string {
	if (typeof v == 'string') return v as string
	if (v == null) return ''
	return String(v)
}

/** 接口给的数组字段: 不是数组就给空数组 */
export function arr(v: any): any[] {
	return Array.isArray(v) ? (v as any[]) : []
}
