// 把网页宠物对战的 27 个音效(frontend/src/utils/battleSfx.ts,浏览器里 Web Audio 现合成)录成 App 用的 mp3:
// student-app/static/sfx/battle/<名字>.mp3。App 没有 Web Audio,只能放现成的文件。
// 网页改了某个声音的合成参数,或者加了新声音,重跑一遍(新声音的名字还要加进 common/battleSfx.ts 的 SFX_NAMES)。
//
// 用法(在仓库根目录): node student-app/scripts/render-battle-sfx.mjs
// 要: frontend 装好依赖(用它的 esbuild)、本机装了 ffmpeg、playwright-core(frontend 里没有时用 NODE_PATH=<装了它的 node_modules>)
//     和一个 Chromium
//     (默认找 ~/Library/Caches/ms-playwright 下最新的 chromium-*,也可以用环境变量 CHROME 指定)。
//
// 做法: 用 esbuild 把网页那份文件打包成浏览器脚本,末尾加一个 __render(name, ctx) —— 和网页一样的
// 总音量 0.55 + 压限,只是目的地换成 OfflineAudioContext;无头 Chromium 里逐个渲染,去掉尾巴上的静音,
// 存 16 位 wav,再用 ffmpeg 转成 64k 单声道 mp3。整体音量 ×2(手机外放),声音之间的大小关系不变。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'frontend/package.json'));
const esbuild = require('esbuild');
let chromium;
try {
  ({ chromium } = require('playwright-core'));
} catch {
  ({ chromium } = await import('playwright-core'));
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-battle-sfx-'));
const src = fs.readFileSync(path.join(root, 'frontend/src/utils/battleSfx.ts'), 'utf8')
  .replace("import type { SfxName } from '../components/battle/fx';", 'type SfxName = string;');
fs.writeFileSync(path.join(work, 'sfx.ts'), `${src}
export const SFX_NAMES = Object.keys(SOUNDS);
export function __render(name: string, c: BaseAudioContext) {
  noiseBuffer = null;
  master = c.createGain();
  master.gain.value = 0.55;
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.knee.value = 18;
  limiter.ratio.value = 6;
  master.connect(limiter);
  limiter.connect(c.destination);
  (SOUNDS as any)[name](c, 0.005);
}
`);
const bundle = esbuild.buildSync({
  entryPoints: [path.join(work, 'sfx.ts')], bundle: true, format: 'iife', globalName: 'SFX', write: false, logLevel: 'warning',
}).outputFiles[0].text;

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  const dirs = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) {
    for (const sub of ['chrome-mac-x64', 'chrome-mac-arm64', 'chrome-mac']) {
      const app = path.join(base, d, sub, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
      if (fs.existsSync(app)) return app;
    }
  }
  return undefined;
}

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
await page.addScriptTag({ content: bundle });
const out = await page.evaluate(async () => {
  const sr = 44100;
  const res = {};
  for (const name of SFX.SFX_NAMES) {
    const c = new OfflineAudioContext(1, sr * 2.2, sr);
    SFX.__render(name, c);
    const d = (await c.startRendering()).getChannelData(0);
    let last = d.length - 1;
    while (last > 0 && Math.abs(d[last]) < 2e-4) last--;
    const n = Math.min(d.length, last + Math.round(sr * 0.03));
    const v = new DataView(new ArrayBuffer(44 + n * 2));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true);
    const u8 = new Uint8Array(v.buffer);
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    res[name] = btoa(bin);
  }
  return res;
});
await browser.close();

const dest = path.join(root, 'student-app/static/sfx/battle');
fs.mkdirSync(dest, { recursive: true });
for (const [name, b64] of Object.entries(out)) {
  const wav = path.join(work, `${name}.wav`);
  fs.writeFileSync(wav, Buffer.from(b64, 'base64'));
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-af', 'volume=2.0', '-ac', '1', '-ar', '44100',
    '-c:a', 'libmp3lame', '-b:a', '64k', path.join(dest, `${name}.mp3`)]);
}
fs.rmSync(work, { recursive: true, force: true });
console.log(`写好 ${Object.keys(out).length} 个: student-app/static/sfx/battle/*.mp3`);
console.log('名字: ' + Object.keys(out).join(' '));
