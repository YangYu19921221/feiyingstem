# App 学生端搬页面进度(随做随更新)

规矩在 PORTING-APP.md。这份只记: 哪些页已经在 App 里能用、哪些还没搬、上架前要收尾的事。

## 已经能用(三台模拟器上走过)

- 登录(一周七天的场景)、首页四个 tab(今天 / 学习 / 乐园 / 我的)、闯关地图
- 分类记忆整套: 分类 → 听写 → 过关检测 → 过关页 → 小结;最后一组后「快速复习 + 挑一挑」;断点接着学;作业交卷
- 分类记忆的复习 / 错题模式(单元 0,词表由复习页 / 错题本写进本机)—— 代码已写,等复习页搬好一起测
- 共用件: eh-top(子页面顶栏)、eh-state(加载 / 出错 / 空 / 锁)、eh-sheet(底部弹层)

## 已搬进 App(12-06,安卓模拟器上走过,标 * 的还没在模拟器上走过)

- ub 书本单元、书本进度、我的作业
- pr 拼写 / 选择 / 完成页;选词填空*、听写*、句子填空*
- rv 记忆曲线、错题本(错题练习进分类)、错题闯关(地图 / 答题 / 满分庆祝 / 结算,12-06)
  - 网页的「错题练习」页(/student/mistake-practice)没有任何按钮通向它(错题本「先攻克」走的是分类记忆),App 不搬
- ph 音标视频首页、教材目录、卡片写音标、整页写音标、读音标(录音判定没真传);音标听力*(本机没题)、视频播放器*(本机没视频)
- sr 句子背诵(选书 → 选单元 → 听读 → 连词成句 → 开口背 → 默写 → 过关);阅读理解*(本机没文章)
- me 排行榜(三个下拉)、成就徽章(详情弹层)、学习数据、加入班级(输错码有原因)、兑换码(快速打字不丢字母,12-06 修)、改用户名 / 密码(只验了表单提示,没真改)、家长绑定码
- hx 金币明细 / 兑换 / 规则、今日学习报告(保存进相册 / 系统分享 / 复制文字版都走过;今天没布置任务时写明原因)、学习报告(从分类小结进)
- ex 单元考试(开始页 / 四种题 / 答题卡 / 退出和交卷确认)、成绩页(A–D 四档、各题型、学习建议、逐题回顾、全屏拍照)、成绩卡(存相册 / 复制文字);
  手机和平板宽屏(右边答题卡、成绩左右两栏)都走过;时间到自动交卷没等过
  - 键盘弹起时底栏跟着抬到键盘上面(onKeyboardHeightChange;安卓的高度不含底部安全区,要另加)
- pe 我的宠物(养成 / 喂食 / 长大的路 / 最近 / 领养* / 重新集结*)、队伍图鉴、排行、对战大厅(闯关地图 / 场数卡 / 学习增益 / 全班大怪 / 同学的影子 / 对战记录 / 战绩)、
  对战(12-06)、恢复训练(12-06)
  - 对战: 网页的立体战场换成网页给「起不来 3D 的电脑」准备的平面战场(同一张场地图、同一条招式时间线);
    本机测试库上真打过几场: 答对三种出招、重击答错被反击、防守答错、连对 3 题攒大招、咒语拼对放大招(切入画面 + 招式名)、
    咒语拼错只算普通攻击且大招留着、打倒对手、打满 10 回合按血量判、输了受伤去恢复训练、赢了体力回满、结算页(星星 / 首通奖励 / 再看一眼的词 / 下一关);
    手机和平板宽屏(战场在左、答题在右)都走过。打完已把测试库还原成打之前的样子
  - 对战音效: 网页是浏览器里现合成的,App 上放的是用网页同一段合成代码录出来的 27 个 mp3(static/sfx/battle,共 164KB,
    重录用 scripts/render-battle-sfx.mjs);顶栏右上角喇叭是开关,按设备记。安卓上看过系统里确实在出声,**声音好不好听要人听**
  - 没走过: 换宠物(测试号只有一只)、真人对战(要两个号同时在线)、对战中途掉线重连、iPhone / iPad 上的对战页
  - 照网页抄过来的老毛病(没改,和网页一样): 拒绝别人的邀请如果服务器回 403 页面不提示;找对手出错时显示成「没有对手」;
    「最近」那一栏把后端的原始记录直接给孩子看(「练习(classify)得5粮 [基础2+正确率1+模式2+首练0]」)

## 已搬进 App、只在 iPhone 模拟器上编译通过(12-07,按用户「先开发新功能 不用测试」没在设备上走)

