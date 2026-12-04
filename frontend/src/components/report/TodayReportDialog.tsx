/**
 * 「今日学习报告」分享图 —— 孩子做完当天全部任务后,一天一张发给家长
 *
 * 写什么由 utils/todayReport.ts 决定,这里只管画;画法与分类学习「学习报告」共用 components/report/canvasKit。
 */
import { useCallback, useMemo } from 'react';
import ShareImageDialog from './ShareImageDialog';
import {
  CARD_Y, CONTENT_W, EH, FOOTER_H, PAD, SECTION_GAP, TITLE_H, W,
  drawCard, drawFooter, drawHeader, drawPill, drawStats, drawTips, drawWeakRows, fitText, font, fontNum,
  layoutTips, loadReportFonts, measureContext, prepareCanvas, sectionTitle, tierArt, weakBlockHeight,
} from './canvasKit';
import type { TodayReportData } from '../../api/todayReport';
import { reportChildName } from '../../utils/learningReport';
import { buildTodayReport, hasScore, todayReportText, type TodayReport } from '../../utils/todayReport';

const CARD_H = 318;
const SECTIONS_TOP = CARD_Y + CARD_H + 44;
const TASK_H = 96;
const LIST_PAD = 8;
/** 一天十几份任务的少见,封顶防图太长 */
const MAX_TASKS = 12;
const MAX_WEAK_ROWS = 20;

function planReport(m: CanvasRenderingContext2D, r: TodayReport) {
  let y = SECTIONS_TOP;

  const tasksTop = y;
  const tasks = r.tasks.slice(0, MAX_TASKS);
  const tasksMore = r.tasks.length - tasks.length;
  y += TITLE_H + tasks.length * TASK_H + LIST_PAD * 2 + (tasksMore > 0 ? 48 : 0) + SECTION_GAP;

  // 今天一道计分题都没做(只做了分类自评)时不画「还要多练」,写「一次都没错」是瞎说
  let weakTop: number | null = null;
  const weakRows = r.weak.slice(0, MAX_WEAK_ROWS);
  const weakMore = r.weakTotal - weakRows.length;
  if (r.scoredWords > 0) {
    weakTop = y;
    y += TITLE_H + weakBlockHeight(weakRows.length, weakMore) + SECTION_GAP;
  }

  const tipsTop = y;
  const tips = layoutTips(m, r.suggestions);
  y += TITLE_H + tips.cardH + SECTION_GAP;

  return { height: y + FOOTER_H, tasksTop, tasks, tasksMore, weakTop, weakRows, weakMore, tipsTop, tips, footerTop: y };
}

/** 每份任务前面的小圆章: 做完了是绿底白勾,没做完是浅底空圈(只画形状,不靠 emoji 字体) */
function drawTaskMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, done: boolean) {
  ctx.fillStyle = done ? EH.greenBtn : EH.paper2;
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fill();
  if (!done) {
    ctx.strokeStyle = EH.edge;
    ctx.lineWidth = 2;
    ctx.stroke();
    return;
  }
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 10, cy + 1);
  ctx.lineTo(cx - 3, cy + 8);
  ctx.lineTo(cx + 11, cy - 7);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

