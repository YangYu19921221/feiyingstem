/**
 * 分类记忆学习 - 总结页(放在学习舞台里: 顶栏和步骤条由外壳画,这里按骨架返回 eh-stage-body + eh-stage-dock)
 * - groupSummary: 一组学完的小结,快速进入下一组
 * - finalSummary: 整个单元学完(复习之后)的结算
 *
 * 保留的规矩:
 *   - 正确率口径: 听写 + 句子填空第一次就对的比例(没题时算 100)
 *   - 有老师任务、单元不止一组时,组小结写明「还没交卷」(学生看到这组 80% 很容易以为已经达标,实际发生过)
 *   - 学习报告: 调用方按「老师今天的任务全部做完」决定给不给 onShowReport;不给时按钮的位置换成一句原因(reportLocked)+「再查一次」
 *     —— 只藏按钮孩子会以为功能坏了
 *   - 低分不用红色(蓝色 = 还在路上)
 *   - 回车 = 主按钮;出现后 700ms 内、按住不放、输入法组字、弹层开着时的回车都不算
 */
import { useCallback, useEffect, useRef } from 'react';
import EhIcon from '../eh/EhIcon';
import type { DictationResult } from './DictationPhase';
import type { FillBlankResult } from './SentenceFillPhase';
import '../../styles/pages/result.css';

interface ClassifySummaryProps {
  dictationResults: DictationResult[];
  fillBlankResults: FillBlankResult[];
  totalWords: number;
  /** 本次学习的净活动秒数(已扣发呆/切屏,口径见 hooks/useNetActiveTime) */
  elapsedSeconds: number;
  onBack: () => void;
  mode?: 'groupSummary' | 'finalSummary';
  groupIndex?: number;
  totalGroups?: number;
  onNextGroup?: () => void;
  /** 本单元有老师布置的任务时传入,用于在组小结页说清"还没交卷" */
  taskTargetScore?: number | null;
  /** 打开「学习报告」分享图(给家长看学了啥、哪些要多练);不传就不显示按钮 */
  onShowReport?: () => void;
  /** 学习报告暂时生成不了时的说明(老师今天的任务没做完 / 没查到);不传 onShowReport 时显示在按钮的位置 */
  reportLocked?: ReportLocked | null;
  /** 今天的任务全部做完时传入: 打开「今日学习报告」(一天一张,含今天全部任务);不传就不显示 */
  onShowTodayReport?: () => void;
}

export interface ReportLocked {
  text: string;
  onRetry?: () => void;
}

type Tone = 'great' | 'good' | 'retry';

/** 颜色和插画三档: ≥80 绿、≥50 橙、更低蓝(不用红: 低分不该像挨批) */
function toneOf(rate: number): Tone {
  if (rate >= 80) return 'great';
  if (rate >= 50) return 'good';
  return 'retry';
}

const ART: Record<Tone, string> = {
  great: '/eh/art/result-spell-great.webp',
  good: '/eh/art/result-spell-good.webp',
  retry: '/eh/art/result-spell-retry.webp',
};

interface Rank { emoji: string; label: string; subtitle: string }

const RANK_TIERS: Array<{ min: number; rank: Rank }> = [
  { min: 100, rank: { emoji: '👑', label: '满分通关', subtitle: '传说级表现,一个没错' } },
  { min: 90, rank: { emoji: '🏆', label: '优秀', subtitle: '几乎完美' } },
  { min: 80, rank: { emoji: '🌟', label: '非常棒', subtitle: '这个单元拿下了' } },
  { min: 60, rank: { emoji: '💪', label: '不错', subtitle: '再巩固一下就更稳了' } },
  { min: 0, rank: { emoji: '📚', label: '再接再厉', subtitle: '错的词明天复习时会再出现' } },
];

function getRank(rate: number): Rank {
  return RANK_TIERS.find(t => rate >= t.min)!.rank;
}

function fmtTime(sec: number): { v: string; unit: string } {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return m > 0 ? { v: String(m), unit: '分钟' } : { v: String(s), unit: '秒' };
}

