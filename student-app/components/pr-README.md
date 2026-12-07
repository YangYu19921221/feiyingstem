# 单词练习公共件(前缀 pr)

网页真源: `frontend/src/components/practice/*`(PracticeStage / PracticeStatus / PracticeResult / SideCards / AnswerFeedback / PracticeHeader / ProgressDots / SentenceCard / ClozeBank / PracticeLoadError / PracticeLayout / PracticeSidePanel / stageKeys / stepStates)
+ `styles/pages/practice.css` + `styles/eh.css` 里「学习舞台」那段。键盘快捷键 App 没有,一律没做(侧栏「键盘就能做」那张卡也没有)。

后面的例句跟读、纸笔听写、宠物恢复训练照着下面搭: 外壳用 `pr-stage`(或 `pr-layout`),加载 / 出错 / 空 / 没签到用 `pr-status` / `pr-load-error`,结算用 `pr-result`。

## 共用约定

- 样式: 每个文件 `<style lang="scss">` 里写 `@import '@/common/pr.scss';`(已带 eh.scss,不要再导 eh.scss)。里面有 `pr-qcard`(题卡,宽 ≥ 900 再加 `pr-qcard-w`)、`pr-chip` + `pr-chip-sky/orange`、`pr-word`、`pr-ipa`、`pr-mt*` / `pr-ml*`、`pr-lg`(58 高的大按钮)、`pr-textbtn` + `pr-textbtn-t`、`pr-skel`。
- **所有数组 prop 都要传**(`steps`、`cells`、`facts`、`words`、`actions`、`wrongs`、`results` …),别省。字符串 / 布尔 / 数字带 `?` 的有默认值。
- **退出确认三件事**(pr-stage / pr-layout / fillphase 共用): 页面自己管一个 `asking` ref。组件发 `ask`(点了 ✕ 且 exit-text 不空 → 页面把 asking 设 true)、`stay`(点了「接着做」→ 设 false)、`exit`(点了「先退出」→ 页面 `back()`)。`exit-text` 是空串时点 ✕ 直接发 `exit`。系统返回键 / iOS 侧滑在页面的 `onBackPress` 里自己切 asking(见 pages/practice/spelling.uvue 末尾),路由 style 要 `"disableSwipeBack": true`。
- `touch` 事件: 点了屏幕,页面接到 `life.touch()` / `net.touch()`(发呆计时)。
- 步骤 / 状态用的字符串: 进度条每段 `done 绿对 / miss 红错 / now 橙正在做 / fill 橙已填 / skip 灰跳过 / todo 浅`;侧栏题号格每格 `ok 绿 / no 红 / cur 橙框 / a 橙底 / mid 黄 / 空串没做`(`common/prModel.ts` 的 `stepsFromResults` / `cellsFromResults` 能按 对/错/没做 数组直接算)。
- 题卡宽: 舞台中间那一列放得下的题卡内宽用 `stageBodyW(screen.width, true)`(有侧栏的大平板 720,否则 `min(760, 屏宽) − 32`),要算格子大小时再减题卡内边距(≥ 900 是 64 + 2,否则 36 + 2)。

## pr-stage(PracticeStage + PracticeHeader)

学习舞台外壳: 状态栏空位 + 顶栏(✕ / 在哪 + 小字 / 右边小东西 + 第几题)+ 每题一段的进度 + 可选一行作业信息 + 中间一块能滚的内容 + 底部主按钮 + 大平板右侧栏 + 「先退出吗?」弹层。根节点高度 = `screen.height`,页面外面不用再包高度。

| prop | 说明 |
|---|---|
| `where` | 顶栏中间(「七上 Unit 3 · 拼写练习」),必填 |
| `sub` | 顶栏小字(正确率 · 用时),默认 `''` |
| `count` | 右上角第几题(`3/10`),默认 `''` |
| `count-tone` | 题号颜色,`''` 墨色 / `green` 绿(选词填空判完「5/6 对」) |
| `exit-text` | 退出前问一句写的话;空串 = ✕ 直接退 |
| `asking` | 弹层开没开(页面管) |
| `steps` | 进度条每段状态,**必填**,空数组 = 不画 |
| `task` | 顶栏下面那行作业信息,空串没有 |
| `dock` | 有没有底部主按钮(dock slot) |
| `side` | 大平板(≥ 1100)右边放不放 316 宽的侧栏(side slot);手机 / 小平板不画 |
| `bare` | 内容自己管滚动和布局(听写的 cl-dict): 默认 slot 直接铺满顶栏下面那一块,不包滚动条和内边距 |

