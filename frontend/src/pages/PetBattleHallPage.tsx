/**
 * 对战大厅。2026-12 换成新设计「折纸课桌」,原型 screens/play/battle-hall.html。
 *
 * 逻辑没变(场数、闯关、影子、全班大怪、真人对战的邀请 / 接受 / 被接受后自动进场 都照旧),只改了样子和几处交互:
 * ①三个标签(大厅 / 对战记录 / 战绩)各有自己的地址(?tab=),返回先回大厅不会直接离开
 * ②发起挑战改成从下面升起的面板,选人带宠物图,回车发送
 * ③发出挑战后真人对战那张卡上一直写着「等对方接受」,不只是一闪而过的提示
 * ④对战记录、战绩取不到时写原因 + 再试一次,不再显示成「还没有对战记录」
 */
import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getMyBattles,
  getPendingInvites,
  getReadyBattle,
  getBattleStats,
  createBattle,
  acceptBattle,
  cancelBattle,
  searchOpponents,
  getBattleTickets,
  getTrial,
  startTrialStage,
  TRIAL_QUERY_KEY,
  type TrialOverview,
  getBattleBuffs,
  BATTLE_BUFFS_QUERY_KEY,
  type BattleBuffPreview,
  getShadows,
  startShadowBattle,
  getShadowLogs,
  SHADOWS_QUERY_KEY,
  type ShadowOverview,
  getClassBoss,
  claimClassBoss,
  CLASS_BOSS_QUERY_KEY,
  type ClassBoss,
  type BattleTickets,
  type OpponentOption,
  type BattleListItem,
  type Battle,
  type BattleStats,
} from '../api/petBattle';
import { toast } from '../components/Toast';
import { getErrorMessage } from '../utils/errorMessage';
import BattleTicketsCard from '../components/pet/BattleTicketsCard';
import TrialMap from '../components/pet/TrialMap';
import BattleBuffsCard from '../components/pet/BattleBuffsCard';
import ShadowChallenge from '../components/pet/ShadowChallenge';
import ClassBossCard from '../components/pet/ClassBossCard';
import { BATTLE_TICKETS_QUERY_KEY, ticketBlockReason } from '../utils/battleTickets';
import EhTopbar from '../components/eh/EhTopbar';
import EhState from '../components/eh/EhState';
import EhSheet from '../components/eh/EhSheet';
import { getPetImage } from '../config/petSpecies';
import { parseServerTime } from '../utils/phoneticWatch';
import useGoBack from '../hooks/useGoBack';
import '../styles/pages/pet.css';

type HallTab = 'hall' | 'history' | 'stats';
const TABS: { key: HallTab; label: string }[] = [
  { key: 'hall', label: '对战大厅' },
  { key: 'history', label: '对战记录' },
  { key: 'stats', label: '战绩' },
];

/** 今天 10:30 / 昨天 19:05 / 12 月 1 日 */
function whenText(iso?: string | null): string {
  const t = parseServerTime(iso);
  if (!t) return '';
  const hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(t)) / 86400000);
  if (diff <= 0) return `今天 ${hm}`;
  if (diff === 1) return `昨天 ${hm}`;
  return `${t.getMonth() + 1} 月 ${t.getDate()} 日`;
}

/** 邀请还有几秒过期(没有过期时间就不写) */
function secondsLeft(iso: string | null | undefined, now: number): number | null {
  const t = parseServerTime(iso);
  if (!t) return null;
  return Math.max(0, Math.round((t.getTime() - now) / 1000));
}

