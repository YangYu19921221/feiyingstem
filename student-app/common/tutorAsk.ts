/**
 * 问小鹰老师(网页 api/tutor.ts 的 askTutor,规则在后端 services/tutor.py)。回答走 SSE: 一段段推过来,收到就显示。
 *
 * App 里两条路:
 * - 只有文字(大多数): uni.request + enableChunked,onChunkReceived 一块块收,按空行切出一个个 `data: {...}` 事件。
 *   请求体用表单(application/x-www-form-urlencoded),后端 /student/tutor/ask 的 Form 参数照收。
 * - 带照片 / 文件: 只能走 uni.uploadFile(multipart),它收不了流 —— 回答要等全部写完才一次到。
 *   页面照常显示「在想…」,到了以后把所有事件按顺序放一遍(字一下子出来)。停下只能断开(服务端照样把这次回答写完存下来)。
 * 字节按块收,一个汉字可能被切在两块中间: 先攒字节、按空行(两个 \n)切,一整条事件凑齐了才解码,不会出乱码。
 */
import { apiBase } from './env'
import { getToken } from './auth'

export type TutorAskParams = {
	text: string
	conversationId: number
	mode: string
	imagePath: string
	filePath: string
	fileName: string
	quizId: number
	care: boolean
	reviewNoteId: number
}

/** 请求被拒(次数用完 / 限速 / 没开放 / 401): 气泡撤回、字放回输入框 */
export type TutorAskFail = { status: number; message: string }

export type TutorAskHandle = { abort: () => void }

const NL = 10

function eventsFromBlock(block: string, onEvent: (ev: UTSJSONObject) => void): void {
	const lines = block.split('\n')
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]
		if (line.indexOf('data:') != 0) continue
		const raw = line.substring(5).trim()
		if (raw == '') continue
		try {
			const ev = JSON.parse(raw)
			if (ev != null) onEvent(ev as UTSJSONObject)
		} catch (e) { /* 半截 JSON 不会出现(按空行切),保险起见忽略 */ }
	}
}

/** 一整段 SSE 文本(上传那条路一次拿到的)按顺序放出事件 */
function eventsFromText(text: string, onEvent: (ev: UTSJSONObject) => void): void {
	const blocks = text.replace(/\r\n/g, '\n').split('\n\n')
	for (let i = 0; i < blocks.length; i++) eventsFromBlock(blocks[i], onEvent)
}

function detailText(body: any | null, fallback: string): string {
	if (body == null) return fallback
	const d = (body as UTSJSONObject)['detail']
	if (typeof d == 'string' && (d as string) != '') return d as string
	if (d != null && typeof d == 'object') {
		const m = (d as UTSJSONObject)['message']
		if (typeof m == 'string' && (m as string) != '') return m as string
	}
	return fallback
}

function enc(s: string): string { return encodeURIComponent(s) }

function formBody(p: TutorAskParams): string {
	const parts: string[] = ['text=' + enc(p.text), 'mode=' + enc(p.mode != '' ? p.mode : 'fast')]
	if (p.conversationId > 0) parts.push('conversation_id=' + p.conversationId)
	if (p.quizId > 0) parts.push('quiz_id=' + p.quizId)
	if (p.care) parts.push('care=1')
	if (p.reviewNoteId > 0) parts.push('review_note_id=' + p.reviewNoteId)
	return parts.join('&')
}

/**
 * 提问。onEvent 每收到一个事件调一次(meta / delta / thinking / status / card / done / error);
 * onEnd: null = 正常结束(或被 abort);有值 = 请求被拒或网断了(还没收到任何事件)。
 */
