// ⚠️ 这个文件是网页版 frontend/src/utils/ehArt.ts 的副本(挑哪张插画的规则真源在网页版)。
// 改规则先改网页版,再跑 student-app/scripts/check-shared.mjs --fix 同步。
// ---- 以下与网页版一致 ----
/**
 * 学生端插画挑哪一张(2026-12-04 第二批图,image2.6 画的折纸小鹰,都在 public/eh/art、public/eh/ico)。
 * 图里一个字都没有,字都是网页写的。出图提示词和原图在 frontend/.impeccable/mocks/student-redesign/art2(不进 git)。
 */

/** 结算页按练法分 6 套,每套 3 档;不传 family 用原来那 3 张通用的 */
export type ArtFamily = 'spell' | 'choice' | 'phonetic' | 'sentence' | 'review' | 'pk';
export type ArtTier = 'great' | 'good' | 'retry';

export function resultArt(tier: ArtTier, family?: ArtFamily): string {
  return family ? `/eh/art/result-${family}-${tier}.webp` : `/eh/art/result-${tier}.webp`;
}

/** 单词练习的 mode → 哪一套结算图 */
export function familyOfMode(mode?: string | null): ArtFamily | undefined {
  switch (mode) {
    case 'spelling':
    case 'dictation':
    case 'sentencefill':
    case 'handwriting':
      return 'spell';
    case 'quiz':
    case 'fillblank':
    case 'exam':
      return 'choice';
    case 'read-aloud':
    case 'readaloud':
      return 'sentence';
    default:
      return undefined;
  }
}

/** 入口小图标(只画东西不画鹰,256 见方透明底) */
export const ico = (name: string) => `/eh/ico/${name}.webp`;

/**
 * 首页问候那只小鹰: 先看节日,再看周末白天,再看几点。
 * 春节按农历,写死了 2027–2031 年的日子(过了 2031 就只按时段,不会出错)。
 * 寒暑假各地不一样,取云南常见的日子: 寒假 1 月 20 日 – 2 月 20 日,暑假 7 月 10 日 – 8 月 31 日。
 */
const SPRING_FESTIVAL: Record<number, [number, number]> = {
  2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3], 2031: [1, 23],
};

export type GreetArt =
  | 'greet-morning' | 'greet-noon' | 'greet-afternoon' | 'greet-evening' | 'greet-night' | 'greet-weekend' | 'greet-rest'
  | 'fest-newyear' | 'fest-spring' | 'fest-school' | 'fest-children' | 'fest-winter' | 'fest-summer';

export function greetArt(d: Date, opts: { noTaskToday?: boolean } = {}): GreetArt {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const md = m * 100 + day;
  const today = new Date(y, m - 1, day).getTime();
  const sf = SPRING_FESTIVAL[y];
  if (sf) {
    const start = new Date(y, sf[0] - 1, sf[1] - 1).getTime(); // 除夕
    const end = new Date(y, sf[0] - 1, sf[1] + 6).getTime(); // 正月初七
    if (today >= start && today <= end) return 'fest-spring';
  }
  if (md === 1231 || md <= 102) return 'fest-newyear';
  if (md === 601) return 'fest-children';
  if ((md >= 901 && md <= 903) || (md >= 301 && md <= 303)) return 'fest-school';
  if (md >= 120 && md <= 220) return 'fest-winter';
  if (md >= 710 && md <= 831) return 'fest-summer';
  const h = d.getHours();
  const weekend = d.getDay() === 0 || d.getDay() === 6;
  if (h >= 5 && h < 19 && opts.noTaskToday) return 'greet-rest';
  if (weekend && h >= 8 && h < 18) return 'greet-weekend';
  if (h >= 5 && h < 11) return 'greet-morning';
  if (h >= 11 && h < 14) return 'greet-noon';
  if (h >= 14 && h < 17) return 'greet-afternoon';
  if (h >= 17 && h < 19) return 'greet-evening';
  return 'greet-night';
}

/**
 * 出错那张图按原因挑: 网络慢 / 连不上 → 小鹰等信号;服务器出问题 / 太忙 → 小鹰修机器;别的用通用那张。
 * 认的是 getErrorMessage 翻出来的中文(utils/errorMessage.plainAxiosMessage 那几句)。
 */
export function errorArtFor(text: string): string {
  if (/网络|连不上|太慢|没等到回应|断网|离线/.test(text)) return '/eh/art/st-slow.webp';
  if (/服务器|太忙|忙不过来|稍等一下|5\d\d/.test(text)) return '/eh/art/st-busy.webp';
  return '/eh/art/error.webp';
}