async function drawTodayReport(canvas: HTMLCanvasElement, r: TodayReport, orgName: string | null) {
  await loadReportFonts();
  const plan = planReport(measureContext(), r);
  const art = await tierArt(r.tier);
  const ctx = prepareCanvas(canvas, plan.height);

  drawHeader(ctx, {
    orgName,
    title: r.childName ? `${r.childName}的今日学习报告` : '今日学习报告',
    lines: ['今天的任务全部完成'],
    meta: r.dateText,
    art,
    tier: r.tier,
  });

  // 成绩卡: 完成几份任务 + 三格小数字
  drawCard(ctx, CARD_Y, CARD_H);
  const sx = PAD + 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = EH.ink2;
  ctx.font = font(24, 700);
  ctx.fillText('老师布置的任务', sx, CARD_Y + 52);
  ctx.fillStyle = EH.greenDeep;
  ctx.font = fontNum(104);
  const big = `${r.todayDone}/${r.todayTotal}`;
  ctx.fillText(big, sx, CARD_Y + 148);
  const bigW = ctx.measureText(big).width;
  drawPill(ctx, sx + bigW + 22, CARD_Y + 100, '全部完成', EH.greenBtn);

  drawStats(ctx, CARD_Y + 240, [
    [String(r.wordsLearned), ' 个', '今天学的词'],
    [r.scoredWords > 0 ? `${r.neverWrong}/${r.scoredWords}` : '—', '', '一次都没错'],
    [String(r.minutes), ' 分钟', '学习时长'],
  ]);

  // 今天完成的任务: 一张白卡里一行一份
  sectionTitle(ctx, plan.tasksTop, '今天完成的任务', EH.greenBtn, `${r.tasks.length} 份`);
  const listTop = plan.tasksTop + TITLE_H;
  const listH = plan.tasks.length * TASK_H + LIST_PAD * 2;
  drawCard(ctx, listTop, listH, PAD, CONTENT_W, 24);
  let y = listTop + LIST_PAD;
  plan.tasks.forEach((t, i) => {
    if (i > 0) {
      ctx.fillStyle = EH.line;
      ctx.fillRect(PAD + 92, y, CONTENT_W - 116, 1.5);
    }
    const done = t.status === 'completed';
    drawTaskMark(ctx, PAD + 50, y + TASK_H / 2, done);
    const right = W - PAD - 26;
    ctx.textAlign = 'right';
    let scoreW: number;
    if (hasScore(t)) {
      ctx.fillStyle = EH.greenDeep;
      ctx.font = font(22, 700);
      ctx.fillText('分', right, y + 58);
      const fenW = ctx.measureText('分').width;
      ctx.font = fontNum(36);
      const score = `${t.best_score}`;
      ctx.fillText(score, right - fenW - 4, y + 58);
      scoreW = ctx.measureText(score).width + fenW + 4;
    } else {
      // 句子/音标/复习作业没有分数,只写做完了
      ctx.fillStyle = done ? EH.greenDeep : EH.ink3;
      ctx.font = font(24, 800);
      const mark = done ? '完成' : '未完成';
      ctx.fillText(mark, right, y + 58);
      scoreW = ctx.measureText(mark).width;
    }
    ctx.textAlign = 'left';
    const tx = PAD + 92;
    const leftMax = W - PAD - 26 - scoreW - 24 - tx;
    ctx.fillStyle = EH.ink;
    ctx.font = font(28, 800);
    ctx.fillText(fitText(ctx, t.line, leftMax), tx, y + 44);
    ctx.fillStyle = EH.ink2;
    ctx.font = font(21, 500);
    ctx.fillText(fitText(ctx, t.sub, leftMax), tx, y + 76);
    y += TASK_H;
  });
  if (plan.tasksMore > 0) {
    ctx.fillStyle = EH.ink3;
    ctx.font = font(22, 600);
    ctx.fillText(`另有 ${plan.tasksMore} 份任务`, PAD + 6, listTop + listH + 36);
  }

  if (plan.weakTop != null) {
    sectionTitle(ctx, plan.weakTop, '还要多练', EH.orange, `${r.weakTotal} 个`);
    drawWeakRows(ctx, plan.weakTop + TITLE_H, plan.weakRows, plan.weakMore, {
      empty: `今天做过的 ${r.scoredWords} 个词,一次都没错`,
      more: `另有 ${plan.weakMore} 个词,都在孩子的「错题集」里`,
    });
  }

  sectionTitle(ctx, plan.tipsTop, '给家长的建议', EH.yellow);
  drawTips(ctx, plan.tipsTop + TITLE_H, plan.tips);

  drawFooter(ctx, plan.footerTop, orgName || '今日学习报告', '数据来自孩子今天的真实作答');
}

interface Props {
  data: TodayReportData;
  /** 请传稳定引用(useCallback): Esc 监听依赖它 */
  onClose: () => void;
}

export default function TodayReportDialog({ data, onClose }: Props) {
  const report = useMemo(() => {
    let name = '';
    try {
      // 姓名优先,没填用用户名,带数字的用户名(常是手机号)不用 —— 图会发到群里
      name = reportChildName(JSON.parse(localStorage.getItem('user') || 'null'));
    } catch { /* 取不到就不写名字 */ }
    return buildTodayReport(data, name);
  }, [data]);
  const orgName = data.org_name;
  const draw = useCallback((canvas: HTMLCanvasElement) => drawTodayReport(canvas, report, orgName), [report, orgName]);
  const fileName = `${[report.childName, report.dateText.split(' ')[0]].filter(Boolean).join('-')}-今日学习报告.jpg`;
  const altText = `${report.childName || ''}今日学习报告:${report.todayTotal} 份任务全部完成,学了 ${report.wordsLearned} 个词`
    + `${report.weakTotal > 0 ? `,还要多练 ${report.weak.map(w => w.word).join('、')}` : ''}。长按可保存`;
  return (
    <ShareImageDialog
      title="今日学习报告"
      draw={draw}
      text={todayReportText(report, orgName)}
      fileName={fileName}
      altText={altText}
      onClose={onClose}
    />
  );
}
