import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMyPet, type Pet } from '../api/pet';
import { getBattleTickets, getClassBoss, getTrial, startTrialStage, type BattleTickets, type ClassBoss, type TrialOverview } from '../api/petBattle';
import { getPetImage, getPetMaxHp } from '../config/petSpecies';
import { getErrorMessage } from '../utils/errorMessage';
import { toast } from '../components/Toast';
import EhIcon from '../components/eh/EhIcon';
import '../styles/pages/hubs.css';

/**
 * 乐园 tab(2026-12 新设计): 我的伙伴(今天还能打几场、闯下一关)→ 闯关地图一小段 → 全班打大怪 → PK / 排行 / 成就。
 * 规矩(记忆 feedback_game_serves_learning): 每个玩法都长在背单词上,场数来自做完作业,不抢作业时间;
 * 不抽卡、不因断签扣东西、不公开点名。数字和说法都是后端给的(battle_tickets / pet_trial / class_boss),这里只摆出来。
 */
export default function StudentPlayHub() {
  const navigate = useNavigate();
  const [pet, setPet] = useState<Pet | null | undefined>(undefined);
  const [tickets, setTickets] = useState<BattleTickets | null>(null);
  const [trial, setTrial] = useState<TrialOverview | null>(null);
  const [boss, setBoss] = useState<ClassBoss | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    getMyPet().then(setPet).catch(() => setPet(null));
    getBattleTickets().then(setTickets).catch(() => setTickets(null));
    getTrial().then(setTrial).catch(() => setTrial(null));
    getClassBoss().then(setBoss).catch(() => setBoss(null));
  }, []);

  const next = trial?.next_stage ?? null;
  const area = trial?.areas.find((a) => a.stages.some((s) => s.stage === next)) || trial?.areas[0] || null;
  const maxHp = pet ? getPetMaxHp(pet.level, pet.evolution_stage, pet.species) : 0;
  const noTickets = tickets?.enabled && (tickets.left ?? 0) <= 0;

  const startTrial = async () => {
    if (!next || starting) return;
    if (pet?.is_injured) { navigate('/student/pet/heal'); return; }
    setStarting(true);
    try {
      const b = await startTrialStage(next);
      // 进对战页要整页重来(和对战大厅同一个做法): 那一页的状态都跟着这一场
      window.location.href = `/student/pet/battle/${b.id}`;
    } catch (err) {
      toast.error(getErrorMessage(err, '没进去,稍后再试'));
      setStarting(false);
      getBattleTickets().then(setTickets).catch(() => {});
    }
  };

  const ticketLine = !tickets ? null : !tickets.enabled ? '今天不限场数'
    : `今天还能打 ${tickets.left ?? 0} 场`;

  return (
    <div className="eh-root eh-app">
      <main className="eh-page">
        <header className="eh-ph-head">
          <div className="eh-grow"><h1 className="eh-h1">乐园</h1><div className="eh-t-sm eh-muted">背得越多,伙伴越强</div></div>
          <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => navigate('/student/pet')}>我的宠物</button>
        </header>

        <div className="eh-split">
          <div>
            {pet === undefined ? (
              <div className="eh-skel" style={{ height: 190, borderRadius: 26 }} />
            ) : pet === null ? (
              <section className="eh-slab eh-orange eh-ph-slab">
                <img className="eh-mascot" src="/eh/art/pet-friend.webp" alt="" />
                <h1 className="eh-h1">领养第一只伙伴</h1>
                <p className="eh-muted-on eh-t-sm eh-mt-8" style={{ maxWidth: '60%' }}>有 120 个伙伴家族可以选。背单词长经验,长大了能闯关、对战。</p>
                <button type="button" className="eh-btn eh-btn-white eh-lg eh-mt-16" onClick={() => navigate('/student/pet')}>去领养</button>
              </section>
            ) : pet.is_injured ? (
              <section className="eh-slab eh-sky eh-ph-slab">
                <img className="eh-mascot eh-ph-hurt" src={getPetImage(pet.species, pet.evolution_stage)} alt={`${pet.name}(受伤了)`} />
                <div className="eh-t-sm eh-b eh-muted-on">{pet.name} · Lv.{pet.level}</div>
                <h1 className="eh-h1">{pet.name}受伤了</h1>
                <div className="eh-ph-hp">
                  <div className="eh-row eh-between eh-t-sm eh-b"><span>体力</span><span className="eh-num">{pet.current_hp}/{maxHp}</span></div>
                  <div className="eh-bar eh-on-color eh-mt-4"><i style={{ width: `${maxHp ? Math.round((pet.current_hp / maxHp) * 100) : 0}%` }} /></div>
                </div>
                <div className="eh-row eh-wrap eh-gap-8 eh-mt-16">
                  <button type="button" className="eh-btn eh-btn-white" onClick={() => navigate('/student/pet/heal')}>去恢复训练</button>
                </div>
                <p className="eh-muted-on eh-t-sm eh-mt-8" style={{ maxWidth: '60%', marginBottom: 0 }}>不答也没关系,休息一阵它会自己好。</p>
              </section>
            ) : (
              <section className="eh-slab eh-amber eh-ph-slab">
                <img className="eh-mascot" src={getPetImage(pet.species, pet.evolution_stage)} alt={pet.name} />
                <div className="eh-t-sm eh-b eh-muted-on">{pet.name} · Lv.{pet.level}</div>
                <h1 className="eh-h1">{ticketLine || '和伙伴去闯关'}</h1>
                {tickets?.enabled && (
                  <div className="eh-ph-ticket" aria-label="怎么多拿场数">
                    {tickets.sources.filter((s) => s.more).slice(0, 3).map((s) => <span key={s.key}>{s.label}</span>)}
                  </div>
                )}
                <div className="eh-row eh-wrap eh-gap-8 eh-mt-16">
                  {next && (
                    <button type="button" className="eh-btn eh-btn-white" disabled={starting || Boolean(noTickets)} onClick={startTrial}>
                      {starting ? '进场中…' : noTickets ? '今天的场数用完了' : `闯第 ${next} 关`}
                    </button>
                  )}
                  <button type="button" className="eh-btn eh-btn-text" onClick={() => navigate('/student/pet/battle-hall')}>对战大厅 →</button>
                </div>
              </section>
            )}

            {pet && trial && area && (
              <section className="eh-section">
                <div className="eh-section-head">
                  <h2 className="eh-h2 eh-row eh-gap-8"><img src="/eh/ico/flags.webp" alt="" style={{ width: 28, height: 28, objectFit: 'contain' }} />闯关 · {area.name}</h2>
                  <button type="button" className="eh-btn eh-btn-text eh-lh-link" onClick={() => navigate('/student/pet/battle-hall')}>看地图</button>
                </div>
                <button type="button" className="eh-card eh-pad eh-tap" style={{ display: 'block', width: '100%', textAlign: 'left' }}
                  onClick={pet.is_injured ? () => navigate('/student/pet/heal') : startTrial}>
                  <div className="eh-row eh-between">
                    <span className="eh-h3">{next ? `下一关: 第 ${next} 关` : '这一圈闯完了'}</span>
                    {pet.is_injured ? <span className="eh-chip eh-coral">伙伴受伤,先恢复</span> : <span className="eh-chip eh-sky">已经拿了 {trial.total_stars} 颗星</span>}
                  </div>
                  <div className="eh-ph-map" aria-label={`${area.name}这一段的关卡`}>
                    {area.stages.map((s, i) => (
                      <div key={s.stage} style={{ display: 'contents' }}>
                        {i > 0 && <div className={`eh-ph-path ${s.cleared ? 'eh-done' : ''}`} />}
                        <div>
                          <div className={`eh-ph-node ${s.cleared ? 'eh-done' : ''} ${s.stage === next ? 'eh-now' : ''} ${s.boss ? 'eh-boss' : ''}`}>{s.stage}</div>
                          <div className="eh-ph-stars">{s.boss && !s.cleared ? '守关' : s.stars ? '★'.repeat(s.stars) : ''}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="eh-t-sm eh-muted eh-mt-8">一个不错拿 3 星 · 打赢了体力回满</div>
                </button>
              </section>
            )}

            {boss?.enabled && boss.has_class && boss.boss && (
              <section className="eh-section">
                <div className="eh-section-head">
                  <h2 className="eh-h2">全班打大怪</h2>
                  {boss.class_name && <span className="eh-t-sm eh-muted">{boss.class_name}</span>}
                </div>
                <button type="button" className="eh-card eh-pad eh-tap" style={{ display: 'block', width: '100%', textAlign: 'left' }}
                  onClick={() => navigate('/student/pet/battle-hall')}>
                  <div className="eh-row">
                    <img className="eh-ph-boss-img" src={getPetImage(boss.boss.species, boss.boss.evolution_stage)} alt="这周的大怪" />
                    <div className="eh-grow">
                      <div className="eh-row eh-between"><span className="eh-h3">{boss.boss.name}</span>
                        <span className="eh-num eh-t-sm">{boss.defeated ? '打倒了!' : `${(boss.hp_left ?? 0).toLocaleString()} / ${(boss.hp_max ?? 0).toLocaleString()}`}</span></div>
                      <div className="eh-bar eh-mt-4"><i style={{ width: `${boss.hp_max ? Math.max(0, Math.round(((boss.hp_left ?? 0) / boss.hp_max) * 100)) : 0}%`, background: 'var(--coral)' }} /></div>
                      <div className="eh-t-sm eh-muted eh-mt-4">{boss.joined ? `全班 ${boss.joined} 人出过力` : '把老师布置的做完,就能打它'}</div>
                    </div>
                  </div>
                  {boss.mine && (
                    <div className="eh-inset eh-mt-12 eh-row">
                      <img src="/eh/art/pl-boss.webp" alt="" style={{ width: 44, height: 44, objectFit: 'contain', flex: 'none' }} />
                      <div className="eh-grow eh-t-sm"><b>我今天出了 {boss.mine.today}</b>(最多 {boss.mine.today_cap})
                        <div className="eh-muted">做完任务、做完今日复习、多学单词都算 · 打对战不加伤害</div></div>
                    </div>
                  )}
                  {boss.reward?.can_claim && <div className="eh-t-sm eh-c-green eh-b eh-mt-8">打倒了,去领 {boss.reward.food} 粮食 + {boss.reward.xp} 经验 ›</div>}
                </button>
              </section>
            )}
          </div>

          <aside className="eh-side">
            <section className="eh-section">
              <div className="eh-section-head"><h2 className="eh-h2">和同学比一比</h2></div>
              <div className="eh-card eh-list eh-ph-rows">
                <button type="button" className="eh-li" onClick={() => navigate('/pk/lobby')}>
                  <img src="/eh/art/pl-pk.webp" alt="" style={{ width: 44, height: 44, objectFit: 'contain' }} />
                  <div className="eh-grow"><div className="eh-h3">PK 竞技场</div><div className="eh-meta">老师建好房间,输 6 位邀请码进去比快</div></div>
                  <EhIcon name="chevron" className="eh-faint" size={18} />
                </button>
                <button type="button" className="eh-li" onClick={() => navigate('/student/competition')}>
                  <div className="eh-tile-ico eh-sky"><img src="/eh/ico/bolt.webp" alt="" /></div>
                  <div className="eh-grow"><div className="eh-h3">单词竞赛</div><div className="eh-meta">和全校同学比答题,攒段位积分</div></div>
                  <EhIcon name="chevron" className="eh-faint" size={18} />
                </button>
                <button type="button" className="eh-li" onClick={() => navigate('/student/leaderboard')}>
                  <div className="eh-tile-ico eh-yellow"><img src="/eh/ico/trophy.webp" alt="" /></div>
                  <div className="eh-grow"><div className="eh-h3">光荣榜</div><div className="eh-meta">看看自己排在哪,再背几个能往前</div></div>
                  <EhIcon name="chevron" className="eh-faint" size={18} />
                </button>
                <button type="button" className="eh-li" onClick={() => navigate('/student/achievements')}>
                  <div className="eh-tile-ico eh-amber"><img src="/eh/ico/medal.webp" alt="" /></div>
                  <div className="eh-grow"><div className="eh-h3">成就徽章</div><div className="eh-meta">连续学、学满多少词,都有徽章</div></div>
                  <EhIcon name="chevron" className="eh-faint" size={18} />
                </button>
              </div>
            </section>
            {tickets?.enabled && tickets.lines.length > 0 && (
              <section className="eh-section">
                <div className="eh-section-head"><h2 className="eh-h2">场数怎么来</h2></div>
                <div className="eh-card eh-pad eh-t-sm eh-muted">
                  {tickets.lines.map((l) => <div key={l} style={{ padding: '3px 0' }}>{l}</div>)}
                </div>
              </section>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
