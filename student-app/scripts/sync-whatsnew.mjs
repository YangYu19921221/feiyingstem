// 新功能公告: 真源是网页版 frontend/src/data/whatsNew.ts,App 只要给学生看的那几条。
// 这个脚本把学生的条目抄成 student-app/common/whatsNewData.ts(生成的文件,别手改)。
// 用法: node student-app/scripts/sync-whatsnew.mjs          重新生成
//       node student-app/scripts/sync-whatsnew.mjs --check  只核对,和网页版对不上退出码 1
// 网页版加了学生公告 → 跑一次这个脚本,再发 App。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const check = process.argv.includes('--check');
const require = createRequire(path.join(root, 'frontend/package.json'));
const esbuild = require('esbuild');

const src = path.join(root, 'frontend/src/data/whatsNew.ts');
const out = path.join(root, 'student-app/common/whatsNewData.ts');

const built = await esbuild.build({ entryPoints: [src], bundle: true, format: 'esm', platform: 'node', write: false });
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'eh-whatsnew-')), 'whatsNew.mjs');
fs.writeFileSync(tmp, built.outputFiles[0].text);
const mod = await import(pathToFileURL(tmp).href);

const items = mod.WHATS_NEW.filter((e) => e.roles.includes('student'));
const q = (s) => JSON.stringify(s ?? '');
const lines = items.map((e) => `\t{ id: ${q(e.id)}, date: ${q(e.date)}, title: ${q(e.title)}, desc: ${q(e.desc)}, where: ${q(e.where)}, route: ${q(e.route)}, gate: ${q(e.gate)} } as WhatsNewItem,`);
const text = `// 自动生成,别手改: node student-app/scripts/sync-whatsnew.mjs(真源 frontend/src/data/whatsNew.ts 里 roles 带 student 的条目)
// route 是网页版地址,App 里用 common/nav 的 go() 换成 App 页面;gate = tutor / paper 时先问这个孩子能不能用,能用才弹。

export type WhatsNewItem = { id: string; date: string; title: string; desc: string; where: string; route: string; gate: string }

export const WHATS_NEW_GRACE_DAYS = ${Number(mod.WHATS_NEW_GRACE_DAYS) || 30}

/** 新到旧 */
export const WHATS_NEW_STUDENT: WhatsNewItem[] = [
${lines.join('\n')}
]
`;

if (check) {
  const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (cur === text) { console.log('一致', path.relative(root, out), `(${items.length} 条)`); process.exit(0); }
  console.log('不一致', path.relative(root, out), '← 跑 node student-app/scripts/sync-whatsnew.mjs 重新生成');
  process.exit(1);
}
fs.writeFileSync(out, text);
console.log('已生成', path.relative(root, out), `(${items.length} 条学生公告)`);
