import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import {
  getLeaderboard,
  type LeaderboardKind,
  type LeaderboardPeriod,
  type LeaderboardScope,
  type LeaderboardResponse,
} from '../api/leaderboard';
import Podium from '../components/leaderboard/Podium';
import RankList from '../components/leaderboard/RankList';
import {
  KIND_TABS, PERIOD_TABS,
  formatValue, unitOf, encourage,
} from '../components/leaderboard/shared';
import { maskName, isLivePrivacyOn, setLivePrivacy } from '../utils/livePrivacy';
import { getErrorMessage } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import '../styles/pages/leaderboard.css';

/**
 * 光荣榜(2026-12 新设计「折纸课桌」,原型 screens/play/leaderboard.html)。
 * 规矩: 不公开点名、不出现「垫底」「倒数」;「我的位置」只说下一步能做到的(再背几个词追上前一名)。
 * 榜单口径(机构内、比赛作业那套)全在后端,这里只换样子。家长绑定码 2026-12 挪到了「我的」。
 */

const myUserId = (): number => {
  try { return JSON.parse(localStorage.getItem('user') || '{}').id ?? -1; }
  catch { return -1; }
};

/** 句子里说的时间: 这周 / 上周 / 这个月 */
const PERIOD_SAY: Record<string, string> = { this_week: '这周', last_week: '上周', this_month: '这个月', today: '今天' };
const KIND_SAY: Record<LeaderboardKind, (p: string) => string> = {
  vocabulary: (p) => `${p}学会了多少个新词`,
  diligence: (p) => `${p}一共学了多久`,
  accuracy: (p) => `${p}答题的正确率,答够 20 题才上榜`,
};

