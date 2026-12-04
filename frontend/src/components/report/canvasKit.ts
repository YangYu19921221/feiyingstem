/**
 * 家长分享图(学习报告 / 今日学习报告)共用的 canvas 画法
 *
 * 为什么 canvas 现画、不让 AI 出整张图: 生图模型画不准中文和单词表(会编字母),每张 15–60 秒还按张计费。
 * 插画只用不带字的小鹰(public/eh/art/result-*.webp,透明底;取不到退回 public/report-card/*.jpg 白底图),
 * 字、分数、单词全部来自孩子的真实作答。
 *
 * 样子跟学生端「折纸课桌」同一套: 米白底、白卡纸带底边、浅色头图、数字用 Baloo 2、单词用 Andika。
 * 颜色值照 styles/eh.css 的 :root 抄过来(canvas 读不到 CSS 变量),改色先改那边再同步这里。
 * 导出的名字和参数都没变: 单元考试证书(unitExam/drawExamCert)和过关成绩图也在用 W / prepareCanvas / fillRoundRect / fitText / loadImage。
 */
import type { ReportTier } from '../../utils/learningReport';

export const W = 750;                 // 逻辑宽度,布局都按它算
const SCALE = 1.5;                    // 输出 1125 像素宽: 发到群里点开放大,字不糊
/** 画布像素总量上限。iOS Safari 超过约 1678 万像素直接画不出(toDataURL 返回空图),留余量 */
const MAX_PIXELS = 12_000_000;
export const PAD = 40;
export const CONTENT_W = W - PAD * 2;
const FAMILY = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
export const font = (size: number, weight = 400) => `${weight} ${size}px ${FAMILY}`;
/** 分数、个数: Baloo 2(页面上 eh.css 声明的那份,画之前先 loadReportFonts) */
export const fontNum = (size: number) => `800 ${size}px "Baloo2", "Arial Rounded MT Bold", ${FAMILY}`;
/** 英文单词: Andika(小学生认字母的字形,a / g 是手写体) */
export const fontWord = (size: number) => `700 ${size}px "Andika", "Baloo2", "Avenir Next", ${FAMILY}`;

/** eh.css :root 里用到的几个颜色 */
export const EH = {
  ground: '#FFF8F0', paper: '#FFFFFF', paper2: '#FFF3E6', line: '#F0E2D2', edge: '#E9D6C2',
  ink: '#2B2118', ink2: '#6B5848', ink3: '#7A6655',
  orange: '#FF6B35', orangeBtn: '#EE5A1F', orangeDeep: '#C2410C', orangeSoft: '#FFE8DC',
  yellow: '#FFD23F', yellowDeep: '#8A5A00', yellowSoft: '#FFF5CC', yellowEdge: '#E0A800',
  sky: '#1FA2E0', skyDeep: '#0A6FA3', skySoft: '#E2F4FD',
  green: '#5FD35F', greenBtn: '#2FA84F', greenDeep: '#1B7A34', greenSoft: '#E4F8E4',
  coral: '#FF5757',
} as const;

export const HEADER_H = 340;
export const CARD_Y = 300;            // 成绩卡压在头图下沿
export const TITLE_H = 56;
export const SECTION_GAP = 36;
export const FOOTER_H = 120;

/**
 * main: 分档的主色(胶囊底);soft: 浅底;deep: 写字用的深色;head / headInk: 头图底色和机构名颜色;art: 小鹰插画
 * 低分不用红色: 图要发到群里,红字分数等于当众难堪,蓝色是「还在路上」
 */
