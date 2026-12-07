/**
 * 开口背「有没有真的开口说」(网页 hooks/useSpeechRecorder 的 VAD 的 App 版)。
 *
 * 网页边录边用 AnalyserNode 每 50ms 量一次音量,RMS > 0.01 就记 50ms 人声,累计够 minSpeechMs 才算开口。
 * App 的录音管理器拿不到逐帧音量,所以改成「录完以后读 wav 文件自己量」:
 * 录的是 16k 单声道 16 位 wav(common/phRecord.ts 同一个设置),按 50ms 一窗算 RMS,同一个 0.01 阈值、同一个 250ms「短于这个当噪音」。
 * 和网页的两处不同:
 * - 没有浏览器的回声消除 / 降噪,房间底噪比网页高,所以阈值跟着这段录音自己的底噪抬一点(底噪 = 最安静的 20% 窗口的 RMS,
 *   阈值取 max(0.01, 底噪 × 3),封顶 0.04,免得孩子一直在说话时把整段说话都当成底噪)。
 * - 读不了文件 / 不是 16 位 wav 时退回「录音总长 − 0.5 秒反应时间」兜底(量不出来也不能卡住孩子)。
 */
export const VAD_RMS = 0.01
export const MIN_SPEECH_MS = 250
const WINDOW_MS = 50

export type SpeechInfo = {
	/** 真量出来的(false = 兜底估的) */
	measured: boolean
	/** 有人声的累计毫秒 */
	speechMs: number
	/** 真的检测到人声(够 250ms) */
	hadSpeech: boolean
}

function fallbackInfo(totalMs: number): SpeechInfo {
	const ms = Math.max(0, totalMs - 500)
	return { measured: false, speechMs: ms, hadSpeech: ms >= MIN_SPEECH_MS }
}

/** 量 wav(16 位 PCM)里有多少毫秒是人声;不是这种格式返回 null */
export function speechMsOfWav(buf: ArrayBuffer): number | null {
	const n = buf.byteLength
	if (n < 44) return null
	const dv = new DataView(buf)
	if (dv.getUint32(0, false) != 0x52494646) return null // 'RIFF'
	let channels = 1
	let rate = 16000
	let bits = 16
	let tag = 1
	let dataOff = -1
	let dataLen = 0
	let off = 12
	while (off + 8 <= n) {
		const id = dv.getUint32(off, false)
		const size = dv.getUint32(off + 4, true)
		if (id == 0x666d7420) { // 'fmt '
			tag = dv.getUint16(off + 8, true)
			channels = dv.getUint16(off + 10, true)
			rate = dv.getUint32(off + 12, true)
			bits = dv.getUint16(off + 22, true)
		} else if (id == 0x64617461) { // 'data'
			dataOff = off + 8
			// 边录边写的文件头里 data 长度可能是 0 或 0xFFFFFFFF: 都按「到文件尾」算
			dataLen = (size == 0 || size > n - dataOff) ? n - dataOff : size
			break
		}
		off += 8 + size + (size % 2)
	}
	if (dataOff < 0 || bits != 16 || (tag != 1 && tag != 0xFFFE) || channels < 1 || rate < 4000) return null

	const stride = channels * 2
	const winFrames = Math.max(1, Math.round(rate * WINDOW_MS / 1000))
	const frames = Math.floor(dataLen / stride)
	const winCount = Math.floor(frames / winFrames)
	if (winCount <= 0) return 0
	const rms: number[] = []
	for (let w = 0; w < winCount; w++) {
		let sum = 0
		let cnt = 0
		const base = dataOff + w * winFrames * stride
		// 隔 3 帧取一个样本,够量音量了,15 秒的录音也只要几十毫秒
		for (let f = 0; f < winFrames; f += 3) {
			const s = dv.getInt16(base + f * stride, true) / 32768
			sum += s * s
			cnt++
		}
		rms.push(Math.sqrt(sum / Math.max(cnt, 1)))
	}
	const sorted = rms.slice().sort((a: number, b: number): number => a - b)
	const floor = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.2))]
	const thr = Math.min(0.04, Math.max(VAD_RMS, floor * 3))
	let speech = 0
	for (const r of rms) if (r > thr) speech += WINDOW_MS
	return speech
}

/**
 * 读录音文件量人声。永远 resolve(出错就用兜底估算)。
 * path: 录音管理器给的临时文件;totalMs: 从点「开始」到停的总毫秒
 */
export function analyseSpeech(path: string, totalMs: number): Promise<SpeechInfo> {
	return new Promise<SpeechInfo>((resolve) => {
		try {
			uni.getFileSystemManager().readFile({
				filePath: path,
				success: (res: any) => {
					try {
						const data = res.data
						if (data == null || typeof data === 'string') { resolve(fallbackInfo(totalMs)); return }
						const ms = speechMsOfWav(data as ArrayBuffer)
						if (ms == null) { resolve(fallbackInfo(totalMs)); return }
						resolve({ measured: true, speechMs: ms, hadSpeech: ms >= MIN_SPEECH_MS })
					} catch (e) {
						resolve(fallbackInfo(totalMs))
					}
				},
				fail: (_: any) => { resolve(fallbackInfo(totalMs)) },
			})
		} catch (e) {
			resolve(fallbackInfo(totalMs))
		}
	})
}
