/**
 * PK 房间的实时连接(网页 hooks/usePkSocket.ts): /api/v1/pk/ws?token=…&room_id=…
 * - 连上后每 15 秒发一次 heartbeat
 * - 意外断开自己重连,最多 5 次(1 → 2 → 4 → 8 → 8 秒);5 次都没连上 → failed,页面换成「连不上」+ 重试按钮
 *   (不能一直转圈: 转圈对孩子等于卡死)
 * - 页面离开时 close(),不再重连
 * 收到的每条消息原样交给 onEvent(服务端的 type 有 room_state / question_pushed / live_ranking / game_finished …)。
 */
import { apiOrigin } from '@/common/env'
import { getToken } from '@/common/auth'

export type PkEventHandler = (ev: any) => void
export type PkStateHandler = (connected: boolean, failed: boolean) => void

const MAX_RECONNECT = 5

export class PkSocket {
	private task: SocketTask | null = null
	private roomId: number
	private onEvent: PkEventHandler
	private onState: PkStateHandler
	private onDrop: () => void
	private attempts = 0
	private timer = 0
	private beat = 0
	private closedByUser = false
	private opened = false

	constructor(roomId: number, onEvent: PkEventHandler, onState: PkStateHandler, onDrop: () => void) {
		this.roomId = roomId
		this.onEvent = onEvent
		this.onState = onState
		this.onDrop = onDrop
	}

	private url(): string {
		const origin = apiOrigin().replace('https://', 'wss://').replace('http://', 'ws://')
		return origin + '/api/v1/pk/ws?token=' + encodeURIComponent(getToken()) + '&room_id=' + this.roomId
	}

	connect(): void {
		if (this.closedByUser) return
		this.opened = false
		const task = uni.connectSocket({
			url: this.url(),
			fail: (_: ConnectSocketFail) => { this.dropped(false) },
		})
		this.task = task
		task.onOpen((_: OnSocketOpenCallbackResult) => {
			if (this.closedByUser) { task.close({}); return }
			this.opened = true
			this.attempts = 0
			this.onState(true, false)
			this.stopBeat()
			this.beat = setInterval(() => { this.send({ type: 'heartbeat' } as UTSJSONObject) }, 15000)
		})
		task.onMessage((res: OnSocketMessageCallbackResult) => {
			if (this.closedByUser) return
			const raw = res.data
			if (typeof raw != 'string') return
			let data: any | null = null
			try { data = JSON.parse(raw as string) } catch (e) { data = null }
			if (data == null) return
			this.onEvent(data!)
		})
		task.onError((_: GeneralCallbackResult) => { /* 交给 onClose 处理重连 */ })
		task.onClose((_: any) => { this.dropped(true) })
	}

	/** 连接没了(连不上 / 断开): 意外的才重连;重连次数用完报 failed */
	private dropped(wasClose: boolean): void {
		if (this.closedByUser) return
		const was = this.opened
		this.opened = false
		this.stopBeat()
		if (wasClose || was) this.onDrop()
		this.onState(false, false)
		if (this.timer != 0) return
		if (this.attempts < MAX_RECONNECT) {
			const delay = Math.min(1000 * Math.pow(2, this.attempts), 8000)
			this.attempts++
			this.timer = setTimeout(() => {
				this.timer = 0
				this.connect()
			}, delay)
		} else {
			this.onState(false, true)
		}
	}

	private stopBeat(): void {
		if (this.beat != 0) { clearInterval(this.beat); this.beat = 0 }
	}

	/** 「重试连接」: 清零重连次数再连一次 */
	retry(): void {
		if (this.closedByUser) return
		if (this.timer != 0) { clearTimeout(this.timer); this.timer = 0 }
		this.attempts = 0
		const t = this.task
		this.task = null
		if (t != null) {
			const old = t
			// 旧连接的回调别再触发重连
			old.onClose((_: any) => {})
			old.close({})
		}
		this.connect()
	}

	isOpen(): boolean { return this.opened }

	send(data: UTSJSONObject): boolean {
		const t = this.task
		if (t == null || !this.opened) return false
		t.send({ data: JSON.stringify(data) })
		return true
	}

	close(): void {
		this.closedByUser = true
		this.stopBeat()
		if (this.timer != 0) { clearTimeout(this.timer); this.timer = 0 }
		const t = this.task
		this.task = null
		if (t != null) t.close({ code: 1000, reason: 'leave' })
	}
}