- tk 今日小卷、查缺补漏、入学摸底(12-06 搬的,今日小卷安卓上看过选项排版)、线上课堂(课表 / 看直播 / 课件)
- 第二批 例句跟读、纸笔听写(入口 / 听写拍照 / 默写纸)
- ai 学校考卷(列表 / 拍卷子传 / 等读卷 / 丢分报告)、作业批改(拍一页 / 等批改 / 逐题订正 / 批错了?)、
  问小鹰老师(快速 / 深度、流式出字、停止、拍照 / 发文件、说一句、对话记录 / 改名 / 收藏 / 删除、讲法、练习卡 / 小测 / 记忆图 / 去复习按钮、次数用完找老师加)
  - 文字提问走 uni.request 的 enableChunked 一段段收(和网页一样逐段出字);带照片 / 文件的走 uploadFile,**整段回答最后一起出来**(uploadFile 不能流式)
  - 说一句: App 录 wav 传 /student/tutor/voice(后端要跟着改,见下面)
- pk 单词竞赛(取题 / 交答案 / 段位条 / 实时排行 WebSocket / 名次变化小提示 / 结束确认)、
  PK 大厅(邀请码加入 / 观战 / 晋级赛对局 / 详细规则)、PK 房间(等开局选组 / 比赛中分类 · 听写 · 过关检测 / 实时排名 / 队伍榜 / 比完了)
  - PK 房间的连接 common/pkSocket.ts(照网页 usePkSocket: 15 秒心跳、断了重连 5 次、用完给「重试连接」)
  - 比赛中玩家按系统返回键先问一句(网页没有退出按钮;90 秒内回来能接着答)
- 新功能公告(components/eh-whatsnew,挂在首页): 和网页同一份公告,学生那几条由 scripts/sync-whatsnew.mjs 抄成 common/whatsNewData.ts;
  **网页版加了学生公告,发 App 前跑一次 `node student-app/scripts/check-shared.mjs --fix`**(它会顺带重新生成公告);「去看看」只在 App 有那一页时才给
- 不搬: 句子积木(只有老师 / 管理员能进)、错题练习(没有按钮通向它)
- 12-07 下午补的三样(网页全站挂着的):
  - 悬浮宠物 components/eh-petfloat(网页 FloatingPetWidget): 出现在哪儿和网页一样 —— 网页手机上有底部导航的页面都藏掉它(index.css),
    所以 App 里**宽 ≥ 900 才有**(首页「今天」「学习」两格 + 排行、成就、加入班级、记忆曲线、错题本、句子背诵、学校考卷、线上课堂、纸笔听写、音标两页),
    **手机上只有句子背诵的单元列表有**(网页那页没底部导航)。点开看饱食度 / 快乐度 / 经验,按住能拖,松手记住位置(pet_pos);话和网页同一份。
    iPhone 模拟器上看过站位(导航上面、右下角),iPad 宽屏没看,拖动和点开没法在模拟器上点
  - 新版本提示 components/eh-update + common/appUpdate.ts(网页 UpdateNudge): App 不能刷新换代码,改成读线上
    **frontend/public/app-version.json**(跟网页一起部署;`latest` 比这台旧 → 首页底部一条能关的提示;比 `min` 还旧 → 盖住首页关不掉,只能去更新;
    `ios_url` / `android_url` 没填就写「到应用商店搜」)。**发新版 App: 先上架,再改 latest 部署网页;min 平时别动**(后端接口改了旧 App 用不了时才调)。
    开发时系统报的是 HBuilderX 基座的版本(5.38.x),所以开发版不提示,要看样子在本机存 eh_dev_app_version。两种样子模拟器上都截图看过
  - 摄像头看人在不在 components/eh-camera + common/camPresence.ts + uni_modules/eh-face(网页 CameraPresence): 挂在 eh-focus 里,
    有专注力提醒的 8 个学习页都带着;家长同意了才开(GET /student/presence/camera,本机记 10 分钟)。每 2 秒从前置摄像头要一帧(camera 组件 onCameraFrame,
    拿到一帧就停),交给系统人脸检测(iOS Vision / 安卓 android.media.FaceDetector,0 / 90 / 270 度各看一次);10 秒看不到人顶上提醒,人回来报 no_face;
    心跳带 no_face(prLife / classify 登记了补心跳)。小画面放在**左边中间一半贴边**(网页在左下角,App 学习页底部是大按钮会挡住)。
    第一次系统问「允许用相机吗」,孩子点之前不算超时;点了允许 8 秒还开不起来 = 没有摄像头,报 unavailable。Info.plist 相机说明加了这一条用途。
    **模拟器上只验到: 系统弹了相机授权、允许后没有摄像头 → 8 秒报 unavailable、不崩**;真手机上人脸检测准不准、帧方向对不对、发热和耗电**都没验**

