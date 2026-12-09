// 把网页 public 里界面要用的图(小鹰插画、图标、书封、登录页场景、过关背景、对战场地……)抄进 App 安装包。
// 打进包里的图 App 上直接从本机读: 不用等网络、没网也有图。宠物立绘(38MB)和单词配图(1.3GB)太大,照旧从线上取。
//
// 用法: node student-app/scripts/sync-app-art.mjs          按网页版重新抄一遍(多出来的删掉),并重写 common/appArt.ts
//       node student-app/scripts/sync-app-art.mjs --check  只核对,和网页版不一致退出码 1(check-shared.mjs 会调它)
//
// 抄到 static/app/web/ 下: static/app 是 App 专用目录,小程序包里不带(小程序主包只有 2MB)。
// common/appArt.ts 记着打进包的每个文件,asset() 只对在这张表里的地址改走本机,不在表里的照旧去线上取,
// 所以漏抄一张图也只是从线上取,不会变成裂图。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'frontend/public');
const out = path.join(root, 'student-app/static/app/web');
const listFile = path.join(root, 'student-app/common/appArt.ts');
const check = process.argv.includes('--check');

// [目录(相对 public), 文件名要满足的规则, 要不要进子目录]。只收 App 代码里真用到的格式(网页另有 jpg 兜底版本,App 用不上)
const RULES = [
  ['eh/art', /\.webp$/, false],
  ['eh/art', /^hub-.*\.jpg$/, false],
  ['eh/ico', /\.webp$/, false],
  ['eh/covers', /\.jpg$/, true],
  ['board-art', /\.webp$/, true],
  ['victory', /-[mw]\.webp$/, false],
  ['battle-arena', /\.jpg$/, false],
  ['quest-map', /\.webp$/, false],
  ['phonemes', /\.mp3$/, false],
  ['tools', /\.jpg$/, false],
  ['vfx', /\.webp$/, false],
  ['badges', /\.jpeg$/, false],
  ['', /^(pet-skill-[a-z]+\.webp|fx-victory\.jpeg|fx-achievement\.jpeg|tutor-avatar\.jpg|eagle-original-cutout-v3\.png)$/, false],
];

function walk(dir, deep) {
  const abs = path.join(pub, dir);
  const res = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) { if (deep) res.push(...walk(rel, true)); continue; }
    res.push(rel);
  }
  return res;
}

const want = [];
for (const [dir, re, deep] of RULES) {
  for (const rel of walk(dir, deep)) if (re.test(path.basename(rel))) want.push(rel);
}
want.sort();

const md5 = (p) => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
let bad = 0;
let copied = 0;
let bytes = 0;
for (const rel of want) {
  const src = path.join(pub, rel);
  const dst = path.join(out, rel);
  bytes += fs.statSync(src).size;
  if (fs.existsSync(dst) && md5(src) === md5(dst)) continue;
  if (check) { console.log('没抄或和网页版不一样:', rel); bad++; continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++;
}

// 包里多出来的(网页那边删了 / 改名了)
const have = fs.existsSync(out) ? walk2(out, '') : [];
function walk2(abs, rel) {
  const res = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) res.push(...walk2(path.join(abs, e.name), r));
    else if (e.name !== '.DS_Store') res.push(r);
  }
  return res;
}
const wantSet = new Set(want);
for (const rel of have) {
  if (wantSet.has(rel)) continue;
  if (check) { console.log('包里多出来的:', rel); bad++; continue; }
  fs.unlinkSync(path.join(out, rel));
  console.log('删掉网页那边已经没有的:', rel);
}

const list = [
  '// 这个文件是 scripts/sync-app-art.mjs 生成的,别手改: 打进 App 安装包的界面图(static/app/web 下),asset() 照这张表决定走本机还是线上。',
  'export const APP_ART: Set<string> = new Set<string>([',
  ...want.map((r) => `\t'/${r}',`),
  '])',
  '',
].join('\n');
const oldList = fs.existsSync(listFile) ? fs.readFileSync(listFile, 'utf8') : '';
if (oldList !== list) {
  if (check) { console.log('common/appArt.ts 和要打包的文件对不上'); bad++; }
  else fs.writeFileSync(listFile, list);
}

if (check) {
  console.log(bad ? `打包的界面图有 ${bad} 处和网页版不一致 ← 跑 node student-app/scripts/sync-app-art.mjs` : `打包的界面图一致(${want.length} 个文件)`);
  process.exit(bad ? 1 : 0);
}
console.log(`打包的界面图: ${want.length} 个文件,共 ${(bytes / 1024 / 1024).toFixed(1)}MB,这次抄了 ${copied} 个`);
