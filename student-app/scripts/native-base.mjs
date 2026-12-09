// 记下 / 核对安装包的「原生部分」: 热更新(wgt)只换前端资源,换不了原生模块,所以发热更新前要确认这次的代码
// 和孩子手机上那个安装包的原生部分一样。不一样就只能发整包。
//
// 原生部分 = HBuilderX 版本 + 编译规则版本 + 用到的内置模块(manifest 里摇树后的 modules)+ 自己写的 UTS 插件(uni_modules 下的 kotlin 源码)。
//
// 用法(build-android.sh / publish-wgt.sh 会调,一般不用手动跑):
//   node student-app/scripts/native-base.mjs write <导出的资源目录> <安装包版本>   打完整包后写 student-app/native-base.json
//   node student-app/scripts/native-base.mjs check <导出的资源目录>               发热更新前核对,不一样退出码 1 并写清是哪里不一样
//
// native-base.json 的 since: 原生部分和现在一样的最早那个安装包版本(整包只是换了图 / 页面、原生没动时不往后挪),
// 热更新的 native_min 就填它: 装着 since 以后任何一个安装包的孩子都能收到热更新。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APPID = '__UNI__98DD620';
const here = path.dirname(fileURLToPath(import.meta.url));
const baseFile = path.join(here, '..', 'native-base.json');
const [mode, resDir, version] = process.argv.slice(2);
if (!['write', 'check'].includes(mode) || !resDir) {
  console.error('用法: native-base.mjs write <资源目录> <版本> | check <资源目录>');
  process.exit(2);
}

function hbuilderVersion() {
  return execFileSync('defaults', ['read', '/Applications/HBuilderX.app/Contents/Info.plist', 'CFBundleShortVersionString']).toString().trim();
}

function hashDir(dir) {
  const h = crypto.createHash('sha256');
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name !== '.DS_Store') { h.update(path.relative(dir, p)); h.update(fs.readFileSync(p)); }
    }
  };
  walk(dir);
  return h.digest('hex');
}

function fingerprint(res) {
  const mf = JSON.parse(fs.readFileSync(path.join(res, APPID, 'www', 'manifest.json'), 'utf8'));
  const x = mf['uni-app-x'] || {};
  const modules = Object.keys(((mf['app-android'] || {}).distribute || {}).modules || {}).sort();
  const uts = {};
  const um = path.join(res, 'uni_modules');
  if (fs.existsSync(um)) {
    for (const name of fs.readdirSync(um).sort()) {
      const d = path.join(um, name);
      if (fs.statSync(d).isDirectory()) uts[name] = hashDir(d);
    }
  }
  return {
    hbuilderx: hbuilderVersion(),
    compilerVersion: String(x.compilerVersion ?? ''),
    compilerRuleVersion: x.compilerRuleVersion ?? null,
    modules,
    uts,
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const now = fingerprint(resDir);

if (mode === 'write') {
  if (!version) { console.error('write 要带安装包版本'); process.exit(2); }
  const old = fs.existsSync(baseFile) ? JSON.parse(fs.readFileSync(baseFile, 'utf8')) : null;
  const sameNative = old && same(old.native, now);
  const out = { version, since: sameNative ? old.since : version, native: now };
  fs.writeFileSync(baseFile, JSON.stringify(out, null, 2) + '\n');
  console.log(`native-base.json: 安装包 ${version},原生部分从 ${out.since} 起没变${sameNative ? '' : '(这次原生部分变了)'}`);
  process.exit(0);
}

if (!fs.existsSync(baseFile)) { console.error('没有 student-app/native-base.json: 先用 build-android.sh 打一次整包'); process.exit(1); }
const base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
const diffs = [];
const b = base.native;
if (b.hbuilderx !== now.hbuilderx) diffs.push(`HBuilderX 版本变了: 安装包是 ${b.hbuilderx},现在是 ${now.hbuilderx}(热更新包要用同一个版本出)`);
if (b.compilerRuleVersion !== now.compilerRuleVersion) diffs.push(`编译规则版本变了: ${b.compilerRuleVersion} → ${now.compilerRuleVersion}`);
const added = now.modules.filter((m) => !b.modules.includes(m));
if (added.length) diffs.push(`用到了安装包里没有的原生模块: ${added.join(', ')}`);
for (const [name, h] of Object.entries(now.uts)) {
  if (!(name in b.uts)) diffs.push(`新加了原生插件 ${name}`);
  else if (b.uts[name] !== h) diffs.push(`原生插件 ${name} 的代码改了`);
}
if (diffs.length) {
  console.error('这次的改动动了原生部分,不能热更新,要发整包(build-android.sh):');
  for (const d of diffs) console.error('  - ' + d);
  process.exit(1);
}
console.log(`原生部分和安装包 ${base.since}–${base.version} 一样,可以热更新`);
console.log(`NATIVE_MIN=${base.since}`);
