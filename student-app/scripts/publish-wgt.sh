#!/bin/bash
# 学生端 App 发热更新(安卓): 只改了页面 / 逻辑 / 图片时用它,孩子不用重新装 App。
# 用法: 先把 student-app/manifest.json 的 versionName 加一(比线上整包和上一次热更新都新),提交代码,然后
#       bash student-app/scripts/publish-wgt.sh "这一版多了什么(一句话)"
#
# 1. 核对: 代码都提交了、版本号够新、原生部分和孩子手机上那个安装包一样(native-base.mjs check;不一样就要发整包)
# 2. HBuilderX 命令行出 wgt(热更新包)
# 3. 传到服务器 /www/wwwroot/english-helper/download/wgt/,核对 sha256
# 4. 改 frontend/public/app-version.json 的 wgt 那段,单独传进线上 dist(装着 App 的手机下次打开就会收到)
# App 那边怎么收、什么时候装,规则在 student-app/common/hotUpdate.ts。
set -euo pipefail

NOTES="${1:-}"
[ -n "$NOTES" ] || { echo '要写一句这一版多了什么: bash student-app/scripts/publish-wgt.sh "……"'; exit 1; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"          # student-app
REPO="$(cd "$ROOT/.." && pwd)"
CLI=/Applications/HBuilderX.app/Contents/MacOS/cli
SITE=https://es.feiyingsteam.com
REMOTE_DIR=/www/wwwroot/english-helper/download/wgt
SSH="ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=8"

cd "$REPO"
if [ -n "$(git status --porcelain -- student-app | grep -v ' student-app/unpackage/' || true)" ]; then
	git status --short -- student-app | head -20
	echo "student-app 里还有没提交的改动,先提交(热更新发出去的必须是 git 里有的那份)"; exit 1
fi

VNAME=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['versionName'])" "$ROOT/manifest.json")
LIVE=$(curl -s "$SITE/app-version.json?_=$(date +%s)")
python3 - "$VNAME" "$LIVE" <<'PY'
import json,sys
v=sys.argv[1]; o=json.loads(sys.argv[2])
def key(s): return [int(x) if x.isdigit() else 0 for x in s.split('.')]
for name,cur in (('线上整包 latest',o.get('latest','')),('上一次热更新',(o.get('wgt') or {}).get('version',''))):
    if cur and key(v)<=key(cur): sys.exit(f'manifest.json 的版本 {v} 不比{name} {cur} 新,先把 versionName 加一')
PY
echo "== 版本 $VNAME"

echo "== 1/4 核对原生部分"
rm -rf "$ROOT/unpackage/resources/app-android"
"$CLI" publish app-android --type appResource --project "$ROOT" > /tmp/eh-wgt-export.log 2>&1 || { tail -30 /tmp/eh-wgt-export.log; exit 1; }
grep -q "导出 android 成功" /tmp/eh-wgt-export.log || { tail -30 /tmp/eh-wgt-export.log; echo "导出没成功"; exit 1; }
NATIVE_MIN=$(node "$ROOT/scripts/native-base.mjs" check "$ROOT/unpackage/resources/app-android" | sed -n 's/^NATIVE_MIN=//p')
[ -n "$NATIVE_MIN" ] || exit 1
echo "   装着 $NATIVE_MIN 及以后安装包的手机都能收到"

echo "== 2/4 出热更新包"
NAME="feiying-english-$VNAME.wgt"
rm -f "$ROOT/unpackage/release/app-android/$NAME"
"$CLI" publish app-android --type wgt --project "$ROOT" --name "$NAME" --confuse true > /tmp/eh-wgt-build.log 2>&1 || { tail -30 /tmp/eh-wgt-build.log; exit 1; }
WGT="$ROOT/unpackage/release/app-android/$NAME"
[ -f "$WGT" ] || { tail -30 /tmp/eh-wgt-build.log; echo "没出来 $WGT"; exit 1; }
SIZE=$(stat -f %z "$WGT")
SHA=$(shasum -a 256 "$WGT" | cut -c1-64)
echo "   $NAME $((SIZE / 1048576))MB"

echo "== 3/4 传到服务器"
$SSH feiying "mkdir -p $REMOTE_DIR"
rsync -a -e "$SSH" "$WGT" "feiying:$REMOTE_DIR/$NAME.tmp"
RSHA=$($SSH feiying "sha256sum $REMOTE_DIR/$NAME.tmp | cut -c1-64 && mv $REMOTE_DIR/$NAME.tmp $REMOTE_DIR/$NAME" | head -1)
[ "$RSHA" = "$SHA" ] || { echo "服务器上的文件和本地对不上($RSHA)"; exit 1; }
CODE=$(curl -s -o /dev/null -w '%{http_code}' -r 0-1023 "$SITE/download/wgt/$NAME")
[ "$CODE" = "206" ] || [ "$CODE" = "200" ] || { echo "公网取不到 $SITE/download/wgt/$NAME ($CODE)"; exit 1; }

echo "== 4/4 改 app-version.json"
python3 - "$REPO/frontend/public/app-version.json" "$VNAME" "$SITE/download/wgt/$NAME" "$SIZE" "$SHA" "$NATIVE_MIN" "$NOTES" <<'PY'
import json,sys
p,v,url,size,sha,nmin,notes=sys.argv[1:]
o=json.load(open(p,encoding='utf-8'))
o['wgt']={'version':v,'url':url,'size':int(size),'sha256':sha,'native_min':nmin,'notes':notes}
open(p,'w',encoding='utf-8').write(json.dumps(o,ensure_ascii=False,indent=2)+'\n')
PY
rsync -a -e "$SSH" "$REPO/frontend/public/app-version.json" feiying:/www/wwwroot/english-helper/frontend/dist/app-version.json
curl -s "$SITE/app-version.json?_=$(date +%s)" | python3 -c "import json,sys;w=json.load(sys.stdin).get('wgt') or {};sys.exit(0 if w.get('version')=='$VNAME' else '线上 app-version.json 没改过来')"
echo "== 好了: 热更新 $VNAME 已经发出去(装着 $NATIVE_MIN 以后安装包的手机,连 Wi-Fi 打开 App 就会在后台更新)"
echo "   记得提交 frontend/public/app-version.json"
