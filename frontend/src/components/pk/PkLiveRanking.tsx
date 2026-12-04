import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { PkLiveRankItem } from '../../api/pk';

interface Props {
  items: PkLiveRankItem[];
  meId: number;
  totalPlayers?: number;
  gains?: Record<string, number>;
  settleSeq?: number;
}

const STAGE_LABEL: Record<string, string> = {
  classify: '分类',
  dictation: '听写',
  exam: '过关',
  done: '已完成',
};

const MEDAL = ['🥇', '🥈', '🥉'];

/**
 * PK 实时排名(学生 / 观众)。数据原样来自 live_ranking(服务端已排好、大房间裁成「前 10 + 我」),这里只负责画出来:
 * 名次、名字、走到哪一关、进度、总分,这一题加了几分飘一下(settleSeq 变一次飘一次)。
 */
export default function PkLiveRanking({ items, meId, totalPlayers, gains, settleSeq = 0 }: Props) {
  const reduceMotion = useReducedMotion();
  const resolvedTotal = Math.max(items.length, totalPlayers ?? items.length);
  const isTrimmed = resolvedTotal > items.length;
  const doneCount = items.filter((item) => item.finished).length;

  return (
    <section className="eh-side-card eh-pk-rankcard" aria-labelledby="pk-live-ranking-title">
      <div className="eh-pk-rankhead">
        <h2 id="pk-live-ranking-title" className="eh-h3">实时排名</h2>
        <span className="eh-pk-live"><i aria-hidden="true" />实时</span>
      </div>
      <p className="eh-pk-ranksub">
        {isTrimmed
          ? `共 ${resolvedTotal} 人，显示领先选手和我的排名`
          : `${resolvedTotal} 人参赛 · 按当前总分更新${doneCount > 0 ? ` · ${doneCount} 人做完` : ''}`}
      </p>

      {items.length > 0 ? (
        <ol className="eh-pk-rows">
          <AnimatePresence initial={false}>
            {items.map((item) => {
              const isMe = item.user_id === meId;
              const progress = Math.min(100, Math.max(0, Math.round((item.progress ?? 0) * 100)));
              const gain = gains?.[String(item.user_id)] ?? 0;
              const stageLabel = STAGE_LABEL[item.stage ?? 'classify'] ?? '分类';
              const groupText = item.stage !== 'done' && (item.group_total ?? 0) > 1
                ? ` · 第 ${(item.group_idx ?? 0) + 1}/${item.group_total} 组`
                : '';

              return (
                <motion.li
                  key={item.user_id}
                  layout={!reduceMotion}
                  initial={reduceMotion ? false : { opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.26, ease: [0.16, 1, 0.3, 1] }}
                  className={`eh-pk-rk ${isMe ? 'eh-me' : ''} ${item.online ? '' : 'eh-off'}`}
                  aria-label={`第 ${item.rank} 名，${item.nickname}${isMe ? '(我)' : ''}，${item.points ?? 0} 分，完成 ${progress}%${item.online ? '' : '，暂时离线'}`}
                >
                  <span className={`eh-pk-no eh-num ${item.rank <= 3 ? 'eh-medal' : ''}`} aria-hidden="true">
                    {item.rank <= 3 ? MEDAL[item.rank - 1] : item.rank}
                  </span>
                  <div className="eh-grow" aria-hidden="true">
                    <div className="eh-pk-rk-name">
                      <span className="eh-trunc">{item.nickname}</span>
                      {isMe && <span className="eh-pk-me">我</span>}
                      {!item.online && <span className="eh-pk-offtag">掉线了</span>}
                      {item.streak >= 2 && item.online && <span className="eh-pk-streak">🔥×{item.streak}</span>}
                    </div>
                    <div className="eh-pk-rk-sub">
                      <span className={item.finished ? 'eh-c-green eh-b' : ''}>{item.finished ? '做完了' : `${stageLabel}${groupText}`}</span>
                      <span className="eh-num">{progress}%</span>
                    </div>
                    <div className={`eh-bar eh-thin ${item.finished ? 'eh-green' : ''}`}>
                      <motion.i
                        style={{ transformOrigin: 'left center', width: '100%' }}
                        initial={false}
                        animate={{ scaleX: progress / 100 }}
                        transition={{ duration: reduceMotion ? 0 : 0.38, ease: [0.16, 1, 0.3, 1] }}
                      />
                    </div>
                  </div>
                  <div className="eh-pk-pts" aria-hidden="true">
                    <span className="eh-num">{(item.points ?? 0).toLocaleString('zh-CN')}</span>
                    <small>总分</small>
                    <AnimatePresence>
                      {gain > 0 && (
                        <motion.span
                          key={`gain-${settleSeq}`}
                          initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                          animate={reduceMotion ? { opacity: 1 } : { opacity: [0, 1, 1, 0], y: [4, -4, -8, -14] }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: reduceMotion ? 0 : 1.2, times: [0, 0.15, 0.72, 1], ease: [0.16, 1, 0.3, 1] }}
                          className="eh-pk-gain eh-num"
                        >
                          +{gain}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      ) : (
        <p className="eh-t-sm eh-muted eh-center eh-pk-rankempty">比赛开始后，这里会显示实时排名。</p>
      )}
    </section>
  );
}
