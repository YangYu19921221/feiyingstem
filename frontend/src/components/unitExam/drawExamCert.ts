/**
 * 「保存成绩卡」存的那张图: 网页现画,和成绩页上的 .eh-cert 同一个样子(纸、虚线框、大分数、旋转双线印章、三格数字),
 * 外面一圈成绩颜色的底(A 绿 / B·C 橙)。字、分数全部来自这次交卷的真实结果;小鹰是 public/eh/art 里现成的插画。
 * 布局按 750 逻辑宽算(和家长分享图同一套 canvasKit,输出 1.5 倍)。
 */
import { W, prepareCanvas, fillRoundRect, fitText, loadImage } from '../report/canvasKit';

export interface ExamCertImageData {
  tone: 'great' | 'good';
  name: string;
  what: string;
  score: number;
  grade: string;
  gradeText: string;
  facts: Array<{ v: string; k: string }>;
  foot: string;
  date: string;
  mascot: string;
}

const CJK = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const fCJK = (size: number, weight = 700) => `${weight} ${size}px ${CJK}`;
const fNum = (size: number) => `800 ${size}px "Baloo2", "Arial Rounded MT Bold", ${CJK}`;
const fWord = (size: number) => `700 ${size}px "Andika", ${CJK}`;

// 和 eh.css 的变量同值(canvas 读不到 CSS 变量)
const INK = '#2B2118';
const INK2 = '#6B5848';
const INK3 = '#7A6655';
const PAPER2 = '#FFF3E6';
const LINE = '#F0E2D2';
const TONES = {
  great: { bg: '#2FA84F', deep: '#1B7A34', stamp: '#2FA84F' },
  good: { bg: '#FF6B35', deep: '#C2410C', stamp: '#EE5A1F' },
} as const;

/** 圆角路径(stroke 用;roundRect 老 iPhone 微信里没有) */
function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 鹰标是只有透明度的图,按颜色染一下再画 */
function drawTinted(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, h: number, color: string) {
  const w = (img.naturalWidth / Math.max(1, img.naturalHeight)) * h;
  const c = document.createElement('canvas');
  c.width = Math.round(w * 3);
  c.height = Math.round(h * 3);
  const x2 = c.getContext('2d');
  if (!x2) return;
  x2.drawImage(img, 0, 0, c.width, c.height);
  x2.globalCompositeOperation = 'source-in';
  x2.fillStyle = color;
  x2.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(c, x, y, w, h);
}