/** 正确率圆环(只给大数字一个落点;减少动态效果时直接画满) */
function RateRing({ rate, tone, caption }: { rate: number; tone: Tone; caption: string }) {
  const c = 2 * Math.PI * 42;
  return (
    <div className={`eh-rs-ring eh-rs-t-${tone}`} role="img" aria-label={`${caption} ${rate}%`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="42" className="eh-rs-ringtrack" />
        <circle
          cx="50" cy="50" r="42" className="eh-rs-ringbar"
          strokeDasharray={c}
          style={{ '--off': c * (1 - rate / 100), '--full': c } as React.CSSProperties}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="eh-rs-ringnum" aria-hidden="true">
        <b className="eh-num">{rate}<small>%</small></b>
        <span>{caption}</span>
      </div>
    </div>
  );
}

/** 学习报告: 能生成时是一张可点的卡;生成不了时同一个位置写清为什么、怎样才有 */
function ReportRow({ onShowReport, reportLocked }: { onShowReport?: () => void; reportLocked?: ReportLocked | null }) {
  if (onShowReport) {
    return (
      <button type="button" className="eh-card eh-rs-rowcard eh-rs-rowbtn" onClick={onShowReport}>
        <span className="eh-tile-ico eh-orange" aria-hidden="true">📸</span>
        <span className="eh-grow">
          <span className="eh-h3 eh-rs-rowtitle">生成学习报告,发给家长</span>
          <span className="eh-rs-rowsub">学了哪些词、哪些要多练、家长怎么帮</span>
        </span>
        <span className="eh-rs-rowgo" aria-hidden="true"><EhIcon name="chevron" /></span>
      </button>
    );
  }
  if (!reportLocked) return null;
  return (
    <div className="eh-card eh-rs-rowcard eh-rs-rowlocked" role="status">
      <span className="eh-tile-ico eh-rs-tile-paper" aria-hidden="true"><img src="/eh/ico/clipboard.webp" alt="" /></span>
      <span className="eh-grow">
        <span className="eh-h3 eh-rs-rowtitle">学习报告还不能生成</span>
        <span className="eh-rs-rowsub">{reportLocked.text}</span>
        {reportLocked.onRetry && (
          <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-rs-rowact" onClick={reportLocked.onRetry}>
            <EhIcon name="history" />再查一次
          </button>
        )}
      </span>
    </div>
  );
}

const MOUNT_GUARD_MS = 700;

/** 回车 = 主按钮(防: 上一页那一下回车 / 按住不放 / 输入法组字 / 弹层开着) */
function useEnterKey(action: (() => void) | undefined) {
  const mountedAt = useRef(0);
  const actionRef = useRef(action);
  useEffect(() => { actionRef.current = action; });
  useEffect(() => {
    mountedAt.current = Date.now();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (Date.now() - mountedAt.current < MOUNT_GUARD_MS) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, button, a, [contenteditable="true"]')) return;
      const fn = actionRef.current;
      if (!fn) return;
      e.preventDefault();
      fn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return useCallback(() => Date.now() - mountedAt.current < MOUNT_GUARD_MS, []);
}

export default function ClassifySummary({
  dictationResults,
  fillBlankResults,
  totalWords,
  elapsedSeconds,
  onBack,
  mode = 'finalSummary',
  groupIndex = 0,
  totalGroups = 1,
  onNextGroup,
  taskTargetScore,
  onShowReport,
  reportLocked,
  onShowTodayReport,
}: ClassifySummaryProps) {
  const dictTotal = dictationResults.length;
  const dictCorrect = dictationResults.filter(r => r.isCorrect).length;
  const dictRate = dictTotal > 0 ? Math.round((dictCorrect / dictTotal) * 100) : 0;
  const dictWrong = dictationResults.filter(r => !r.isCorrect);

  const fillTotal = fillBlankResults.length;
  const fillCorrect = fillBlankResults.filter(r => r.isCorrect).length;
  const fillRate = fillTotal > 0 ? Math.round((fillCorrect / fillTotal) * 100) : 0;
  const fillWrong = fillBlankResults.filter(r => !r.isCorrect);

  const allTotal = dictTotal + fillTotal;
  const allCorrect = dictCorrect + fillCorrect;
  const overallRate = allTotal > 0 ? Math.round((allCorrect / allTotal) * 100) : 100;
  const tone = toneOf(overallRate);
  const isGroup = mode === 'groupSummary';

  const tooEarly = useEnterKey(isGroup ? onNextGroup : onBack);
  const next = useCallback(() => { if (!tooEarly()) onNextGroup?.(); }, [tooEarly, onNextGroup]);
  const back = useCallback(() => { if (!tooEarly()) onBack(); }, [tooEarly, onBack]);

  // ========== groupSummary: 一组的小结 ==========
  if (isGroup) {
    const left = totalGroups - groupIndex - 1;
    return (
      <>
        <main className="eh-stage-body eh-rs-sum eh-rs-sumgroup">
          <article className={`eh-qcard eh-rs-sumhero eh-rs-t-${tone}`}>
            <img src={ART[tone]} alt="" width={120} height={120} className="eh-rs-sumart" draggable={false} />
            <h1 className="eh-h1">第 {groupIndex + 1} 组学完了</h1>
            <p className="eh-rs-sumsub">第 {groupIndex + 1}/{totalGroups} 组 · {totalWords} 个单词</p>
            <RateRing rate={overallRate} tone={tone} caption="总正确率" />
            {allTotal > 0 && (
              <p className="eh-rs-sumfact"><b className="eh-num">{allCorrect}/{allTotal}</b> 第一次就对</p>
            )}
          </article>

          {/* 有任务时明确告知"还没交卷":学生看到这一组 80% 的正确率
              很容易以为已经达标(实际发生过),必须点明要学完全部组才交卷 */}
          {taskTargetScore != null && totalGroups > 1 && (
            <div className="eh-rs-tasknote" role="note">
              <p className="eh-rs-tasknote-t"><span aria-hidden="true">📣</span> 任务还没完成</p>
              <p className="eh-rs-tasknote-d">
                这只是第 {groupIndex + 1}/{totalGroups} 组的成绩。
                <b>要把剩下 {left} 组也学完</b>,
                系统才会自动交卷;整单元达到 {taskTargetScore} 分,老师那边的任务才会消除。
              </p>
            </div>
          )}

          {/* 学到一半就下课的孩子很多(一个单元分两三天学),报告不能只在整单元学完才给;
              但老师今天布置的任务没做完就不给(10-22),组小结页也一样 */}
          <ReportRow onShowReport={onShowReport} reportLocked={reportLocked} />
        </main>

        {onNextGroup && (
          <div className="eh-stage-dock eh-rs-sumdock">
            <button type="button" className="eh-btn eh-btn-green eh-lg eh-block" onClick={next}>
              继续第 {groupIndex + 2} 组
              <span className="eh-kbd eh-hide-m" aria-hidden="true">↵</span>
            </button>
            <p className="eh-rs-docknote">还剩 {left} 组没学</p>
          </div>
        )}
      </>
    );
  }

  // ========== finalSummary: 整个单元学完 ==========
  const rank = getRank(overallRate);
  const time = fmtTime(elapsedSeconds);
  const medals = [
    { label: '分类', emoji: '🧠' },
    { label: '听写', emoji: '✍️' },
    { label: '过关', emoji: '🎯' },
    { label: '完成', emoji: '✅' },
  ];

  return (
    <>
      <main className="eh-stage-body eh-rs-sum eh-rs-sumfinal">
        <article className={`eh-qcard eh-rs-sumhero eh-rs-t-${tone}`}>
          <img src={ART[tone]} alt="" width={140} height={140} className="eh-rs-sumart" draggable={false} />
          <h1 className="eh-h1">整个单元学完了!</h1>
          <p className="eh-rs-sumsub">
            <span className={`eh-chip eh-lg eh-rs-rankchip eh-rs-t-${tone}`}><span aria-hidden="true">{rank.emoji}</span>{rank.label}</span>
          </p>
          <RateRing rate={overallRate} tone={tone} caption="总正确率" />
          <p className="eh-rs-sumfact">{rank.subtitle}</p>
          <div className="eh-stat3 eh-rs-sumstats">
            <div className="eh-stat"><div className="eh-v">{totalWords}</div><div className="eh-k">单词总数</div></div>
            <div className="eh-stat"><div className="eh-v eh-c-green">{allCorrect}</div><div className="eh-k">答对题数</div></div>
            <div className="eh-stat"><div className="eh-v">{time.v}<small className="eh-rs-unit">{time.unit}</small></div><div className="eh-k">学习用时</div></div>
          </div>
        </article>

        <div className="eh-rs-sumside">
          {dictTotal > 0 && (
            <section className="eh-card eh-rs-part" aria-label="听写">
              <div className="eh-row eh-between">
                <h2 className="eh-h3"><span aria-hidden="true">✍️ </span>听写</h2>
                <b className={`eh-num eh-rs-partrate eh-rs-t-${toneOf(dictRate)}`}>{dictRate}%</b>
              </div>
              <p className="eh-rs-partsub">
                {dictCorrect}/{dictTotal} 正确{dictWrong.length > 0 && ` · ${dictWrong.length} 个首轮拼错`}
              </p>
              {dictWrong.length > 0 && (
                <div className="eh-rs-chips">
                  {dictWrong.map(r => <span key={r.wordId} className="eh-rs-wchip eh-word">{r.word}</span>)}
                </div>
              )}
            </section>
          )}

          {fillTotal > 0 && (
            <section className="eh-card eh-rs-part" aria-label="句子填空">
              <div className="eh-row eh-between">
                <h2 className="eh-h3"><span aria-hidden="true">📝 </span>句子填空</h2>
                <b className={`eh-num eh-rs-partrate eh-rs-t-${toneOf(fillRate)}`}>{fillRate}%</b>
              </div>
              <p className="eh-rs-partsub">
                {fillCorrect}/{fillTotal} 正确{fillWrong.length > 0 && ` · ${fillWrong.length} 个首轮填错`}
              </p>
              {fillWrong.length > 0 && (
                <div className="eh-rs-chips">
                  {fillWrong.map(r => <span key={r.wordId} className="eh-rs-wchip eh-word">{r.word}</span>)}
                </div>
              )}
            </section>
          )}

          <ol className="eh-rs-medals" aria-label="这个单元走完的步骤">
            {medals.map(s => (
              <li key={s.label}>
                <span className="eh-rs-medal" aria-hidden="true">{s.emoji}</span>
                <span>{s.label}</span>
              </li>
            ))}
          </ol>

          <ReportRow onShowReport={onShowReport} reportLocked={reportLocked} />

          {/* 最后一份任务就是这个单元时,在这里就能拿到一天的总报告,不用回首页找 */}
          {onShowTodayReport && (
            <button type="button" className="eh-card eh-rs-rowcard eh-rs-rowbtn" onClick={onShowTodayReport}>
              <span className="eh-tile-ico eh-green" aria-hidden="true"><img src="/eh/ico/party.webp" alt="" /></span>
              <span className="eh-grow">
                <span className="eh-h3 eh-rs-rowtitle">今天的任务全部完成,生成今日学习报告</span>
                <span className="eh-rs-rowsub">今天做了哪些任务、学了多少词,一张图发给家长</span>
              </span>
              <span className="eh-rs-rowgo" aria-hidden="true"><EhIcon name="chevron" /></span>
            </button>
          )}
        </div>
      </main>

      <div className="eh-stage-dock eh-rs-sumdock eh-rs-sumdockfinal">
        <div>
          <button type="button" className="eh-btn eh-btn-primary eh-lg eh-block" onClick={back}>
            返回首页
            <span className="eh-kbd eh-hide-m" aria-hidden="true">↵</span>
          </button>
        </div>
      </div>
    </>
  );
}
