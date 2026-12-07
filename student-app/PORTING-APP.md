# 把网页学生端的页面搬进 App(uni-app x)的规矩

目标: 网页 `frontend/src/pages/*.tsx` 学生端的每一页在 App 里有一份,**样子和网页一模一样、逻辑一行不少**。
样式真源是网页的 `frontend/src/styles/eh.css` + `frontend/src/styles/pages/<页面>.css` + 组件里的类名;
逻辑真源是网页的 .tsx(接口、判分、文案、出错提示全照抄)。App 是 uni-app x 5.38,蒸汽模式(vapor)+ 字节码。

已经搬好、可以照着抄的: `pages/classify/classify.uvue`(分类记忆整套,最完整的样板)、`components/tab-*`(首页四个 tab)、
`components/cl-*`(分类记忆的各步)、`pages/soon/soon.uvue`(最简单的子页面)。**动手前先读 classify.uvue 和 tab-learn.uvue。**

## 一、你能改什么、不能改什么

- 只新建文件: `pages/<你的包>/<页面>.uvue`、`components/<前缀>-<名字>/<前缀>-<名字>.uvue`、`common/<前缀>*.ts`。
  前缀用分配给你的那个(见任务说明),别和别人撞。
- **不要改** `pages.json`、`common/nav.ts`、`manifest.json`、`App.uvue`、已有的 `common/*.ts`、已有的组件。
  需要它们改的(比如共用函数缺一个参数),写进最后的汇报里,我来改。可以在自己的 common 文件里另写一个。
- **不要跑 HBuilderX 的 cli、不要碰模拟器 / adb / xcrun**(三台模拟器我在用,一起编译会打架)。页面写好后我来注册、上机测。
- 不要 git commit / push。
- 新页面没注册进 pages.json 之前不会被编译,所以你写的东西不会弄坏正在跑的 App。

## 二、这个编译模式不做类型检查

字节码模式**编译时不查 TS 类型**,写错的变量名、调不存在的函数,编译照样过,页面打开才报错(而且只在日志里一行红字)。所以:
- 只用这里列出的、或已有代码里**真用过**的写法和 API。不确定的组件 / API / CSS 先查本机的 uni-app x 文档 `/Applications/HBuilderX.app/Contents/HBuilderX/plugins/hbuilderx-ai-chat/uni-agent/knowledges/uni-app-x/docs/`(component/、api/、css/ 下按名字找 .md,里面有各端支持表),再去
  `/Applications/HBuilderX.app/Contents/HBuilderX/plugins/hbuilderx-language-services/builtin-dts/uniappx/node_modules/@dcloudio/uni-app-x/types/` 查 d.ts。
- 每个函数、变量写完自己再对一遍名字;import 的名字到源文件里 grep 确认真有导出。
- `ref` / `computed` / `watch` / `reactive` / `onLoad` / `onShow` / `onHide` / `onUnload` / `onReady` / `onResize` / `onBackPress` 不用 import(自动)。

## 三、.uvue 的写法(App 端只认 CSS 的一部分)

- **文字的样式只能写在 `<text>` 自己身上**,父 view 上的 color / font-size 不会传下来。text 里套 text,里面那层也要自己写 class。
- 只用单个 class 选择器(不写标签选择器、不写 `.a .b`、不写 `:hover`、`::before`、`:nth-child`)。
- 布局只有 flex(**默认竖排**,横排写 `eh-row` 或 `flex-direction: row`)和 `position: absolute / fixed`。没有 grid、没有 `gap`(间距用 margin)、没有 inline。
- 尺寸一律 **px**,不要 rpx、不要 vw/vh/%(高度用 `screen.height` 算)。`min-height` 不含 padding(网页 min-height 132 + padding 14 → App 写 104)。
- 阴影只写一层;没有 `backdrop-filter`、没有渐变以外的花样(`linear-gradient` 能用在 background-image)。
- 多行省略: `lines: 2; text-overflow: ellipsis;`(编译会提示 lines 不标准,不用管)。不要 `:lines`。
- view 默认会裁掉伸出去的子元素,要伸出去写 `overflow: visible`。
- `<input>`: 边框画在外面包的 view 上,**别在运行中换 input 自己的 class**(iOS 上会坏);想点按钮不收键盘写 `hold-keyboard`;
  中文输入法组字时回车要判 `e.detail.value` 而不是自己拼。取值 `@input="(e: UniInputEvent) => { v.value = e.detail.value }"`。
