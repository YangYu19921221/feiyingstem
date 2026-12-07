// ⚠️ 这个文件是网页版 frontend/src/utils/ehCover.ts 的副本(书封挑哪张、纸签写什么的规则真源在网页版)。
// 改规则先改网页版,再跑 student-app/scripts/check-shared.mjs --fix 同步。
// ---- 以下与网页版一致 ----
/**
 * 学生端新书封(原型 DESIGN.md「书封」):
 * - 人教版课本用**真封面**(public/eh/covers/*.jpg,人教社官网的封面图),孩子一眼认出是手上哪本;
 *   「旧人教版」的封面和现在的课本不一样,不用真封面。
 * - 别的书用同一套飞鹰封面: 一张折纸场景图(public/eh/covers/fy/*.jpg,按书的类型挑)+ 色带 + 白纸签写简称。
 * 只看书名 / 年级 / 册次 / 版本,书名改了封面跟着变。
 */
export interface CoverBook { name: string; grade_level?: string | null; volume?: string | null; series?: string | null }

const CN: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function gradeNum(b: CoverBook): number | null {
  const s = `${b.grade_level || ''} ${b.name}`;
  const m = s.match(/([一二三四五六七八九])年级/) || s.match(/([3-9])年级/);
  if (!m) return null;
  return CN[m[1]] ?? Number(m[1]);
}
function volOf(b: CoverBook): 'a' | 'b' | 'all' | null {
  const s = `${b.volume || ''} ${b.name}`;
  if (/全一册/.test(s)) return 'all';
  if (/上册|上$|\(上\)/.test(s)) return 'a';
  if (/下册|下$|\(下\)/.test(s)) return 'b';
  return null;
}
const isPep = (b: CoverBook) => /人教|PEP/i.test(`${b.series || ''} ${b.name}`) || /^20\d\d高中(必修|选修|选择性必修)/.test(b.name);

/** 人教版真封面的文件名(不带 .jpg);对不上返回 null */
export function pepCoverKey(b: CoverBook): string | null {
  if (!isPep(b) || /旧人教/.test(b.name)) return null;
  const n = b.name;
  const req = n.match(/必修\s*([一二三1-3])/);
  if (req && !/选/.test(n)) return `bx${CN[req[1]] ?? req[1]}`;
  const opt = n.match(/(?:选修|选择性必修)\s*([一二三四1-4])/);
  if (opt) return `xb${CN[opt[1]] ?? opt[1]}`;
  const g = gradeNum(b);
  const v = volOf(b);
  if (!g || g < 3 || g > 9) return null;
  if (g === 9) return v === 'a' ? 'g9a' : v === 'all' ? 'g9all' : null;
  if (!v || v === 'all') return null;
  return `g${g}${v}`;
}

export interface FyCover { img: string; fc: string; t: string; s: string }

const FY: Array<[RegExp, string, string]> = [
  [/语法/, 'grammar', 'var(--yellow)'],
  [/速记|记忆法/, 'speedmemo', 'var(--sky)'],
  [/总复习|复习/, 'review', 'var(--green-btn)'],
  [/入门|启蒙|自然拼读|音标/, 'starter', 'var(--orange)'],
  [/KET|PET|FCE|CAE|CPE|剑桥|YLE/i, 'cambridge', 'var(--coral)'],
  [/中考/, 'zhongkao', 'var(--rose)'],
  [/考研/, 'postgrad', 'var(--navy)'],
  [/雅思|托福|GRE|IELTS|TOEFL|托业|留学|SAT/i, 'abroad', 'var(--sky)'],
  [/四级|六级|CET|大学|专四|专八|专业/i, 'college', 'var(--navy)'],
  [/高考|高中|必修|选修/, 'senior', 'var(--navy)'],
  [/小学|1000/, 'primary1000', 'var(--orange)'],
  [/初中|3500/, 'junior3500', 'var(--green-btn)'],
];

const PREFIX = /^(人教版|旧人教版|新人教版|飞鹰|外研版|译林版|北师大版|沪教版|牛津版)/;

/** 封面纸签上的大字(短,一行放得下)和一行说明 */
export function shortName(b: CoverBook): { t: string; s: string } {
  const n = b.name.replace(/[（(][^）)]*[）)]/g, '').trim();
  const acr = n.match(/[A-Z]{2,}\d?/);
  const num = n.match(/\d{3,}/);
  const g = gradeNum(b);
  const v = volOf(b);
  const req = n.match(/(必修|选修)\s*([一二三四1-4])/);
  let t: string;
  if (req) t = `${req[1]}${CN[req[2]] ?? req[2]}`;
  else if (g) t = `${g}${v === 'a' ? '上' : v === 'b' ? '下' : ''}`;
  else if (acr) t = acr[0];
  else if (num) t = `${num[0]} 词`;
  else {
    const rest = n.replace(PREFIX, '');
    const lv = rest.match(/^([一-鿿]{2})([一二三四五六七八九])/);
    t = lv ? `${lv[1]} ${CN[lv[2]]}` : rest.slice(0, 4);
  }
  const s = n.replace(PREFIX, '').replace(/\s+/g, ' ').slice(0, 12);
  return { t, s };
}

export function fyCoverOf(b: CoverBook): FyCover {
  const n = `${b.name} ${b.series || ''}`;
  const hit = FY.find(([re]) => re.test(n));
  let key = hit?.[1];
  let fc = hit?.[2];
  if (!key) {
    const g = gradeNum(b);
    if (g && g <= 6) { key = 'primary1000'; fc = 'var(--orange)'; }
    else if (g && g <= 9) { key = 'junior3500'; fc = 'var(--green-btn)'; }
    else { key = 'starter'; fc = 'var(--orange)'; }
  }
  const { t, s } = shortName(b);
  return { img: `/eh/covers/fy/${key}.jpg`, fc: fc!, t, s };
}
