/**
 * 全班打大怪(2026-11-12)
 *
 * 一个班一周一只大怪。**伤害只来自把该做的做完**: 做完老师布置的任务、做完今日复习、学新词 ——
 * 打对战不加伤害(对战已经有场数管着,再给它加伤害就成了刷的入口)。每人每天有上限,
 * 一个孩子刷不满全班的,大家都来大怪才打得死。打死了,这一周出过力的人都能领奖励。
 * 规则和数字都在后端 services/class_boss,这里每一行字都是接口给的。
 *
 * 只列正向的: 全班打了多少、我打了多少。不列谁没出力。
 * 2026-12 换成新设计「折纸课桌」: 「这周出力最多: 某某(点数)」那一行去掉了 —— 新设计的规矩是
 * 页面上不点同学的名字排先后(接口照旧给 top,这里不用)。
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ClassBoss } from '../../api/petBattle';
import { getPetImage } from '../../config/petSpecies';
import EhIcon from '../eh/EhIcon';

interface Props {
  data: ClassBoss | undefined;
  /** 领奖励: 这一周的 / 上一周的。返回领到了什么;失败抛错(外面把原因显示出来) */
  onClaim: (week: 'this' | 'last') => Promise<{ food: number; xp: number; leveled_up?: boolean }>;
  error?: string;
}

/** 「11 月 10 日 – 16 日」 */
function weekText(start?: string, end?: string): string {
  if (!start || !end) return '';
  const a = start.slice(5).split('-').map(Number);
  const b = end.slice(5).split('-').map(Number);
  if (a.length < 2 || b.length < 2 || a.some(Number.isNaN) || b.some(Number.isNaN)) return '';
  return a[0] === b[0] ? `${a[0]} 月 ${a[1]} 日 – ${b[1]} 日` : `${a[0]} 月 ${a[1]} 日 – ${b[0]} 月 ${b[1]} 日`;
}

export default function ClassBossCard({ data, onClaim, error }: Props) {
  const navigate = useNavigate();
  const [claiming, setClaiming] = useState<'this' | 'last' | null>(null);
  const [got, setGot] = useState<{ food: number; xp: number; leveled_up?: boolean } | null>(null);
  const [open, setOpen] = useState(false);

  if (!data?.enabled || !data.has_class || !data.boss) return null;
  const max = Math.max(1, data.hp_max ?? 1);
  const left = Math.max(0, Math.min(max, data.hp_left ?? max));
  const dealt = max - left;
  const pct = Math.round((dealt / max) * 100);
  const mine = data.mine;
  const reward = data.reward;
  const defeated = !!data.defeated;
  const week = weekText(data.week_start, data.week_end);

  const claim = async (w: 'this' | 'last') => {
    if (claiming) return;
    setClaiming(w);
    try {
      setGot(await onClaim(w));
    } catch {
      /* 原因由外面的 error 显示 */
    } finally {
      setClaiming(null);
    }
  };

  return (
    <section className="eh-card eh-pad" aria-labelledby="class-boss-title">
      <div className="eh-row eh-gap-12">
        <img
          className={`eh-pt-boss-img ${defeated ? 'eh-pt-down' : 'eh-pt-float'}`}
          src={getPetImage(data.boss.species, data.boss.evolution_stage)}
          alt=""
          draggable={false}
        />
        <div className="eh-grow">
          <div className="eh-row eh-between">
            <h2 id="class-boss-title" className="eh-h3">全班打大怪</h2>
            <span className="eh-num eh-t-sm">{defeated ? '打败了' : `打掉 ${pct}%`}</span>
          </div>
          <div className="eh-t-xs eh-muted">
            {defeated ? `${data.boss.name} 被全班打败了!` : data.boss.name}
            {week && ` · ${week}`}
          </div>
          <div
            className={`eh-bar eh-mt-4 ${defeated ? 'eh-green' : ''}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={max}
            aria-valuenow={dealt}
            aria-label={`全班打掉 ${dealt} 点,一共 ${max} 点`}
          >
            <i style={{ width: `${pct}%` }} />
          </div>
          <div className="eh-t-xs eh-muted eh-mt-4">
            {defeated ? `全班一共打了 ${dealt} 点` : `还剩 ${left} / ${max}`} · {data.joined ?? 0} / {data.students ?? 0} 人出过力
          </div>
        </div>
      </div>

      {error && <p role="alert" className="eh-pt-err eh-mt-8">{error}</p>}

      {defeated && (
        <div className="eh-row eh-gap-8 eh-mt-8 eh-pt-bosswin">
          <img src="/eh/art/ms-boss.webp" alt="" />
          <span className="eh-t-sm">全班一起把它打败了,每个出过力的人都有功劳。</span>
        </div>
      )}

      {got ? (
        <p className="eh-pt-one eh-ok eh-mt-12" role="status">
          领到了: 粮食 +{got.food}、经验 +{got.xp}{got.leveled_up ? ',宠物升级了!' : ''}
        </p>
      ) : (
        <>
          {data.last_week?.can_claim && (
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-sm eh-mt-12" onClick={() => claim('last')} disabled={!!claiming}>
              {claiming === 'last' ? '正在领…' : '上周的大怪打败了,领奖励'}
            </button>
          )}
          {defeated && reward?.can_claim && (
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-sm eh-mt-12" onClick={() => claim('this')} disabled={!!claiming}>
              {claiming === 'this' ? '正在领…' : `领奖励: 粮食 +${reward.food}、经验 +${reward.xp}`}
            </button>
          )}
          {defeated && reward?.claimed && (
            <p className="eh-t-sm eh-c-green eh-pt-p eh-mt-8">✓ 这一周的奖励已经领了,下周一换新的大怪</p>
          )}
          {!defeated && reward && (
            <p className="eh-t-sm eh-muted eh-pt-p eh-mt-8">打败它,这一周出过力的人都能领: 粮食 +{reward.food}、经验 +{reward.xp}。</p>
          )}
        </>
      )}

      {mine && (
        <div className="eh-mt-12">
          <button type="button" className="eh-pt-src eh-pt-bosstoggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <span className="eh-grow">
              <span className="eh-h3 eh-pt-src-t">我这周打了 {mine.total} 点</span>
              <span className="eh-t-xs eh-muted eh-pt-src-d">今天 {mine.today} / {mine.today_cap} · 做完任务才有伤害</span>
            </span>
            <span className="eh-t-sm eh-c-orange eh-pt-got">{open ? '收起' : '怎么打'}</span>
          </button>
          {open && (
            <>
              {mine.items.map((it) => {
                const go = it.route && it.how ? () => navigate(it.route as string) : undefined;
                const body = (
                  <>
                    <span className="eh-grow">
                      <span className="eh-pt-src-t eh-t-sm eh-pt-label">{it.label}</span>
                      {it.how && <span className="eh-t-xs eh-muted eh-pt-src-d">{it.how}</span>}
                    </span>
                    <span className={`eh-pt-got ${it.points > 0 ? 'eh-c-green' : 'eh-faint'}`}>{it.points > 0 ? `+${it.points}` : '0'}</span>
                    {go && <EhIcon name="chevron" />}
                  </>
                );
                return go ? (
                  <button key={it.key} type="button" className="eh-pt-src" onClick={go}>{body}</button>
                ) : (
                  <div key={it.key} className="eh-pt-src">{body}</div>
                );
              })}
              <p className="eh-t-xs eh-muted eh-pt-p eh-mt-4">打对战不算伤害。把老师布置的做完、把今天的复习做完、学新词,才打得到它。</p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
