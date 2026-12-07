/**
 * 调后端接口。三端都走 uni.request(App 原生请求没有跨域;小程序要在后台把 es.feiyingsteam.com 加进 request 合法域名)。
 *
 * 出错一律变成 ApiError { status, code, message },message 是能直接给孩子看的中文:
 * - 后端 detail 是字符串 → 原样;是 { code, message } → 取 message、code 留给页面判断(如 need_checkin);
 *   是 422 数组 → 拼成一句。
 * - 没拿到后端原因 → 按状态码 / 网络情况写一句中文(不把英文报错给孩子,见 CLAUDE.md「出错要告诉用户原因」)。
 * - 401 = 登录过期或在别的设备上登录了 → 清登录、回登录页。
 */
import { apiBase } from './env'
import { getToken, kickToLogin } from './auth'

export type ApiError = {
	status: number
	code: string | null
	message: string
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type RequestOptions = {
	query?: Record<string, string | number | boolean | null>
	timeout?: number
	/** 不要 401 时自动回登录页(登录接口本身用) */
	noKick?: boolean
}

function buildQuery(q: Record<string, string | number | boolean | null> | undefined): string {
	if (q == null) return ''
	const parts: string[] = []
	for (const k of Object.keys(q)) {
		const v = q[k]
		if (v == null) continue
		parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)))
	}
	return parts.length > 0 ? '?' + parts.join('&') : ''
}

function statusMessage(status: number): string {
	if (status >= 500) return '服务器出了点问题(' + status + '),过一会儿再试'
	if (status === 401) return '登录过期了,重新登录一下'
	if (status === 403) return '没有权限打开'
	if (status === 404) return '没找到要的内容'
	if (status === 429) return '点得太快了,稍等一下再试'
	return '请求没成功(' + status + ')'
}

function detailOf(body: any): any {
	if (body != null && typeof body === 'object') return body['detail']
	return null
}

export function toApiError(status: number, body: any): ApiError {
	const detail = detailOf(body)
	if (typeof detail === 'string' && detail.trim() !== '') {
		return { status, code: null, message: detail }
	}
	if (Array.isArray(detail)) {
		const msgs: string[] = []
		for (const d of detail) {
			if (typeof d === 'string') msgs.push(d)
			else if (d != null && typeof d === 'object' && typeof d['msg'] === 'string') msgs.push(d['msg'])
		}
		if (msgs.length > 0) return { status, code: null, message: msgs.join(';') }
	}
	if (detail != null && typeof detail === 'object') {
		const code = typeof detail['code'] === 'string' ? detail['code'] : null
		const msg = typeof detail['message'] === 'string' ? detail['message']
			: typeof detail['msg'] === 'string' ? detail['msg'] : statusMessage(status)
		return { status, code, message: msg }
	}
	return { status, code: null, message: statusMessage(status) }
}

function networkMessage(errMsg: string): string {
	if (errMsg.indexOf('timeout') >= 0) return '网络太慢,没等到回应'
	return '网络连不上,检查一下网络'
}

export function request<T>(method: Method, path: string, data: any = null, opt: RequestOptions = {}): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const header: Record<string, string> = { 'Content-Type': 'application/json' }
		const token = getToken()
		if (token !== '') header['Authorization'] = 'Bearer ' + token
		uni.request({
			url: apiBase() + path + buildQuery(opt.query),
			method: method,
			data: data == null ? undefined : data,
			header: header,
			timeout: opt.timeout != null ? opt.timeout : 15000,
			success: (res) => {
				const status = res.statusCode
				if (status >= 200 && status < 300) {
					resolve(res.data as T)
					return
				}
				const err = toApiError(status, res.data)
				if (status === 401 && opt.noKick !== true) {
					kickToLogin('登录过期了,或者这个号在别的设备上登录了,重新登录一下')
				}
				reject(err)
			},
			fail: (e) => {
				const msg = e != null && typeof e.errMsg === 'string' ? e.errMsg : ''
				reject({ status: 0, code: 'network', message: networkMessage(msg) } as ApiError)
			},
		})
	})
}

export const get = <T>(path: string, opt: RequestOptions = {}): Promise<T> => request<T>('GET', path, null, opt)
export const post = <T>(path: string, data: any = {}, opt: RequestOptions = {}): Promise<T> => request<T>('POST', path, data, opt)

/** 页面上 catch 到的东西不一定是 ApiError(比如代码自己抛的),统一取一句能看的话 */
export function errText(e: any, fallback: string): string {
	if (e != null && typeof e === 'object' && typeof e['message'] === 'string' && e['message'] !== '') return e['message']
	return fallback
}

export function errCode(e: any): string | null {
	if (e != null && typeof e === 'object' && typeof e['code'] === 'string') return e['code']
	return null
}

/** 出错时的 HTTP 状态码(没连上是 0) */
export function errStatus(e: any): number {
	if (e != null && typeof e === 'object' && typeof e['status'] === 'number') return e['status'] as number
	return 0
}