export default function PetBattleHallPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const goBack = useGoBack('/student/pet');
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const view: HallTab = tabParam === 'history' || tabParam === 'stats' ? tabParam : 'hall';
  // 换标签记进浏览器历史: 返回先回大厅,不会直接离开
  const setView = (t: HallTab) => setSearchParams(t === 'hall' ? {} : { tab: t });
  const [showInviteDialog, setShowInviteDialog] = useState(false);
  // 好友列表选人(替代原来手输用户ID):搜索关键词 + 选中的同学
  const [oppQuery, setOppQuery] = useState('');
  const [pickedOpp, setPickedOpp] = useState<OpponentOption | null>(null);

  // 查询数据
  const { data: invites = [] } = useQuery<Battle[]>({
    queryKey: ['petBattleInvites'],
    queryFn: getPendingInvites,
    refetchInterval: 5000, // 每5秒刷新
  });

  const historyQuery = useQuery<BattleListItem[]>({
    queryKey: ['petBattleHistory'],
    queryFn: () => getMyBattles(undefined, 20),
  });
  const history = historyQuery.data ?? [];

  // 我发出的挑战被接受了 → 自动进场。对方点「接受」就直接进了对战页,在那等我 30 秒;
  // 没有这个的话我这边毫不知情,对方等满 30 秒被踢出 —— 真人对战九成打不起来就是这个原因
  const hasPendingOutgoing = history.some((b) => b.status === 'pending');
  /** 刚发出挑战后的 70 秒内(邀请 60 秒过期)都要问;发出时置 true,到点由定时器收回 */
  const [awaitingAccept, setAwaitingAccept] = useState(false);
  useEffect(() => {
    if (!awaitingAccept) return;
    const t = window.setTimeout(() => setAwaitingAccept(false), 70_000);
    return () => window.clearTimeout(t);
  }, [awaitingAccept]);
  const { data: ready } = useQuery({
    queryKey: ['petBattleReady'],
    queryFn: getReadyBattle,
    // 刚发出挑战、或记录里还有等待中的挑战时才轮询;都没有就不问
    refetchInterval: hasPendingOutgoing || awaitingAccept ? 3000 : false,
  });
  useEffect(() => {
    if (!ready?.battle_id) return;
    toast.success(`${ready.opponent_name || '对方'}接受了挑战，进入对战！`);
    navigate(`/student/pet/battle/${ready.battle_id}`);
  }, [ready?.battle_id, ready?.opponent_name, navigate]);

  const statsQuery = useQuery<BattleStats>({
    queryKey: ['petBattleStats'],
    queryFn: getBattleStats,
  });
  const stats = statsQuery.data;

  // 今天还能打几场(规则在后端 services/battle_tickets)。回到这个页面就重取: 孩子去做完作业再回来要马上看到加了场数
  const { data: tickets } = useQuery<BattleTickets>({
    queryKey: BATTLE_TICKETS_QUERY_KEY,
    queryFn: getBattleTickets,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const blockReason = ticketBlockReason(tickets);
  /** 被后端拦下(403 need_battle_ticket)时: 显示原因 + 重取场数(页面开着过了半夜、或另一台设备刚打完) */
  const onBattleError = (error: unknown, fallback: string) => {
    toast.error(getErrorMessage(error, fallback));
    queryClient.invalidateQueries({ queryKey: BATTLE_TICKETS_QUERY_KEY });
  };

  // 可挑战的同学(同机构、已有出战宠物)。只在邀请弹窗打开时查,输入时防抖 300ms
  const [oppQueryDebounced, setOppQueryDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setOppQueryDebounced(oppQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [oppQuery]);
  const { data: opponents = [], isLoading: oppLoading } = useQuery<OpponentOption[]>({
    queryKey: ['petBattleOpponents', oppQueryDebounced],
    queryFn: () => searchOpponents(oppQueryDebounced, 30),
    enabled: showInviteDialog,
  });

  // 创建对战
  // 闯关进度(规则在后端 services/pet_trial)。取不到(老后端)就不显示地图,不报错
  const { data: trial } = useQuery<TrialOverview>({
    queryKey: TRIAL_QUERY_KEY,
    queryFn: getTrial,
    retry: false,
    refetchOnMount: 'always',
  });
  // 今天的学习增益(老后端没有这个接口就不显示)
  const { data: buffs } = useQuery<BattleBuffPreview>({
    queryKey: BATTLE_BUFFS_QUERY_KEY,
    queryFn: getBattleBuffs,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  // 同学的影子、全班的大怪(老后端没有这两个接口就不显示)
  const { data: shadows } = useQuery<ShadowOverview>({
    queryKey: SHADOWS_QUERY_KEY,
    queryFn: getShadows,
    retry: false,
    refetchOnMount: 'always',
  });
  const [shadowStarting, setShadowStarting] = useState<number | null>(null);
  const [shadowError, setShadowError] = useState('');
  const startShadow = async (userId: number) => {
    if (shadowStarting !== null) return;
    setShadowError('');
    setShadowStarting(userId);
    try {
      const b = await startShadowBattle(userId);
      window.location.href = `/student/pet/battle/${b.id}`;
    } catch (err) {
      setShadowError(getErrorMessage(err, '没进去,稍后再试'));
      setShadowStarting(null);
      queryClient.invalidateQueries({ queryKey: BATTLE_TICKETS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: SHADOWS_QUERY_KEY });
    }
  };
  const { data: classBoss } = useQuery<ClassBoss>({
    queryKey: CLASS_BOSS_QUERY_KEY,
    queryFn: getClassBoss,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const [bossError, setBossError] = useState('');
  const claimBoss = async (week: 'this' | 'last') => {
    setBossError('');
    try {
      const r = await claimClassBoss(week);
      // 领了粮食和经验: 宠物页、大怪卡片都要重取
      queryClient.invalidateQueries({ queryKey: CLASS_BOSS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['myPet'] });
      return r;
    } catch (err) {
      setBossError(getErrorMessage(err, '没领到,稍后再试'));
      queryClient.invalidateQueries({ queryKey: CLASS_BOSS_QUERY_KEY });
      throw err;
    }
  };
  const [trialStarting, setTrialStarting] = useState<number | null>(null);
  const [trialError, setTrialError] = useState('');
  const startTrial = async (stage: number) => {
    if (trialStarting !== null) return;
    setTrialError('');
    setTrialStarting(stage);
    try {
      const b = await startTrialStage(stage);
      // 进对战页要整页重来: 那一页的状态(回合、血量、连接)都跟着这一场
      window.location.href = `/student/pet/battle/${b.id}`;
    } catch (err) {
      // detail 可能是对象({code, message}: 没场数 / 宠物受伤 / 这一关还没开),不能直接塞进页面
      setTrialError(getErrorMessage(err, '没进去,稍后再试'));
      setTrialStarting(null);
      queryClient.invalidateQueries({ queryKey: BATTLE_TICKETS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: TRIAL_QUERY_KEY });
    }
  };

  const createMutation = useMutation({
    mutationFn: createBattle,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['petBattleHistory'] });
      setAwaitingAccept(true);
      toast.success('挑战已发出，对方接受后会自动进入对战，别离开这个页面');
      setShowInviteDialog(false);
      setPickedOpp(null); setOppQuery('');
    },
    onError: (error: unknown) => onBattleError(error, '创建对战失败'),
  });

  // 接受对战
  const acceptMutation = useMutation({
    mutationFn: acceptBattle,
    onSuccess: (battle) => {
      queryClient.invalidateQueries({ queryKey: ['petBattleInvites'] });
      // 跳转到对战页面
      navigate(`/student/pet/battle/${battle.id}`);
    },
    onError: (error: unknown) => onBattleError(error, '接受对战失败'),
  });

  // 取消对战
  const cancelMutation = useMutation({
    mutationFn: cancelBattle,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['petBattleHistory'] });
      toast.success('已取消对战');
    },
  });

  const handleCreateBattle = () => {
    if (!pickedOpp) {
      toast.info('请先选择要挑战的同学');
      return;
    }
    createMutation.mutate({
      opponent_id: pickedOpp.user_id,
      mode: 'casual',
      max_rounds: 10,
    });
  };


  const closeInvite = () => {
    setShowInviteDialog(false);
    setPickedOpp(null); setOppQuery('');
  };
  const openInvite = () => (blockReason ? toast.info(blockReason) : setShowInviteDialog(true));

  // 邀请倒计时: 有邀请时每秒走一下
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!invites.length) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [invites.length]);
  const liveInvites = invites.filter((inv) => {
    const s = secondsLeft(inv.expires_at, now);
    return s === null || s > 0;
  });

  const ticketsLeft = tickets?.enabled ? tickets.left ?? 0 : null;
  const topSub = ticketsLeft === null ? '和同学切磋,在答题中一起进步' : ticketsLeft > 0 ? `今天还能打 ${ticketsLeft} 场` : '今天的场数用完了';
  const waiting = awaitingAccept || hasPendingOutgoing;

  // ---------- 大厅 ----------
  const hallView = (
    <div className="eh-split">
      <section className="eh-col eh-gap-16">
        {liveInvites.map((invite) => {
          const s = secondsLeft(invite.expires_at, now);
          return (
            <div key={invite.id} className="eh-card eh-pad eh-pt-invite" role="alert">
              <div className="eh-row eh-gap-12">
                <img src={getPetImage(invite.player1_pet.species, invite.player1_pet.evolution_stage)} alt="" draggable={false} />
                <div className="eh-grow">
                  <div className="eh-h3">{invite.player1_username} 向你发起挑战</div>
                  <div className="eh-t-sm eh-muted">
                    {invite.player1_pet.name} Lv.{invite.player1_pet.level} · 最多 {invite.max_rounds} 回合 · {invite.mode === 'casual' ? '休闲' : '排位'}
                  </div>
                </div>
              </div>
              <div className="eh-row eh-gap-8 eh-mt-12 eh-pt-invite-acts">
                <div className="eh-grow eh-t-sm">{s !== null && <><span className="eh-pt-cd">{s}</span> 秒后过期</>}</div>
                <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => cancelMutation.mutate(invite.id)} disabled={cancelMutation.isPending}>
                  拒绝
                </button>
                <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={() => acceptMutation.mutate(invite.id)} disabled={acceptMutation.isPending}>
                  {acceptMutation.isPending ? '正在进场…' : tickets?.enabled ? '接受,用 1 场' : '接受'}
                </button>
              </div>
            </div>
          );
        })}

        {trial && (
          <TrialMap data={trial} starting={trialStarting} blockReason={blockReason} error={trialError} onStart={startTrial} />
        )}

        <ShadowChallenge
          data={shadows}
          starting={shadowStarting}
          blockReason={blockReason}
          error={shadowError}
          onStart={startShadow}
          loadLogs={async () => (await getShadowLogs(true)).items}
        />
      </section>

      <aside className="eh-side eh-col eh-gap-16">
        <BattleTicketsCard tickets={tickets} />
        <BattleBuffsCard data={buffs} />
        <ClassBossCard data={classBoss} onClaim={claimBoss} error={bossError} />

        <div className="eh-card eh-pad">
          <div className="eh-row eh-gap-12">
            <span className="eh-tile-ico eh-rose" aria-hidden="true"><img src="/eh/ico/glove.webp" alt="" /></span>
            <div className="eh-grow">
              <h2 className="eh-h3">和同学真人对战</h2>
              <div className="eh-t-sm eh-muted">{blockReason || '发出去,对方接受了自动开打'}</div>
            </div>
          </div>
          {waiting ? (
            <div className="eh-inset eh-t-sm eh-mt-12" role="status">
              <b>挑战已发出,等对方接受…</b> 接受了会自动进场,别离开这个页面。
            </div>
          ) : null}
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-12" onClick={openInvite} aria-disabled={!!blockReason}>
            {waiting ? '再挑战一位同学' : '发起挑战'}
          </button>
          {stats && stats.total_battles > 0 && (
            <button type="button" className="eh-pt-src eh-mt-8" onClick={() => setView('stats')}>
              <span className="eh-grow eh-t-sm eh-muted">
                打了 <b className="eh-num">{stats.total_battles}</b> 场 · 赢了 <b className="eh-num">{stats.win_rate}%</b>
                {stats.current_win_streak > 0 && <> · 正在连赢 <b className="eh-num">{stats.current_win_streak}</b> 场</>}
              </span>
              <span className="eh-t-sm eh-c-orange eh-pt-got">看战绩</span>
            </button>
          )}
        </div>
      </aside>
    </div>
  );

  // ---------- 对战记录 ----------
  let historyView;
  if (historyQuery.isLoading) {
    historyView = (
      <section className="eh-card eh-pt-histlist" aria-busy="true" aria-label="正在取对战记录">
        {[0, 1, 2, 3].map((i) => <div key={i} className="eh-pt-hrow"><div className="eh-skel" style={{ width: 48, height: 28, borderRadius: 999 }} /><div className="eh-skel" style={{ flex: 1, height: 34 }} /></div>)}
      </section>
    );
  } else if (historyQuery.isError) {
    historyView = (
      <EhState
        kind="error"
        title="对战记录没取到"
        desc={`${getErrorMessage(historyQuery.error, '网络好像不太顺')}。记录不会丢。`}
        action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => void historyQuery.refetch()}>再试一次</button>}
      />
    );
  } else if (history.length === 0) {
    historyView = (
      <EhState
        kind="empty"
        art="/eh/art/em-battle.webp"
        title="还没有对战记录"
        desc="去闯一关,或者挑战同学的影子,打完就记在这里。"
        action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => setView('hall')}>回对战大厅</button>}
      />
    );
  } else {
    historyView = (
      <section className="eh-card eh-pt-histlist" aria-label="最近对战">
        {history.map((battle) => {
          const live = battle.status === 'active';
          const res = battle.status === 'finished' && battle.result
            ? (battle.result === 'win' ? ['eh-pt-win', '胜'] : battle.result === 'lose' ? ['eh-pt-lose', '负'] : ['eh-pt-draw', '平'])
            : live ? ['eh-pt-live', '进行中'] : battle.status === 'pending' ? ['eh-pt-wait', '等待'] : ['eh-pt-wait', '没打成'];
          const body = (
            <>
              <span className={`eh-pt-res ${res[0]}`}>{res[1]}</span>
              <span className="eh-grow">
                <span className="eh-h3 eh-pt-block">VS {battle.opponent_username} 的 {battle.opponent_pet_name}</span>
                <span className="eh-t-sm eh-muted eh-pt-block">
                  {whenText(battle.created_at)} · {battle.mode === 'casual' ? '休闲' : '排位'}
                  {battle.status === 'pending' && ' · 等对方接受'}
                </span>
              </span>
              {live && <span className="eh-btn eh-btn-primary eh-sm">接着打</span>}
            </>
          );
          return live ? (
            <button key={battle.id} type="button" className="eh-pt-hrow" onClick={() => navigate(`/student/pet/battle/${battle.id}`)}>{body}</button>
          ) : (
            <div key={battle.id} className="eh-pt-hrow">{body}</div>
          );
        })}
      </section>
    );
  }

  // ---------- 战绩 ----------
  let statsView;
  if (statsQuery.isLoading) {
    statsView = <EhState kind="loading" title="正在取战绩…" />;
  } else if (statsQuery.isError || !stats) {
    statsView = (
      <EhState
        kind="error"
        title="战绩没取到"
        desc={`${getErrorMessage(statsQuery.error, '网络好像不太顺')}。`}
        action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => void statsQuery.refetch()}>再试一次</button>}
      />
    );
  } else {
    const pctBar = (v: number) => `${Math.max(0, Math.min(100, v))}%`;
    statsView = (
      <div className="eh-split">
        <section className="eh-col eh-gap-16">
          <div className="eh-stat3 eh-pt-stat4">
            <div className="eh-stat"><div className="eh-v">{stats.total_battles}</div><div className="eh-k">打了</div></div>
            <div className="eh-stat"><div className="eh-v eh-c-green">{stats.wins}</div><div className="eh-k">赢了</div></div>
            <div className="eh-stat"><div className="eh-v">{stats.losses}</div><div className="eh-k">输了</div></div>
            <div className="eh-stat"><div className="eh-v">{stats.draws}</div><div className="eh-k">平局</div></div>
          </div>
          <div className="eh-card eh-pad">
            <h2 className="eh-h3">打得怎么样</h2>
            <div className="eh-mt-12">
              <div className="eh-pt-srow"><span>胜率</span><div className="eh-bar eh-green"><i style={{ width: pctBar(stats.win_rate) }} /></div><span className="eh-num">{stats.win_rate}%</span></div>
              <div className="eh-pt-srow"><span>答对率</span><div className="eh-bar eh-sky"><i style={{ width: pctBar(stats.accuracy) }} /></div><span className="eh-num">{stats.accuracy}%</span></div>
            </div>
            <div className="eh-grid-2 eh-mt-12">
              <div className="eh-inset"><div className="eh-t-xs eh-muted">一共打出伤害</div><div className="eh-num eh-t-xl">{stats.total_damage_dealt.toLocaleString()}</div></div>
              <div className="eh-inset"><div className="eh-t-xs eh-muted">放大招</div><div className="eh-num eh-t-xl">{stats.ultimates_used} 次</div></div>
            </div>
          </div>
        </section>
        <aside className="eh-side eh-col eh-gap-12">
          <div className="eh-card eh-pad eh-grid-2">
            <div><div className="eh-t-xs eh-muted">现在连赢</div><div className="eh-num eh-t-2xl">{stats.current_win_streak}</div></div>
            <div><div className="eh-t-xs eh-muted">最多连赢</div><div className="eh-num eh-t-2xl">{stats.max_win_streak}</div></div>
          </div>
          <div className="eh-card eh-pad eh-grid-2">
            <div><div className="eh-t-xs eh-muted">一个没错就赢</div><div className="eh-num eh-t-2xl">{stats.perfect_wins}</div></div>
            <div><div className="eh-t-xs eh-muted">快输时翻盘</div><div className="eh-num eh-t-2xl">{stats.comeback_wins}</div></div>
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="eh-root eh-app">
      <EhTopbar title="对战大厅" sub={topSub} back={goBack} lined />
      <div className="eh-pt-tabs">
        <div className="eh-pill-tabs" role="tablist" aria-label="对战大厅">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={view === t.key}
              className={view === t.key ? 'eh-on' : ''}
              onClick={() => view !== t.key && setView(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <main className="eh-page">
        {view === 'hall' && hallView}
        {view === 'history' && <div className="eh-pt-histwrap">{historyView}</div>}
        {view === 'stats' && statsView}
      </main>

      <EhSheet open={showInviteDialog} onClose={closeInvite} title="挑战哪位同学?" label="发起对战挑战">
        <div className="eh-search eh-pt-srch">
          <input
            type="text"
            inputMode="search"
            className="eh-field"
            value={oppQuery}
            onChange={(e) => setOppQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && pickedOpp) { e.preventDefault(); handleCreateBattle(); }
            }}
            placeholder="搜同学的名字"
            aria-label="搜同学的名字"
            data-autofocus
          />
        </div>
        <div className="eh-pt-picklist" role="listbox" aria-label="可以挑战的同学">
          {oppLoading && [0, 1, 2].map((i) => <div key={i} className="eh-pt-pick"><div className="eh-skel" style={{ width: 44, height: 44, borderRadius: 12 }} /><div className="eh-skel" style={{ flex: 1, height: 30 }} /></div>)}
          {!oppLoading && opponents.length === 0 && (
            <div className="eh-pt-nomatch">
              {!oppQuery && <img className="eh-pt-shadowart" src="/eh/art/pg-battlehall.webp" alt="" />}
              {oppQuery ? '没找到这位同学,换个字搜搜' : '暂时没有可挑战的同学(对手要先领养宠物)'}
            </div>
          )}
          {!oppLoading && opponents.map((o) => {
            const on = pickedOpp?.user_id === o.user_id;
            return (
              <button
                key={o.user_id}
                type="button"
                role="option"
                aria-selected={on}
                className={`eh-pt-pick ${on ? 'eh-on' : ''}`}
                onClick={() => setPickedOpp(o)}
              >
                <img src={getPetImage(o.pet_species, o.pet_evolution_stage)} alt="" loading="lazy" draggable={false} />
                <span className="eh-grow">
                  <span className="eh-h3 eh-pt-block">{o.full_name || o.username}</span>
                  <span className="eh-t-sm eh-muted">{o.pet_name} · Lv.{o.pet_level}</span>
                </span>
                {on && <span className="eh-c-orange eh-pt-got" aria-hidden="true">✓</span>}
              </button>
            );
          })}
        </div>
        <div className="eh-inset eh-t-sm eh-mt-12">
          {pickedOpp
            ? <>已选: <b>{pickedOpp.full_name || pickedOpp.username}</b> 的 {pickedOpp.pet_name}{tickets?.enabled ? ' · 用掉 1 场' : ''}</>
            : '先点一位同学'}
        </div>
        <button
          type="button"
          className="eh-btn eh-btn-primary eh-block eh-mt-12"
          onClick={handleCreateBattle}
          disabled={createMutation.isPending || !pickedOpp}
        >
          {createMutation.isPending ? '正在发送…' : <>发送挑战 <span className="eh-kbd">↵</span></>}
        </button>
        <button type="button" className="eh-btn eh-btn-text eh-block" onClick={closeInvite}>取消</button>
      </EhSheet>
    </div>
  );
}
