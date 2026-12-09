/**
 * 热更新(安卓): 页面、逻辑、图片改了,孩子不用重新装 App。
 *
 * - 线上的 app-version.json 里多一段 wgt(student-app/scripts/publish-wgt.sh 写的,别手改):
 *     "wgt": { "version": "1.0.4", "url": "https://…/download/wgt/feiying-english-1.0.4.wgt", "size": 25089779,
 *              "sha256": "…", "native_min": "1.0.3", "notes": "这一版多了什么" }
 * - 这台 App 现在的资源版本(appWgtVersion)比 wgt.version 旧,并且安装包(原生部分,appVersion)不低于 native_min,才更新。
 *   热更新只换前端资源,换不了原生模块;改动用到了安装包里没有的原生模块,publish-wgt.sh 会拦下,要发整包。
 * - 连着 Wi-Fi: 打开 App 后随机等 5–60 秒再在后台下(错开同时打开 App 的孩子: 服务器出口只有 12M,
 *   nginx 那边也限了同时下载的人数,超了回 503,下次打开再试)。用手机流量: 不自动下,首页问一句。
 * - 下完核对大小和 sha256(下了一半、被改过的不装),再 uni.installWgt。装好了不打断孩子:
 *   下次打开 App 自动是新的;首页底部提示「点一下重启就用上了」。
 * - 装不上(和安装包对不上、文件坏了)这个版本记下来不再试;网络问题一天最多试 3 次。
 * - 开发版、iOS、小程序都不做(iOS 上架审核对热更新有要求,真要做时再定;小程序微信自己会更新)。
 */
import { isDevBuild } from './env'
import { compareVersion } from './appUpdate'

export type HotState = {
	/** none 没有 / ask 用的是手机流量,问要不要下 / downloading 在下 / ready 装好了等重启 */
	stage: string
	version: string
	sizeMB: number
	percent: number
	/** 是孩子点了「现在更新」才下的(这时显示进度;自动下的不显示) */
	manual: boolean
}

export const hot = reactive<HotState>({ stage: 'none', version: '', sizeMB: 0, percent: 0, manual: false } as HotState)

type WgtInfo = { version: string; url: string; size: number; sha256: string }

const KEY_READY = 'eh_wgt_ready'
const KEY_BAD = 'eh_wgt_bad'
const KEY_FAIL = 'eh_wgt_fail'
const MAX_FAIL_PER_DAY = 3
/** installWgt 的这些错是「这个包装不上」(版本、appid、编译规则对不上,包本身坏了),再下几遍也一样 */
const FATAL_CODES = [103603, 103608, 103609, 103610, 103611, 103613, 103614, 103615, 103617, 103618, 103619]

let pending: WgtInfo | null = null
let busy = false

function storageStr(k: string): string {
	const v = uni.getStorageSync(k)
	return typeof v == 'string' ? (v as string) : ''
}

function today(): string {
	const d = new Date()
	return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
}

/** 今天这个版本网络失败了几次 */
function failCount(version: string): number {
	const s = storageStr(KEY_FAIL)
	const p = s.split('|')
	if (p.length == 3 && p[0] == today() && p[1] == version) {
		const n = parseInt(p[2])
		return isNaN(n) ? 0 : n
	}
	return 0
}

function addFail(version: string) {
	uni.setStorageSync(KEY_FAIL, today() + '|' + version + '|' + (failCount(version) + 1))
}

/** 这台 App 现在的前端资源版本(装过热更新就是热更新的版本) */
export function wgtVersion(): string {
	// #ifdef APP
	const v = uni.getAppBaseInfo().appWgtVersion
	if (v != null && v != '') return v
	// #endif
	return ''
}

/** 安装包本身(原生部分)的版本 */
function nativeVersion(): string {
	// #ifdef APP
	const v = uni.getAppBaseInfo().appVersion
	if (v != null && v != '') return v
	// #endif
	return ''
}

