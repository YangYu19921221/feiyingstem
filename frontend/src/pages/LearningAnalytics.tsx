import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import {
  getLearningOverview,
  getDailyStats,
  getModeStats,
  getRecentActivities,
  getRetentionCurve,
  type LearningOverview,
  type DailyStats,
  type ModeStats,
  type RecentActivity,
  type RetentionCurveResponse
} from '../api/analytics';
import { getWordTrends, type WordTrendResponse, type TrendDataItem } from '../api/analytics';
import api from '../api/client';
import SpellingDiagnosisCard from '../components/SpellingDiagnosisCard';
import { getErrorMessage } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhTopbar from '../components/eh/EhTopbar';
import EhState from '../components/eh/EhState';
import '../styles/pages/analytics.css';

/**
 * 学习数据(2026-12 新设计「折纸课桌」,原型 screens/learn/analytics.html)。
 * 只换样子: 五个接口、7/14/30 天切换(selectedDays → loadData)都和原来一样;
 * 原来分开的「单词学习趋势」(日 / 月 / 年,WordTrendChart)并进同一张走势图的「按月 / 按年」,
 * WordTrendChart 老师端还在用,所以这里自己画,不改它。手机上原来藏在「更多学习分析」里的内容现在都直接摆出来。
 * 口径照旧(写在 api/analytics.ts): 模式统计和最近活动的「分数」是 学完的词 / 单元的词(learning_progress),不是答题正确率,
 * 所以这里写「学完」不写「正确率」。
 */

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function readMe(): { full_name?: string | null; username?: string } {
  try { return JSON.parse(localStorage.getItem('user') || '{}'); }
  catch { return {}; }
}