**这一批都要上设备走一遍**: 尤其是 PK(两个号同时进一个房间)、竞赛实时排行、小鹰老师流式出字和说一句、拍照上传三页。

## 安卓上踩到的坑(搬页面时照着避开)

- 带 hover-class 的按钮所在 v-if 分支拆掉后,同一位置新按钮的点击会被吞掉(logcat: StyleTransferManager Element not found)。
  固定位置的底栏做成一条一直在的元素,按阶段换字和点击函数(单元考试、阅读理解、兑换码三页都改成这样了);
  对战页的题卡 / 出招区 / 回合结果三块也是一直在、用 v-show 切
- 两个选项并排时,算宽度要把卡片的边框算进去,再留 2px: 正好卡满时安卓按 dp 取整,第二个会掉到下一行
- 模拟器上用 wm size / wm density 切平板后,要把 App 杀掉重开;不重开的话页面按旧的缩放画,看着像排版坏了
- 增量同步偶尔把手机上的 static 整个弄丢(App 一打开就提示 application resources are not detected): 停掉 cli launch 重新跑一遍,整份重新同步
- 输入框每打一个字就改 :value 会把安卓输入法打乱,另用一个只在换题时改的值绑定
- 换行排列(eh-wrap)里的格子别写 min-height: 安卓排行距时把 min-height 当成不含内边距 / 边框的高度,
  格子之间凭空多出「上下内边距 + 边框」那么高的空(今日小卷选项之间多了 20 多)。靠内边距 + 内容撑高;选择练习、读音标目录、
  写音标「还要再写」、考试成绩的标签也一起改了
- 一个 text 里不能一半写死的字、一半是嵌套的 text(编译报 textLayout lower failed / unsupported call setText),拆成几个 text
- 键盘会盖住底部按钮: 输入框写 :adjust-position="false",页面 onKeyboardHeightChange 拿键盘高度传给 pr-stage 的 lift,底栏托到键盘上面
- 一行里按词排的句子(eh-wrap),词间距放在右边(marginRight): 放在左边的话换行后的第一个词会缩进
- 输入框里的占位字不跟 text-align 走,要在 placeholder-style 里另写 text-align: center

- 嵌套 text 必须整个写在一行里(换行会被当成一段静态文字,又变成「一半写死一半嵌套」)
- 模板里不写正则字面量、不写 `{…} as 类型`,挪到 script 里的函数 / computed
- 别给 any 对象下标赋值(`x['k'] = v`,安卓 Kotlin 有风险),另开 ref 存
- UTSJSONObject.keys() iOS 上不支持,遍历键用 toMap().forEach
- 多张图一起传: uni.uploadFile 的 files: [{ name, uri }]
- 等编译: `tail -n 1` 看最后一行到「进入页面 / 失败 / error」;差量编译会连着来好几次,要一次次等

## 图标、启动图、打进包里的图(12-07 下午)

- **App 图标**: 橙色折纸渐变底 + 白色飞鹰踩在一本打开的书上。static/logo/icon-1024.png(iOS,不带透明)、icon-72 / 96 / 144 / 192.png(安卓,圆角);
  manifest 里安卓四档、iOS appstore 一张(其余尺寸 HBuilderX 打包时按它生成)。出图脚本不在仓库里(本机 /tmp/eh_sa/icon/make_icon.py),鹰的形状取自 frontend/public/brand/eagle-mark.png
- **启动图**(云打包才生效,运行到模拟器看不到): 米白底 #FFF8F0,中间圆角图标 +「飞鹰AI英语」(AI 橙色)+「陪你每天学一点英语」。
  安卓 splash/android/xhdpi、xxhdpi.9.png(点九图,上下左右空白处拉伸,图标那块不变形);安卓 12 以上走系统启动界面: splash/android12/icon-*(圆形里的图标)+ brand-*(底部的名字);
  iOS splash/ios/LaunchScreen.zip(DCloud 的 CustomStoryboard 模板: 改了背景色、换了中间的图、去掉底部文字)。字体: 站酷快乐体(OFL)+ Baloo 2(OFL),没用苹果系统字体
