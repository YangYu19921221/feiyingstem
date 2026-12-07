/**
 * 宠物对战的两条连接(网页 frontend/src/api/petBattle.ts 的 BattleWebSocket / AnswerWebSocket):
 * - 对战连接 /student/battle/ws/{id}: 服务端推 waiting / countdown / battle_start / new_round / round_result / battle_end …
 *   断了自己重连(最多 5 次,1 → 2 → 4 → 8 → 10 秒);打完了 stopReconnect,服务端会关连接,不能再一遍遍重连。
 * - 答题连接 /student/battle/ws/{id}/answer: 交答案、换宠物。
 * 登录凭据和网页一样放在 ?token= 上(后端 verify_token_ws 只认这个)。
 */
import { apiOrigin } from '@/common/env'
import { getToken } from '@/common/auth'

export type SocketHandler = (data: any) => void

export function battleSocketUrl(path: string): string {
	const origin = apiOrigin().replace(/^http/, 'ws')
	return origin + '/api/v1' + path + (path.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(getToken())
}

export class BattleSocket {
	private task: SocketTask | null = null
	private handlers: Map<string, SocketHandler[]> = new Map()
	private path: string
	private reconnect: boolean
	private attempts = 0
	private timer = 0
	private closedByUser = false
	private opened = false

	constructor(path: string, reconnect: boolean) {
		this.path = path
		this.reconnect = reconnect
	}

	on(type: string, cb: SocketHandler): void {
		const list = this.handlers.get(type)
		if (list != null) list.push(cb)
		else this.handlers.set(type, [cb])
	}

	private emit(type: string, data: any): void {
		const list = this.handlers.get(type)
		if (list == null) return
		for (const cb of list) cb(data)
	}

	/** 连上回调 onOpen;第一次就没连上回调 onFail(之后断了自己重连,不再回调) */
	connect(onOpen: () => void, onFail: () => void): void {
		if (this.closedByUser) return
		this.opened = false
		const task = uni.connectSocket({
			url: battleSocketUrl(this.path),
			fail: (_: ConnectSocketFail) => {
				if (this.closedByUser) return
				if (!this.opened) onFail()
			},
		})
		this.task = task
		task.onOpen((_: OnSocketOpenCallbackResult) => {
			if (this.closedByUser) { task.close({}); return }
			this.opened = true
			this.attempts = 0
			onOpen()
		})
		task.onMessage((res: OnSocketMessageCallbackResult) => {
			if (this.closedByUser) return
			const raw = res.data
			if (typeof raw != 'string') return
			let data: any | null = null
			try { data = JSON.parse(raw as string) } catch (e) { data = null }
			if (data == null) return
			const type = data!['type']
			if (typeof type == 'string') this.emit(type as string, data!)
		})
		task.onError((_: GeneralCallbackResult) => {
			if (this.closedByUser) return
			if (!this.opened) onFail()
		})
		task.onClose((_: any) => {
			if (this.closedByUser) return
			const wasOpen = this.opened
			this.opened = false
			this.emit('close', {})
			if (wasOpen && this.reconnect) this.scheduleReconnect()
		})
	}

	private scheduleReconnect(): void {
		if (this.attempts >= 5 || this.closedByUser || !this.reconnect || this.timer != 0) return
		this.attempts++
		const delay = Math.min(1000 * Math.pow(2, this.attempts), 10000)
		this.timer = setTimeout(() => {
			this.timer = 0
			this.connect(() => {}, () => { this.scheduleReconnect() })
		}, delay)
	}

	send(data: UTSJSONObject): boolean {
		const t = this.task
		if (t == null || !this.opened) return false
		t.send({ data: JSON.stringify(data) })
		return true
	}

	/** 这一场打完了: 不再重连 */
	stopReconnect(): void {
		this.reconnect = false
		if (this.timer != 0) { clearTimeout(this.timer); this.timer = 0 }
	}

	close(): void {
		this.closedByUser = true
		if (this.timer != 0) { clearTimeout(this.timer); this.timer = 0 }
		const t = this.task
		this.task = null
		if (t != null) t.close({})
	}
}