export const TIER_COLOR: Record<ReportTier, { main: string; soft: string; deep: string; head: string; headInk: string; art: string }> = {
  excellent: { main: EH.greenBtn, soft: EH.greenSoft, deep: EH.greenDeep, head: EH.orangeSoft, headInk: EH.orangeDeep, art: 'result-great' },
  good: { main: EH.orangeBtn, soft: EH.orangeSoft, deep: EH.orangeDeep, head: EH.orangeSoft, headInk: EH.orangeDeep, art: 'result-good' },
  keep: { main: EH.sky, soft: EH.skySoft, deep: EH.skyDeep, head: EH.skySoft, headInk: EH.skyDeep, art: 'result-retry' },
};

function roundPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** canvas 的 roundRect 要 iOS 16+ / Chrome 99+,老 iPhone 的微信里没有,退成直角矩形 */
export function fillRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  roundPath(ctx, x, y, w, h, r);
  ctx.fill();
}

export function strokeRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string, lw = 1.5) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  roundPath(ctx, x + lw / 2, y + lw / 2, w - lw, h - lw, r);
  ctx.stroke();
  ctx.restore();
}

/** 放不下就截断加省略号(按字符而非 UTF-16 码元截,不会切坏生僻字) */
export function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  const chars = Array.from(text);
  while (chars.length > 0 && ctx.measureText(`${chars.join('')}…`).width > maxW) chars.pop();
  return `${chars.join('')}…`;
}

/** 折行。英文单词整体不拆(建议里常有「apple 写成了 aple」),中文逐字可断;超出行数末行加省略号 */
export function breakLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const tokens = text.match(/[A-Za-z0-9'’-]+|[\s\S]/gu) ?? [];
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < tokens.length; i += 1) {
    const test = line + tokens[i];
    // 标点不放行首(「。」单独掉到下一行很难看),宁可这一行略超一点
    if (line && /^[，。、；：！？）」』”,.;:!?)]$/.test(tokens[i])) {
      line = test;
      continue;
    }
    if (line && ctx.measureText(test).width > maxW) {
      if (lines.length === maxLines - 1) {
        lines.push(fitText(ctx, line + tokens.slice(i).join(''), maxW));
        return lines;
      }
      lines.push(line.trimEnd());
      line = tokens[i].trimStart();
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** 小节标题: 一个色点 + 标题,右边灰字补一句(几个 / 几份) */
export function sectionTitle(ctx: CanvasRenderingContext2D, y: number, title: string, bar: string, extra?: string) {
  ctx.textAlign = 'left';
  ctx.fillStyle = bar;
  ctx.beginPath();
  ctx.arc(PAD + 8, y + 24, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = EH.ink;
  ctx.font = font(30, 800);
  ctx.fillText(title, PAD + 26, y + 34);
  if (extra) {
    ctx.fillStyle = EH.ink3;
    ctx.font = font(24, 700);
    ctx.textAlign = 'right';
    ctx.fillText(extra, W - PAD, y + 34);
    ctx.textAlign = 'left';
  }
}

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);   // 插画丢了照样出报告,只是少一只鹰
    img.src = src;
  });
}

/** 退回的白底 jpg 要放进白色圆里画(否则一块白方块贴在彩色头图上) */
const BOXED = new WeakSet<HTMLImageElement>();

export async function tierArt(tier: ReportTier): Promise<HTMLImageElement | null> {
  const base = import.meta.env.BASE_URL;
  const img = await loadImage(`${base}eh/art/${TIER_COLOR[tier].art}.webp`);
  if (img) return img;
  const old = await loadImage(`${base}report-card/${tier}.jpg`);
  if (old) BOXED.add(old);
  return old;
}

/** 画之前等 Baloo 2 / Andika 到位(页面上一般已经加载过),不然退回系统字体 */
export async function loadReportFonts(): Promise<void> {
  try {
    await Promise.all([document.fonts?.load(fontNum(40)), document.fonts?.load(fontWord(30))]);
  } catch { /* 字体没到也照样画 */ }
}

/** 量字用的离屏 context(排版先算总高,再按总高建画布 —— canvas 改尺寸会清空内容,不能边画边长) */
export function measureContext(): CanvasRenderingContext2D {
  const m = document.createElement('canvas').getContext('2d');
  if (!m) throw new Error('canvas unavailable');
  return m;
}

