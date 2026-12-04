/**
 * 今天还能打几场对战(2026-11-11)。规则真源 backend/app/services/battle_tickets.py ——
 * 这里的每一句说明、每一项「怎么再拿」都是接口给的,不在前端另写一份。
 *
 * 对战大厅放完整版,宠物页放 compact 版(一行 + 点开看怎么再拿)。
 * 平台关了这条规则(enabled=false)时整块不显示: 不限场数就没什么可说的。
 *
 * 2026-12 换成新设计「折纸课桌」的样子(样式在 styles/pages/pet.css 的 eh-pt-pips / eh-pt-src)。
 * 自己带 .eh-root: 对战页结算(BattleEnd)那边还是旧页面,不在 eh-root 里。
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { BattleTickets } from '../../api/petBattle';
import EhIcon from '../eh/EhIcon';
import '../../styles/pages/pet.css';

function Pips({ t }: { t: BattleTickets }) {
  const cap = t.cap ?? 0;
  const used = t.used ?? 0;
  const earned = t.earned ?? 0;
  return (
    <div className="eh-pt-pips" aria-hidden="true">
      {Array.from({ length: cap }).map((_, i) => {
        const state = i < used ? 'used' : i < earned ? 'ready' : 'locked';
        return <span key={i} className={`eh-pt-${state}`} />;
      })}
    </div>
  );
}

export default function BattleTicketsCard({
  tickets,
  compact = false,
}: {
  tickets: BattleTickets | undefined;
  compact?: boolean;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(!compact);
  if (!tickets || !tickets.enabled) return null;

  const left = tickets.left ?? 0;
  const cap = tickets.cap ?? 0;
  const used = tickets.used ?? 0;
  const earned = tickets.earned ?? 0;
  const headline = left > 0 ? `今天还能打 ${left} 场` : tickets.capped ? '今天的场数打完了' : '今天的场数用完了';
  const sub = tickets.capped && left === 0
    ? `一天最多 ${cap} 场,明天再来`
    : left > 0
      ? `已经打了 ${used} 场 · 一天最多 ${cap} 场`
      : '做下面任意一项就能再打';

  return (
    <section
      className="eh-root eh-card eh-pad eh-pt-tickets-embed"
      aria-label={`对战场数: ${headline},今天挣到 ${earned} 场,已经打了 ${used} 场,一天最多 ${cap} 场`}
    >
      <div className="eh-row eh-gap-12">
        {left > 0 ? (
          <span className="eh-tile-ico eh-orange" aria-hidden><img src="/eh/ico/ticket.webp" alt="" /></span>
        ) : (
          <img className="eh-pt-ticketart" src="/eh/art/st-tickets-out.webp" alt="" />
        )}
        <div className="eh-grow">
          <div className="eh-h3">{headline}</div>
          <div className="eh-t-sm eh-muted">{sub}</div>
        </div>
        {compact && (
          <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-pt-more" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? '收起' : '怎么再拿'}
          </button>
        )}
      </div>

      <div className="eh-mt-12"><Pips t={tickets} /></div>

      {open && (
        <>
          <div className="eh-mt-8">
            {tickets.sources.map((s) => {
              const body = (
                <>
                  <span className="eh-grow">
                    <span className="eh-h3 eh-pt-src-t">{s.label}</span>
                    <span className="eh-t-xs eh-muted eh-pt-src-d">{s.detail}</span>
                  </span>
                  <span className={`eh-pt-got ${s.got > 0 ? 'eh-c-green' : 'eh-faint'}`}>
                    {s.got > 0 ? `已拿 ${s.got} 场` : '还没拿'}
                  </span>
                  {s.route && <EhIcon name="chevron" />}
                </>
              );
              return s.route ? (
                <button key={s.key} type="button" className="eh-pt-src" onClick={() => navigate(s.route!)}>{body}</button>
              ) : (
                <div key={s.key} className="eh-pt-src">{body}</div>
              );
            })}
          </div>
          <ul className="eh-pt-lines">
            {tickets.lines.map((line) => <li key={line}>· {line}</li>)}
          </ul>
        </>
      )}
    </section>
  );
}
