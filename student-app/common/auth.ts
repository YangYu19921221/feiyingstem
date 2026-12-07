/**
 * 登录状态: token 和用户信息存在本机(uni.setStorageSync,三端都有)。
 * 键名和网页版一样(access_token / user),以后网页版内嵌到小程序 web-view 时好对上。
 */
export type User = {
	id: number
	username: string
	full_name: string | null
	role: string
}

const TOKEN_KEY = 'access_token'
const USER_KEY = 'user'

export function getToken(): string {
	const t = uni.getStorageSync(TOKEN_KEY)
	return typeof t === 'string' ? t : ''
}

export function getUser(): User | null {
	const raw = uni.getStorageSync(USER_KEY)
	if (typeof raw !== 'string' || raw === '') return null
	try {
		return JSON.parse(raw) as User
	} catch (e) {
		return null
	}
}

export function displayName(u: User | null): string {
	if (u == null) return '同学'
	if (u.full_name != null && u.full_name !== '') return u.full_name
	return u.username
}

export function saveAuth(token: string, user: User): void {
	uni.setStorageSync(TOKEN_KEY, token)
	uni.setStorageSync(USER_KEY, JSON.stringify(user))
}

export function clearAuth(): void {
	uni.removeStorageSync(TOKEN_KEY)
	uni.removeStorageSync(USER_KEY)
}

/** 被顶下线 / 登录过期: 清掉登录、回登录页,登录页顶上写原因 */
let kicking = false
export function kickToLogin(reason: string): void {
	if (kicking) return
	kicking = true
	clearAuth()
	uni.setStorageSync('eh_kick_reason', reason)
	uni.reLaunch({
		url: '/pages/login/login',
		complete: () => { kicking = false },
	})
}

export function takeKickReason(): string {
	const r = uni.getStorageSync('eh_kick_reason')
	uni.removeStorageSync('eh_kick_reason')
	return typeof r === 'string' ? r : ''
}