- 列表要滚: `<scroll-view direction="vertical" :style="{ height: ... }">`(或 `flex: 1` 放在有高度的竖排父元素里)。横滚 `direction="horizontal"`。
- 动画: `transition-property: transform, opacity; transition-duration: 300ms;` 能用(opacity / transform / width)。
  **元素刚挂上 60ms 内改样式会直接跳到终点没有动画**,要等 ~100ms 再改。没有 @keyframes。
- 拖动: `@touchstart/@touchmove/@touchend` 拿 `e.touches[0].clientX`;移动中用
  `uni.getElementById('id')?.style.setProperty('transform', 'translate(..px,..px)')` 改,不要每帧改响应式数据。
  量位置: `await uni.getElementById('id')!.getBoundingClientRectAsync()` → `{ left, top, width, height }`。
- emoji 在 iOS 上会变彩色大图标,能用文字就用文字;网页里用 emoji 的地方照用。别用 ↩ 这类会被 iOS 换成 emoji 的符号。
- 图片: `<image :src="asset('/eh/art/xx.webp')" mode="aspectFit" />`,网页 public 下的图都用 `asset()` 取(开发时从本机 8023 取,发行从线上取)。
  App 自带的图在 `static/`(图标 `/static/icons/*.png`)。
  **写死的 `src="/eh/..."` 编译直接失败**(编译器当成本地文件去找,找不到整个 App 停掉),网页的图一律 `:src="asset('/eh/...')"`。
- `align-items` 只认 center / flex-start / flex-end / stretch,写 baseline 编译报错。

## 四、共用的东西(先用它们,别重写)

| 用途 | 在哪 |
|---|---|
| 屏幕尺寸和分档(手机 < 700 / 平板 700–1099 / 大平板 ≥ 1100;≥ 900 网页的电脑布局) | `common/screen.ts`: `screen.width/height/tier/topInset/bottomInset`、`refreshScreen()`、`pagePad()`、`pageTop()`、`pageInner()` |
| 调接口 | `common/http.ts`: `get<T>(path, {query})`、`post<T>(path, body)`、`request('PUT'/'DELETE', ...)`;出错 catch 到 ApiError,`errText(e, '兜底中文')`、`errCode(e)`(如 `need_checkin`)、`errStatus(e)` |
| 图片地址 / 是不是 iOS | `common/env.ts`: `asset(path)`、`isIosApp()`(iOS 上不放兑换码 / 买东西的入口) |
| 跳页 | `common/nav.ts`: `go('/student/units/12/spelling')`(**一律传网页地址**,我来映射到 App 页面)、`back()` |
| 登录的人 | `common/auth.ts`: `getUser()`、`displayName()` |
| 发音(只用后端 Edge TTS 那一个声音,失败就安静,不许用系统 TTS 顶) | `common/audio.ts`: `play(word, wordId, rate)`、`playCounted`、`loop`、`stop`、`ttsUrl` |
| 学习时长 / 发呆 | `common/netTime.ts` `createNetTimer()`(用法见 classify.uvue 的 net);`eh-focus` 组件(30 秒没动提醒、60 秒没动盖一层) |
| 学习相关接口 | `common/learnApi.ts`(startLearning、createRecords、reportStudyTime、myHomework、submitHomework、checkinToday、doCheckin、todayReport、earnFood、myPet、myStats…,签名去文件里看) |
| 可靠提交(断网重试、去重) | `common/submitQueue.ts` `submitReliably` |
| 单词 / 释义 / 音节上色 / 音标 | `common/classify.ts`(Word、meaningOf、meaningParts…)、`common/wordMeaning.ts`、`common/syllables.ts`、`common/ipaPhonemes.ts`、`common/normalizeAnswer.ts`、`common/blankSentence.ts` |
| 结果页挑图 | `common/ehArt.ts`(resultArt、ico、errorArtFor) |
| 书封 | `components/eh-jacket`(props book / width / progress / reading / locked)、`common/ehCover.ts` |
| 宠物种族 / 立绘 | `common/petSpecies.ts` |
| 样式类 | `common/eh.scss`(每个文件 `@import '@/common/eh.scss';`): eh-row、eh-grow、eh-card、eh-pad、eh-btn + eh-btn-primary/green/sky/ghost/off + eh-btn-t / eh-btn-t-ink / eh-btn-t-off、eh-btn-sm + eh-btn-t-sm、eh-chip、eh-h1/h2/h3、eh-t-xs/sm/md/lg、eh-c-*、eh-li、eh-bar/eh-bar-fill、eh-field、eh-section… 颜色变量 $ink $ink2 $orange-btn $paper $paper2 $line $edge … |
| 组件 | `eh-top`(子页面顶栏: title / sub / lined / custom-back + `<template #right>`)、`eh-state`(kind = loading / empty / error / locked,title / desc / art,按钮放 slot)、`eh-sheet`(底部弹层,title / dismissible,`@close`,内容放 slot)、`cl-speak`(喇叭按钮)、`cl-word`(按音节上色的单词)、`cl-ipa`(彩色音标)、`cl-ring`(成绩圆环)、`coin-card`、`eh-nav` |

