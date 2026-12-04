/**
 * 实时排行榜组件
 *
 * 2026-12 换成「折纸课桌」的样子(类名 eh-cp-lb- 开头,样式在 styles/pages/competition.css,只有单词竞赛页用它)。
 * WebSocket 订阅、切今日 / 本周 / 总榜都没动。只写名次和分,不写谁落后。
 */
import React, { useEffect, useState, type Ref } from 'react';
import { competitionWS, type LeaderboardData } from '../services/websocket';

interface LeaderboardMessage {
  leaderboard?: LeaderboardData;
  data?: LeaderboardData;
}

interface LiveLeaderboardProps {
  token: string;
  seasonId?: number;
  className?: string;
  /** 标题那一行(电脑上点顶栏名次时把焦点挪到这里) */
  titleRef?: Ref<HTMLDivElement>;
}

const TABS = [
  { key: 'daily', label: '今日' },
  { key: 'weekly', label: '本周' },
  { key: 'overall', label: '总榜' },
] as const;
const MEDAL = ['🥇', '🥈', '🥉'];

const LiveLeaderboard: React.FC<LiveLeaderboardProps> = ({
  token,
  seasonId = 1,
  className = '',
  titleRef,
}) => {
  const [leaderboard, setLeaderboard] = useState<LeaderboardData | null>(null);
  const [activeTab, setActiveTab] = useState<'daily' | 'weekly' | 'overall'>('daily');
  const [isConnected, setIsConnected] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<Date>(new Date());

  useEffect(() => {
    // 连接WebSocket
    competitionWS.connect(token, seasonId);

    // 监听连接成功消息
    const handleConnected = (message: LeaderboardMessage) => {
      setIsConnected(true);
      if (message.leaderboard) {
        setLeaderboard(message.leaderboard);
        setLastUpdate(new Date());
      }
    };

    // 监听排行榜更新
    const handleLeaderboardUpdate = (message: LeaderboardMessage) => {
      if (message.data) {
        setLeaderboard(message.data);
        setLastUpdate(new Date());
      }
    };

    competitionWS.on('connected', handleConnected);
    competitionWS.on('leaderboard_update', handleLeaderboardUpdate);

    // 清理
    return () => {
      competitionWS.off('connected', handleConnected);
      competitionWS.off('leaderboard_update', handleLeaderboardUpdate);
    };
  }, [token, seasonId]);

  // 切换榜单类型
  const handleTabChange = (tab: 'daily' | 'weekly' | 'overall') => {
    setActiveTab(tab);
    competitionWS.requestLeaderboard(tab);
  };

  const head = (
    <div className="eh-cp-lb-head" ref={titleRef} tabIndex={-1}>
      <h3 className="eh-cp-lb-title">实时排行</h3>
      <span className={`eh-cp-live ${isConnected ? '' : 'eh-cp-live-off'}`} role="status">
        <i aria-hidden="true" />{isConnected ? '在线' : '连接中'}
      </span>
    </div>
  );

  if (!leaderboard) {
    return (
      <section className={`eh-side-card eh-cp-lb ${className}`} aria-label="实时排行">
        {head}
        <div className="eh-skel" style={{ height: 40, marginTop: 4 }} />
        <div className="eh-skel" style={{ height: 40 }} />
        <div className="eh-skel" style={{ height: 40 }} />
        <p className="eh-t-sm eh-muted" style={{ margin: 0 }} role="status">正在加载排行榜…</p>
      </section>
    );
  }

  const seconds = Math.floor((new Date().getTime() - lastUpdate.getTime()) / 1000);

  return (
    <section className={`eh-side-card eh-cp-lb ${className}`} aria-label="实时排行">
      {head}

      {/* 标签切换 */}
      <div className="eh-pill-tabs eh-cp-lb-tabs" role="tablist" aria-label="排行范围">
        {TABS.map((t) => (
          <button
            type="button"
            key={t.key}
            role="tab"
            aria-selected={activeTab === t.key}
            className={activeTab === t.key ? 'eh-on' : ''}
            onClick={() => handleTabChange(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 我的排名 */}
      {leaderboard.my_rank && (
        <div className="eh-cp-lb-mine">
          <span className="eh-b">我:第 <span className="eh-num">{leaderboard.my_rank}</span> 名</span>
          <span className="eh-b"><span className="eh-num">{leaderboard.my_score}</span> 分</span>
        </div>
      )}

      {/* 排行榜列表 */}
      {leaderboard.rankings.length > 0 ? (
        <ol className="eh-cp-lb-list">
          {leaderboard.rankings.map((item) => (
            <li key={item.user_id} className={item.is_me ? 'eh-me' : ''}>
              <span className={`eh-cp-lb-rk ${item.rank <= 3 ? 'eh-medal' : 'eh-num'}`} aria-label={`第 ${item.rank} 名`}>
                {item.rank <= 3 ? MEDAL[item.rank - 1] : item.rank}
              </span>
              <span className="eh-cp-lb-av" aria-hidden="true">{(item.nickname || '?').slice(0, 1)}</span>
              <div className="eh-grow" style={{ minWidth: 0 }}>
                <div className="eh-cp-lb-nm">
                  <span className="eh-trunc">{item.nickname}</span>
                  {item.is_me && <span className="eh-cp-lb-me">我</span>}
                </div>
                <div className="eh-cp-lb-sub">
                  正确率 {item.accuracy_rate.toFixed(0)}%{item.max_combo > 0 ? ` · 最高连击 ${item.max_combo}` : ''}
                </div>
              </div>
              <span className="eh-cp-lb-sc eh-num">{item.score}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="eh-cp-lb-empty">还没有同学上榜,答对第一题就会出现排名。</p>
      )}

      {/* 底部信息 */}
      <div className="eh-cp-lb-foot">
        {leaderboard.total_participants} 人参与 · {leaderboard.online_users} 人在线 · {seconds} 秒前更新
      </div>
    </section>
  );
};

export default LiveLeaderboard;
