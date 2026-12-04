/**
 * 「保存成绩图,发给家长」存的那张图: 网页现画,和过关页舞台同一个样子 ——
 * 原来的空舞台背景(竖版)+ 孩子自己宠物的最终形态站在台上 + 底下压一条成绩条
 * (机构、班级、名字、哪本书第几组、分数、盖章、答对几个、用时、连着学几天、日期)。
 * 字、分数全部来自这一次过关检测的真实结果。布局按 750 逻辑宽算(和家长分享图同一套 canvasKit,输出 1.5 倍,
 * 超出像素上限自动降倍率 —— iOS Safari 大图会画不出来)。
 */
import { W, prepareCanvas, fillRoundRect, fitText, breakLines, loadImage } from '../../report/canvasKit';

export interface VictoryCertImage {
  tone: 'great' | 'good';
  /** 舞台背景(竖版那张) */
  scene: string;
  pet: string | null;
  petLabel: string;
  /** 顶上胶囊「飞鹰AI英语 · 机构」 */
  chip: string;
  clearLine: string;
  title: string;
  sub: string;
  brandLine: string;
  name: string;
  what: string;
  score: number;
  stamp: string;
  stampSmall: string;
  facts: Array<{ v: string; k: string }>;
  date: string;
}

const H = 1240;
const CJK = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const fCJK = (size: number, weight = 700) => `${weight} ${size}px ${CJK}`;
const fNum = (size: number) => `800 ${size}px "Baloo2", "Arial Rounded MT Bold", ${CJK}`;

// 和 eh.css 的变量同值(canvas 读不到 CSS 变量)
const INK = '#2B2118';
const INK2 = '#6B5848';
const INK3 = '#7A6655';
const LINE = '#F0E2D2';
const TONES = {
  great: { deep: '#1B7A34', stamp: '#2FA84F', ground: '#1d1407', glow: 'rgba(255,220,130,0.7)', veil: 'rgba(30,12,0,0.6)' },
  good: { deep: '#C2410C', stamp: '#EE5A1F', ground: '#0d2340', glow: 'rgba(150,210,255,0.65)', veil: 'rgba(10,22,48,0.6)' },
} as const;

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
  c.width = Math.max(1, Math.round(w * 3));
  c.height = Math.max(1, Math.round(h * 3));
  const x2 = c.getContext('2d');
  if (!x2) return;
  x2.drawImage(img, 0, 0, c.width, c.height);
  x2.globalCompositeOperation = 'source-in';
  x2.fillStyle = color;
  x2.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(c, x, y, w, h);
}

/** 胶囊底的白字(顶上的品牌条、称号、宠物名牌) */
function pill(
  ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, size: number, padX: number, h: number,
  align: 'center' | 'left' = 'center', lead = 0,
) {
  ctx.font = fCJK(size, 800);
  const tw = ctx.measureText(text).width;
  const w = tw + padX * 2 + lead;
  const x = align === 'center' ? cx - w / 2 : cx;
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  fillRoundRect(ctx, x, y, w, h, h / 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, x + 1, y + 1, w - 2, h - 2, h / 2 - 1);
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + padX + lead, y + h / 2 + size * 0.36);
  return { x, w };
}