const StudentLeaderboard = () => {
  const goBack = useGoBack('/student/dashboard');
  const navigate = useNavigate();
  const [kind, setKind] = useState<LeaderboardKind>('vocabulary');
  const [period, setPeriod] = useState<LeaderboardPeriod>('this_week');
  const [scope, setScope] = useState<LeaderboardScope>('class');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadErrorMsg, setLoadErrorMsg] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [filterOpen, setFilterOpen] = useState(false);
  // 直播打码: 镜头对着排行榜时开启,全名 → "杨同学"(未成年人隐私红线)
  const [privacy, setPrivacy] = useState(isLivePrivacyOn());
  const togglePrivacy = () => setPrivacy(v => { setLivePrivacy(!v); return !v; });
  const uid = myUserId();

  // 在页面数据边界统一打码——下游(Podium/RankList/「我的位置」的文案)全部
  // 从 view 取数,姓名不可能绕过掩码(逐渲染点包裹会漏掉拼进字符串的名字)
  const view = useMemo(() => {
    if (!data || !privacy) return data;
    const mask = <T extends { full_name: string | null; username: string }>(arr: T[] | undefined): T[] =>
      (arr ?? []).map(e => ({ ...e, full_name: maskName(e.full_name || e.username), username: '' }));
    return { ...data, top: mask(data.top), neighbors: mask(data.neighbors) };
  }, [data, privacy]);

  useEffect(() => {
    let cancelled = false;
    // 原逻辑照旧: 换榜 / 重试时先进加载态(改版前这段一样,只是那时 React 编译器在这个组件上没跑起来、没报)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setLoadError(false);
    getLeaderboard(kind, period, scope)
      .then(d => { if (!cancelled) setData(d); })
      .catch(e => {
        console.error('加载光荣榜失败:', e);
        if (!cancelled) {
          setData(null);
          setLoadError(true);
          setLoadErrorMsg(getErrorMessage(e, '网络没连上'));
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [kind, period, scope, retryCount]);

  const tab = KIND_TABS.find(t => t.id === kind)!;
  const periodTab = PERIOD_TABS.find(p => p.id === period);
  const periodLabel = periodTab?.label ?? '本周';
  const periodSay = PERIOD_SAY[period] ?? '这周';
  const scopeLabel = scope === 'class' && data?.has_class ? (data.class_name || '本班') : '全机构';
  const top = view?.top ?? [];

  const desc = `${tab.label}:${KIND_SAY[kind](periodSay)}`
    + (view && view.total_participants > 0
      ? ` · ${view.scope === 'class' ? '本班' : '全机构'} ${view.total_participants} 名同学参加`
      : '');

  // 三组切换: 电脑上一行三组按钮;手机上一行三个下拉,点任意一个弹一张弹层一起换
  const scopeTabs = data?.has_class
    ? ([['class', data.class_name || '本班'], ['global', '全机构']] as const)
    : null;

  const pills = (compact: boolean) => (
    <>
      {scopeTabs && (
        <div className="eh-lb-grp-in">
          {!compact && <span className="eh-lb-sr">范围</span>}
          {compact && <div className="eh-t-sm eh-sb">范围</div>}
          <div className={`eh-pill-tabs ${compact ? 'eh-mt-8' : ''}`} role="group" aria-label="范围">
            {scopeTabs.map(([s, label]) => (
              <button key={s} type="button" aria-pressed={scope === s} className={`eh-lb-pill ${scope === s ? 'eh-on' : ''}`} onClick={() => setScope(s)}>
                <span className="eh-trunc">{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="eh-lb-grp-in">
        {compact && <div className={`eh-t-sm eh-sb ${scopeTabs ? 'eh-mt-16' : ''}`}>比什么</div>}
        <div className={`eh-pill-tabs ${compact ? 'eh-mt-8' : ''}`} role="group" aria-label="比什么">
          {KIND_TABS.map(t => (
            <button key={t.id} type="button" aria-pressed={kind === t.id} className={`eh-lb-pill ${kind === t.id ? 'eh-on' : ''}`} onClick={() => setKind(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="eh-lb-grp-in">
        {compact && <div className="eh-t-sm eh-sb eh-mt-16">时间</div>}
        <div className={`eh-pill-tabs ${compact ? 'eh-mt-8' : ''}`} role="group" aria-label="时间">
          {PERIOD_TABS.map(p => (
            <button key={p.id} type="button" aria-pressed={period === p.id} className={`eh-lb-pill ${period === p.id ? 'eh-on' : ''}`} onClick={() => setPeriod(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );

  const goLearn = () => navigate('/student/dashboard');

  return (
    <div className="eh-root eh-app">
      <main className="eh-page eh-lb-page">
        <header className="eh-lb-head">
          <button type="button" className="eh-icon-btn eh-lb-back" onClick={() => goBack()} aria-label="返回">
            <EhIcon name="back" />
          </button>
          <img className="eh-headart" src="/eh/art/pg-leaderboard.webp" alt="" />
          <h1 className="eh-h1 eh-grow">光荣榜</h1>
          <button type="button" onClick={togglePrivacy} aria-pressed={privacy}
            title="直播打码: 姓名显示为「杨同学」,镜头拍屏幕前开启"
            className={`eh-lb-mask ${privacy ? 'eh-on' : ''}`}>
            {privacy ? '已打码' : '打码'}
          </button>
        </header>

        {/* 手机: 一行三个下拉 */}
        <div className="eh-lb-filters eh-hide-d">
          {scopeTabs && (
            <button type="button" className="eh-lb-fsel" onClick={() => setFilterOpen(true)} aria-label={`范围:${scopeLabel},点开可以换`}>
              <span className="eh-trunc">{scopeLabel}</span><EhIcon name="chevron" className="eh-lb-down" />
            </button>
          )}
          <button type="button" className="eh-lb-fsel" onClick={() => setFilterOpen(true)} aria-label={`榜:${tab.label},点开可以换`}>
            <span className="eh-trunc">{tab.label}</span><EhIcon name="chevron" className="eh-lb-down" />
          </button>
          <button type="button" className="eh-lb-fsel" onClick={() => setFilterOpen(true)} aria-label={`时间:${periodLabel},点开可以换`}>
            <span className="eh-trunc">{periodLabel}</span><EhIcon name="chevron" className="eh-lb-down" />
          </button>
        </div>
        {/* 电脑: 一行三组按钮 */}
        <div className="eh-lb-filters eh-lb-filters-d eh-hide-m">{pills(false)}</div>

        <p className="eh-lb-desc">{desc}</p>

        {loading ? (
          <LeaderboardSkeleton />
        ) : loadError || !view ? (
          <section className="eh-card eh-mt-12">
            <EhState kind="error" title="光荣榜没加载出来"
              desc={<>检查一下网络再试一次,你的学习记录不受影响。<br /><span className="eh-t-xs eh-faint">原因:{loadErrorMsg || '网络没连上'}</span></>}
              action={<button type="button" className="eh-btn eh-btn-primary eh-lb-wide" onClick={() => setRetryCount((count) => count + 1)}>再试一次</button>} />
          </section>
        ) : (
          <div className="eh-split eh-mt-12 eh-lb-split" key={`${kind}-${period}-${scope}`}>
            <div className="eh-lb-main">
              <Podium top={top} kind={kind} myUserId={uid} firstLabel={`${periodLabel}第一`} />
              {top.length === 0 && (
                <section className="eh-card eh-pad eh-center eh-mt-12 eh-fade">
                  <div className="eh-h3">这一榜还没人上来,先抢个位置?</div>
                  <p className="eh-t-sm eh-muted eh-lb-p0">
                    {kind === 'accuracy' ? '答够 20 道题、正确率达标就能入榜。' : period === 'last_week' ? '上周已经过去了,看看这周的榜吧。' : '今天学起来,几分钟就能上榜。'}
                  </p>
                  {period === 'last_week' ? (
                    <button type="button" className="eh-btn eh-btn-primary eh-mt-12 eh-lb-wide" onClick={() => setPeriod('this_week')}>看本周的榜</button>
                  ) : (
                    <button type="button" className="eh-btn eh-btn-primary eh-mt-12 eh-lb-wide" onClick={goLearn}>去背词</button>
                  )}
                </section>
              )}
              <RankList top={top} neighbors={view.neighbors ?? []} kind={kind}
                myUserId={uid} myRank={view.my_rank} />
            </div>

            <aside className="eh-side eh-lb-side">
              <MyPosition data={view} kind={kind} periodLabel={periodLabel} periodSay={periodSay}
                onLearn={goLearn} onThisWeek={() => setPeriod('this_week')} />
              {period === 'this_week' && view.my_rank != null && (
                <p className="eh-t-xs eh-muted eh-hide-m eh-lb-selfnote">只跟自己比也行:这周比上周多了多少,会写在上面。</p>
              )}
              <button type="button" className="eh-btn-text eh-lb-parent" onClick={() => navigate('/student/me')}>
                想让爸爸妈妈看到你的进步?家长绑定码在「我的」里
                <EhIcon name="chevron" size={14} />
              </button>
            </aside>
          </div>
        )}
      </main>

      <EhSheet open={filterOpen} onClose={() => setFilterOpen(false)} title="看哪个榜">
        <div className="eh-lb-sheet">{pills(true)}</div>
        <p className="eh-t-xs eh-muted eh-mt-12">{tab.label}:{KIND_SAY[kind](periodSay)}</p>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={() => setFilterOpen(false)}>好了</button>
      </EhSheet>
    </div>
  );
};

/** 前一名是谁、差多少(用打码后的 view,名字一并掩码) */
function nextStep(d: LeaderboardResponse): { text: string; ratio: number | null } | null {
  const { kind, my_rank, my_value } = d;
  if (!my_rank) return null;
  if (my_rank === 1) {
    return { text: d.total_participants > 1 ? '你是第一名,守住它' : '你是第一名,继续保持', ratio: null };
  }
  const neighbors = Array.isArray(d.neighbors) ? d.neighbors : [];
  const ahead = neighbors.find(n => n.rank === my_rank - 1);
  if (!ahead) return null;
  const name = ahead.full_name || ahead.username;
  const gap = ahead.value - my_value;
  let text: string;
  if (kind === 'accuracy') {
    text = gap > 0 ? `正确率再高 ${gap} 个点就追上前一名${name}` : `和前一名${name}一样,再多对几道就超过 ta`;
  } else if (kind === 'diligence') {
    text = gap > 0 ? `再学 ${gap} 分钟就追上前一名${name}` : `和前一名${name}一样久,再学 1 分钟就超过 ta`;
  } else {
    text = gap > 0 ? `再背 ${gap} 个词就追上前一名${name}` : `和前一名${name}一样多,再背 1 个就超过 ta`;
  }
  const ratio = ahead.value > 0 ? Math.max(0.04, Math.min(1, my_value / ahead.value)) : null;
  return { text, ratio };
}

// 「我的位置」: 以成长和下一步目标为主，名次为辅，绝不打击靠后的孩子。手机上钉在底部导航上面。
function MyPosition({ data, kind, periodLabel, periodSay, onLearn, onThisWeek }: {
  data: LeaderboardResponse;
  kind: LeaderboardKind;
  periodLabel: string;
  periodSay: string;
  onLearn: () => void;
  onThisWeek: () => void;
}) {
  const enc = encourage(data);
  const unit = unitOf(kind);
  const lastWeek = data.period === 'last_week';

  // 整个榜还没人
  if (!data.top || data.top.length === 0) {
    return (
      <section className="eh-card eh-lb-mypos" aria-label="我的位置">
        <div className="eh-row">
          <div className="eh-tile-ico eh-orange"><img src="/eh/ico/rocket.webp" alt="" /></div>
          <div className="eh-grow">
            <div className="eh-h3">{kind === 'accuracy' ? '答够 20 题就能上榜' : lastWeek ? '上周没人上榜' : '学一小段,你就是第一名'}</div>
            <div className="eh-t-xs eh-muted">{periodSay}还没人上榜</div>
          </div>
        </div>
      </section>
    );
  }

  // 我还没上榜
  if (!data.my_rank) {
    return (
      <section className="eh-card eh-lb-mypos" aria-label="我的位置">
        <div className="eh-row">
          <div className="eh-tile-ico eh-orange"><img src="/eh/ico/rocket.webp" alt="" /></div>
          <div className="eh-grow">
            <div className="eh-h3">你{periodSay}还没上榜</div>
            <div className="eh-lb-hook eh-lb-hook-tight">
              {lastWeek ? '上周过去了,这周学起来' : kind === 'accuracy' ? '答够 20 题、正确率达标就能上榜' : '今天学一小段就能上榜'}
            </div>
          </div>
          {lastWeek ? (
            <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={onThisWeek}>看本周</button>
          ) : (
            <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={onLearn}>去背</button>
          )}
        </div>
      </section>
    );
  }

  const step = nextStep(data);
  const showDelta = data.period === 'this_week' && data.my_value > 0 && data.my_delta !== 0;
  const up = data.my_delta > 0;
  return (
    <section className="eh-card eh-lb-mypos" aria-label="我的位置">
      <div className="eh-row">
        <div className="eh-grow">
          <span className="eh-lb-rank eh-num">第 {data.my_rank} 名</span>
          <span className="eh-t-sm eh-muted eh-b eh-lb-plabel">{periodLabel}</span>
        </div>
        <div className="eh-lb-mine">
          <div className="eh-lb-val">
            <span className="eh-num">{formatValue(kind, data.my_value)}</span>
            {unit && <span className="eh-t-sm eh-muted"> {unit}</span>}
          </div>
          {showDelta && (
            <div className={`eh-lb-delta ${up ? 'eh-lb-up' : ''}`}>
              比上周{up ? '多' : '少'} {Math.abs(data.my_delta)}{kind === 'accuracy' ? ' 个点' : ''}
            </div>
          )}
        </div>
      </div>
      {step && <div className="eh-lb-hook">{step.text}</div>}
      {step?.ratio != null && (
        <div className="eh-bar eh-thin eh-mt-8" role="img" aria-label={`离前一名还有 ${Math.round((1 - step.ratio) * 100)}%`}>
          <i style={{ width: `${Math.round(step.ratio * 100)}%` }} />
        </div>
      )}
      {data.my_rank > 3 && enc.beat > 0 && (
        <div className="eh-t-xs eh-muted eh-mt-4">你已经超过了 {enc.beat} 位同学</div>
      )}
    </section>
  );
}

function LeaderboardSkeleton() {
  return (
    <div className="eh-split eh-mt-12 eh-lb-split" aria-busy="true" aria-label="正在加载光荣榜">
      <div className="eh-lb-main">
        <div className="eh-card eh-lb-podium eh-lb-podium-sk">
          <div className="eh-lb-pod">
            {[58, 76, 58].map((s, i) => (
              <div key={i} className="eh-lb-col">
                <span className="eh-lb-crown" />
                <span className="eh-skel" style={{ width: s, height: s, borderRadius: '50%' }} />
                <span className="eh-skel eh-mt-8" style={{ width: 56, height: 14 }} />
                <span className="eh-skel eh-lb-ped-sk" style={{ height: [84, 112, 64][i] }} />
              </div>
            ))}
          </div>
        </div>
        <div className="eh-lb-grp">第 4 名起</div>
        <div className="eh-card eh-list eh-lb-rk">
          {[0, 1, 2].map(i => (
            <div key={i} className="eh-li eh-lb-row">
              <span className="eh-skel" style={{ width: 26, height: 16 }} />
              <span className="eh-skel" style={{ width: 34, height: 34, borderRadius: '50%' }} />
              <span className="eh-skel eh-grow" style={{ height: 16 }} />
            </div>
          ))}
        </div>
      </div>
      <aside className="eh-side eh-lb-side">
        <section className="eh-card eh-lb-mypos" aria-hidden>
          <div className="eh-row"><span className="eh-skel eh-grow" style={{ height: 26 }} /><span className="eh-skel" style={{ width: 70, height: 26 }} /></div>
          <div className="eh-skel eh-mt-8" style={{ height: 16, width: '70%' }} />
        </section>
      </aside>
    </div>
  );
}

export default StudentLeaderboard;