function readWgt(o: UTSJSONObject): WgtInfo | null {
	const w = o['wgt']
	if (w == null || typeof w != 'object') return null
	const j = w as UTSJSONObject
	const version = typeof j['version'] == 'string' ? (j['version'] as string) : ''
	const url = typeof j['url'] == 'string' ? (j['url'] as string) : ''
	const sha = typeof j['sha256'] == 'string' ? (j['sha256'] as string).toLowerCase() : ''
	const nativeMin = typeof j['native_min'] == 'string' ? (j['native_min'] as string) : ''
	const size = typeof j['size'] == 'number' ? (j['size'] as number) : 0
	if (version == '' || url == '' || sha == '' || nativeMin == '' || size <= 0) return null
	const cur = wgtVersion()
	const nat = nativeVersion()
	if (cur == '' || nat == '') return null
	if (compareVersion(version, cur) <= 0) return null
	if (compareVersion(nat, nativeMin) < 0) return null
	return { version: version, url: url, size: size, sha256: sha } as WgtInfo
}

/** 拿到 app-version.json 以后调一次(eh-update 里): 决定要不要下、什么时候下 */
export function considerHotUpdate(o: UTSJSONObject) {
	if (isDevBuild()) return
	// #ifdef APP-ANDROID
	if (busy) return
	const w = readWgt(o)
	if (w == null) { hot.stage = 'none'; return }
	if (storageStr(KEY_BAD) == w.version) { hot.stage = 'none'; return }
	hot.version = w.version
	hot.sizeMB = Math.max(1, Math.round(w.size / 1048576))
	if (storageStr(KEY_READY) == w.version) { hot.stage = 'ready'; return }
	if (failCount(w.version) >= MAX_FAIL_PER_DAY) { hot.stage = 'none'; return }
	pending = w
	uni.getNetworkType({
		success: (r) => {
			const t = r.networkType
			if (t == 'wifi' || t == 'ethernet') {
				hot.stage = 'none'
				const wait = 5000 + Math.floor(Math.random() * 55000)
				setTimeout(() => { download(false) }, wait)
			} else if (t == 'none') {
				hot.stage = 'none'
			} else {
				hot.stage = 'ask'
			}
		},
		fail: (_) => { hot.stage = 'none' },
	})
	// #endif
}

/** 首页上孩子点了「现在更新」(用手机流量时) */
export function startHotUpdateNow() {
	download(true)
}

function download(manual: boolean) {
	// #ifdef APP-ANDROID
	const w = pending
	if (w == null || busy) return
	busy = true
	hot.manual = manual
	hot.percent = 0
	if (manual) hot.stage = 'downloading'
	const task = uni.downloadFile({
		url: w.url,
		timeout: 600000,
		success: (res) => {
			if (res.statusCode != 200) { failed(w, false); return }
			verifyAndInstall(w, res.tempFilePath)
		},
		fail: (_) => { failed(w, false) },
	})
	task.onProgressUpdate((p) => { hot.percent = Math.round(p.progress) })
	// #endif
}

function verifyAndInstall(w: WgtInfo, path: string) {
	// #ifdef APP-ANDROID
	uni.getFileSystemManager().getFileInfo({
		filePath: path,
		digestAlgorithm: 'sha256',
		success: (info) => {
			if (info.size != w.size || info.digest.toLowerCase() != w.sha256) { failed(w, false); return }
			uni.installWgt({
				filePath: path,
				success: (_) => {
					busy = false
					uni.setStorageSync(KEY_READY, w.version)
					hot.stage = 'ready'
				},
				fail: (e) => { failed(w, FATAL_CODES.indexOf(e.errCode) >= 0) },
			})
		},
		fail: (_) => { failed(w, false) },
	})
	// #endif
}

function failed(w: WgtInfo, fatal: boolean) {
	busy = false
	if (fatal) uni.setStorageSync(KEY_BAD, w.version)
	else addFail(w.version)
	// 自动下的失败不打扰孩子,下次打开再说;点了「现在更新」的告诉他一声
	if (hot.manual) uni.showToast({ title: fatal ? '这次的新内容装不上,等下一版' : '没下载成功,网络好的时候再试', icon: 'none' })
	hot.stage = 'none'
}

/** 装好了,重启一下用上新的(只重启 App 里的页面,登录和学习记录都在) */
export function restartForHotUpdate() {
	// #ifdef APP-ANDROID
	getApp().restart()
	// #endif
}
