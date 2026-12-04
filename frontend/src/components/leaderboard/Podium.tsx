import {
  formatValue, unitOf, useCountUp,
  type LeaderboardEntry,
} from './shared';
import type { LeaderboardKind } from '../../api/leaderboard';

/**
 * 领奖台(2026-12 新设计「折纸课桌」): 金最高居中,银在左,铜在右;头像是名字的第一个字(打码时是「林同学」的「林」)。
 * 台子从卡片下沿升起来(CSS,系统开了「减少动态效果」不动)。没人的位子写「虚位以待」。
 */
const PLACE_ORDER = [2, 1, 3] as const;

function initialOf(name: string) {
  const n = name.trim();
  if (!n) return '?';
  return /[一-龥]/.test(n[0]) ? n[0] : n[0].toUpperCase();
}

function PodiumColumn({ entry, place, kind, isMe, firstLabel }: {
  entry: LeaderboardEntry | undefined;
  place: 1 | 2 | 3;
  kind: LeaderboardKind;
  isMe: boolean;
  firstLabel: string;
}) {
  const value = useCountUp(entry?.value ?? 0);
  const name = entry ? (entry.full_name || entry.username) : null;
  const unit = unitOf(kind);
  return (
    <div className={`eh-lb-col eh-lb-p${place} ${entry ? '' : 'eh-lb-empty'} ${isMe ? 'eh-lb-isme' : ''}`}>
      <span className="eh-lb-crown" aria-hidden>{entry && place === 1 ? firstLabel : ''}</span>
      <span className="eh-lb-av" aria-hidden>{name ? initialOf(name) : '?'}</span>
      <span className="eh-lb-nm eh-trunc" aria-hidden title={name || '虚位以待'}>
        {name || '虚位以待'}
      </span>
      <span className="eh-lb-vl" aria-hidden>
        {entry ? (
          <>
            <span className="eh-num">{formatValue(kind, value)}</span>
            {unit && <small>{unit}</small>}
            {isMe && <b className="eh-lb-you">· 你</b>}
          </>
        ) : ' '}
      </span>
      <span className="eh-lb-ped eh-num" aria-hidden>{place}</span>
      <span className="eh-lb-sr">
        {entry ? `第 ${place} 名 ${name}${isMe ? '(你)' : ''} ${formatValue(kind, entry.value)}${unit}` : `第 ${place} 名还空着`}
      </span>
    </div>
  );
}

export default function Podium({ top, kind, myUserId, firstLabel }: {
  top: LeaderboardEntry[];
  kind: LeaderboardKind;
  myUserId: number;
  /** 冠军头顶那行字,比如「本周第一」 */
  firstLabel: string;
}) {
  const byRank = (r: number) => top.find(e => e.rank === r);
  return (
    <section className="eh-card eh-lb-podium" aria-label="前三名">
      <div className="eh-lb-pod">
        {PLACE_ORDER.map((place) => {
          const entry = byRank(place);
          return (
            <PodiumColumn key={place} entry={entry} place={place} kind={kind}
              isMe={!!entry && entry.user_id === myUserId} firstLabel={firstLabel} />
          );
        })}
      </div>
    </section>
  );
}