事件: `ask` / `stay` / `exit` / `touch`。slot: 默认(题卡)、`right`(顶栏右边题号左边的小东西,如「连对 3」)、`dock`、`side`。dock 里多个子元素之间自己加 `margin-top: 8px`。

## pr-layout(PracticeLayout + PracticeSidePanel)

拼写 / 选择题那种「每题一段 + 侧栏题号格 + 刚才错的词」的整套舞台,内部就是 pr-stage + pr-dots + pr-side,`loading` 为 true 时画「正在准备题目…」那一屏。

props: `where`、`sub`、`total`、`results`(`true` 对 / `false` 错 / `null` 没做的数组)、`current-index`、`wrongs`(`PrSideWord[]`)、`wrongs-title`(默认「刚才错的」)、`side-note`、`exit-text`、`asking`、`loading`、`loading-text`、`from-homework`(顶栏下面多一条作业信息)、`group`(按组作业第几组,0 = 整单元)。
事件: `ask` `stay` `exit` `touch`、`speak(i)`(侧栏点了第 i 个错词的喇叭,页面自己 `play`)。slot: 默认、`right`、`dock`。

## pr-status / pr-load-error(PracticeStatus / PracticeLoadError)

- `pr-status`: `kind` = `loading` / `error` / `empty` / `checkin`;`where`(必填)、`title`、`message`、`loading-text`、`can-retry`(error 时有没有「再试一次」,默认 true)、`back-text`(默认「返回单元」)。事件 `retry`(点了「再试一次」,或 checkin 签到成功后)。点 ✕ 和「返回」自己 `back()`。checkin 自己调 `doCheckin()` 并弹「签到成功,开始吧」。
- `pr-load-error`: `message`(必填,出错原因)、`title`(默认「题目暂时没准备好」)、`where`。消息里有「签到」两个字就换成签到那一屏;否则按 `plainReason` 换成孩子看得懂的话。事件 `retry`。

## pr-result(PracticeResult)

统一结算页(上面按分数换色的一块 + 小鹰 + 分数数上来 → 几个数 → 要多练的词 → extra → 按钮),≥ 1100 左右两栏,根节点自带 `screen.height` 高度。出现 350ms 内点底部按钮不算。

props: `where`、`score`(0–100,≥100 绿 / ≥60 橙 / 否则蓝)、`title`、`sub`、`facts`(`PrFact[]`: `v` 大字、`small` 后面的小字、`k` 说明、`tone` = `green` / `orange` / `sky` / `''` / `stars`(v 写亮几颗星))、`words`(`PrResultWord[]`)、`words-title`(空串 = 「要多练的 N 个」)、`actions`(`PrAction[]`,`kind` = `primary` / `ghost` / `text`)、`art`(`spell` / `choice` / `phonetic` / `sentence` / `review` / `pk`,空串用通用 3 张)。
事件: `close`(✕)、`action(i)`(点了第 i 个按钮)、`speak(i)`(点了第 i 个词的喇叭,词的 `canSpeak` 为 true 才有喇叭)、`touch`。slot: `extra`(词那张卡下面,宠物粮 / 学习建议)。

`PrResultWord`(common/prModel.ts): `head` 主行;句子题 `sentence: true` 时 `head` + `mark`(标绿加粗)+ `tail` 拼成整句;第二行 `line` + `strike`(划掉的字)+ `suffix`(橙色加粗)。

## pr-side(SideCards + PracticeSidePanel)

大平板右栏的几张卡,放在 pr-stage 的 `side` slot 里。props: `cells`(题号格,空数组不画)、`map-title`、`map-small`、`legend`(`PrLegend[]`: `swatch` 颜色或 `cur` 橙框)、`note`、`wrongs`(`PrSideWord[]`)、`wrongs-title`、`tips-title` + `tips`(字符串数组,一条一行说明)。事件 `speak(i)`。slot `top`: 放在最上面的自定义卡(选词填空的词库卡)。

