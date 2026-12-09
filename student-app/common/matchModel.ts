// ⚠️ 这个文件是网页版 frontend/src/components/classify/matchModel.ts 的副本(连连看的规则真源在网页版),
// 只把开头的 import 换成了 ./wordMeaning。改规则先改网页版,再跑 student-app/scripts/check-shared.mjs --fix 同步。
// ---- 以下与网页版一致 ----
import { posMeaning } from './wordMeaning'
/**
 * 分类记忆「连连看」的规则(纯函数,不碰 DOM;tests/test_classify_match_model.py 用 node 跑)。
 *
 * 放在哪: 每一组 分类 → **连连看** → 听写 → 过关。分完类先把英文和中文对上(认得),再去听写(拼得出)。
 * 一组不到 MIN_WORDS 个词(比如最后一组只剩 1 个)不玩,直接去听写。
 *
 * 规则:
 *   1. 一版最多 MAX_PER_BOARD 对,一组按词数平均分成几版(10 个词 = 5 + 5,20 个 = 5 × 4,12 个 = 6 + 6),
 *      先放的是这一组前面的词;拼写一样或中文一样的两个词尽量不放在同一版(放一起孩子分不清是哪个)。
 *   2. 左边英文、右边中文,各自打乱;右边不和左边同一行对着(第 1 行的中文不会正好是第 1 行英文的)。
 *   3. 连对 = 这两张能配(同一个词 / 拼写一样 / 中文一样都算)**并且剩下的还能全部配上**。
 *      同一版里真有两个「大的」时连哪个都算对,但不会让孩子连到最后剩一对配不上的。
 *   4. 同一张卡连错满 HINT_AFTER 次,再选中它时把能配的那张指给他看(还是要他自己点)。
 *   5. 不记分、不写学习记录: 越连到后面剩得越少,最后一对不用想也连得上,对错说明不了会不会。
 *      连错过的词在结束时列出来,让他听写前再看一眼。
 */

export const MAX_PER_BOARD = 6;
export const MIN_WORDS = 3;
export const HINT_AFTER = 2;

export interface MatchWord {
  id: number;
  word: string;
  part_of_speech?: string | null;
  meaning?: string | null;
  phonetic?: string | null;
}

export interface MatchBoard<W extends MatchWord = MatchWord> {
  /** 左边英文,打乱后的顺序 */
  left: W[];
  /** 右边中文,打乱后的顺序(每张卡是某个词的中文,id 就是那个词的 id) */
  right: W[];
}

type Rng = () => number;

/** 这一组玩不玩连连看 */
export function shouldPlayMatch(wordCount: number): boolean {
  return wordCount >= MIN_WORDS;
}