- **界面图打进安装包**(scripts/sync-app-art.mjs,check-shared.mjs 会一起核对): 小鹰插画、入口小图标、书封、登录页一周场景、过关背景、对战场地、闯关地图、
  音标键的声音、工具卡片图、徽章、技能 / 粒子特效图等 321 个文件 19.1MB(12-09 补了学习页 5 张入口大图 hub-*.jpg 和书封 fy/ 子目录),抄进 static/app/web(App 专用目录,小程序不带);
  common/appArt.ts 是生成的清单,asset() 在 App 上只对清单里的地址读本机,别的照旧去线上(宠物立绘 38MB、单词配图 1.3GB、app-version.json)。
  **网页那边换了 / 加了图,跑一遍 `node student-app/scripts/sync-app-art.mjs` 再打包**(不跑的话新图从线上取,不会裂)。
  音标键的声音在包里时直接放,不再先下载(phSound)。iPhone 模拟器上首页小鹰和闯关地图从包里读出来了;安卓整份编译通过
- **云打包**: appid 已有(__UNI__98DD620);12-07 预检卡在「DCloud 账号没绑手机号」,要先在 dev.dcloud.net.cn 账号信息里绑手机。
- **安卓包放在自己服务器上下载**(2026-12-09,1.0.1 / versionCode 101,云端证书,和 12-07 那版签名一样能直接覆盖装):
  下载页 https://es.feiyingsteam.com/download/(微信里打开会提示去浏览器),安装包固定地址 /download/feiying-english.apk,另留一份 feiying-english-1.0.1.apk。
  文件在生产 /www/wwwroot/english-helper/download/(**不在 dist 里**,前端整推 dist 删不到它);nginx 两个入口(域名 + IP:3000)都 include eh/download.inc,
  每条下载限 600KB/s(12M 出口,不限的话一个人下载就把正在上课的孩子卡住),50MB 约 90 秒。改前的 vhost 备份 *.conf.bak_download_20261209。
  **发新版**: manifest 的 versionName / versionCode 加一 → `cli pack --project <student-app 绝对路径> --platform android --android.packagename com.feiyingsteam.english --android.androidpacktype 3 --safemode true --async true --json true`
  → `cli pack artifact --ticket …` 拿下载地址 → 下载后 rsync 到上面那个目录(两个名字都换)、改 download/index.html 的版本号 → frontend/public/app-version.json 的 latest / notes 改了,把这个文件单独 rsync 进 dist(装着旧版的 App 首页就会提示更新)。
  打包前先跑 sync-app-art.mjs / check-shared.mjs / sync-whatsnew.mjs(1.0.2 起 App 也有连连看,公告已同步)。
- **1.0.2**(12-09 晚): 分类记忆加「连连看」(components/cl-match,规则 common/matchModel.ts = 网页 matchModel 的副本,check-shared 核对)、
  过关检测成绩页错词英文 + 音标 + 中文一起显示(cl-victory)、分类 / 听写卡片先把后面两个词的配图取回来(nextArts,看不见的 image 放进图片缓存,
  iPhone 模拟器上看过: 停在第 N 个词时第 N+1、N+2 张已经取回来,翻到时不再现取)。iPhone 模拟器上连连看整版连完到结束页;**没在真安卓手机上试**
  **12-09 22:06 已放到下载页**(云打包,排队约 1 小时;签名 SHA-1 7e96c41e… 和 1.0.1 一样,能直接覆盖装),download/ 下 feiying-english.apk 和 feiying-english-1.0.2.apk 两份,
  1.0.1 那份留着;app-version.json 的 latest 改成 1.0.2(装着 1.0.1 的手机首页会提示更新)
- **本地打包**(12-10,用户「你本地打不了包?」→「你帮我操作」;不用排云打包的队): `bash student-app/scripts/build-android.sh`。
  打包工程的配置在 student-app/android-local(进 git,照 DCloud uni-app x 蒸汽模式原生 SDK 5.39 示例删减;模块清单 app/build.gradle 的 AARS),
  原生 SDK / Gradle / 编出来的东西在 ~/feiying-android-build(不进 git,第一次跑自动下载)。签名用 DCloud 云端证书(开发者中心下载的,
  SHA-1 7e96c41e… 和云打包一样,能直接覆盖装),证书、密码、离线打包 AppKey 在 ~/.feiying-android/(只有这个用户能读,不进 git;**换电脑要拷过去**)。
  ⚠️ 这台电脑开着代理 127.0.0.1:7897,Gradle 走代理只有 100KB/s → android-local/gradle.properties 让它直连国内镜像;Gradle 本体从阿里云镜像下、
  按 services.gradle.org 的官方校验和核对(腾讯云镜像那份对不上,别用)。第一次编译约 35 分钟(下依赖),之后几分钟。
  导出的资源用到的每个内置模块都要在 AARS 里(脚本核对,漏了直接停);.so 压缩放(和云打包一样),开发用的框架文件不打进包。
  HBuilderX 升级了要换脚本里的 SDK_URL(原生 SDK 版本必须和 HBuilderX 一致)。
