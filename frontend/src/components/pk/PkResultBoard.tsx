import type { PkFinalRankItem, PkTeamRankItem } from '../../api/pk';
import { teamLabel, topMembersByTeam } from '../../utils/pkTeam';
import EhTopbar from '../eh/EhTopbar';

interface Props {
  ranking: PkFinalRankItem[];
  meId: number;
  teamRanking?: PkTeamRankItem[] | null;
  onExit: () => void;
  onAgain?: () => void;
}

const MEDAL = ['🥇', '🥈', '🥉'];
const TEAM_TONE = ['sky', 'rose', 'green', 'amber', 'navy', 'orange'];

function nameOf(item: PkFinalRankItem) {
  return item.nickname ?? `用户${item.user_id}`;
}

/**
 * PK 比完了(学生 / 观众)。原型 screens/play/pk-arena.html?s=finished:
 * 先写我的名次(没参赛的观众写冠军),再是前三名领奖台、赢的队、完整排名;按钮「再来一局」「返回主页」。
 * 数字全是 game_finished 原样给的,不在这里重算名次。
 */
export default function PkResultBoard({ ranking, meId, teamRanking, onExit, onAgain }: Props) {
  const me = ranking.find((item) => item.user_id === meId);
  const champion = ranking.find((item) => item.rank === 1);
  const isTeam = !!teamRanking?.length;
  const winningTeam = teamRanking?.find((team) => team.rank === 1);
  const topByTeam = topMembersByTeam(ranking);
  const podium = [2, 1, 3]
    .map((rank) => ranking.find((item) => item.rank === rank))
    .filter((item): item is PkFinalRankItem => Boolean(item));
  const total = ranking.length;
  const myTeamRank = me?.team ? teamRanking?.find((t) => t.team === me.team) : undefined;
  const heroArt = me && me.rank <= 3 ? '/eh/art/result-pk-great.webp' : '/eh/art/result-pk-good.webp';
  const runnerUp = teamRanking?.find((team) => team.rank === 2);

  return (
    <div className="eh-root eh-pk-room">
      <EhTopbar title="比完了" sub={`${total} 人参赛`} back={onAgain ?? onExit} lined />
      <main className="eh-page eh-pk-result">
        <div className="eh-pk-result-main">
          <section className={`eh-slab ${!me || me.rank === 1 ? 'eh-green' : 'eh-sky'} eh-pk-resulthero eh-fade`} aria-label={me ? '我的名次' : '本局冠军'}>
            <img className="eh-mascot" src={heroArt} alt="" />
            {me ? (
              <>
                <div className="eh-t-sm eh-b eh-muted-on">{me.rank === 1 ? '你是第一名!' : '你的名次'}</div>
                <div className="eh-pk-bigrank">
                  <span className="eh-num">#{me.rank}</span>
                  <span className="eh-t-lg eh-b">/ {total} 人 · <span className="eh-num">{me.final_score}</span> 分</span>
                </div>
                {myTeamRank && (
                  <div className="eh-t-sm eh-muted-on eh-mt-4">
                    你的组「{teamLabel(myTeamRank.team, undefined, myTeamRank.team_name)}」第 {myTeamRank.rank} 名
                  </div>
                )}
                <div className="eh-stat3 eh-on-color eh-mt-12 eh-pk-facts">
                  <div className="eh-stat"><div className="eh-v">{me.accuracy.toFixed(0)}%</div><div className="eh-k">正确率</div></div>
                  <div className="eh-stat"><div className="eh-v">{(me.total_time_ms / 1000).toFixed(1)}s</div><div className="eh-k">用时</div></div>
                  <div className="eh-stat"><div className="eh-v">{me.best_streak ?? 0}</div><div className="eh-k">最高连击</div></div>
                </div>
              </>
            ) : champion ? (
              <>
                <div className="eh-t-sm eh-b eh-muted-on">{isTeam ? '本局领先选手' : '本局冠军'}</div>
                <div className="eh-pk-bigrank"><span className="eh-pk-champ eh-trunc">{nameOf(champion)}</span></div>
                <div className="eh-t-sm eh-muted-on eh-mt-4">{champion.final_score} 分 · 正确率 {champion.accuracy.toFixed(0)}%</div>
              </>
            ) : (
              <div className="eh-pk-bigrank"><span className="eh-t-lg eh-b">成绩正在生成，请稍候。</span></div>
            )}

            {podium.length > 0 && (
              <ol className={`eh-pk-podium eh-pk-podium-n${podium.length} eh-mt-16`} aria-label="前三名">
                {podium.map((item) => (
                  <li key={item.user_id} className={`eh-pk-pod eh-pk-pod-${item.rank}`}>
                    <span className="eh-pk-podmedal" aria-hidden="true">{MEDAL[item.rank - 1]}</span>
                    <span className="eh-pk-podname eh-trunc">{nameOf(item)}{item.user_id === meId ? ' · 我' : ''}</span>
                    <span className="eh-num eh-pk-podscore">{item.final_score}</span>
                    <span className="eh-pk-sr">第 {item.rank} 名</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {isTeam && winningTeam && (
            <section className="eh-card eh-pad eh-row eh-fade" aria-label="本局优胜队伍">
              <span className="eh-tile-ico eh-yellow" aria-hidden="true"><img src="/eh/ico/trophy.webp" alt="" /></span>
              <div className="eh-grow">
                <div className="eh-h3">{teamLabel(winningTeam.team, undefined, winningTeam.team_name)} 赢了</div>
                <div className="eh-t-sm eh-muted">
                  人均 {winningTeam.avg_points} 分 · 全队 {winningTeam.points} 分
                  {runnerUp ? ` · 比第二名多 ${Math.max(0, Math.round((winningTeam.avg_points - runnerUp.avg_points) * 10) / 10)} 分` : ''}
                </div>
              </div>
            </section>
          )}

          {isTeam && teamRanking && (
            <section className="eh-side-card eh-pk-rankcard eh-fade" aria-labelledby="pk-team-result-title">
              <div className="eh-pk-rankhead">
                <h2 id="pk-team-result-title" className="eh-h3">队伍成绩</h2>
                <span className="eh-t-xs eh-faint">按人均分</span>
              </div>
              <ol className="eh-pk-rows">
                {teamRanking.map((team) => {
                  const top = topByTeam.get(team.team) ?? [];
                  const name = teamLabel(team.team, undefined, team.team_name);
                  return (
                    <li key={team.team} className={`eh-pk-trow eh-pk-t-${TEAM_TONE[(team.team - 1) % TEAM_TONE.length]}`}>
                      <div className="eh-pk-rk">
                        <span className={`eh-pk-no eh-num ${team.rank <= 3 ? 'eh-medal' : ''}`} aria-hidden="true">{team.rank <= 3 ? MEDAL[team.rank - 1] : team.rank}</span>
                        <div className="eh-grow">
                          <div className="eh-pk-rk-name"><i className="eh-pk-dot" aria-hidden="true" /><span className="eh-trunc">{name}</span><span className="eh-pk-sr">,第 {team.rank} 名</span></div>
                          <div className="eh-pk-rk-sub"><span>{team.member_count} 人 · 总分 {team.points}</span></div>
                        </div>
                        <div className="eh-pk-pts"><span className="eh-num">{team.avg_points}</span><small>人均分</small></div>
                      </div>
                      {top.length > 0 && (
                        <ol className="eh-pk-tops" aria-label={`${name}前三名`}>
                          {top.map((m, i) => (
                            <li key={m.user_id}>
                              <span className="eh-num">{i + 1}</span>
                              <span className="eh-grow eh-trunc">{nameOf(m)}{m.user_id === meId && <span className="eh-pk-me">我</span>}</span>
                              <span className="eh-num eh-b">{m.final_score} 分</span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>

        <aside className="eh-pk-result-side">
          <section className="eh-side-card eh-pk-rankcard eh-fade" aria-labelledby="pk-full-ranking-title">
            <div className="eh-pk-rankhead">
              <h2 id="pk-full-ranking-title" className="eh-h3">完整排名</h2>
              <span className="eh-t-xs eh-faint">{total} 人</span>
            </div>
            {ranking.length > 0 ? (
              <ol className="eh-pk-rows">
                {ranking.map((item) => {
                  const isMe = item.user_id === meId;
                  return (
                    <li key={item.user_id} className={`eh-pk-rk ${isMe ? 'eh-me' : ''}`}>
                      <span className={`eh-pk-no eh-num ${item.rank <= 3 ? 'eh-medal' : ''}`} aria-hidden="true">{item.rank <= 3 ? MEDAL[item.rank - 1] : item.rank}</span>
                      <div className="eh-grow">
                        <div className="eh-pk-rk-name">
                          <span className="eh-trunc">{nameOf(item)}</span>
                          {isMe && <span className="eh-pk-me">我</span>}
                          <span className="eh-pk-sr">,第 {item.rank} 名</span>
                        </div>
                        <div className="eh-pk-rk-sub"><span>正确率 {item.accuracy.toFixed(0)}%</span></div>
                      </div>
                      <div className="eh-pk-pts"><span className="eh-num">{item.final_score}</span><small>分</small></div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="eh-t-sm eh-muted eh-center eh-pk-rankempty">成绩正在生成，请稍候。</p>
            )}
          </section>
          <div className="eh-grid-2 eh-pk-resultbtns">
            <button type="button" className="eh-btn eh-btn-ghost" onClick={onExit}>返回主页</button>
            {onAgain && <button type="button" className="eh-btn eh-btn-primary" onClick={onAgain}>再来一局</button>}
          </div>
        </aside>
      </main>
    </div>
  );
}