export function askTutorStream(p: TutorAskParams, onEvent: (ev: UTSJSONObject) => void, onEnd: (fail: TutorAskFail | null) => void): TutorAskHandle {
	const url = apiBase() + '/student/tutor/ask'
	const auth = 'Bearer ' + getToken()
	let aborted = false
	let ended = false
	const finish = (f: TutorAskFail | null) => {
		if (ended) return
		ended = true
		onEnd(f)
	}

	// ---------- 带照片 / 文件: multipart 上传,一次拿到全部 ----------
	if (p.imagePath != '' || p.filePath != '') {
		const form: UTSJSONObject = { text: p.text, mode: p.mode != '' ? p.mode : 'fast' }
		if (p.conversationId > 0) form['conversation_id'] = String(p.conversationId)
		const task = uni.uploadFile({
			url: url,
			filePath: p.imagePath != '' ? p.imagePath : p.filePath,
			name: p.imagePath != '' ? 'image' : 'file',
			formData: form,
			header: { Authorization: auth },
			timeout: 180000,
			success: (res: UploadFileSuccess) => {
				if (aborted) { finish(null); return }
				const text = res.data as string
				if (res.statusCode >= 200 && res.statusCode < 300) {
					eventsFromText(text, onEvent)
					finish(null)
					return
				}
				let body: any | null = null
				try { body = JSON.parse(text) } catch (e) { body = null }
				finish({ status: res.statusCode, message: res.statusCode == 401 ? '登录过期了,请重新登录' : detailText(body, '小鹰老师现在连不上,过一会儿再试') } as TutorAskFail)
			},
			fail: (_: UploadFileFail) => {
				if (aborted) { finish(null); return }
				finish({ status: 0, message: '网络断了,这次没问出去,再发一次吧' } as TutorAskFail)
			},
		})
		return { abort: () => { aborted = true; task.abort() } } as TutorAskHandle
	}

	// ---------- 只有文字: 边收边放 ----------
	let buf = new Uint8Array(0)
	let gotChunk = false
	let status = 0
	const decoder = new TextDecoder('utf-8')
	const drain = () => {
		// 找两个连着的 \n(\r\n\r\n 也会先出现 \n\r\n,按 \n 切完再去掉 \r)
		let start = 0
		for (let i = 1; i < buf.length; i++) {
			if (buf[i] == NL && (buf[i - 1] == NL || (i >= 2 && buf[i - 1] == 13 && buf[i - 2] == NL))) {
				const block = decoder.decode(buf.slice(start, i).buffer as ArrayBuffer).replace(/\r/g, '')
				eventsFromBlock(block, onEvent)
				start = i + 1
			}
		}
		if (start > 0) buf = buf.slice(start)
	}
	const task = uni.request<any>({
		url: url,
		method: 'POST',
		data: formBody(p),
		header: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
		enableChunked: true,
		timeout: 180000,
		success: (res: RequestSuccess<any>) => {
			if (aborted) { finish(null); return }
			status = res.statusCode
			if (status >= 200 && status < 300) {
				// 有的端分块收完以后 success 里还会给一份完整的: 只在一块都没收到时才用它
				if (!gotChunk && typeof res.data == 'string') eventsFromText(res.data as string, onEvent)
				else drain()
				finish(null)
				return
			}
			let body: any | null = null
			if (typeof res.data == 'string') {
				try { body = JSON.parse(res.data as string) } catch (e) { body = null }
			} else body = res.data
			if (body == null && gotChunk) {
				try { body = JSON.parse(decoder.decode(buf.buffer as ArrayBuffer)) } catch (e) { body = null }
			}
			finish({ status: status, message: status == 401 ? '登录过期了,请重新登录' : detailText(body, '小鹰老师现在连不上,过一会儿再试') } as TutorAskFail)
		},
		fail: (_: RequestFail) => {
			if (aborted) { finish(null); return }
			// 已经收到过事件: 回答出到一半网断了,页面按「停下了」处理
			finish(gotChunk ? null : ({ status: 0, message: '网络断了,这次没问出去,再发一次吧' } as TutorAskFail))
		},
	})
	task.onHeadersReceived((r: RequestTaskOnHeadersReceivedListenerResult) => { /* 状态码要等 success 才知道 */ })
	task.onChunkReceived((r: RequestTaskOnChunkReceivedListenerResult) => {
		if (aborted) return
		gotChunk = true
		const chunk = new Uint8Array(r.data)
		const next = new Uint8Array(buf.length + chunk.length)
		next.set(buf, 0)
		next.set(chunk, buf.length)
		buf = next
		// 被拒的请求回的是一段 JSON(不是事件): 不在这里解析,等 success 看状态码
		drain()
	})
	return { abort: () => { aborted = true; task.abort() } } as TutorAskHandle
}

/** 回答里能点着听的英文(网页 utils/speakable.ts 同一套切法): 连着的英文单词算一段,单个字母不算,书名号里的不算 */
export type SpeakPart = { en: boolean; s: string }

const EN_RUN = /[A-Za-z][A-Za-z'’-]*(?: [A-Za-z][A-Za-z'’-]*)*/g
const TITLE = /《[^》]*》/g

function cutEn(seg: string, out: SpeakPart[]): void {
	let last = 0
	EN_RUN.lastIndex = 0
	let m = EN_RUN.exec(seg)
	while (m != null) {
		const i = m.index
		const w = m[0] ?? ''
		if (i > last) out.push({ en: false, s: seg.substring(last, i) } as SpeakPart)
		out.push({ en: w.length >= 2, s: w } as SpeakPart)
		last = i + w.length
		if (w.length == 0) EN_RUN.lastIndex++
		m = EN_RUN.exec(seg)
	}
	if (last < seg.length) out.push({ en: false, s: seg.substring(last) } as SpeakPart)
}

export function speakParts(text: string): SpeakPart[] {
	const out: SpeakPart[] = []
	let last = 0
	TITLE.lastIndex = 0
	let m = TITLE.exec(text)
	while (m != null) {
		const i = m.index
		const w = m[0] ?? ''
		cutEn(text.substring(last, i), out)
		out.push({ en: false, s: w } as SpeakPart)
		last = i + w.length
		m = TITLE.exec(text)
	}
	cutEn(text.substring(last), out)
	return out
}

/** 「听全部英文」: 回答里的英文按顺序连起来(去重),最多 maxChars 个字符 */
export function englishToRead(text: string, maxChars: number = 450): string[] {
	const runs: string[] = []
	const parts = speakParts(text)
	for (let i = 0; i < parts.length; i++) {
		if (!parts[i].en) continue
		const s = parts[i].s.trim()
		if (s != '' && !runs.some((r: string): boolean => r.toLowerCase() == s.toLowerCase())) runs.push(s)
	}
	const out: string[] = []
	let len = 0
	for (let i = 0; i < runs.length; i++) {
		if (len + runs[i].length + 2 > maxChars) break
		out.push(runs[i])
		len += runs[i].length + 2
	}
	return out
}

/** 提示词要求不用 markdown,模型偶尔还是会带,显示前去掉(后端存库前做同样的事) */
export function cleanAnswer(s: string): string {
	return s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#{1,6}\s*/gm, '').replace(/^\s*[-*]\s+/gm, '· ')
}
