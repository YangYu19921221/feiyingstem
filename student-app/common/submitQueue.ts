/**
 * 可靠提交(和网页 frontend/src/api/submitQueue.ts 同一个办法、同一套规矩):
 * 学习记录、交卷这类「丢了就白学」的数据,先存到本机再发;没网 / 超时 / 服务器 5xx / 登录过期 就留着,
 * 之后自动补交(App 回到前台、下一次提交之前、每 60 秒)。
 * 带 client_batch_id 幂等键的接口后端按它去重,补交多少次都只算一次。
 *
 * 队列按提交者 uid 记,换了号不会把 A 的数据记到 B 头上;超过 3 天或试了 40 次的扔掉。
 */
import { apiBase } from './env'
import { getToken, getUser } from './auth'
import { toApiError } from './http'

const KEY = 'pending_submits_v1'
const MAX_ITEMS = 120
const MAX_AGE_MS = 3 * 24 * 3600 * 1000
const MAX_TRIES = 40

type Method = 'POST' | 'PUT'

type PendingItem = {
	id: string
	method: Method
	path: string
	payload: any
	uid: number | null
	ts: number
	tries: number
	/** 绝对值更新(PUT 进度)的覆盖键: 同键新的进来就把旧的去掉,免得旧进度补交盖掉新进度 */
	staleKey: string | null
}

type SendError = { status: number; body: any }

function uidNow(): number | null {
	const u = getUser()
	return u != null ? u.id : null
}

function load(): PendingItem[] {
	const raw = uni.getStorageSync(KEY)
	if (typeof raw !== 'string' || raw === '') return []
	try {
		const arr = JSON.parse(raw)
		return Array.isArray(arr) ? (arr as PendingItem[]) : []
	} catch (e) {
		return []
	}
}

function save(q: PendingItem[]): void {
	try { uni.setStorageSync(KEY, JSON.stringify(q.slice(-MAX_ITEMS))) } catch (e) { /* 存不下就算了 */ }
}

function remove(id: string): void {
	save(load().filter(it => it.id !== id))
}

export function genClientId(): string {
	return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
}

/** 没网、超时、5xx、429、408、401 值得再试;别的 4xx 是业务上不收,再试也一样 */
function retryable(status: number): boolean {
	return status === 0 || status === 401 || status === 408 || status === 429 || status >= 500
}

const inflight = new Set<string>()

function send(item: PendingItem): Promise<any> {
	return new Promise<any>((resolve, reject) => {
		const header: Record<string, string> = { 'Content-Type': 'application/json' }
		const token = getToken()
		if (token !== '') header['Authorization'] = 'Bearer ' + token
		uni.request({
			url: apiBase() + item.path,
			method: item.method,
			data: item.payload,
			header,
			timeout: 15000,
			success: (res) => {
				if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.data)
				else reject({ status: res.statusCode, body: res.data } as SendError)
			},
			fail: () => { reject({ status: 0, body: null } as SendError) },
		})
	})
}

export type ReliableOptions = {
	method?: Method
	/** 带不带 client_batch_id(天然幂等的 PUT 绝对值更新不用带) */
	dedupe?: boolean
	staleKey?: string
}

/**
 * 成功返回响应;失败抛 ApiError(message 是能给孩子看的中文)。
 * 失败但能补交的(没网 / 服务器忙)数据已经存在本机,调用方可以告诉孩子「成绩存下了,联网后自动交」。
 */
export async function submitReliably<T>(path: string, payload: any, opt: ReliableOptions = {}): Promise<T> {
	const method: Method = opt.method != null ? opt.method : 'POST'
	const dedupe = opt.dedupe !== false
	const id = genClientId()
	const body = dedupe ? Object.assign({}, payload, { client_batch_id: id }) : payload
	const item: PendingItem = {
		id, method, path, payload: body, uid: uidNow(), ts: Date.now(), tries: 0,
		staleKey: opt.staleKey != null ? opt.staleKey : null,
	}
	const base = item.staleKey != null ? load().filter(it => it.staleKey !== item.staleKey) : load()
	base.push(item)
	save(base)
	inflight.add(id)
	try {
		const data = await send(item)
		remove(id)
		return data as T
	} catch (e) {
		const err = e as SendError
		if (!retryable(err.status)) remove(id)
		else setTimeout(() => { flushQueue() }, 5000)
		const apiErr = err.status === 0
			? { status: 0, code: 'network', message: '网络连不上,已经存在这台设备上,联网后自动交' }
			: toApiError(err.status, err.body)
		throw apiErr
	} finally {
		inflight.delete(id)
	}
}

let flushing = false

/** 按顺序补交本人的;服务器整体连不上就先停,等下次 */
export async function flushQueue(): Promise<void> {
	if (flushing) return
	const uid = uidNow()
	if (uid == null || getToken() === '') return
	flushing = true
	try {
		let q = load()
		const fresh = q.filter(it => Date.now() - it.ts < MAX_AGE_MS && it.tries < MAX_TRIES)
		if (fresh.length !== q.length) save(fresh)
		q = fresh
		for (const item of q) {
			if (item.uid !== uid || inflight.has(item.id)) continue
			inflight.add(item.id)
			try {
				await send(item)
				remove(item.id)
			} catch (e) {
				const err = e as SendError
				if (!retryable(err.status)) {
					remove(item.id)
				} else {
					const cur = load()
					for (const it of cur) if (it.id === item.id) it.tries += 1
					save(cur)
					if (err.status === 0) break
				}
			} finally {
				inflight.delete(item.id)
			}
		}
	} finally {
		flushing = false
	}
}

export function pendingCount(): number {
	const uid = uidNow()
	return load().filter(it => it.uid === uid).length
}

let started = false
/** App.uvue 启动时调: 每 60 秒补交一次(回到前台在 onShow 里另调 flushQueue) */
export function startQueue(): void {
	if (started) return
	started = true
	setTimeout(() => { flushQueue() }, 3000)
	setInterval(() => { flushQueue() }, 60000)
}