组件按 easycom 自动找(`components/xx-yy/xx-yy.uvue` 直接写 `<xx-yy>`),不用 import。

### 页面骨架(子页面)

```vue
<template>
	<view class="eh-screen" :style="{ height: screen.height + 'px' }">
		<eh-top title="我的作业" />
		<scroll-view direction="vertical" class="eh-grow">
			<view :style="{ paddingLeft: side + 'px', paddingRight: side + 'px', paddingTop: pageTop() + 'px', paddingBottom: (28 + screen.bottomInset) + 'px' }">
				<eh-state v-if="loading" kind="loading" />
				<eh-state v-else-if="error != ''" kind="error" title="没取到作业" :desc="error">
					<view class="eh-btn eh-btn-primary eh-btn-sm" hover-class="eh-btn-down" @click="load"><text class="eh-btn-t-sm">再试一次</text></view>
				</eh-state>
				<!-- 内容 -->
			</view>
		</scroll-view>
	</view>
</template>
<script setup lang="ts">
	import { screen, refreshScreen, pagePad, pageTop, contentWidth } from '@/common/screen'
	import { get, errText } from '@/common/http'
	const side = computed(() => pagePad() + Math.max(0, (contentWidth() - 1180) / 2))
	onLoad((q) => { /* q['id'] 是字符串 */ load() })
	onShow(() => { refreshScreen() })
	onReady(() => { refreshScreen() })  // 安卓上 onShow 那一下量到的高度偶尔偏小,页面底下空一截;onReady 再量一次
	onResize(() => { refreshScreen() })
</script>
```

- 子页面不画底部导航 / 左边竖栏(`screen.railWidth` 在子页面当 0 用,宽度用 `screen.width`)。网页上 ≥ 900 的两栏布局(eh-split)照做。
- 学习舞台类页面(练习、考试)顶栏照网页的舞台顶栏(✕ + 进度),参考 classify.uvue 的 cl-top;要 `onBackPress` 学到一半先问一句;
  页面根节点 `@touchstart` 调 net.touch();onHide / onShow / onUnload 照 classify.uvue 报时长和切出。
- 平板横放 1180×820、手机 393×852、安卓 1080 宽(约 411 dp)三种都要排得下: 照网页的断点(`screen.width >= 900` 等)分档。

## 五、出错和文案

- 给孩子看的字一律中文、写原因: 用 `errText(e, '兜底的一句中文')`,**不要把英文报错、状态码原样给孩子**。
  出错页给「再试一次」;接口回 `detail.code` 的(need_checkin 等)照网页分别处理。
- 文案和网页**一字不差**(网页改过的口径都是用户定的)。网页写「弱 / 垫底」这类字的地方本来就没有,别自己加。
- 网页里的 toast 用 `uni.showToast({ title, icon: 'none' })`;确认框照网页用页面里自己画的弹层(eh-sheet),不要 `uni.showModal`。

## 六、测试时不准调的接口(花钱 / 扣次数)

- 花钱的 AI: `/ai/memory-hook`(记忆妙招)、小鹰老师提问 `/student/tutor/ask`、作业批改上传、学校考卷上传、纸笔听写批改、OCR、讯飞判读音、画记忆图。
- 扣次数 / 吃票: `POST /student/homework/{id}/start`、宠物闯关 / 对战开打(吃场数)、`/phonetics/videos/{id}/ticket`(次卡会扣天数)、PK 建房进房。
- 代码里照网页写,只是**你自己别用 curl 去调**。只读的 GET 随便调。

## 七、看接口长什么样

本机后端 `http://127.0.0.1:8021`(库是副本 /tmp/eh_sa/test.db,学生 许书宁 id 61)。用:

```bash
/tmp/eh_sa/tools/api.sh GET /student/homework
/tmp/eh_sa/tools/api.sh GET '/student/books/335/progress'
```

它每次现发一个 token,不会把模拟器上的登录顶掉。**不要用账号密码去登录**(会把模拟器顶下线),也不要打印 /tmp/eh_sa/devsrv 里的账号。
接口在后端哪个文件: `grep -rn '"/student/homework"' backend/app/api`。网页怎么调的看 `frontend/src/api/*.ts`。