export async function drawExamCert(canvas: HTMLCanvasElement, d: ExamCertImageData): Promise<void> {
  // 分数用 Baloo 2、单元名用 Andika(页面已经加载过;这里等它们到位再画,不然退回系统字体)
  try {
    await Promise.all([document.fonts?.load(fNum(120)), document.fonts?.load(fWord(30))]);
  } catch { /* 字体没到也照样画 */ }
  const [mascot, mark] = await Promise.all([loadImage(d.mascot), loadImage('/eh/eagle-mark.png')]);

  const H = 900;
  const ctx = prepareCanvas(canvas, H);
  const t = TONES[d.tone];

  // 底色 + 几颗彩纸点
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);
  const dots: Array<[number, number, number, string]> = [
    // 只放在字和卡纸以外的空处(顶行两段字之间、卡纸左右两边、底行字的两头),点盖在字上像错字
    [0.1, 0.025, 9, '#FFD23F'], [0.5, 0.045, 7, '#FFFFFF'], [0.92, 0.11, 7, '#FFFFFF'],
    [0.975, 0.42, 8, '#FFD23F'], [0.025, 0.55, 7, '#FFFFFF'], [0.06, 0.955, 10, '#FFFFFF'], [0.95, 0.985, 7, '#FFD23F'],
  ];
  ctx.globalAlpha = 0.55;
  for (const [px, py, r, c] of dots) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(px * W, py * H, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 顶上一行
  if (mark) drawTinted(ctx, mark, 40, 36, 38, '#FFFFFF');
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = fCJK(28, 800);
  ctx.fillText('飞鹰AI英语', 92, 66);
  ctx.textAlign = 'right';
  ctx.font = fCJK(24, 700);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText('单元考试成绩', W - 40, 66);

  // 卡纸: 软投影 + 底边一道实色纸边 + 白纸
  const cx = 40;
  const cy = 112;
  const cw = W - 80;
  const ch = 690;
  ctx.save();
  ctx.shadowColor = 'rgba(60,20,0,0.35)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 24;
  ctx.fillStyle = '#FFFFFF';
  fillRoundRect(ctx, cx, cy, cw, ch, 44);
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  fillRoundRect(ctx, cx, cy + 10, cw, ch, 44);
  ctx.fillStyle = '#FFFFFF';
  fillRoundRect(ctx, cx, cy, cw, ch, 44);

  ctx.save();
  ctx.setLineDash([12, 9]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = LINE;
  roundRectPath(ctx, cx + 16, cy + 16, cw - 32, ch - 32, 32);
  ctx.stroke();
  ctx.restore();

  const left = cx + 44;
  const right = cx + cw - 44;

  // 机构行 + 日期
  if (mark) drawTinted(ctx, mark, left, cy + 46, 30, '#FF6B35');
  ctx.textAlign = 'left';
  ctx.fillStyle = INK2;
  ctx.font = fCJK(22, 800);
  ctx.fillText('飞鹰AI英语 · 单元考试', left + 40, cy + 70);
  ctx.textAlign = 'right';
  ctx.fillStyle = INK3;
  ctx.font = fCJK(22, 700);
  ctx.fillText(d.date, right, cy + 70);

  // 名字、考的哪个单元
  ctx.textAlign = 'left';
  let y = cy + 70;
  if (d.name) {
    y += 82;
    ctx.fillStyle = INK;
    ctx.font = fCJK(52, 800);
    ctx.fillText(fitText(ctx, d.name, right - left), left, y);
  }
  y += 56;
  ctx.fillStyle = INK;
  ctx.font = fWord(30);
  ctx.fillText(fitText(ctx, d.what, right - left), left, y);

  // 大分数
  const scoreBase = cy + 420;
  ctx.fillStyle = t.deep;
  ctx.font = fNum(188);
  const scoreText = String(d.score);
  ctx.fillText(scoreText, left - 4, scoreBase);
  const sw = ctx.measureText(scoreText).width;
  ctx.font = fCJK(54, 800);
  ctx.fillText('分', left + sw + 6, scoreBase);

  // 印章(旋转的双线圆)
  ctx.save();
  ctx.translate(right - 82, cy + 330);
  ctx.rotate((-14 * Math.PI) / 180);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.arc(0, 0, 92, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.stamp;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 89, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 77, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = t.stamp;
  ctx.textAlign = 'center';
  ctx.font = fCJK(46, 900);
  ctx.fillText(`${d.grade} 级`, 0, 6);
  ctx.font = fCJK(21, 800);
  ctx.fillText(d.gradeText, 0, 42);
  ctx.restore();

  // 三格数字(右边给小鹰让出地方)
  const factsTop = scoreBase + 44;
  const factsRight = right - 116;
  const gap = 14;
  const boxW = (factsRight - left - gap * (d.facts.length - 1)) / Math.max(1, d.facts.length);
  d.facts.forEach((f, i) => {
    const bx = left + i * (boxW + gap);
    ctx.fillStyle = PAPER2;
    fillRoundRect(ctx, bx, factsTop, boxW, 112, 22);
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = fNum(42);
    ctx.fillText(fitText(ctx, f.v, boxW - 16), bx + boxW / 2, factsTop + 58);
    ctx.fillStyle = INK2;
    ctx.font = fCJK(21, 700);
    ctx.fillText(f.k, bx + boxW / 2, factsTop + 92);
  });

  // 底行: 虚线 + 考了哪几类题
  const footLine = factsTop + 140;
  ctx.save();
  ctx.setLineDash([8, 7]);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(left, footLine);
  ctx.lineTo(factsRight, footLine);
  ctx.stroke();
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.fillStyle = INK2;
  ctx.font = fCJK(22, 600);
  ctx.fillText(fitText(ctx, d.foot, factsRight - left), left, footLine + 38);

  // 小鹰压在卡纸右下角
  if (mascot) {
    const mw = 210;
    const mh = (mascot.naturalHeight / Math.max(1, mascot.naturalWidth)) * mw;
    ctx.save();
    ctx.shadowColor = 'rgba(80,30,0,0.22)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 10;
    ctx.drawImage(mascot, cx + cw - mw + 26, cy + ch - mh + 40, mw, mh);
    ctx.restore();
  }

  // 最底下一行
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = fCJK(22, 700);
  ctx.fillText('飞鹰AI英语 · 每天背单词,学了什么看得见', W / 2, H - 34);
}
