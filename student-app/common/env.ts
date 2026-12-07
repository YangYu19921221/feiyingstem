/**
 * 接口和图片从哪里取。
 *
 * - 发行版(上架的 App、正式小程序)一律连线上 es.feiyingsteam.com。
 * - 开发版(HBuilderX 运行到模拟器 / 微信开发者工具)默认连本机后端 8021 端口,
 *   各端访问本机的地址不一样: 安卓模拟器要写 10.0.2.2,iOS 模拟器和微信开发者工具写 127.0.0.1。
 *   在真手机上跑开发版连不到电脑上的 127.0.0.1,登录页底下能切到「线上」(存在本机 eh_api_origin)。
 * - 图片、配音这些公开的静态文件: App 上打进安装包的(common/appArt.ts 里列着,scripts/sync-app-art.mjs 抄进 static/app/web)
 *   直接读本机;别的(宠物立绘、单词配图、版本文件)发行版和连「线上」时从线上取;开发版连「本机」时从本机 8023 端口取
 *   (在开发电脑上把 frontend/public 用一个静态文件服务开在 8023,模拟器不用走外网,也能看到还没部署的新图)。
 */
// #ifdef APP
import { APP_ART } from './appArt'
// #endif

export const PROD_ORIGIN = 'https://es.feiyingsteam.com'
const DEV_PORT = 8021
const ORIGIN_KEY = 'eh_api_origin'

export function isDevBuild(): boolean {
	return process.env.NODE_ENV === 'development'
}

function localOrigin(): string {
	// #ifdef APP-ANDROID
	return 'http://10.0.2.2:' + DEV_PORT
	// #endif
	// #ifndef APP-ANDROID
	return 'http://127.0.0.1:' + DEV_PORT
	// #endif
}

/**
 * 开发版「填测试号」: 从开发电脑上一个只在本机开的小文件服务(8022 端口)取测试账号,
 * 账号密码不写进代码。正式版没有这个按钮。
 */
export function devAccountUrl(): string {
	// 学生号一次只能在一台设备上登录: 三台模拟器各用一个测试号(安卓 / iPad / iPhone),互相不顶
	let file = '/dev-account.json'
	// #ifdef APP-IOS
	const w = uni.getWindowInfo()
	file = Math.min(w.screenWidth, w.screenHeight) >= 700 ? '/dev-account-ipad.json' : '/dev-account-iphone.json'
	// #endif
	return localOrigin().replace(':' + DEV_PORT, ':8022') + file
}

/** 开发版能选的两个后端 */
export function devOrigins(): { label: string; origin: string }[] {
	return [
		{ label: '本机', origin: localOrigin() },
		{ label: '线上', origin: PROD_ORIGIN },
	]
}

export function apiOrigin(): string {
	if (!isDevBuild()) return PROD_ORIGIN
	const saved = uni.getStorageSync(ORIGIN_KEY)
	if (typeof saved === 'string' && saved !== '') return saved
	return localOrigin()
}

export function setDevOrigin(origin: string): void {
	uni.setStorageSync(ORIGIN_KEY, origin)
}

export function apiBase(): string {
	return apiOrigin() + '/api/v1'
}

/** 前端 public 目录里的图片: asset('/eh/ico/book.webp') */
export function asset(path: string): string {
	if (path.startsWith('http')) return path
	const p = path.startsWith('/') ? path : '/' + path
	// #ifdef APP
	// 打进包里的: 去掉 ?v= 版本号(包里那份就是这一版)读本机
	const q = p.indexOf('?')
	const bare = q >= 0 ? p.substring(0, q) : p
	if (APP_ART.has(bare)) return '/static/app/web' + bare
	// #endif
	if (isDevBuild() && apiOrigin() === localOrigin()) return localOrigin().replace(':' + DEV_PORT, ':8023') + p
	return PROD_ORIGIN + p
}

/** 现在是不是 iOS App(兑换码、体验卡这类入口 iOS 上不放: 苹果要求数字内容走内购) */
export function isIosApp(): boolean {
	// #ifdef APP-IOS
	return true
	// #endif
	// #ifndef APP-IOS
	return false
	// #endif
}