/** 按总高建画布。图特别长时超出像素上限就降清晰度,不让整张图画不出来 */
export function prepareCanvas(canvas: HTMLCanvasElement, height: number): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  const scale = Math.min(SCALE, Math.sqrt(MAX_PIXELS / (W * height)));
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(height * scale);
  ctx.scale(scale, scale);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = EH.ground;
  ctx.fillRect(0, 0, W, height);
  return ctx;
}

const ART = 250;

/** 浅色头图 + 右边站在成绩卡上的小鹰 + 左侧 机构名/标题/几行说明/日期 */
export function drawHeader(
  ctx: CanvasRenderingContext2D,
  opts: { orgName: string | null; title: string; lines: string[]; meta: string; art: HTMLImageElement | null; tier?: ReportTier },
) {
  const tc = TIER_COLOR[opts.tier ?? 'good'];
  ctx.fillStyle = tc.head;
  ctx.fillRect(0, 0, W, HEADER_H);
  // 头图上两道淡淡的折痕,像一张对折过的纸
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.moveTo(W * 0.56, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, HEADER_H * 0.62);
  ctx.closePath();
  ctx.fill();

  const ax = W - PAD - ART + 14;
  const ay = CARD_Y - ART + 6;            // 脚踩在成绩卡上沿
  if (opts.art) {
    if (BOXED.has(opts.art)) {
      const cx = ax + ART / 2;
      const cy = ay + ART / 2 - 10;
      ctx.fillStyle = EH.paper;
      ctx.beginPath();
      ctx.arc(cx, cy, 112, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 106, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(opts.art, cx - 106, cy - 106, 212, 212);
      ctx.restore();
    } else {
      const r = opts.art.naturalWidth / Math.max(1, opts.art.naturalHeight);
      const w = r >= 1 ? ART : ART * r;
      const h = r >= 1 ? ART / r : ART;
      ctx.drawImage(opts.art, ax + (ART - w) / 2, ay + (ART - h), w, h);
    }
  }

  // 文字在左侧,让出小鹰的位置
  const textMax = ax - 12 - PAD;
  ctx.textAlign = 'left';
  ctx.fillStyle = tc.headInk;
  ctx.font = font(24, 800);
  ctx.fillText(fitText(ctx, opts.orgName || '学习报告', textMax), PAD, 70);

  let size = 48;
  ctx.font = font(size, 900);
  while (size > 34 && ctx.measureText(opts.title).width > textMax) {
    size -= 2;
    ctx.font = font(size, 900);
  }
  ctx.fillStyle = EH.ink;
  ctx.fillText(fitText(ctx, opts.title, textMax), PAD, 134);

  let ly = 184;
  ctx.font = font(26, 600);
  ctx.fillStyle = EH.ink2;
  for (const ln of opts.lines) {
    ctx.fillText(fitText(ctx, ln, textMax), PAD, ly);
    ly += 38;
  }
  ctx.font = font(22, 600);
  ctx.fillStyle = EH.ink3;
  ctx.fillText(fitText(ctx, opts.meta, textMax), PAD, ly);
}

/** 白卡纸: 一道底边 + 软阴影 + 细边框(和页面上 eh-card 一个样) */
export function drawCard(ctx: CanvasRenderingContext2D, y: number, h: number, x = PAD, w = CONTENT_W, r = 28) {
  ctx.save();
  ctx.shadowColor = 'rgba(110,62,18,0.16)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = EH.edge;
  fillRoundRect(ctx, x, y + 4, w, h, r);
  ctx.restore();
  ctx.fillStyle = EH.paper;
  fillRoundRect(ctx, x, y, w, h, r);
  strokeRoundRect(ctx, x, y, w, h, r, EH.line);
}

export const STAT_H = 100;

/** 成绩卡下方三格小数字(数值 + 单位 + 说明);baseline = 数值那一行的基线,格子上沿在 baseline - 56 */
export function drawStats(ctx: CanvasRenderingContext2D, baseline: number, stats: Array<[string, string, string]>) {
  const left = PAD + 28;
  const gap = 14;
  const colW = (CONTENT_W - 56 - gap * (stats.length - 1)) / stats.length;
  stats.forEach(([value, unit, caption], i) => {
    const x = left + (colW + gap) * i;
    ctx.fillStyle = EH.paper2;
    fillRoundRect(ctx, x, baseline - 56, colW, STAT_H, 20);
    const center = x + colW / 2;
    ctx.font = fontNum(42);
    const vw = ctx.measureText(value).width;
    ctx.font = font(22, 700);
    const uw = unit ? ctx.measureText(unit).width : 0;
    const vx = center - (vw + uw) / 2;
    ctx.textAlign = 'left';
    ctx.fillStyle = EH.ink;
    ctx.font = fontNum(42);
    ctx.fillText(value, vx, baseline);
    if (unit) {
      ctx.fillStyle = EH.ink2;
      ctx.font = font(22, 700);
      ctx.fillText(unit, vx + vw, baseline);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = EH.ink2;
    ctx.font = font(21, 600);
    ctx.fillText(fitText(ctx, caption, colW - 16), center, baseline + 32);
  });
  ctx.textAlign = 'left';
}

/** 分档胶囊(「很棒」「全部完成」): 主色底白字,返回宽度 */
export function drawPill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string): number {
  ctx.font = font(26, 800);
  const w = ctx.measureText(text).width + 40;
  ctx.fillStyle = bg;
  fillRoundRect(ctx, x, y, w, 48, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + 20, y + 33);
  return w;
}

// ---- 「还要多练」: 一张白卡里一行一个词 —— 正确拼写 + 中文 + 孩子当时写成什么(划掉) ----
export const ROW_H = 84;
export const ROW_GAP = 0;
export const EMPTY_H = 84;
export const MORE_H = 48;
const LIST_PAD = 8;

export interface WeakRow {
  word: string;
  meaning: string | null;
  wrote: string | null;
}

/** 多练区高度(不含标题) */
export function weakBlockHeight(shown: number, more: number): number {
  let h = shown === 0 ? EMPTY_H : shown * ROW_H + LIST_PAD * 2;
  if (more > 0) h += MORE_H;
  return h;
}

export function drawWeakRows(
  ctx: CanvasRenderingContext2D, top: number, rows: WeakRow[], more: number,
  texts: { empty: string; more: string },
) {
  if (rows.length === 0) {
    ctx.fillStyle = EH.greenSoft;
    fillRoundRect(ctx, PAD, top, CONTENT_W, EMPTY_H, 22);
    ctx.fillStyle = EH.greenDeep;
    ctx.font = font(26, 800);
    ctx.fillText(fitText(ctx, `✓ ${texts.empty}`, CONTENT_W - 48), PAD + 24, top + 52);
    return;
  }
  const listH = rows.length * ROW_H + LIST_PAD * 2;
  drawCard(ctx, top, listH, PAD, CONTENT_W, 24);
  let y = top + LIST_PAD;
  rows.forEach((w, i) => {
    if (i > 0) {
      ctx.fillStyle = EH.line;
      ctx.fillRect(PAD + 24, y, CONTENT_W - 48, 1.5);
    }
    const base = y + 54;
    const right = W - PAD - 26;
    let rightW = 0;
    if (w.wrote) {
      ctx.font = fontWord(26);
      const wrote = fitText(ctx, w.wrote, 200);
      const ww = ctx.measureText(wrote).width;
      ctx.fillStyle = EH.ink2;
      ctx.textAlign = 'right';
      ctx.fillText(wrote, right, base);
      ctx.fillStyle = EH.coral;
      ctx.fillRect(right - ww - 2, base - 10, ww + 4, 3);   // 删除线(珊瑚色,字本身是灰的)
      ctx.fillStyle = EH.ink3;
      ctx.font = font(20, 600);
      ctx.fillText('写成', right - ww - 12, base);
      rightW = ww + 12 + ctx.measureText('写成').width + 24;
      ctx.textAlign = 'left';
    }
    const leftMax = CONTENT_W - 52 - rightW;
    ctx.fillStyle = EH.ink;
    ctx.font = fontWord(32);
    const word = fitText(ctx, w.word, leftMax);
    ctx.fillText(word, PAD + 26, base);
    const wordW = ctx.measureText(word).width;
    if (w.meaning) {
      ctx.font = font(22, 500);
      ctx.fillStyle = EH.ink2;
      const room = leftMax - wordW - 14;
      if (room > 40) ctx.fillText(fitText(ctx, w.meaning, room), PAD + 26 + wordW + 14, base);
    }
    y += ROW_H;
  });
  if (more > 0) {
    ctx.fillStyle = EH.ink3;
    ctx.font = font(22, 600);
    ctx.fillText(texts.more, PAD + 6, top + listH + 36);
  }
}

// ---- 「给家长的建议」卡片 ----
const TIP_PAD = 26;
const TIP_INDENT = 48;
const TIP_SIZE = 26;
const TIP_LINE_H = 40;
const TIP_GAP = 16;

export function layoutTips(m: CanvasRenderingContext2D, suggestions: string[]): { lines: string[][]; cardH: number } {
  m.font = font(TIP_SIZE);
  const lines = suggestions.map(s => breakLines(m, s, CONTENT_W - TIP_PAD * 2 - TIP_INDENT, 3));
  const body = lines.reduce((sum, l) => sum + l.length * TIP_LINE_H, 0) + Math.max(0, lines.length - 1) * TIP_GAP;
  return { lines, cardH: body + TIP_PAD * 2 };
}

export function drawTips(ctx: CanvasRenderingContext2D, top: number, tips: { lines: string[][]; cardH: number }) {
  ctx.fillStyle = EH.yellowSoft;
  fillRoundRect(ctx, PAD, top, CONTENT_W, tips.cardH, 24);
  strokeRoundRect(ctx, PAD, top, CONTENT_W, tips.cardH, 24, EH.yellowEdge, 2);
  let ty = top + TIP_PAD;
  tips.lines.forEach((tipLines, i) => {
    const nx = PAD + TIP_PAD + 16;
    ctx.fillStyle = EH.orangeBtn;
    ctx.beginPath();
    ctx.arc(nx, ty + 18, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = fontNum(22);
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), nx, ty + 26);
    ctx.textAlign = 'left';
    ctx.fillStyle = EH.ink;
    ctx.font = font(TIP_SIZE);
    tipLines.forEach((ln, j) => ctx.fillText(ln, PAD + TIP_PAD + TIP_INDENT, ty + 28 + j * TIP_LINE_H));
    ty += tipLines.length * TIP_LINE_H + TIP_GAP;
  });
}

/** 落款: 加盟机构的家长看到的是本机构的名字(调用方传「机构名 || 兜底文字」) */
export function drawFooter(ctx: CanvasRenderingContext2D, top: number, signature: string, note: string) {
  // 虚线分隔,像撕下来的一张小条
  ctx.fillStyle = EH.edge;
  for (let x = PAD; x < W - PAD; x += 18) ctx.fillRect(x, top, 10, 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = EH.orangeDeep;
  ctx.font = font(26, 800);
  ctx.fillText(fitText(ctx, signature, CONTENT_W), W / 2, top + 52);
  ctx.fillStyle = EH.ink3;
  ctx.font = font(20, 500);
  ctx.fillText(note, W / 2, top + 86);
  ctx.textAlign = 'left';
}