网页样子: 本机网页开在 http://127.0.0.1:5299(vite),要截图对照可以用 `/tmp/eh_sa/tools/node_modules` 里的 playwright-core,
浏览器 `$HOME/Library/Caches/ms-playwright/chromium-1202/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`,
登录态: 先 `api.sh` 那样现发 token,写进 localStorage 的 `access_token`,`user` 写 `{"id":61,"username":"x","role":"student"}`(可选,做不到就只读 css 对照)。

新图标: 网页线条图标的 SVG 在 `frontend/src/components/eh/EhIcon.tsx`,用
`node /tmp/eh_sa/tools/make_icon.mjs <名字-颜色> '#2B2118' '<svg ...>'` 生成 96×96 PNG 到 static/icons(已有: back/close/chevron/speaker/mic/camera/clip/send/more/history/plus/play/flag/gear/refresh 的若干颜色,先 ls 看)。

## 八、写完交什么

最后的汇报里写清楚:
1. 新建了哪些文件。
2. **路由表**: 每一页「网页地址规则 → App 页面路径 + 参数」,例如 `^/student/units/(\d+)/spelling$ → /pages/practice/spelling?unitId=$1`,
   网页从别处带 `location.state` 进来的(作业 id、groupIndex、fromHomework 等)写清楚 App 用哪个 query 参数接。
3. 每页要在 pages.json 里的 style(都是 `"navigationStyle": "custom"`;学习舞台加 `"disableSwipeBack": true`)。
4. 你没把握的地方、和网页不一样的地方(做不到的写原因)、需要我改共用文件的地方。

## 九、跳页带参数、页面之间传东西

- 网页 `navigate(path, { state: {...} })` 带的东西,App 里写进地址参数: `go('/student/units/12/spelling?assignmentId=5&groupIndex=2&fromHomework=1')`,
  nav.ts 会把 `?` 后面原样接到 App 页面地址上;App 页面 `onLoad((q) => q['assignmentId'])` 取(都是字符串,自己 parseInt)。
  参数名和网页 state 的字段名一样(assignmentId、groupIndex、fromHomework=1、openVideoId…)。分类记忆页已经认 unitId / assignmentId / groupIndex / fromHomework。
- 网页用 sessionStorage 传的(复习的词表 `review_practice_words`、`is_review_practice`、`review_snapshot` 等)→ App 用
  `uni.setStorageSync(同名键, JSON.stringify(...))`,键名不改,对面页面按同名读,读完自己删。
- 一页做完回上一页要刷新的: 上一页 onShow 里重新取数据(App 返回时会触发 onShow)。

## 十、要登录才能取的图片 / 声音 / 文件

`<image>`、`<video>`、音频播放器**带不上 Authorization 头**。网页用 fetch + blob 的地方(讲义页图、老师录音、跟读回放…),App 里:
`uni.downloadFile({ url: apiBase() + path, header: { Authorization: 'Bearer ' + getToken() }, success: (r) => r.tempFilePath })`
拿到本地文件再给 `<image :src>` / 播放器。地址里本来就带票据(`?t=`)的(音标视频串流)直接用。

## 十一、录音、拍照、上传、长连接、流式回答

- 录音: `uni.getRecorderManager()`(start({ format: 'mp3', sampleRate: 16000, numberOfChannels: 1 }) / stop / onStop 拿 tempFilePath)。
  网页按音量判「开口了没」的,App 拿不到逐帧音量时用录音时长兜底,并在汇报里写明。
- 拍照 / 选图: `uni.chooseImage({ count, sourceType: ['camera'] / ['album'] })`,压缩 `uni.compressImage`;
  要 base64 用 `uni.getFileSystemManager().readFile({ filePath, encoding: 'base64' })`。
- 上传文件: `uni.uploadFile({ url, filePath, name, header: { Authorization }, formData })`。
- WebSocket: `uni.connectSocket({ url })` 返回 SocketTask(onOpen / onMessage / onClose / send / close)。地址: apiOrigin() 换成 ws(s)://。
- 流式回答(SSE): `uni.request({ ..., enableChunked: true })` 返回的 task `.onChunkReceived((r) => r.data)`(ArrayBuffer,自己按 UTF-8 解码,
  App 里不一定有 TextDecoder,写一个小的 UTF-8 解码函数,注意一个汉字可能被切在两块之间)。
- 保存图片到相册: `uni.saveImageToPhotosAlbum({ filePath })`;把当前页截成图: `getCurrentPages()` 最后一个页面的 `takeSnapshot`(看 UniPage 的 d.ts)。
- 这些权限(麦克风、相机、相册)的说明文字我来加到 manifest,你在汇报里列出用到了哪几个。
