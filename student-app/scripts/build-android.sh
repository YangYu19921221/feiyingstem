#!/bin/bash
# 学生端 App 安卓本地打包(不用排 DCloud 云打包的队)。用法: bash student-app/scripts/build-android.sh
#
# 1. HBuilderX 命令行导出「本地打包 App 资源」(和云打包同一份编译结果)
# 2. 把 student-app/android-local(打包工程的配置,进 git)抄到 ~/feiying-android-build/project,
#    再放进 App 资源、图标、启动图、自己写的原生插件
# 3. gradle 出 release 包,签名用 DCloud 云端证书(和云打包同一个签名,能直接覆盖装)
# 4. 记下这个安装包的原生部分(student-app/native-base.json,发热更新前 publish-wgt.sh 拿它核对)
#
# 本机要有(都不进 git):
#   ~/.feiying-android/feiying-english.keystore   云端证书(DCloud 开发者中心 → 应用 → Android 云端证书 → 下载)
#   ~/.feiying-android/signing.properties         证书路径和密码(storeFile / storePassword / keyAlias / keyPassword)
#   ~/.feiying-android/dcloud.properties          离线打包 AppKey(开发者中心 → 各平台信息 → 查看离线Key)
#   Android SDK(Android Studio 装的,~/Library/Android/sdk)
# 原生 SDK 和 Gradle 第一次跑时自动下载到 ~/feiying-android-build(约 360MB + 230MB)。
# ⚠️ 原生 SDK 的版本要和 HBuilderX 一致: HBuilderX 升级了,把下面 SDK_URL 换成
#    doc.dcloud.net.cn/uni-app-x/native/download/android.html 上对应版本的「蒸汽模式」地址
# ⚠️ 这台电脑开着代理(127.0.0.1:7897),Gradle 走代理只有 100KB/s;android-local/gradle.properties 里已让它直连国内镜像
set -euo pipefail

SDK_VERSION=5.39
SDK_URL="https://web-ext-storage.dcloud.net.cn/uni-app-x/sdk/Android-Vapor/Android-uni-app-x-vapor-SDK@101617-5.39.zip"
GRADLE_ZIP=gradle-9.2.1-all.zip
GRADLE_URL="https://mirrors.aliyun.com/gradle/distributions/v9.2.1/$GRADLE_ZIP"
GRADLE_SHA256=f86344275d1b194688dd330abf9f6f2344cd02872ffee035f2d1ea2fd60cf7f3   # services.gradle.org 官方给的

ROOT="$(cd "$(dirname "$0")/.." && pwd)"           # student-app
BUILD="${EH_ANDROID_BUILD:-$HOME/feiying-android-build}"
PROJ="$BUILD/project"
CLI=/Applications/HBuilderX.app/Contents/MacOS/cli
APPID=__UNI__98DD620
export JAVA_HOME="${JAVA_HOME_OVERRIDE:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"

for f in "$HOME/.feiying-android/signing.properties" "$HOME/.feiying-android/dcloud.properties" "$ANDROID_HOME/platforms"; do
	[ -e "$f" ] || { echo "缺少 $f(见脚本开头)"; exit 1; }
done
HX=$(defaults read /Applications/HBuilderX.app/Contents/Info.plist CFBundleShortVersionString)
case "$HX" in "$SDK_VERSION".*) ;; *) echo "HBuilderX 是 $HX,原生 SDK 是 $SDK_VERSION,对不上(见脚本开头)"; exit 1;; esac

# ---- 第一次: 原生 SDK、Gradle ----
if [ ! -f "$BUILD/SDK/.version-$SDK_VERSION" ]; then
	echo "== 下载原生 SDK $SDK_VERSION"
	rm -rf "$BUILD/download" "$BUILD/SDK" "$BUILD/plugins" "$BUILD/wrapper"
	mkdir -p "$BUILD/download"
	curl -fsSL -o "$BUILD/download/sdk.zip" "$SDK_URL"
	unzip -q "$BUILD/download/sdk.zip" -d "$BUILD/download/unpacked"
	S=$(ls -d "$BUILD"/download/unpacked/Android-*)
	mkdir -p "$BUILD/SDK" "$BUILD/wrapper"
	cp -R "$S/plugins" "$BUILD/plugins"
	cp -R "$S/SDK/libs" "$BUILD/SDK/libs"
	cp "$S/xvnativeproject/gradlew" "$S/xvnativeproject/gradle/wrapper/gradle-wrapper.jar" "$BUILD/wrapper/"
	rm -rf "$BUILD/download"
	touch "$BUILD/SDK/.version-$SDK_VERSION"
fi
if [ ! -f "$BUILD/gradle-dist/$GRADLE_ZIP" ]; then
	echo "== 下载 Gradle"
	mkdir -p "$BUILD/gradle-dist"
	curl -fsSL -o "$BUILD/gradle-dist/$GRADLE_ZIP.part" "$GRADLE_URL"
	if [ "$(shasum -a 256 "$BUILD/gradle-dist/$GRADLE_ZIP.part" | cut -c1-64)" != "$GRADLE_SHA256" ]; then
		rm -f "$BUILD/gradle-dist/$GRADLE_ZIP.part"; echo "Gradle 校验和和官方的对不上,不用"; exit 1
	fi
	mv "$BUILD/gradle-dist/$GRADLE_ZIP.part" "$BUILD/gradle-dist/$GRADLE_ZIP"
