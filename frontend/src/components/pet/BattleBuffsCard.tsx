/**
 * 今天的学习增益(2026-11-12): 今天把该做的做了,对战里就更强。
 * 规则在后端(GET /student/battles/buffs): 作业做完攻击 +10%、今日复习做完开局带一格大招、学满 30 个词血量 +10%。
 * 这里每一行的字都是接口给的,不在前端另写一份。平台关了(enabled=false)或老后端没有这个接口时整块不显示。
 *
 * 和「今天还能打几场」那张卡是一对: 做作业以前只换来场数,现在还换来变强。
 * 2026-12 换成新设计「折纸课桌」(样式 styles/pages/pet.css 的 eh-pt-buff / eh-pt-chk)。
 */
import { useNavigate } from 'react-router-dom';
import type { BattleBuffPreview } from '../../api/petBattle';
import EhIcon from '../eh/EhIcon';

export default function BattleBuffsCard({ data }: { data: BattleBuffPreview | undefined }) {
  const navigate = useNavigate();
  if (!data?.enabled || !data.items.length) return null;
  const got = data.items.filter((b) => b.got).length;
  return (
    <section className="eh-card eh-pad" aria-labelledby="battle-buffs-title">
      <h2 id="battle-buffs-title" className="eh-h3">今天的学习增益</h2>
      <p className="eh-t-sm eh-muted eh-pt-p">
        {got ? `已经拿到 ${got} 项,开打就带着` : '今天把该做的做了,对战里宠物会更强'}
      </p>
      <div className="eh-mt-4">
        {data.items.map((b) => {
          const go = !b.got && b.route ? () => navigate(b.route as string) : undefined;
          const body = (
            <>
              <span className={`eh-pt-chk ${b.got ? 'eh-on' : 'eh-pt-off'}`} aria-hidden="true">✓</span>
              <span className="eh-grow eh-t-sm">
                <b>{b.label}</b> · {b.detail}
                {!b.got && b.how && <span className="eh-muted eh-pt-block">{b.how}</span>}
              </span>
              <span className={`eh-pt-got ${b.got ? 'eh-c-green' : 'eh-faint'}`}>{b.got ? '已生效' : '还没拿'}</span>
              {go && <EhIcon name="chevron" />}
            </>
          );
          return go ? (
            <button key={b.key} type="button" className="eh-pt-buff" onClick={go}>{body}</button>
          ) : (
            <div key={b.key} className="eh-pt-buff">{body}</div>
          );
        })}
      </div>
    </section>
  );
}