/** "2026-12-04" → 本地日期(new Date('2026-12-04') 按 UTC 0 点算,西半球会差一天) */
function parseDay(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 后端 last_studied_at 是 utcnow() 存的、不带时区,补 Z 再按本地时间显示 */
function parseServerTime(s: string): Date {
  return new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
}

function whenText(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const diff = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  if (diff === 0) return `今天 ${hm}`;
  if (diff === 1) return `昨天 ${hm}`;
  const md = `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  return `${d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()} 年 ${md}`} ${hm}`;
}

/** 分钟 → 「26 分钟」「3 小时 20 分」 */
function fmtMin(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} 小时 ${r} 分` : `${h} 小时`;
}

/** 大字版: 数字用 Baloo,单位小一号 */
function MinBig({ mins }: { mins: number }) {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return <>{m}<small>分钟</small></>;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return <>{h}<small>小时</small>{r ? <>{r}<small>分</small></> : null}</>;
}

// 模式名称映射(名字和原来一样;图标是内容图标格里的 emoji)
const modeNames: Record<string, { name: string; ico: string; tone: string }> = {
  classify: { name: '分类学习', ico: '🧠', tone: 'eh-orange' },
  spelling: { name: '拼写练习', ico: '✍️', tone: 'eh-sky' },
  fillblank: { name: '填空练习', ico: '🧩', tone: 'eh-amber' },
  quiz: { name: '选择测试', ico: '📋', tone: 'eh-yellow' },
  dictation: { name: '听写练习', ico: '🎧', tone: 'eh-sky' },
  flashcard: { name: '分类记忆', ico: '🗂️', tone: 'eh-orange' },
  sentencefill: { name: '句子填空', ico: '🧩', tone: 'eh-amber' },
  sentence_fill: { name: '句子填空', ico: '🧩', tone: 'eh-amber' },
  handwriting: { name: '纸笔听写', ico: '📷', tone: 'eh-coral' },
  competition: { name: '竞赛练习', ico: '⚡', tone: 'eh-amber' },
};
const modeOf = (mode: string) => modeNames[mode] || { name: mode, ico: '📘', tone: 'eh-sky' };

/** 首页原来「学习质量」那几项(/student/stats;一共练过 0 轮时不出现) */
interface QualityStats {
  total_sessions: number;
  perfect_sessions: number;
  first_time_accuracy: number;
  total_points: number;
}

const LearningAnalytics = () => {
  const goBack = useGoBack('/student/dashboard');
  const navigate = useNavigate();
  const [overview, setOverview] = useState<LearningOverview | null>(null);
  const [dailyStats, setDailyStats] = useState<DailyStats[]>([]);
  const [modeStats, setModeStats] = useState<ModeStats[]>([]);
  const [recentActivities, setRecentActivities] = useState<RecentActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedDays, setSelectedDays] = useState(7);
  const [retentionData, setRetentionData] = useState<RetentionCurveResponse | null>(null);
  const [quality, setQuality] = useState<QualityStats | null>(null);

  useEffect(() => {
    loadData();
  }, [selectedDays]);

  const loadData = async () => {
    try {
      setLoading(true);
      setError('');
      const [overviewData, dailyData, modeData, activityData, retentionCurve] = await Promise.all([
        getLearningOverview(),
        getDailyStats(selectedDays),
        getModeStats(),
        getRecentActivities(10),
        getRetentionCurve().catch(() => null)
      ]);

      setOverview(overviewData);
      setDailyStats(dailyData);
      setModeStats(modeData);
      setRecentActivities(activityData);
      setRetentionData(retentionCurve);
    } catch (error) {
      console.error('加载数据失败:', error);
      setError(getErrorMessage(error, '学习数据暂时没有加载出来'));
    } finally {
      setLoading(false);
    }
  };

  // 「练得怎么样」: 原来在首页,新首页不放了,收到这里。取不到就不出这张小卡,不影响别的
  useEffect(() => {
    api.get<QualityStats>('/student/stats').then(setQuality).catch(() => setQuality(null));
  }, []);

  const me = readMe();
  const myName = me.full_name || me.username || '同学';
  // 「几点的数据」: 跟着每次取到新数据走
  const loadedAt = useMemo(() => (overview ? new Date() : null), [overview]);

  const topbar = (
    <EhTopbar
      title="学习数据"
      back={() => goBack()}
      lined
      right={
        <button type="button" className="eh-icon-btn" onClick={() => void loadData()} disabled={loading}
          aria-label="刷新今天的数据" title="刷新今天的数据">
          <EhIcon name="refresh" />
        </button>
      }
    />
  );

  // 只在第一次进来时整页骨架;切 7/14/30 天时页面不变白,只有走势图变淡
  if (loading && !overview && !error) {
    return (
      <div className="eh-root eh-app">
        {topbar}
        <main className="eh-page eh-an-page" aria-busy="true" aria-label="正在加载学习数据">
          <div className="eh-skel" style={{ height: 68, borderRadius: 22 }} />
          <div className="eh-split eh-mt-12">
            <div>
              <div className="eh-skel" style={{ height: 132, borderRadius: 22 }} />
              <div className="eh-skel eh-mt-12" style={{ height: 320, borderRadius: 22 }} />
            </div>
            <aside className="eh-side eh-static eh-an-side-sk">
              <div className="eh-skel" style={{ height: 180, borderRadius: 22 }} />
              <div className="eh-skel eh-mt-12" style={{ height: 160, borderRadius: 22 }} />
            </aside>
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="eh-root eh-app">
        {topbar}
        <main className="eh-page eh-an-page">
          <section className="eh-card">
            <EhState kind="error" title="学习数据没加载出来"
              desc={`${error}。你学过的记录都在,再试一次。`}
              action={
                <div className="eh-an-err-actions">
                  <button type="button" className="eh-btn eh-btn-primary eh-an-wide" onClick={() => void loadData()} disabled={loading}>
                    {loading ? '正在重新加载…' : '重新加载'}
                  </button>
                  <button type="button" className="eh-btn eh-btn-text" onClick={() => goBack()}>返回</button>
                </div>
              } />
          </section>
        </main>
      </div>
    );
  }

  // 计算数据(和原来同一套公式)
  const totalDuration = overview ? Math.floor(overview.total_duration / 60) : 0; // 转换为分钟
  const masteryRate = overview && overview.total_words > 0
    ? (overview.mastered_words / overview.total_words * 100).toFixed(0)
    : '0';
  /** 占比:已学词数为 0 时返回 0,不然百分比会显示 NaN%
   *  (纯新生、或只做过分类识别的学生 total_words 就是 0) */
  const shareOf = (n: number) => {
    const total = overview?.total_words ?? 0;
    return total > 0 ? n / total : 0;
  };
  const todayEmpty = !!overview && overview.today_words === 0 && overview.today_sessions === 0;

  return (
    <div className="eh-root eh-app">
      {topbar}
      <main className="eh-page eh-an-page">
        {/* 学生身份: 家长拍照发群里,一眼知道是谁、哪天几点的数据 */}
        <section className="eh-card eh-an-who">
          <span className="eh-avatar eh-an-avatar" aria-hidden>{myName.slice(0, 1)}</span>
          <div className="eh-grow">
            <div className="eh-an-whoname">
              <span className="eh-h3 eh-trunc">{myName}</span>
              {me.full_name && me.username && <span className="eh-t-xs eh-muted eh-trunc">@{me.username}</span>}
            </div>
            <div className="eh-t-xs eh-muted">
              {loadedAt ? `${loadedAt.getMonth() + 1} 月 ${loadedAt.getDate()} 日 ${WEEK[loadedAt.getDay()]} · ${String(loadedAt.getHours()).padStart(2, '0')}:${String(loadedAt.getMinutes()).padStart(2, '0')} 的数据` : ''}
            </div>
          </div>
        </section>

        <div className="eh-split eh-an-split">
          <div className="eh-an-col">
            {/* 今天 */}
            {overview && (
              <section className="eh-card eh-pad eh-an-blk eh-an-o1 eh-fade" aria-labelledby="an-today">
                <div className="eh-row eh-between">
                  <h2 id="an-today" className="eh-h2">今天</h2>
                  <span className="eh-t-xs eh-muted">学完一段,点右上角刷新</span>
                </div>
                {todayEmpty ? (
                  <div className="eh-an-today-empty">
                    <img src="/eh/art/empty.webp" alt="" />
                    <div className="eh-grow">
                      <div className="eh-h3">今天还没开始</div>
                      <div className="eh-t-sm eh-muted">学完一小段,这里马上就有数。{overview.total_words > 0 ? '下面是以前的记录。' : ''}</div>
                    </div>
                    <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={() => navigate('/student/dashboard')}>去学</button>
                  </div>
                ) : (
                  <div className="eh-an-k4">
                    <div><div className="eh-an-v eh-num eh-c-orange">{overview.today_words}<small>词</small></div><div className="eh-an-k">学了</div></div>
                    <div><div className="eh-an-v eh-num">{Math.floor(overview.today_duration / 60)}<small>分</small></div><div className="eh-an-k">用时</div></div>
                    <div><div className="eh-an-v eh-num eh-c-green">{overview.today_accuracy.toFixed(0)}<small>%</small></div><div className="eh-an-k">答对</div></div>
                    <div><div className="eh-an-v eh-num">{overview.today_sessions}<small>次</small></div><div className="eh-an-k">练了</div></div>
                  </div>
                )}
              </section>
            )}

            {/* 走势: 7/14/30 天 + 按月 / 按年 */}
            <TrendCard
              dailyStats={dailyStats}
              selectedDays={selectedDays}
              setSelectedDays={setSelectedDays}
              daysLoading={loading}
              onStart={() => navigate('/student/dashboard')}
            />

            {/* 各种练习学完了多少(learning_progress: 学完的词 / 单元的词) */}
            <section className="eh-card eh-pad eh-an-blk eh-an-o5" aria-labelledby="an-modes">
              <h2 id="an-modes" className="eh-h2">各种练习学完了多少</h2>
              <p className="eh-t-xs eh-muted eh-an-p">按单元算:学完的词占这些单元的多少</p>
              {modeStats.length === 0 ? (
                <p className="eh-t-sm eh-muted eh-an-none">完成练习后,这里会显示各种练习练过几个单元、学完了多少。</p>
              ) : (
                <div className="eh-an-modes">
                  {modeStats.map((stat, index) => {
                    const info = modeOf(stat.mode);
                    const pct = Math.max(0, Math.min(100, stat.avg_accuracy));
                    const full = pct >= 90;
                    return (
                      <div key={`${stat.mode}-${index}`} className="eh-an-m">
                        <span className={`eh-tile-ico ${info.tone} eh-an-mico`} aria-hidden>{info.ico}</span>
                        <div className="eh-an-mmain">
                          <div className="eh-row eh-between eh-gap-8">
                            <span className="eh-sb eh-t-sm eh-trunc">{info.name}</span>
                            <span className={`eh-num eh-an-mv ${full ? 'eh-c-green' : ''}`}>{stat.avg_accuracy.toFixed(0)}%</span>
                          </div>
                          <div className={`eh-bar eh-thin ${full ? 'eh-green' : ''}`} role="img" aria-label={`${info.name}学完 ${stat.avg_accuracy.toFixed(0)}%`}>
                            <i style={{ width: `${pct}%` }} />
                          </div>
                          <div className="eh-an-msub">练过 {stat.count} 个单元 · 学完 {stat.total_words} 个词</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 最近练过的 */}
            <section className="eh-an-blk eh-an-o7" aria-labelledby="an-recent">
              <div className="eh-section-head"><h2 id="an-recent" className="eh-h2">最近练过的单元</h2></div>
              {recentActivities.length === 0 ? (
                <div className="eh-card eh-pad"><p className="eh-t-sm eh-muted eh-an-none">还没有练习记录,练完一个单元这里就有了。</p></div>
              ) : (
                <div className="eh-card eh-list eh-an-recs">
                  {recentActivities.map((activity, index) => {
                    const info = modeOf(activity.mode);
                    const accuracy = activity.total > 0 ? (activity.score / activity.total * 100).toFixed(0) : '0';
                    return (
                      <div key={index} className="eh-li eh-an-rec">
                        <span className={`eh-tile-ico ${info.tone} eh-an-mico`} aria-hidden>{info.ico}</span>
                        <div className="eh-grow">
                          <div className="eh-h3 eh-trunc">{activity.unit_name} · {info.name}</div>
                          <div className="eh-meta">{whenText(parseServerTime(activity.date))}</div>
                        </div>
                        <div className={`eh-an-sc eh-num ${accuracy === '100' ? 'eh-c-green' : ''}`}>
                          {activity.score}/{activity.total}<small>学完 {accuracy}%</small>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* 两栏都很长,右栏钉住的话下半截要翻到页底才看得见,所以不钉 */}
          <aside className="eh-side eh-static eh-an-col">
            {/* 一共 */}
            <section className="eh-an-blk eh-an-o3" aria-labelledby="an-total">
              <div className="eh-section-head"><h2 id="an-total" className="eh-h2">一共</h2></div>
              <div className="eh-an-tot">
                <div className="eh-inset"><div className="eh-an-tv eh-num">{overview?.total_words || 0}</div><div className="eh-an-k">学过的词</div></div>
                <div className="eh-inset"><div className="eh-an-tv eh-num">{overview?.total_study_days || 0}<small>天</small></div><div className="eh-an-k">学过的天数 · 连着 {overview?.current_streak || 0} 天</div></div>
                <div className="eh-inset"><div className="eh-an-tv eh-num"><MinBig mins={totalDuration} /></div><div className="eh-an-k">一共学了</div></div>
                <div className="eh-inset"><div className="eh-an-tv eh-num">{overview?.avg_daily_words || 0}</div><div className="eh-an-k">平均每天学的词</div></div>
              </div>
              {quality && quality.total_sessions > 0 && (
                <div className="eh-card eh-an-qual">
                  <div className="eh-row eh-between">
                    <h3 className="eh-h3">练得怎么样</h3>
                    <span className="eh-t-xs eh-muted">一共练完 <b className="eh-num">{quality.total_sessions}</b> 轮</span>
                  </div>
                  <div className="eh-an-qg">
                    <div><b className="eh-num">{quality.perfect_sessions}</b><span>满分轮次</span></div>
                    <div><b className="eh-num">{Math.round(quality.perfect_sessions / quality.total_sessions * 100)}<small>%</small></b><span>满分率</span></div>
                    <div><b className="eh-num">{quality.first_time_accuracy}<small>%</small></b><span>第一次就答对</span></div>
                    <div><b className="eh-num">{quality.total_points || 0}</b><span>积分 · 拿成就攒的</span></div>
                  </div>
                </div>
              )}
            </section>

            {/* 学过的词现在怎么样 */}
            {overview && overview.total_words > 0 && (
              <section className="eh-card eh-pad eh-an-blk eh-an-o4" aria-labelledby="an-mastery">
                <h2 id="an-mastery" className="eh-h2">学过的词现在怎么样</h2>
                <div className="eh-an-stack" role="img"
                  aria-label={`记住了 ${overview.mastered_words},在学 ${overview.learning_words},要多练 ${overview.weak_words}`}>
                  <i style={{ width: `${shareOf(overview.mastered_words) * 100}%`, background: 'var(--green-btn)' }} />
                  <i style={{ width: `${shareOf(overview.learning_words) * 100}%`, background: 'var(--yellow)' }} />
                  <i style={{ width: `${shareOf(overview.weak_words) * 100}%`, background: 'var(--coral)' }} />
                </div>
                <div className="eh-an-leg">
                  <div><span className="eh-an-k"><i className="eh-an-dot" style={{ background: 'var(--green-btn)' }} />记住了</span><span className="eh-an-lv eh-num eh-c-green">{overview.mastered_words}</span><span className="eh-t-xs eh-muted">{masteryRate}%</span></div>
                  <div><span className="eh-an-k"><i className="eh-an-dot" style={{ background: 'var(--yellow)' }} />在学</span><span className="eh-an-lv eh-num">{overview.learning_words}</span><span className="eh-t-xs eh-muted">{(shareOf(overview.learning_words) * 100).toFixed(0)}%</span></div>
                  <div><span className="eh-an-k"><i className="eh-an-dot" style={{ background: 'var(--coral)' }} />要多练</span><span className="eh-an-lv eh-num eh-c-coral">{overview.weak_words}</span><span className="eh-t-xs eh-muted">{(shareOf(overview.weak_words) * 100).toFixed(0)}%</span></div>
                </div>
                <p className="eh-t-xs eh-muted eh-an-p">「记住了」是掌握度到 3 级的词;「要多练」是答错过、还没记住的词。</p>
                {overview.weak_words > 0 && (
                  <button type="button" className="eh-btn eh-btn-ghost eh-block eh-mt-12" onClick={() => navigate('/student/mistake-book')}>
                    去错题本练练要多练的词
                  </button>
                )}
              </section>
            )}

            {/* 拼写上的老习惯(数据不够时这块整个不出现) */}
            <div className="eh-an-o6 eh-an-blkwrap">
              <SpellingDiagnosisCard />
            </div>

            {/* 记忆曲线 */}
            <RetentionCard retentionData={retentionData} />
          </aside>
        </div>
      </main>
    </div>
  );
};

/* ───────────────────────── 走势图 ───────────────────────── */

type Bar = {
  key: string;
  value: number;
  label: string;
  showLabel: boolean;
  now: boolean;
  future: boolean;
  mastered?: number;
  /** 点开 / 鼠标移上去时下面那行写什么(原来气泡里的: 日期、几个词、几分钟) */
  detail: string;
  drill?: { year: number; month: number };
};

type TrendMode = 'days' | 'month' | 'year';

function TrendCard({ dailyStats, selectedDays, setSelectedDays, daysLoading, onStart }: {
  dailyStats: DailyStats[];
  selectedDays: number;
  setSelectedDays: (n: number) => void;
  daysLoading: boolean;
  onStart: () => void;
}) {
  const today = new Date();
  const [mode, setMode] = useState<TrendMode>('days');
  const [year, setYear] = useState(today.getFullYear());
  const [drill, setDrill] = useState<{ year: number; month: number } | null>(null);
  const [trend, setTrend] = useState<WordTrendResponse | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState('');
  const [retry, setRetry] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  // 按月 / 按年: 和原来 WordTrendChart 同一个接口(/analytics/word-trends)
  useEffect(() => {
    if (mode === 'days') return;
    let cancelled = false;
    const req = mode === 'year'
      ? getWordTrends('yearly')
      : drill ? getWordTrends('daily', drill.year, drill.month) : getWordTrends('monthly', year);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTrendLoading(true);
    setTrendError('');
    req
      .then((r) => { if (!cancelled) setTrend(r); })
      .catch((e) => {
        console.error('加载趋势数据失败:', e);
        if (!cancelled) { setTrend(null); setTrendError(getErrorMessage(e, '这张图没取到')); }
      })
      .finally(() => { if (!cancelled) setTrendLoading(false); });
    return () => { cancelled = true; };
  }, [mode, year, drill, retry]);

  const choose = (next: TrendMode | number) => {
    setPick(null);
    setHover(null);
    if (typeof next === 'number') { setMode('days'); setSelectedDays(next); return; }
    if (next === 'month') { setDrill(null); }
    setMode(next);
  };

  const todayKey = dayKey(today);
  const thisMonthKey = todayKey.slice(0, 7);

  // ── 每一种视图拼成同一种柱子 ──
  let bars: Bar[] = [];
  let title = '每天学了多少词';
  let unitWord = '天';
  if (mode === 'days') {
    const rows = dailyStats.slice(-selectedDays);
    const step = Math.ceil(rows.length / 7);
    bars = rows.map((stat, i) => {
      const d = parseDay(stat.date);
      const isToday = dayKey(d) === todayKey;
      const fromEnd = rows.length - 1 - i;
      return {
        key: stat.date,
        value: stat.words_learned,
        label: isToday ? '今天' : rows.length <= 7 ? WEEK[d.getDay()] : String(d.getDate()),
        showLabel: fromEnd % step === 0,
        now: isToday,
        future: false,
        detail: `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${WEEK[d.getDay()]}:${stat.words_learned} 个词 · ${Math.floor(stat.duration / 60)} 分钟`,
      };
    });
  } else if (trend) {
    const items: TrendDataItem[] = trend.data || [];
    if (mode === 'year') {
      title = '每年学了多少词';
      unitWord = '年';
      bars = items.map((it) => ({
        key: it.date,
        value: it.words_learned,
        label: it.label.replace('年', ''),
        showLabel: true,
        now: it.date.slice(0, 4) === String(today.getFullYear()),
        future: false,
        mastered: it.words_mastered,
        detail: itemDetail(it.label, it),
      }));
    } else if (drill) {
      title = `${drill.month} 月每天学了多少词`;
      bars = items.map((it, i) => {
        const d = parseDay(it.date);
        const k = dayKey(d);
        return {
          key: it.date,
          value: it.words_learned,
          label: k === todayKey ? '今天' : String(d.getDate()),
          showLabel: k === todayKey || i % 5 === 0,
          now: k === todayKey,
          future: k > todayKey,
          mastered: it.words_mastered,
          detail: itemDetail(`${d.getMonth() + 1} 月 ${d.getDate()} 日 ${WEEK[d.getDay()]}`, it),
        };
      });
    } else {
      title = `${year} 年每个月学了多少词`;
      unitWord = '月';
      bars = items.map((it) => {
        const month = Number(it.date.slice(5, 7));
        return {
          key: it.date,
          value: it.words_learned,
          label: String(month),
          showLabel: true,
          now: it.date === thisMonthKey,
          future: it.date > thisMonthKey,
          mastered: it.words_mastered,
          detail: itemDetail(`${year} 年 ${month} 月`, it),
          drill: { year, month },
        };
      });
    }
  }

  const loadingNow = mode === 'days' ? daysLoading : trendLoading;
  const hasData = bars.some((b) => b.value > 0);
  const shown = hover ?? pick;
  const shownBar = shown != null ? bars[shown] : null;

  // 平均线: 还没到的日子 / 月份不算进去;按年不画(开始学之前那几年都是 0,平均没有意义)
  const counted = bars.filter((b) => !b.future);
  const avg = mode !== 'year' && counted.length > 0 ? counted.reduce((s, b) => s + b.value, 0) / counted.length : 0;

  const navLabel = mode === 'month' ? (drill ? `${drill.year} 年 ${drill.month} 月` : `${year} 年`) : '';
  const canNext = mode === 'month' && (drill
    ? (drill.year < today.getFullYear() || (drill.year === today.getFullYear() && drill.month < today.getMonth() + 1))
    : year < today.getFullYear());
  const goPrev = () => {
    setPick(null);
    if (drill) setDrill(drill.month === 1 ? { year: drill.year - 1, month: 12 } : { year: drill.year, month: drill.month - 1 });
    else setYear((y) => y - 1);
  };
  const goNext = () => {
    if (!canNext) return;
    setPick(null);
    if (drill) setDrill(drill.month === 12 ? { year: drill.year + 1, month: 1 } : { year: drill.year, month: drill.month + 1 });
    else setYear((y) => y + 1);
  };

  const tabs: { id: TrendMode | number; label: string }[] = [
    { id: 7, label: '7 天' }, { id: 14, label: '14 天' }, { id: 30, label: '30 天' },
    { id: 'month', label: '按月' }, { id: 'year', label: '按年' },
  ];
  const isOn = (id: TrendMode | number) => (typeof id === 'number' ? mode === 'days' && selectedDays === id : mode === id);

  let footer: ReactNode = null;
  if (mode === 'days') {
    const studied = bars.filter((b) => b.value > 0).length;
    const sum = bars.reduce((s, b) => s + b.value, 0);
    footer = <>这 {bars.length} 天学了 {studied} 天,一共 {sum} 个词。</>;
  }

  return (
    <section className="eh-card eh-pad eh-an-blk eh-an-o2" aria-labelledby="an-trend">
      <div className="eh-row eh-between eh-wrap eh-gap-8">
        <h2 id="an-trend" className="eh-h2">{title}</h2>
        <div className="eh-pill-tabs eh-an-tabs" role="group" aria-label="换时间段">
          {tabs.map((t) => (
            <button key={String(t.id)} type="button" className={isOn(t.id) ? 'eh-on' : ''} aria-pressed={isOn(t.id)}
              onClick={() => choose(t.id)}>{t.label}</button>
          ))}
        </div>
      </div>

      {mode === 'month' && (
        <div className="eh-an-nav">
          <button type="button" className="eh-icon-btn eh-an-navbtn" onClick={goPrev} aria-label={drill ? '上一个月' : '上一年'}>
            <EhIcon name="back" size={18} />
          </button>
          <span className="eh-b eh-num eh-an-navl">{navLabel}</span>
          <button type="button" className="eh-icon-btn eh-an-navbtn" onClick={goNext} disabled={!canNext} aria-label={drill ? '下一个月' : '下一年'}>
            <EhIcon name="chevron" size={18} />
          </button>
          {drill && (
            <button type="button" className="eh-btn eh-btn-text eh-an-up" onClick={() => { setPick(null); setYear(drill.year); setDrill(null); }}>
              看 {drill.year} 年每个月
            </button>
          )}
        </div>
      )}

      {mode !== 'days' && trendError ? (
        <div className="eh-an-chart-msg" role="alert">
          <img src="/eh/art/error.webp" alt="" />
          <div className="eh-grow">
            <div className="eh-h3">这张图没取到</div>
            <div className="eh-t-sm eh-muted">{trendError}。别的数都不受影响。</div>
          </div>
          <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => setRetry((n) => n + 1)}>再试一次</button>
        </div>
      ) : mode !== 'days' && !trend ? (
        <div className="eh-skel eh-mt-16" style={{ height: 210 }} aria-busy="true" aria-label="正在取走势" />
      ) : !hasData ? (
        <div className={`eh-an-chart-msg ${loadingNow ? 'eh-an-dim' : ''}`}>
          <img src="/eh/art/pg-analytics.webp" alt="" />
          <div className="eh-grow">
            <div className="eh-h3">这段时间还没有学习记录</div>
            <div className="eh-t-sm eh-muted">完成一次练习后,柱子就会长出来。</div>
          </div>
          <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={onStart}>开始一次学习</button>
        </div>
      ) : (
        <div className={loadingNow ? 'eh-an-dim' : ''} aria-busy={loadingNow}>
          <BarChart bars={bars} avg={avg} pick={pick} shown={shown}
            onPick={(i) => setPick((p) => (p === i ? null : i))} onHover={setHover} />
          <div className="eh-an-read" aria-live="polite">
            {shownBar ? (
              <>
                <span className="eh-sb">{shownBar.detail}</span>
                {mode === 'month' && !drill && shownBar.drill && shownBar.value > 0 && pick === shown && (
                  <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-an-drill"
                    onClick={() => { setPick(null); setHover(null); setDrill(shownBar.drill!); }}>
                    看 {shownBar.drill.month} 月每天<EhIcon name="chevron" size={14} />
                  </button>
                )}
              </>
            ) : (
              <span className="eh-muted">
                {footer}
                {mode === 'month' && !drill ? '点一个月份看看,还能看那个月每天的。' : mode === 'year' ? '点柱子看那一年的数。' : '点柱子看那一天的数。'}
              </span>
            )}
          </div>
          <div className="eh-an-legend">
            {avg > 0 && bars.length > 1 && <span><i className="eh-an-lavg" />平均每{unitWord} <b className="eh-num">{Math.round(avg)}</b> 个词</span>}
            {bars.some((b) => (b.mastered || 0) > 0) && (
              <>
                <span><i className="eh-an-lb" />学的词</span>
                <span><i className="eh-an-lm" />记住的词</span>
              </>
            )}
          </div>
          {mode !== 'days' && trend && <TrendSummary data={trend} />}
        </div>
      )}
    </section>
  );
}

function itemDetail(when: string, it: TrendDataItem): string {
  const parts = [`${it.words_learned} 个词`];
  if (it.words_mastered) parts.push(`记住 ${it.words_mastered} 个`);
  if (it.study_days) parts.push(`学了 ${it.study_days} 天`);
  if (it.duration_minutes) parts.push(fmtMin(it.duration_minutes));
  return `${when}:${parts.join(' · ')}`;
}

function BarChart({ bars, avg, pick, shown, onPick, onHover }: {
  bars: Bar[];
  avg: number;
  pick: number | null;
  shown: number | null;
  onPick: (i: number) => void;
  onHover: (i: number | null) => void;
}) {
  const max = Math.max(...bars.map((b) => Math.max(b.value, b.mastered || 0)), 1);
  const n = bars.length;
  const density = n <= 7 ? 'eh-an-few' : n <= 14 ? 'eh-an-mid' : 'eh-an-many';
  const h = (v: number) => `${(Math.min(v, max) / max) * 82}%`;
  const avgShown = avg > 0 && n > 1;
  return (
    <>
      <div className={`eh-an-chart ${density}`} style={{ ['--n' as string]: n }} onMouseLeave={() => onHover(null)}>
        {avgShown && <div className="eh-an-avg" style={{ bottom: h(avg) }} aria-hidden />}
        {bars.map((b, i) => b.future ? (
          <div key={b.key} className="eh-an-c eh-an-future" aria-hidden />
        ) : (
          <button
            key={b.key}
            type="button"
            className={`eh-an-c ${b.now ? 'eh-now' : ''} ${b.value === 0 ? 'eh-zero' : ''} ${shown === i ? 'eh-pick' : ''}`}
            aria-label={b.detail}
            aria-pressed={pick === i}
            onClick={() => onPick(i)}
            onMouseEnter={() => onHover(i)}
            onFocus={() => onHover(i)}
            onBlur={() => onHover(null)}
          >
            <span className="eh-an-n eh-num">{b.value}</span>
            <i className="eh-an-b" style={b.value > 0 ? { height: h(b.value), ['--i' as string]: Math.min(i, 30) } : undefined} />
            {(b.mastered || 0) > 0 && <i className="eh-an-md" style={{ bottom: h(b.mastered || 0) }} />}
          </button>
        ))}
      </div>
      <div className={`eh-an-days ${density}`} style={{ ['--n' as string]: n }} aria-hidden>
        {bars.map((b) => (
          <span key={b.key} className={b.now ? 'eh-now' : ''}>{b.showLabel ? b.label : ''}</span>
        ))}
      </div>
    </>
  );
}

/** 按月 / 按年下面的小结(原来 WordTrendChart 的四个数 + 一两句话;话改成同学的口气,不说「需要加把劲」) */
function TrendSummary({ data }: { data: WordTrendResponse }) {
  const s = data.summary;
  if (!s) return null;
  const items = (data.data || []).filter((d) => d.words_learned > 0);
  if (items.length === 0) return null;

  const prevLabel = data.period === 'daily' ? '上个月' : '去年';
  const prev = s.prev_total_words;
  const change = prev !== undefined && prev > 0 ? Math.round(((s.total_words - prev) / prev) * 100) : null;

  const msgs: string[] = [];
  if (change !== null) {
    if (change > 20) msgs.push(`比${prevLabel}多学了不少,进步很大!`);
    else if (change > 0) msgs.push(`比${prevLabel}多学了一些,接着保持。`);
    else if (change === 0) msgs.push(`和${prevLabel}学得一样多,多来一天就能超过。`);
    else msgs.push(`比${prevLabel}学得少一点,多来几天就追回来了。`);
  }
  if (data.period === 'daily') {
    const todayK = dayKey(new Date());
    const passed = (data.data || []).filter((d) => dayKey(parseDay(d.date)) <= todayK).length || (data.data || []).length;
    const ratio = items.length / passed;
    if (ratio >= 0.8) msgs.push('几乎天天都来学,很规律。');
    else if (ratio >= 0.5) msgs.push('一多半的日子来学了,再稳一点更好。');
    else msgs.push('试着每天都来学一会儿,记得更牢。');
  }
  if (items.length >= 4) {
    const half = Math.floor(items.length / 2);
    const a = items.slice(0, half).reduce((x, d) => x + d.words_learned, 0) / half;
    const b = items.slice(half).reduce((x, d) => x + d.words_learned, 0) / (items.length - half);
    if (b > a * 1.2) msgs.push('后半段学得越来越多,势头很好。');
    else if (b < a * 0.7) msgs.push('后半段学得少了一些,注意保持。');
  }

  return (
    <div className="eh-an-sum">
      <div className="eh-an-cells">
        <div><b className="eh-num">{s.total_words}</b><span>学的词</span></div>
        <div><b className="eh-num">{s.total_mastered ?? '—'}</b><span>记住的</span></div>
        <div><b className="eh-num eh-an-cellt">{fmtMin(s.total_duration_minutes)}</b><span>用时</span></div>
        <div>
          <b className="eh-num">{s.avg_daily_words ?? s.study_days}</b>
          <span>{s.avg_daily_words !== undefined ? '平均每天的词' : '学了几天'}</span>
        </div>
      </div>
      {(change !== null || msgs.length > 0) && (
        <div className="eh-an-msgs">
          {change !== null && (
            <span className={`eh-chip ${change > 0 ? 'eh-green' : change < 0 ? 'eh-yellow' : ''} eh-an-chg`}>
              比{prevLabel} {change > 0 ? '+' : ''}{change}%
            </span>
          )}
          {msgs.slice(0, 2).map((m) => <span key={m} className="eh-t-sm">{m}</span>)}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── 记忆曲线 ───────────────────────── */

function RetentionCard({ retentionData }: { retentionData: RetentionCurveResponse | null }) {
  const points = retentionData?.data_points || [
    { hours_since_learning: 1, label: '1小时', theoretical_retention: 97.3, actual_retention: null, sample_size: 0 },
    { hours_since_learning: 24, label: '1天', theoretical_retention: 51.3, actual_retention: null, sample_size: 0 },
    { hours_since_learning: 48, label: '2天', theoretical_retention: 26.4, actual_retention: null, sample_size: 0 },
    { hours_since_learning: 96, label: '4天', theoretical_retention: 7.0, actual_retention: null, sample_size: 0 },
    { hours_since_learning: 168, label: '7天', theoretical_retention: 0.9, actual_retention: null, sample_size: 0 },
    { hours_since_learning: 336, label: '14天', theoretical_retention: 0.0, actual_retention: null, sample_size: 0 },
    { hours_since_learning: 720, label: '30天', theoretical_retention: 0.0, actual_retention: null, sample_size: 0 },
  ];

  // 手机上也要看得清: 画布按手机宽度定,字号 11
  const W = 340, H = 200;
  const padL = 36, padR = 14, padT = 18, padB = 26;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  // 对数刻度 X 轴
  const minLog = Math.log(1);
  const maxLog = Math.log(720);
  const xScale = (hours: number) => {
    const logVal = Math.log(Math.max(hours, 1));
    return padL + ((logVal - minLog) / (maxLog - minLog)) * chartW;
  };
  const yScale = (val: number) => padT + chartH - (val / 100) * chartH;

  const theoreticalPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.hours_since_learning)} ${yScale(p.theoretical_retention)}`)
    .join(' ');
  const actualPoints = points.filter(p => p.actual_retention !== null);
  const actualPath = actualPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.hours_since_learning)} ${yScale(p.actual_retention!)}`)
    .join(' ');

  return (
    <section className="eh-card eh-pad eh-an-blk eh-an-o8" aria-labelledby="an-curve">
      <h2 id="an-curve" className="eh-h2">记忆曲线</h2>
      <p className="eh-t-xs eh-muted eh-an-p">{retentionData?.message || '系统参考曲线和你的实际保留率'}</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="eh-an-curve" role="img"
        aria-label={actualPoints.length > 0
          ? `你实际还记得:${actualPoints.map(p => `${p.label} ${p.actual_retention}%`).join(',')}`
          : '还没有你自己的记忆数据,只画了参考曲线'}>
        {[0, 25, 50, 75, 100].map(v => (
          <g key={v}>
            <line x1={padL} y1={yScale(v)} x2={W - padR} y2={yScale(v)} stroke="var(--line)" strokeWidth="1" />
            <text x={padL - 6} y={yScale(v) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">{v}%</text>
          </g>
        ))}
        {points.map((p) => (
          <text key={p.label} x={xScale(p.hours_since_learning)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--ink-3)">
            {p.label}
          </text>
        ))}
        <path d={theoreticalPath} fill="none" stroke="var(--ink-3)" strokeWidth="2" strokeDasharray="5 4" />
        {actualPoints.length > 1 && (
          <path d={actualPath} fill="none" stroke="var(--sky)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {points.map((p) => (
          <circle key={`t-${p.label}`} cx={xScale(p.hours_since_learning)} cy={yScale(p.theoretical_retention)} r="2.5" fill="var(--ink-3)" />
        ))}
        {actualPoints.map((p, i) => (
          <g key={`a-${p.label}`}>
            <circle cx={xScale(p.hours_since_learning)} cy={yScale(p.actual_retention!)} r="4.5" fill="var(--sky)" stroke="#fff" strokeWidth="1.5" />
            {/* 相邻两个点挨得近(4 天 / 7 天),数字一上一下错开,不叠在一起 */}
            <text x={xScale(p.hours_since_learning)} y={yScale(p.actual_retention!) + (i % 2 ? 17 : -9)} textAnchor="middle" fontSize="11"
              fill="var(--sky-deep)" fontWeight="800">
              {p.actual_retention}%
            </text>
          </g>
        ))}
      </svg>
      <div className="eh-an-legend">
        <span><i className="eh-an-lt" />理论遗忘曲线(不复习)</span>
        <span><i className="eh-an-la" />你实际还记得</span>
      </div>
    </section>
  );
}

export default LearningAnalytics;