fi

VNAME=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['versionName'])" "$ROOT/manifest.json")
VCODE=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['versionCode'])" "$ROOT/manifest.json")
echo "== 版本 $VNAME ($VCODE)"

echo "== 1/4 导出本地打包资源"
rm -rf "$ROOT/unpackage/resources/app-android"
"$CLI" publish app-android --type appResource --project "$ROOT" > /tmp/eh-android-export.log 2>&1 || { tail -30 /tmp/eh-android-export.log; exit 1; }
grep -q "导出 android 成功" /tmp/eh-android-export.log || { tail -30 /tmp/eh-android-export.log; echo "导出没成功"; exit 1; }
RES="$ROOT/unpackage/resources/app-android"
python3 - "$RES/$APPID/www/manifest.json" "$VNAME" "$ROOT/android-local/app/build.gradle" <<'PY'
import json,sys
mf=json.load(open(sys.argv[1]))
if mf['version']['name']!=sys.argv[2]: sys.exit(f"导出的资源版本 {mf['version']['name']} 和 manifest.json 的 {sys.argv[2]} 对不上")
# 用到的每个内置模块都要在打包工程的模块清单里(app/build.gradle 的 AARS),漏了的话那个功能一用就闪退
mods=mf['app-android']['distribute']['modules'].keys()
g=open(sys.argv[3],encoding='utf-8').read()
miss=[m for m in mods if "'"+m+"'" not in g]
if miss: sys.exit('android-local/app/build.gradle 的 AARS 里少了这些模块(照 doc.dcloud.net.cn/uni-app-x/native/modules/android/others.html 加上 aar 和依赖): '+', '.join(miss))
PY

echo "== 2/4 抄进打包工程"
mkdir -p "$PROJ/gradle/wrapper" "$PROJ/app/src/main/assets/apps"
rsync -a "$ROOT/android-local/" "$PROJ/"
cp "$BUILD/wrapper/gradlew" "$PROJ/gradlew"; chmod +x "$PROJ/gradlew"
cp "$BUILD/wrapper/gradle-wrapper.jar" "$PROJ/gradle/wrapper/"
cat > "$PROJ/gradle/wrapper/gradle-wrapper.properties" <<EOF
distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=file\:$BUILD/gradle-dist/$GRADLE_ZIP
distributionSha256Sum=$GRADLE_SHA256
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
EOF
echo "sdk.dir=$ANDROID_HOME" > "$PROJ/local.properties"
RESDIR="$PROJ/app/src/main/res"
for d in xhdpi xxhdpi; do mkdir -p "$RESDIR/drawable-$d"; cp "$ROOT/splash/android/$d.9.png" "$RESDIR/drawable-$d/uniappx_splashscreen.9.png"; done
for d in xhdpi xxhdpi xxxhdpi; do
	mkdir -p "$RESDIR/drawable-$d"
	cp "$ROOT/splash/android12/icon-$d.png" "$RESDIR/drawable-$d/uniappx_splashscreen_icon.png"
	cp "$ROOT/splash/android12/brand-$d.png" "$RESDIR/drawable-$d/uniappx_splashscreen_brand.png"
done
for pair in hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
	d=${pair%%:*}; s=${pair##*:}; mkdir -p "$RESDIR/mipmap-$d"; cp "$ROOT/static/logo/icon-$s.png" "$RESDIR/mipmap-$d/icon.png"
done
rsync -a --delete "$RES/$APPID/" "$PROJ/app/src/main/assets/apps/$APPID/"
# 自己写的原生插件(uni_modules 下的 eh-face / eh-no-suggest): 编译好的 kotlin 源码直接放进 app 模块
rm -rf "$PROJ/app/src/main/java/uts-plugins"
for d in "$RES"/uni_modules/*/utssdk/app-android/src; do
	[ -d "$d" ] || continue
	name=$(basename "$(dirname "$(dirname "$(dirname "$d")")")")
	mkdir -p "$PROJ/app/src/main/java/uts-plugins/$name"
	cp -R "$d/." "$PROJ/app/src/main/java/uts-plugins/$name/"
done

echo "== 3/4 gradle 出包(第一次要下依赖,半小时左右;之后几分钟)"
cd "$PROJ"
if ! ./gradlew --no-configuration-cache --console=plain assembleRelease -PvName="$VNAME" -PvCode="$VCODE" > /tmp/eh-android-gradle.log 2>&1; then
	tail -60 /tmp/eh-android-gradle.log; exit 1
fi
mkdir -p "$BUILD/out"
OUT="$BUILD/out/feiying-english-$VNAME.apk"
cp "$PROJ/app/build/outputs/apk/release/app-release.apk" "$OUT"
APKSIGNER=$(ls -d "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)
"$APKSIGNER" verify --print-certs "$OUT" | grep "SHA-1"

echo "== 4/4 记下原生部分"
node "$ROOT/scripts/native-base.mjs" write "$RES" "$VNAME"
echo "== 好了: $OUT ($(du -h "$OUT" | cut -f1))"
