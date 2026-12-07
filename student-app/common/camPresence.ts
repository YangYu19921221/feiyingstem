/**
 * 摄像头看孩子在不在(网页 hooks/useCameraAllowed + utils/cameraPresenceStore 的 App 版)。
 * 规则真源 backend services/focus_watch.py 文件头第 2 条: 家长同意了才开;画面只在这台设备上看,不上传、不保存、不认人。
 *
 * - cameraAllowed(): 问 GET /student/presence/camera,按账号在本机记 10 分钟(学习页来回进不用每次都问;
 *   家长关掉后最多 10 分钟内生效)。问不到一律当不开。只有学生才问。
 * - camState: eh-camera 写、心跳读。active = 这一页开着摄像头(心跳才带 no_face);noFace = 现在看不到人。
 * - setCamBeat(): 发心跳的页面登记一下,看不到人 / 人回来了马上补一次心跳,家长端的「现在」不用等下一个 15 秒。
 */
import { get } from './http'
import { getUser } from './auth'

const TTL_MS = 10 * 60 * 1000

export type CamState = { active: boolean; noFace: boolean }
export const camState = reactive<CamState>({ active: false, noFace: false })

let beatHook: (() => void) | null = null

export function setCamBeat(fn: (() => void) | null): void {
	beatHook = fn
}

export function setCamState(active: boolean, noFace: boolean): void {
	const changed = noFace != camState.noFace
	camState.active = active
	camState.noFace = noFace
	if (changed && beatHook != null) beatHook!()
}

/** 心跳要不要带 no_face: 摄像头开着才带(没开时不带,服务器也就不会显示「看不到人」) */
export function camBeatFlag(): boolean | null {
	return camState.active ? camState.noFace : null
}

export function cameraAllowed(): Promise<boolean> {
	return new Promise<boolean>((resolve) => {
		const u = getUser()
		if (u == null || u.role != 'student') { resolve(false); return }
		const key = 'eh_camera_allowed_' + u.id
		const raw = uni.getStorageSync(key)
		if (typeof raw == 'string' && raw != '') {
			try {
				const c = JSON.parse(raw as string) as UTSJSONObject
				const at = c['at']
				if (typeof at == 'number' && Date.now() - (at as number) < TTL_MS) { resolve(c['enabled'] === true); return }
			} catch (e) { /* 缓存坏了就重新问 */ }
		}
		get<any>('/student/presence/camera').then((r: any) => {
			const on = r['enabled'] === true
			uni.setStorageSync(key, JSON.stringify({ enabled: on, at: Date.now() }))
			resolve(on)
		}).catch((_: any) => { resolve(false) })
	})
}
