import { useEffect, useRef } from 'react';
import { formatValue, unitOf, type LeaderboardEntry } from './shared';
import type { LeaderboardKind } from '../../api/leaderboard';

function initialOf(name: string) {
  const n = name.trim();
  if (!n) return '?';
  return /[一-龥]/.test(n[0]) ? n[0] : n[0].toUpperCase();
}

function Row({ entry, kind, isMe, index }: {
  entry: LeaderboardEntry;
  kind: LeaderboardKind;
  isMe: boolean;
  index: number;
}) {
  const unit = unitOf(kind);
  const name = entry.full_name || entry.username;
  return (
    <div className={`eh-li eh-lb-row ${isMe ? 'eh-lb-me' : ''}`} style={{ ['--i' as string]: Math.min(index, 10) }}>
      <span className="eh-lb-no eh-num">{entry.rank}</span>
      <span className="eh-lb-rav" aria-hidden>{initialOf(name)}</span>
      <span className="eh-grow eh-sb eh-trunc" title={name}>
        {name}
        {isMe && <span className="eh-lb-you">· 你</span>}
      </span>
      <span className="eh-lb-v eh-num">
        {formatValue(kind, entry.value)}
        {unit && <small>{unit}</small>}
      </span>
    </div>
  );
}

/**
 * 名次列表: 前 10 名常驻(第 4 名起,前 3 在领奖台);我排在 11 名以后时,单独一块「你的位置附近」
 * 把我和上下各 2 名放在一起 —— 看到的是身边的同学和能追的目标,不是一长串名次。
 */
export default function RankList({
  top, neighbors, kind, myUserId, myRank,
}: {
  top: LeaderboardEntry[];
  neighbors: LeaderboardEntry[];
  kind: LeaderboardKind;
  myUserId: number;
  myRank: number | null;
}) {
  const meRef = useRef<HTMLDivElement>(null);
  // 我在前 10 内时，进入页面后柔和滚动到自己那一行
  const meInTop = myRank != null && myRank <= 10;
  useEffect(() => {
    if (!meInTop) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => {
      meRef.current?.scrollIntoView({
        behavior: reduce ? 'auto' : 'smooth', block: 'center',
      });
    }, 700);
    return () => clearTimeout(t);
  }, [meInTop, myRank]);

  // 前 10 里第 4 名起进列表（前 3 已在领奖台）
  const listRows = top.filter(e => e.rank >= 4);
  const showNeighbors = myRank != null && myRank > 10 && neighbors.length > 0;

  return (
    <>
      {listRows.length > 0 && (
        <section>
          <div className="eh-lb-grp">第 4 名起</div>
          <div className="eh-card eh-list eh-lb-rk">
            {listRows.map((e, i) => (
              <div key={e.user_id} ref={e.user_id === myUserId ? meRef : undefined} className="eh-lb-rowwrap">
                <Row entry={e} kind={kind} isMe={e.user_id === myUserId} index={i} />
              </div>
            ))}
          </div>
        </section>
      )}

      {showNeighbors && (
        <section>
          <div className="eh-lb-grp">你的位置附近</div>
          <div className="eh-card eh-list eh-lb-rk">
            {neighbors.map((e, i) => (
              <div key={e.user_id} className="eh-lb-rowwrap">
                <Row entry={e} kind={kind} isMe={e.user_id === myUserId} index={i} />
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
