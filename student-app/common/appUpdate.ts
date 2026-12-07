/**
 * App 新版本提示(网页 components/UpdateNudge.tsx 的 App 版)。
 *
 * 网页一刷新就是新代码;App 装在手机上,要去应用商店(或下载新安装包)才换得了,所以做法不同:
 * - 线上放一个小文件 https://es.feiyingsteam.com/app-version.json(源文件 frontend/public/app-version.json,跟网页一起部署):
 *     { "latest": "1.0.1", "min": "1.0.0", "notes": "这一版多了什么", "ios_url": "itms-apps://…", "android_url": "https://…apk" }
 * - 这台 App 的版本(manifest.json 的 versionName)比 latest 旧 → 首页底部一条「有新版本 · 点一下去更新」,能先关掉(下次打开 App 再出)。
 * - 比 min 还旧 → 盖住首页、关不掉,只能去更新(后端改了接口、旧 App 用不了时才把 min 调上去;平时 min 别动)。
 * - 链接没填: 按钮写「到应用商店搜「飞鹰AI英语」更新」,点了不跳。
 * - 文件取不到 / 写坏了: 什么都不提示(不能因为这个文件挡住孩子学习)。
 * 发一个新版 App: 先在商店上架,再改 latest(和 notes),部署网页。
 * 微信小程序自己会更新(微信管),不走这里。
 */
import { asset, isDevBuild } from './env'

export type AppUpdate = {
	level: string        // none / soft / force
	current: string
	latest: string
	notes: string
	url: string
}

const NONE: AppUpdate = { level: 'none', current: '', latest: '', notes: '', url: '' }

/** 这台 App 自己的版本号。
 *  开发时跑在 HBuilderX 的标准基座上,系统报的是基座的版本(5.38.x),不是 manifest 里的,拿它比没有意义:
 *  开发版一律不提示;要看提示长什么样,在本机存一个 eh_dev_app_version(比如 '0.9.0')再回首页。 */
export function appVersion(): string {
	if (isDevBuild()) {
		const d = uni.getStorageSync('eh_dev_app_version')
		return typeof d == 'string' ? (d as string) : ''
	}
	// #ifdef APP
	const info = uni.getAppBaseInfo()
	const v = info.appVersion
	if (v != null && v != '') return v
	// #endif
	return ''
}

/** 比版本号: a 比 b 新返回 1、一样 0、旧 -1(1.10.0 比 1.9.0 新;缺的段当 0) */
export function compareVersion(a: string, b: string): number {
	const pa = a.split('.')
	const pb = b.split('.')
	const n = Math.max(pa.length, pb.length)
	for (let i = 0; i < n; i++) {
		const x = i < pa.length ? parseInt(pa[i]) : 0
		const y = i < pb.length ? parseInt(pb[i]) : 0
		const xi = isNaN(x) ? 0 : x
		const yi = isNaN(y) ? 0 : y
		if (xi > yi) return 1
		if (xi < yi) return -1
	}
	return 0
}

function str(o: UTSJSONObject, k: string): string {
	const v = o[k]
	return typeof v == 'string' ? (v as string).trim() : ''
}

/** 取线上那个小文件,算出要不要提示 */
export function checkAppUpdate(): Promise<AppUpdate> {
	return new Promise<AppUpdate>((resolve) => {
		const current = appVersion()
		if (current == '') { resolve(NONE); return }
		uni.request({
			url: asset('/app-version.json') + '?_=' + Date.now(),
			method: 'GET',
			timeout: 8000,
			success: (res) => {
				if (res.statusCode != 200 || res.data == null || typeof res.data != 'object') { resolve(NONE); return }
				const o = res.data as UTSJSONObject
				const latest = str(o, 'latest')
				const min = str(o, 'min')
				let url = ''
				// #ifdef APP-IOS
				url = str(o, 'ios_url')
				// #endif
				// #ifdef APP-ANDROID
				url = str(o, 'android_url')
				// #endif
				let level = 'none'
				if (min != '' && compareVersion(current, min) < 0) level = 'force'
				else if (latest != '' && compareVersion(current, latest) < 0) level = 'soft'
				resolve({ level: level, current: current, latest: latest, notes: str(o, 'notes'), url: url } as AppUpdate)
			},
			fail: (_) => { resolve(NONE) },
		})
	})
}

/** 打开应用商店 / 下载页;没填链接返回 false */
export function openUpdate(u: AppUpdate): boolean {
	if (u.url == '') return false
	// #ifdef APP
	uni.openSchema(u.url)
	// #endif
	return true
}
