import { get } from './http'
import { apiOrigin } from './env'
import { getUser } from './auth'
import { srStop } from './srAudio'

export type PictureSummary = { id: number, title: string, pages: number, drawing: number, cover: string | null }
export type PictureLine = { en: string, zh: string }
export type PicturePage = { id: number, lines: PictureLine[], image_url: string | null, art_state: string }
export type PictureBook = { id: number, title: string, pages: PicturePage[], drawing: number }
type Mark = { t: number, d: number, w: string }
type Speech = { audio: string, marks: Mark[] }
export type Piece = { text: string, at: number }

export function pictureUrl(path: string | null): string {
	if (!path) return ''
	return path.startsWith('/') ? apiOrigin() + path : path
}

export function positionKey(id: number): string {
	return 'eh_picbook_pos_' + (getUser()?.id ?? 0) + '_' + id
}

export function positionOf(id: number, pages: number): number {
	const n = parseInt(String(uni.getStorageSync(positionKey(id))))
	return isNaN(n) ? 0 : Math.max(0, Math.min(pages - 1, n))
}

// 标点和没对上的词仍按原句显示,相同的单词逐个找。
export function splitWords(text: string, marks: Mark[]): Piece[] {
	const out: Piece[] = []
	const low = text.toLowerCase()
	let from = 0
	for (let i = 0; i < marks.length; i++) {
		const w = marks[i].w.toLowerCase()
		if (w == '') continue
		const at = low.indexOf(w, from)
		if (at < 0) continue
		if (at > from) out.push({ text: text.slice(from, at), at: -1 })
		from = at + w.length
		out.push({ text: text.slice(at, from), at: i })
	}
	if (from < text.length) out.push({ text: text.slice(from), at: -1 })
	return out
}

// 只保留当前一句的临时文件。每次播放独立的上下文,旧回调不推进新句子。
export function picturePlayer() {
	let seq = 0
	let cancel: (() => void) | null = null
	const stop = () => {
		seq++
		const f = cancel
		cancel = null
		if (f != null) f()
	}
	const play = async (text: string, ready: (parts: Piece[]) => void, light: (at: number) => void): Promise<boolean> => {
		stop()
		srStop()
		const mine = seq
		let data: Speech
		try {
			data = await get<Speech>('/pronunciation/read-along', { query: { text: text }, timeout: 30000 })
		} catch (e) { return false }
		if (seq != mine || !data.audio) return false
		const marks = data.marks ?? []
		ready(splitWords(text, marks))
		return new Promise<boolean>((resolve) => {
			let dir = ''
			// #ifdef APP
			dir = uni.env.CACHE_PATH
			// #endif
			// #ifdef MP-WEIXIN
			dir = uni.env.USER_DATA_PATH + '/'
			// #endif
			const path = dir + 'eh-picture-' + Date.now() + '-' + mine + '.mp3'
			const fs = uni.getFileSystemManager()
			let player: InnerAudioContext | null = null
			let closed = false
			let timer = 0
			const finish = (ok: boolean) => {
				if (closed) return
				closed = true
				if (timer != 0) clearTimeout(timer)
				if (seq == mine) cancel = null
				if (player != null) {
					try { player!.destroy() } catch (e) { /* 已释放 */ }
				}
				try { fs.unlinkSync(path) } catch (e) { /* 缓存已清理 */ }
				resolve(ok && mine == seq)
			}
			cancel = () => finish(false)
			try {
				fs.writeFileSync(path, data.audio, 'base64')
				const c = uni.createInnerAudioContext()
				player = c
				c.src = path
				const tick = () => {
					if (seq != mine || closed) return
					const now = c.currentTime + 0.06
					let at = -1
					for (let i = 0; i < marks.length; i++) {
						if (marks[i].t > now) break
						at = i
					}
					light(at)
				}
				c.onPlay(tick)
				c.onTimeUpdate(tick)
				c.onEnded(() => finish(true))
				c.onError(() => finish(false))
				timer = setTimeout(() => finish(false), 90000)
				c.play()
			} catch (e) { finish(false) }
		})
	}
	return { stop, play }
}