- **热更新**(12-10,用户「现在支持热更新吗」→「现在就做」): 1.0.3 起的安装包能收热更新(安卓;iOS / 小程序不做)。
  只改了页面 / 逻辑 / 图片时不用孩子重新装: manifest 的 versionName 加一 → 提交 → `bash student-app/scripts/publish-wgt.sh "这一版多了什么"`。
  App 那边规则在 common/hotUpdate.ts 文件头: app-version.json 里 wgt 那段 → 连 Wi-Fi 时随机等 5–60 秒后台下(用手机流量先问)→
  核对大小和 sha256 → uni.installWgt → 下次打开就是新的,首页提示「点一下重启就用上了」。装不上的版本记下不再试,网络失败一天最多 3 次。
  **动了原生部分的改动不能热更新**(新的内置模块、改了 uni_modules 下的原生插件、HBuilderX 升级了): publish-wgt.sh 拿 native-base.json
  (build-android.sh 打整包时写的)核对,不一样就拦下,要发整包。热更新包约 25MB(图片占大头),放在服务器 download/wgt/。
  **12-10 已上线**: 下载页是本地打的 1.0.5(能收热更新);发过热更新 1.0.4(只有 1.0.3 安装包收得到,测试用)。安卓模拟器上整条走通过,真手机没装过。
  ⚠️ 这台电脑上的安卓模拟器(swiftshader)点屏幕的坐标和画面对不上(大约差 1.27 倍),测试时按 uiautomator 给的位置点;登录框要点它真实的位置
  安卓包名用 com.feiyingsteam.english、DCloud 云端证书(androidpacktype 3);iOS 要苹果开发者账号和证书

## 后端要跟着 App 一起上线的改动(12-07 14:13 已部署生产,提交 d01a1aa)

- 5 个文件(4 个原有的生产 == d01a1aa^ 无 drift 整推 + 新文件 services/audio_format.py),两个服务都重启,启动日志 0 报错;没登录调这 4 个录音接口回 401。
  备份 /root/eh_code_before_appwav_20261207_1413.tgz(4 个原有文件)。**回滚**: 解出 tgz 覆盖、重启两个服务(audio_format.py 留着没人引用)。⚠️ 没带登录真传一段 wav 试过

- 录音收 wav(services/audio_format.py): App 录的是 wav,开口背 / 例句跟读 / 读音标判定以前只收网页的 webm / mp4,App 传上来会被拒(12-06 改,tests/test_sentence_speech.py 两例)
  - 涉及文件: api/v1/read_aloud.py、api/v1/phonetic_reading.py、api/v1/student/sentence_learning.py、services/audio_format.py
- 小鹰老师「说一句」收 App 的 wav(api/v1/tutor.py upload_voice,12-07 改,tests/test_tutor_voice.py 加 1 例,去掉修改会失败)

## 上架前要收尾

- pages.json: 删掉 `pages/dev/dev`(开发用页面目录)和 `condition` 启动条件(里面有单元考试 unit 113、分类小结两条)
- classify.uvue 里的 devPhase / devGroup、cl-exam 里的 EXAMDUMP 日志删掉
- 安卓权限云打包时按模块自动加;iOS 的相机 / 麦克风 / 相册说明在 Info.plist(已写)
- 微信小程序要用户自己的 AppID;小程序端还没测
- 12-07 12:32 安卓整份编译通过(`cli launch app-android --compile true`,不用开模拟器);逻辑层编出来是 JS(app-service.js),页面没有 Kotlin 类型的问题。
  编译时报的 `max-width: 100% / 78% / 90%` 不支持(音标 cards / read / listening / hub 四页,12-06 搬的)会被忽略,这几页安卓上走过、看着没坏,没改
- iPad / 大屏宽布局: 12-07 那批页面只按网页的断点写了(≥ 900 两栏、≥ 1100 右边侧栏),没看过
- 本机测试库 ai_providers id=1 改回 enabled=1(测试时为了不真调 AI 关掉了)
- backend/uploads/ 是本机测试产生的,别提交
- 本机测试库 /tmp/eh_sa/test.db 里给 id 1、23 两个学生设了测试密码并加进了 61 的班(只是本机副本,iPad / iPhone 各用一个号,三台不互相顶)