## pr-dots(ProgressDots)

`cells`(进度条每段状态数组)。多于 16 段间距从 6 缩到 3。pr-stage 的 `steps` 已经内置它,一般不用单独放。

## pr-feedback(AnswerFeedback)

答完一题的对错说明。props: `ok`(绿 / 红)、`title`、`pick-wrong` + `pick-right`(都不空时标题写成「你选了「X」,这题是「Y」」)、`word`、`word-id`、`phonetic`(已带 / /)、`syllables`(没有传空串)、`meaning`、`note`、`user-answer` + `correct-answer`(答错且没有 title 时写「你的答案 X · 正确答案 Y」)。「下一题」按钮不在里面,页面放在 dock 的主按钮位置。点喇叭读这个词(`common/audio.play`)。

## pr-sentence(SentenceCard)/ pr-cloze(ClozeBank)

选词填空用。`pr-sentence`: `index`、`sentence`(含 `______`)、`translation`、`answer`、`meaning`、`fill-word`、`active`、`checked`、`correct`;事件 `tap`(点了空格位)。`pr-cloze`: `bank`、`used-ids`、`disabled`、`variant`(`dock` 手机钉在主按钮上面 / `side` 大平板侧栏)、`head0` / `head1`(词库上面一行,空串不画);事件 `pick(wordId)`。

## pr-fillphase(SentenceFillPhase)

句子填空整个阶段(含一轮小结),外面是 pr-stage。props: `words`(`Word[]`)、`where`、`record-first`(第一轮第一次作答要不要往外报)、`asking`。事件: `complete(results)`(全对了,参数 `PrFillResult[]`)、`first({wordId, isCorrect, userAnswer})`、`retry-outcome({wordId, fixed, secondAnswer})`、`ask` `stay` `exit` `touch`。重新来一次要换 `:key`。

## pr-achieve

成就解锁全屏展示(网页 AchievementModal,没有入场动画)。`list`(`/achievements/check` 返回的数组),事件 `close`。页面用 `v-if` 控制。

## common/ 下的配套文件

| 文件 | 内容 |
|---|---|
| `prModel.ts` | 类型(PrQuestion / PrSideWord / PrResultWord / PrFact / PrAction / PrCompletion / PrCloze / PrFillResult …)、`spellPrompt` / `quizPrompt` / `copyMistakeText`、`stepsFromResults` / `cellsFromResults`、`fmtClock` / `fmtSpent`、`intArg`、错题练习的本机键(`isMistakePractice` / `mistakeWordIds` …)、成绩页数据(`saveCompletion` / `takeCompletion`,键 `pr_completion`)、`plainReason`、`vibrateWrong`、`stageBodyW` |
| `prApi.ts` | `generateUnitQuiz` / `generateQuizFromWords` / `generateUnitCloze` / `checkAchievements` / `feedPet` / `reportFillRetry` |
| `prPractice.ts` | `createPractice(mode, modeName, questionType, count)`: 取题 + 答题状态 + 逐题交记录 + 做完交作业去成绩页(拼写 / 选择用) |
| `prHomework.ts` | `createHomeworkSubmit()`: 做完交作业(地址带的 assignmentId 优先,否则找本单元同练法没做完的待办;成绩和金币的提示在里面弹) |
| `prLife.ts` | `createStageLife(net, info, beat, reportTail)`: 发呆提醒 / 切出 App / 15 秒心跳 / 关页补报时长;页面在 onShow / onHide / onReady / onUnload 里各调一下 |
| `prGuard.ts` | `createTapGuard(350)`: 防误触(`mark()` / `shift()` / `accidental()`) |
| `prSentenceFill.ts` | 句子填空判分(网页 `utils/sentenceFill.ts` 的副本) |
| `pr.scss` | 共用样式 |

## 成绩页数据格式(`uni.setStorageSync('pr_completion', JSON.stringify(...))`)

`{ mode, modeName, score, total, timeSpent, weakWords: [{ word, meaning, attempts }], unitId, unitName, totalUnitWords }`,和网页 `CompletionNavState` 同名同义。成绩页 onLoad 读一次就删。跳转用 `uni.redirectTo({ url: pageFor('/student/completion') })`(网页是 `navigate(..., { replace: true })`)。