export async function drawVictoryCert(canvas: HTMLCanvasElement, d: VictoryCertImage): Promise<void> {
  // 分数用 Baloo 2(页面已经加载过;这里等它到位再画,不然退回系统字体)
  try { await document.fonts?.load(fNum(120)); } catch { /* 字体没到也照样画 */ }
  const [scene, pet, mark] = await Promise.all([
    loadImage(d.scene), d.pet ? loadImage(d.pet) : Promise.resolve(null), loadImage('/eh/eagle-mark.png'),
  ]);
  const t = TONES[d.tone];
  const ctx = prepareCanvas(canvas, H);

  // ---- 舞台: 背景铺满、底边对齐(圆盘画在背景下缘,贴底宠物才站得在台上) ----
  ctx.fillStyle = t.ground;
  ctx.fillRect(0, 0, W, H);
  let platY = H * 0.8;
  if (scene) {
    const s = Math.max(W / scene.naturalWidth, H / scene.naturalHeight);
    const sw = scene.naturalWidth * s;
    const sh = scene.naturalHeight * s;
    ctx.drawImage(scene, (W - sw) / 2, H - sh, sw, sh);
    // 竖版背景里舞台圆盘的上沿约在离底 20% 处(与页面 --plat 同一个量)
    platY = H - sh * 0.2;
  }
  const top = ctx.createLinearGradient(0, 0, 0, H * 0.46);
  top.addColorStop(0, 'rgba(0,0,0,0.46)');
  top.addColorStop(0.55, 'rgba(0,0,0,0.14)');
  top.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, H * 0.46);
  const bot = ctx.createLinearGradient(0, H * 0.6, 0, H);
  bot.addColorStop(0, 'rgba(0,0,0,0)');
  bot.addColorStop(1, t.veil);
  ctx.fillStyle = bot;
  ctx.fillRect(0, H * 0.6, W, H * 0.4);

  // ---- 顶上品牌条 ----
  ctx.textBaseline = 'alphabetic';
  ctx.font = fCJK(24, 800);
  const chipText = fitText(ctx, d.chip, W - 64 - 52 - 40);
  const chip = pill(ctx, chipText, 32, 30, 24, 20, 52, 'left', mark ? 36 : 0);
  if (mark) drawTinted(ctx, mark, chip.x + 16, 41, 30, '#FFFFFF');

  // ---- 标题 ----
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = fCJK(24, 800);
  ctx.fillText(fitText(ctx, d.clearLine, W - 80), W / 2, 148);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.42)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = fCJK(76, 900);
  ctx.fillText(fitText(ctx, d.title, W - 60), W / 2, 238);
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.font = fCJK(28, 700);
  ctx.fillText(fitText(ctx, d.sub, W - 80), W / 2, 290);

  // ---- 成绩条的位置先定好(宠物站在它上面或台上,取高的那个) ----
  const cx = 30;
  const cw = W - 60;
  const chH = 340;
  const cy = H - 30 - chH;

  // ---- 宠物 ----
  const petBottom = Math.min(platY, cy - 14);
  const petSize = Math.min(420, petBottom - 330);
  if (pet && petSize > 120) {
    const px = (W - petSize) / 2;
    const py = petBottom - petSize;
    const glow = ctx.createRadialGradient(W / 2, py + petSize * 0.55, 0, W / 2, py + petSize * 0.55, petSize * 0.5);
    glow.addColorStop(0, t.glow);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(px - 40, py, petSize + 80, petSize);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(W / 2, petBottom - petSize * 0.03, petSize * 0.26, petSize * 0.035, 0, 0, Math.PI * 2);
    ctx.fill();
    const r = Math.min(petSize / pet.naturalWidth, petSize / pet.naturalHeight);
    const iw = pet.naturalWidth * r;
    const ih = pet.naturalHeight * r;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.drawImage(pet, px + (petSize - iw) / 2, py + (petSize - ih), iw, ih);
    ctx.restore();
    if (d.petLabel) pill(ctx, fitText(ctx, d.petLabel, 420), W / 2, petBottom - 46, 20, 18, 38);
  }

  // ---- 成绩条(卡纸 + 虚线框 + 大分数 + 旋转双线印章) ----
  ctx.save();
  ctx.shadowColor = 'rgba(30,10,0,0.45)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#FFFFFF';
  fillRoundRect(ctx, cx, cy, cw, chH, 36);
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  fillRoundRect(ctx, cx, cy + 8, cw, chH, 36);
  ctx.fillStyle = '#FFFFFF';
  fillRoundRect(ctx, cx, cy, cw, chH, 36);
  ctx.save();
  ctx.setLineDash([12, 9]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = LINE;
  roundRectPath(ctx, cx + 14, cy + 14, cw - 28, chH - 28, 26);
  ctx.stroke();
  ctx.restore();

  const left = cx + 40;
  const right = cx + cw - 40;
  const scoreW = 250;
  const textMax = right - left - scoreW;

  // 机构 · 班级
  ctx.textAlign = 'left';
  let markW = 0;
  if (mark) {
    drawTinted(ctx, mark, left, cy + 38, 28, '#FF6B35');
    markW = 38;
  }
  ctx.fillStyle = INK2;
  ctx.font = fCJK(22, 800);
  ctx.fillText(fitText(ctx, d.brandLine, right - left - markW - 150), left + markW, cy + 61);

  // 名字 + 哪本书第几组
  let y = cy + 61;
  if (d.name) {
    y += 66;
    ctx.fillStyle = INK;
    ctx.font = fCJK(48, 800);
    ctx.fillText(fitText(ctx, d.name, textMax), left, y);
  }
  ctx.font = fCJK(26, 700);
  const whatLines = breakLines(ctx, d.what, textMax, 2);
  y += d.name ? 46 : 56;
  ctx.fillStyle = INK;
  for (const ln of whatLines) {
    ctx.fillText(ln, left, y);
    y += 36;
  }

  // 大分数(右下)
  const scoreBase = cy + 236;
  ctx.textAlign = 'right';
  ctx.font = fCJK(38, 800);
  const fenW = ctx.measureText('分').width;
  ctx.fillStyle = t.deep;
  ctx.fillText('分', right, scoreBase);
  ctx.font = fNum(132);
  ctx.fillText(String(d.score), right - fenW - 4, scoreBase);

  // 印章(压在分数左上)
  ctx.save();
  ctx.translate(right - 196, cy + 92);
  ctx.rotate((-14 * Math.PI) / 180);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.arc(0, 0, 66, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.stamp;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 63, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 54, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = t.stamp;
  ctx.textAlign = 'center';
  ctx.font = fCJK(34, 900);
  ctx.fillText(d.stamp, 0, d.stampSmall ? 4 : 12);
  if (d.stampSmall) {
    ctx.font = fCJK(16, 800);
    ctx.fillText(fitText(ctx, d.stampSmall, 96), 0, 30);
  }
  ctx.restore();

  // 虚线 + 答对几个 / 用时 / 连着学几天 + 日期
  const lineY = cy + 262;
  ctx.save();
  ctx.setLineDash([8, 7]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(left, lineY);
  ctx.lineTo(right, lineY);
  ctx.stroke();
  ctx.restore();
  const factsBase = lineY + 48;
  ctx.textAlign = 'right';
  ctx.fillStyle = INK3;
  ctx.font = fCJK(20, 700);
  ctx.fillText(d.date, right, factsBase);
  const dateW = ctx.measureText(d.date).width;
  let fx = left;
  ctx.textAlign = 'left';
  for (const f of d.facts) {
    ctx.font = fNum(32);
    const vw = ctx.measureText(f.v).width;
    ctx.font = fCJK(20, 700);
    const kw = ctx.measureText(f.k).width;
    if (fx + vw + 6 + kw > right - dateW - 16) break;
    ctx.fillStyle = INK;
    ctx.font = fNum(32);
    ctx.fillText(f.v, fx, factsBase);
    ctx.fillStyle = INK2;
    ctx.font = fCJK(20, 700);
    ctx.fillText(f.k, fx + vw + 6, factsBase);
    fx += vw + 6 + kw + 26;
  }
}