export function spellKey(w: MatchWord): string {
  return (w.word || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** 中文比对用: 去掉空白和标点,「n. 苹果」「n.苹果」算同一个 */
export function meaningKey(w: MatchWord): string {
  return posMeaning(w).toLowerCase().replace(/[\s;；,，、。.·…()（）[\]【】/／]/g, '');
}

/** 这张英文和这张中文能不能配 */
export function canPair(left: MatchWord, right: MatchWord): boolean {
  if (left.id === right.id) return true;
  if (spellKey(left) && spellKey(left) === spellKey(right)) return true;
  const mk = meaningKey(left);
  return mk !== '' && mk === meaningKey(right);
}

/** 两边剩下的卡能不能一一配上(二分图完美匹配,一版最多 6 对,直接增广) */
export function hasPerfectMatching(lefts: MatchWord[], rights: MatchWord[]): boolean {
  if (lefts.length !== rights.length) return false;
  const owner: number[] = new Array(rights.length).fill(-1);
  const tryAssign = (li: number, seen: boolean[]): boolean => {
    for (let ri = 0; ri < rights.length; ri++) {
      if (seen[ri] || !canPair(lefts[li], rights[ri])) continue;
      seen[ri] = true;
      if (owner[ri] < 0 || tryAssign(owner[ri], seen)) {
        owner[ri] = li;
        return true;
      }
    }
    return false;
  };
  for (let li = 0; li < lefts.length; li++) {
    if (!tryAssign(li, new Array(rights.length).fill(false))) return false;
  }
  return true;
}

/** 规则 3: 连这一对算不算对 */
export function judgePair(
  board: MatchBoard,
  matchedLeft: ReadonlySet<number>,
  matchedRight: ReadonlySet<number>,
  leftId: number,
  rightId: number,
): boolean {
  if (matchedLeft.has(leftId) || matchedRight.has(rightId)) return false;
  const l = board.left.find(w => w.id === leftId);
  const r = board.right.find(w => w.id === rightId);
  if (!l || !r || !canPair(l, r)) return false;
  const restL = board.left.filter(w => w.id !== leftId && !matchedLeft.has(w.id));
  const restR = board.right.filter(w => w.id !== rightId && !matchedRight.has(w.id));
  return hasPerfectMatching(restL, restR);
}

/** 规则 4: 选中的这张能配哪张(先找它自己那个词,再找别的能配的);都没有返回 null */
export function partnerOf(
  board: MatchBoard,
  matchedLeft: ReadonlySet<number>,
  matchedRight: ReadonlySet<number>,
  side: 'L' | 'R',
  id: number,
): number | null {
  const others = side === 'L' ? board.right : board.left;
  const ordered = [...others.filter(w => w.id === id), ...others.filter(w => w.id !== id)];
  for (const o of ordered) {
    const ok = side === 'L'
      ? judgePair(board, matchedLeft, matchedRight, id, o.id)
      : judgePair(board, matchedLeft, matchedRight, o.id, id);
    if (ok) return o.id;
  }
  return null;
}

/** 规则 1: 分版。返回每一版的词(还没打乱) */
export function planBoards<W extends MatchWord>(words: W[], max = MAX_PER_BOARD): W[][] {
  const n = words.length;
  if (n === 0) return [];
  const count = Math.ceil(n / max);
  const base = Math.floor(n / count);
  const extra = n % count;
  const caps = Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
  const boards: W[][] = caps.map(() => []);
  const clashes = (b: W[], w: W) => b.some(x => spellKey(x) === spellKey(w) || (meaningKey(x) !== '' && meaningKey(x) === meaningKey(w)));
  for (const w of words) {
    let at = boards.findIndex((b, i) => b.length < caps[i] && !clashes(b, w));
    if (at < 0) at = boards.findIndex((b, i) => b.length < caps[i]);
    boards[at].push(w);
  }
  return boards;
}

export function shuffle<T>(arr: T[], rng: Rng = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 规则 2: 右边打乱到没有一行正好对着(试 60 次,实在不行就用最后一次) */
function derange<T extends MatchWord>(left: T[], rng: Rng): T[] {
  let best = shuffle(left, rng);
  if (left.length < 2) return best;
  for (let t = 0; t < 60; t++) {
    if (best.every((r, i) => r.id !== left[i].id)) return best;
    best = shuffle(left, rng);
  }
  // 兜底: 整体错开一位,一定没有对着的
  return left.map((_, i) => left[(i + 1) % left.length]);
}

export function buildBoards<W extends MatchWord>(words: W[], rng: Rng = Math.random, max = MAX_PER_BOARD): MatchBoard<W>[] {
  return planBoards(words, max).map(ws => {
    const left = shuffle(ws, rng);
    return { left, right: derange(left, rng) };
  });
}

/** 连错过的词: 每次连错,英文那张和中文那张的词都算(两个都弄混了),按第一次出现的先后、不重复 */
export function confusedIds(wrongPairs: Array<[number, number]>): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const [l, r] of wrongPairs) {
    for (const id of [l, r]) {
      if (!seen.has(id)) { seen.add(id); out.push(id); }
    }
  }
  return out;
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 和自己上次比(不和同学比)。prev 为 null = 第一次玩 */
export function bestLine(prev: number | null, now: number): string {
  if (prev == null || !Number.isFinite(prev) || prev <= 0) return '第一次玩,记下这个用时,下次和它比';
  const d = Math.round(prev - now);
  if (d >= 1) return `比上次最快还快了 ${d} 秒`;
  if (d === 0) return '和上次最快一样快';
  return `上次最快是 ${formatClock(prev)}`;
}
