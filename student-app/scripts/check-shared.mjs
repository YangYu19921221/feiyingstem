// 核对 App 里抄过来的纯逻辑文件和网页版是否一致(规则真源在网页版)。
// 用法: node student-app/scripts/check-shared.mjs        只核对,不一致退出码 1
//       node student-app/scripts/check-shared.mjs --fix  用网页版重写 App 里的副本
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fix = process.argv.includes('--fix');

// [网页版文件, App 副本, App 副本开头的说明 + import(这几行不参与比对)]
const PAIRS = [
  ['frontend/src/components/home/questModel.ts', 'student-app/common/questModel.ts', 4],
  ['frontend/src/config/petSpecies.ts', 'student-app/common/petSpecies.ts', 3],
  ['frontend/src/utils/ehArt.ts', 'student-app/common/ehArt.ts', 3],
  ['frontend/src/utils/ehCover.ts', 'student-app/common/ehCover.ts', 3],
  ['frontend/src/components/auth/loginScenes.ts', 'student-app/common/loginScenes.ts', 3],
  ['frontend/src/components/auth/boardWords.ts', 'student-app/common/boardWords.ts', 3],
  ['frontend/src/utils/wordMeaning.ts', 'student-app/common/wordMeaning.ts', 3],
  ['frontend/src/utils/normalizeAnswer.ts', 'student-app/common/normalizeAnswer.ts', 3],
  ['frontend/src/utils/blankSentence.ts', 'student-app/common/blankSentence.ts', 3],
  ['frontend/src/utils/ipaPhonemes.ts', 'student-app/common/ipaPhonemes.ts', 3],
  ['frontend/src/data/dictationArtUnsafe.ts', 'student-app/common/dictationArtUnsafe.ts', 3],
  ['frontend/src/components/classify/matchModel.ts', 'student-app/common/matchModel.ts', 4],
];

// 网页版开头引的 api 类型、utils/wordMeaning 在 App 里路径不一样,App 副本的说明行里自己 import
const stripWebImports = (s) => s.split('\n').filter((l) => !/^import type .* from '\.\.\/\.\.\/api\//.test(l) && !/^import \{ [\w, ]+ \} from '\.\.\/\.\.\/utils\/wordMeaning';$/.test(l)).join('\n');

let bad = 0;
for (const [webRel, appRel, headLines] of PAIRS) {
  const web = stripWebImports(fs.readFileSync(path.join(root, webRel), 'utf8'));
  const appAll = fs.readFileSync(path.join(root, appRel), 'utf8').split('\n');
  const head = appAll.slice(0, headLines).join('\n');
  const body = appAll.slice(headLines).join('\n');
  if (body === web) { console.log('一致', appRel); continue; }
  if (fix) {
    fs.writeFileSync(path.join(root, appRel), `${head}\n${web}`);
    console.log('已按网页版重写', appRel);
  } else {
    console.log('不一致', appRel, '← 跑 --fix 同步(先确认网页版那份是对的)');
    bad++;
  }
}
// 学生公告(common/whatsNewData.ts)是脚本从网页版 data/whatsNew.ts 生成的,一起核对 / 一起更新
{
  const { spawnSync } = await import('node:child_process');
  const args = [path.join(root, 'student-app/scripts/sync-whatsnew.mjs')];
  if (!fix) args.push('--check');
  const r = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (r.status !== 0) bad++;
}
// 打进 App 安装包的界面图(static/app/web + common/appArt.ts)是 sync-app-art.mjs 从网页 public 抄的,一起核对 / 一起更新
{
  const { spawnSync } = await import('node:child_process');
  const args = [path.join(root, 'student-app/scripts/sync-app-art.mjs')];
  if (!fix) args.push('--check');
  const r = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (r.status !== 0) bad++;
}
process.exit(bad ? 1 : 0);
