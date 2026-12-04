import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { getMyAchievements, getMyStats, type Achievement, type UserStats } from '../api/achievements';
import { AchievementIcon } from '../components/AchievementIcon';
import { getErrorMessage } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import '../styles/pages/achievements.css';

/**
 * 成就徽章(2026-12 新设计「折纸课桌」,原型 screens/play/achievements.html)。
 * 拿到几个只写一次;没拿到的名字照常是黑字、只有图是灰的,能算出进度的(记住的词、连着学)写「还差多少」和进度条,
 * 点开看怎么拿。进度用的就是解锁判定那两个数(/achievements/stats 的 total_words = 掌握度 ≥3 的词、consecutive_days),
 * 正确率 / 满分这两种后端没有进度数据,只写条件,不编数。
 */

function readMe(): { full_name?: string; username?: string } {
  try { return JSON.parse(localStorage.getItem('user') || '{}'); }
  catch { return {}; }
}

/** 7 月 25 日(不是今年的带上年份) */
function fmtDay(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const md = `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  return d.getFullYear() === new Date().getFullYear() ? md : `${d.getFullYear()} 年 ${md}`;
}

// 条件写成孩子看得懂的话。后端判定口径: total_words 是 word_mastery.mastery_level>=3(记住了),不是「学过」
const conditionText = (type?: string, value?: number): string => {
  if (!type || value == null) return '';
  switch (type) {
    case 'total_words': return `记住 ${value} 个词`;
    case 'consecutive_days': return `连着学 ${value} 天`;
    case 'accuracy_rate': return `一个单元正确率到 ${value}%`;
    case 'perfect_score': return '一个单元全部答对';
    default: return '';
  }
};

type Progress = { have: number; need: number; ratio: number; gap: string; short: string };

/** 只给后端有数的两种算进度: 记住的词、连着学的天数 */
function progressOf(a: Achievement, stats: UserStats | null): Progress | null {
  if (!stats || !a.condition_value) return null;
  const need = a.condition_value;
  let have: number;
  if (a.condition_type === 'total_words') have = stats.total_words || 0;
  else if (a.condition_type === 'consecutive_days') have = stats.consecutive_days || 0;
  else return null;
  const ratio = Math.max(0, Math.min(1, have / need));
  const left = Math.max(0, need - have);
  if (left === 0) return { have, need, ratio: 1, gap: '已经够了,学完下一段就会点亮', short: '学完下一段就点亮' };
  if (a.condition_type === 'total_words') {
    return { have, need, ratio, gap: `已经记住 ${have} 个,还差 ${left} 个`, short: `再记住 ${left} 个词` };
  }
  return {
    have, need, ratio,
    gap: have === 0 ? `今天学一会儿就开始算,还差 ${left} 天` : `已经连着学了 ${have} 天,还差 ${left} 天`,
    short: `再连着学 ${left} 天`,
  };
}

/** 没进度可算的两种: 写清楚下次怎么做就能拿到 */
function howToGet(a: Achievement): string {
  if (a.condition_type === 'accuracy_rate') return `下次练一个单元,正确率到 ${a.condition_value}% 就能拿到`;
  if (a.condition_type === 'perfect_score') return '下次练一个单元全部答对就能拿到';
  return a.description || '';
}

const AchievementsPage = () => {
  const goBack = useGoBack('/student/dashboard');
  const navigate = useNavigate();
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [totalUnlocked, setTotalUnlocked] = useState(0);
  const [totalPoints, setTotalPoints] = useState(0);
  const [detail, setDetail] = useState<Achievement | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      setError('');
      const [achievementsData, statsData] = await Promise.all([
        getMyAchievements(),
        getMyStats()
      ]);

      setAchievements(achievementsData.achievements);
      setTotalUnlocked(achievementsData.total_unlocked);
      setTotalPoints(achievementsData.total_points);
      setStats(statsData);
    } catch (error) {
      console.error('加载成就数据失败:', error);
      setError(getErrorMessage(error, '成就数据暂时没有加载出来'));
    } finally {
      setLoading(false);
    }
  };

  const me = readMe();
  const myName = me.full_name || me.username || '同学';
  const today = new Date();

  const head = (
    <header className="eh-ac-head">
      <button type="button" className="eh-icon-btn eh-ac-back" onClick={() => goBack()} aria-label="返回">
        <EhIcon name="back" />
      </button>
      <h1 className="eh-h1 eh-grow">成就徽章</h1>
      {/* 学生身份: 家长拍照时一眼知道是谁、哪天的 */}
      <div className="eh-ac-who">
        <span className="eh-avatar eh-ac-avatar" aria-hidden>{myName.slice(0, 1)}</span>
        <span className="eh-ac-who-t">
          <b className="eh-trunc">{myName}</b>
          <span className="eh-t-xs eh-muted eh-trunc">{me.full_name && me.username ? `@${me.username} · ` : ''}{today.getMonth() + 1} 月 {today.getDate()} 日</span>
        </span>
      </div>
    </header>
  );

  if (loading) {
    return (
      <div className="eh-root eh-app">
        <main className="eh-page eh-ac-page" aria-busy="true" aria-label="正在加载成就">
          {head}
          <div className="eh-split">
            <div>
              <div className="eh-skel" style={{ height: 168, borderRadius: 22 }} />
              <div className="eh-skel eh-mt-24" style={{ height: 22, width: 110 }} />
              <div className="eh-ac-got eh-mt-12">
                {[0, 1, 2].map((i) => <div key={i} className="eh-skel" style={{ height: 176, borderRadius: 22 }} />)}
              </div>
            </div>
            <aside className="eh-side">
              <div className="eh-skel eh-ac-side-sk" style={{ height: 22, width: 110 }} />
              <div className="eh-skel eh-mt-12" style={{ height: 260, borderRadius: 22 }} />
            </aside>
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="eh-root eh-app">
        <main className="eh-page eh-ac-page">
          {head}
          <section className="eh-card">
            <EhState kind="error" title="成就册没打开"
              desc={`${error}。你拿到的徽章都在,再试一次。`}
              action={<button type="button" className="eh-btn eh-btn-primary eh-ac-wide" onClick={() => void loadData()}>重新加载</button>} />
          </section>
        </main>
      </div>
    );
  }

  const unlockedAchievements = achievements.filter(a => a.unlocked);
  const lockedAchievements = achievements.filter(a => !a.unlocked);
  const progressPercentage = achievements.length > 0
    ? Math.round(totalUnlocked / achievements.length * 100)
    : 0;

  // 离下一个最近: 能算进度的里面进度最高的;都算不了就取第一个没拿到的
  const measured = lockedAchievements
    .map(a => ({ a, p: progressOf(a, stats) }))
    .filter((x): x is { a: Achievement; p: Progress } => x.p !== null)
    .sort((x, y) => y.p.ratio - x.p.ratio);
  const nearest = measured[0] ?? null;
  const hasWordBadge = achievements.some(a => a.condition_type === 'total_words');

  const goFor = (a: Achievement) => {
    setDetail(null);
    if (a.condition_type === 'accuracy_rate' || a.condition_type === 'perfect_score') navigate('/student/learn');
    else navigate('/student/dashboard');
  };

  return (
    <div className="eh-root eh-app">
      <main className="eh-page eh-ac-page">
        {head}

        {achievements.length === 0 ? (
          <section className="eh-card">
            <EhState kind="empty" art="/eh/art/em-achieve.webp" title="这里还没有徽章"
              desc="徽章还没放进来,先去学今天的,有了新徽章会在这里点亮。"
              action={<button type="button" className="eh-btn eh-btn-primary eh-ac-wide" onClick={() => navigate('/student/dashboard')}>去学习</button>} />
          </section>
        ) : (
          <div className="eh-split">
            <div>
              {/* 成长概览: 拿到几个只写一次 */}
              <section className="eh-card eh-ac-sum eh-fade" aria-label="成就概览">
                <div className="eh-ac-sum-top">
                  <span className="eh-ac-big eh-num">{totalUnlocked}</span>
                  <span className="eh-t-md eh-b">个徽章拿到了</span>
                  <span className="eh-t-sm eh-muted">· 一共 {achievements.length} 个</span>
                </div>
                <div className="eh-bar eh-thin eh-mt-8" role="img" aria-label={`拿到了 ${progressPercentage}%`}>
                  <i style={{ width: `${progressPercentage}%` }} />
                </div>
                {lockedAchievements.length > 0 && (
                  <button type="button" className="eh-ac-next" onClick={() => setDetail(nearest ? nearest.a : lockedAchievements[0])}>
                    <span className="eh-chip eh-orange eh-lg eh-ac-next-chip">
                      <span className="eh-trunc">
                        {nearest
                          ? `离下一个最近:${nearest.a.name},${nearest.p.short}`
                          : `下一个:${lockedAchievements[0].name}`}
                      </span>
                      <EhIcon name="chevron" size={14} />
                    </span>
                  </button>
                )}
                <div className="eh-ac-three">
                  <div><div className="eh-ac-v eh-num eh-c-yellow">{totalPoints}</div><div className="eh-ac-k">积分</div></div>
                  <div><div className="eh-ac-v eh-num eh-c-green">{stats?.total_words || 0}</div><div className="eh-ac-k">记住的词</div></div>
                  <div><div className="eh-ac-v eh-num">{stats?.consecutive_days || 0}<small>天</small></div><div className="eh-ac-k">连着学</div></div>
                </div>
              </section>

              <section className="eh-section">
                <div className="eh-section-head"><h2 className="eh-h2">已经拿到</h2></div>
                {unlockedAchievements.length > 0 ? (
                  <div className="eh-ac-got">
                    {unlockedAchievements.map((a, i) => (
                      <button key={a.id} type="button" className="eh-card eh-tap eh-ac-bdg" style={{ ['--i' as string]: Math.min(i, 12) }}
                        onClick={() => setDetail(a)} aria-label={`${a.name},已经拿到,点开看详情`}>
                        <span className="eh-ac-img"><AchievementIcon icon={a.icon} size={76} /></span>
                        <span className="eh-ac-n">{a.name}</span>
                        <span className="eh-ac-d">{conditionText(a.condition_type, a.condition_value) || a.description}</span>
                        {a.unlocked_at && <span className="eh-ac-d">{fmtDay(a.unlocked_at)}</span>}
                        <span className="eh-ac-p">+{a.reward_points} 积分</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="eh-card eh-ac-none">
                    <img src="/eh/art/empty.webp" alt="" />
                    <div className="eh-grow">
                      <div className="eh-h3">还没拿到徽章</div>
                      <p className="eh-t-sm eh-muted">
                        {nearest ? `先拿「${nearest.a.name}」:${nearest.p.short}。` : ''}背词、连着学、考高分都能拿。
                      </p>
                      <button type="button" className="eh-btn eh-btn-primary eh-sm eh-mt-8" onClick={() => navigate('/student/dashboard')}>去学今天的</button>
                    </div>
                  </div>
                )}
              </section>
            </div>

            <aside className="eh-side">
              <section className="eh-section">
                <div className="eh-section-head">
                  <h2 className="eh-h2">还没拿到</h2>
                  {lockedAchievements.length > 0 && <span className="eh-t-xs eh-muted">点开看怎么拿</span>}
                </div>
                {lockedAchievements.length > 0 ? (
                  <div className="eh-card eh-list eh-ac-locked">
                    {lockedAchievements.map(a => {
                      const p = progressOf(a, stats);
                      const cond = conditionText(a.condition_type, a.condition_value);
                      return (
                        <button key={a.id} type="button" className="eh-li eh-ac-li" onClick={() => setDetail(a)} aria-label={`${a.name},还没拿到,点开看怎么拿`}>
                          <span className="eh-ac-lb" aria-hidden>
                            <AchievementIcon icon={a.icon} size={60} />
                            <span className="eh-ac-lock">🔒</span>
                          </span>
                          <span className="eh-grow eh-ac-li-t">
                            <span className="eh-h3">{a.name}</span>
                            <span className="eh-meta">{cond ? `${cond} · ` : ''}+{a.reward_points} 积分</span>
                            {p && <span className="eh-bar eh-thin eh-mt-8"><i style={{ width: `${Math.max(4, Math.round(p.ratio * 100))}%` }} /></span>}
                            <span className="eh-ac-gap">{p ? p.gap : howToGet(a)}</span>
                          </span>
                          <EhIcon name="chevron" className="eh-faint" size={18} />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="eh-card eh-ac-none eh-ac-all">
                    <img src="/eh/art/pg-achievements.webp" alt="" />
                    <div className="eh-grow">
                      <div className="eh-h3">全部拿到了!</div>
                      <p className="eh-t-sm eh-muted">一共 {achievements.length} 个徽章都点亮了,有新的会出现在这里。</p>
                    </div>
                  </div>
                )}
                {hasWordBadge && (
                  <p className="eh-t-xs eh-muted eh-ac-note">「记住」是复习时答对、掌握度到 3 级的词,学过不等于记住。</p>
                )}
              </section>
            </aside>
          </div>
        )}
      </main>

      <EhSheet open={!!detail} onClose={() => setDetail(null)} label={detail?.name}>
        {detail && <BadgeDetail a={detail} stats={stats} onGo={() => goFor(detail)} onClose={() => setDetail(null)} />}
      </EhSheet>
    </div>
  );
};

function BadgeDetail({ a, stats, onGo, onClose }: {
  a: Achievement;
  stats: UserStats | null;
  onGo: () => void;
  onClose: () => void;
}) {
  const p = a.unlocked ? null : progressOf(a, stats);
  const cond = conditionText(a.condition_type, a.condition_value);
  const goLabel = a.condition_type === 'accuracy_rate' || a.condition_type === 'perfect_score' ? '去书架挑一个单元' : '去学今天的';
  return (
    <div className="eh-ac-detail">
      <span className={`eh-ac-sheet-img ${a.unlocked ? '' : 'eh-ac-gray'}`}><AchievementIcon icon={a.icon} size={150} /></span>
      <h2 className="eh-h1 eh-mt-12">{a.name}</h2>
      {a.description && <p className="eh-t-sm eh-muted eh-ac-p0">{a.description}</p>}
      {a.unlocked ? (
        <div className="eh-inset eh-mt-16 eh-ac-inset">
          <div className="eh-row eh-between eh-t-sm">
            <span className="eh-chip eh-green">已经拿到</span>
            <span className="eh-sb">{a.unlocked_at ? `${fmtDay(a.unlocked_at)}拿到 · ` : ''}+{a.reward_points} 积分</span>
          </div>
          {cond && <div className="eh-t-xs eh-muted eh-mt-8">拿到的条件:{cond}</div>}
        </div>
      ) : (
        <>
          <div className="eh-inset eh-mt-16 eh-ac-inset">
            <div className="eh-t-sm"><span className="eh-sb">怎么拿:</span>{cond || a.description},拿到 +{a.reward_points} 积分</div>
            {p ? (
              <>
                <div className="eh-row eh-between eh-t-sm eh-mt-12">
                  <span className="eh-sb">你现在</span>
                  <span className="eh-num eh-t-lg">{p.have} <span className="eh-t-sm eh-muted">/ {p.need}</span></span>
                </div>
                <div className="eh-bar eh-mt-8"><i style={{ width: `${Math.max(4, Math.round(p.ratio * 100))}%` }} /></div>
                <div className="eh-t-xs eh-c-orange eh-b eh-mt-8">{p.gap}</div>
              </>
            ) : (
              <div className="eh-t-xs eh-muted eh-mt-8">{howToGet(a)}</div>
            )}
          </div>
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={onGo}>{goLabel}</button>
        </>
      )}
      <button type="button" className="eh-btn eh-btn-text eh-block" onClick={onClose}>关上</button>
    </div>
  );
}

export default AchievementsPage;
