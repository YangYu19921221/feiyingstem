/**
 * 读音标的录音(网页 hooks/useSpeechRecorder + api/phoneticReading.judgeReading 的 App 版)。
 *
 * 和网页的区别(App 的录音管理器只有开始 / 停止,没有逐帧音量和回声消除):
 * - 没有「说完自动停」(VAD)和音量条: 最长录 maxMs 自动停,孩子也可以点「读完了」手动停;页面上显示已经录了几秒。
 * - 「有没有人声」只能按录音时长兜底(< 500ms 算没听到),真正的静音 / 乱读由服务端判定服务判(verdict silent / not_close)。
 * - 回声消除开不了: 所以开录前一定先把正在放的标准音 / 回放掐掉(页面 doRecord 开头调 stopSound),建议戴耳机(页面上有提示)。
 * - 上传判定走 uni.uploadFile(multipart),判定接口会调讯飞(收费),页面只在孩子真读完后调一次。
 */
import { apiBase } from './env'
import { getToken } from './auth'
import type { PhJudge } from './phApi'

export const rec = reactive({ recording: false, error: '', ms: 0 })

export type RecResult = { path: string; ms: number }

let manager: RecorderManager | null = null
let wired = false
let pending: ((r: RecResult | null) => void) | null = null
let startedAt = 0
let ticker = 0

function endTick(): void {
	if (ticker != 0) { clearInterval(ticker); ticker = 0 }
}

function wire(): void {
	if (wired) return
	wired = true
	manager = uni.getRecorderManager()
	manager!.onStop((res: RecorderManagerOnStopResult) => {
		endTick()
		rec.recording = false
		const f = pending
		pending = null
		if (f != null) f({ path: res.tempFilePath, ms: Date.now() - startedAt })
	})
	manager!.onError((err: IRecorderManagerFail) => {
		endTick()
		rec.recording = false
		const msg = err != null && typeof err.errMsg === 'string' ? err.errMsg : ''
		rec.error = (msg.indexOf('auth') >= 0 || msg.indexOf('permission') >= 0 || msg.indexOf('denied') >= 0)
			? '没有录音权限,请到手机「设置」里允许这个 App 使用麦克风,再回来读'
			: '录音没成功(可能麦克风被别的程序占着),关掉别的录音 / 通话软件再试一次'
		const f = pending
		pending = null
		if (f != null) f(null)
	})
}

/** 开始录一次;到 maxMs 自动停,或者页面调 stopRecording()。出错 / 没权限返回 null,原因在 rec.error */
export function startRecording(maxMs: number): Promise<RecResult | null> {
	wire()
	return new Promise<RecResult | null>((resolve) => {
		if (rec.recording) { resolve(null); return }
		pending = resolve
		rec.error = ''
		rec.ms = 0
		rec.recording = true
		startedAt = Date.now()
		endTick()
		ticker = setInterval(() => { rec.ms = Date.now() - startedAt }, 200)
		try {
			manager!.start({ duration: maxMs, sampleRate: 16000, numberOfChannels: 1, format: 'wav' })
		} catch (e) {
			endTick()
			rec.recording = false
			rec.error = '录音没成功(可能麦克风被别的程序占着),关掉别的录音 / 通话软件再试一次'
			pending = null
			resolve(null)
		}
	})
}

export function stopRecording(): void {
	if (!rec.recording || manager == null) return
	try { manager!.stop() } catch (e) { /* 已经停了 */ }
}

/** 页面离开时: 还在录就停掉,别在后台一直录 */
export function abortRecording(): void {
	if (rec.recording && manager != null) {
		pending = null
		try { manager!.stop() } catch (e) { /* 已经停了 */ }
		endTick()
		rec.recording = false
	}
}

/**
 * 把录音交给判定服务(POST /phonetic-practice/readings/judge)。
 * ⚠️ 这个接口会调讯飞(收费),只在孩子真读完一次后调一次。
 * 请求失败(网络断、超时、服务没起)返回 verdict = off: 网络问题不该变成「你读错了」,页面会马上给「我读对了」。
 */
export function judgeRecording(itemId: number, path: string, durationMs: number): Promise<PhJudge> {
	return new Promise<PhJudge>((resolve) => {
		const off: PhJudge = { verdict: 'off', heard: null, error_code: null, error_hint: null, grade: null, reason: null, reading_id: null }
		const form: any = { item_id: String(itemId) }
		if (durationMs > 0) form['duration_ms'] = String(Math.round(durationMs))
		uni.uploadFile({
			url: apiBase() + '/phonetic-practice/readings/judge',
			filePath: path,
			name: 'audio',
			formData: form,
			header: { Authorization: 'Bearer ' + getToken() },
			timeout: 15000,
			success: (res: UploadFileSuccess) => {
				if (res.statusCode < 200 || res.statusCode >= 300) { resolve(off); return }
				try {
					const d = JSON.parse(res.data as string) as any
					resolve({
						verdict: typeof d['verdict'] === 'string' ? d['verdict'] : 'off',
						heard: typeof d['heard'] === 'string' ? d['heard'] : null,
						error_code: typeof d['error_code'] === 'string' ? d['error_code'] : null,
						error_hint: typeof d['error_hint'] === 'string' ? d['error_hint'] : null,
						grade: typeof d['grade'] === 'string' ? d['grade'] : null,
						reason: typeof d['reason'] === 'string' ? d['reason'] : null,
						reading_id: typeof d['reading_id'] === 'number' ? d['reading_id'] : null,
					})
				} catch (e) {
					resolve(off)
				}
			},
			fail: (_: UploadFileFail) => { resolve(off) },
		})
	})
}
