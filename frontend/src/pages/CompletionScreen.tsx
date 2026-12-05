/**
 * 拼写 / 选择 / 选词填空做完后的成绩页(/student/completion,数据从跳过来时的 location.state 拿)。
 * 样子和听写练习的结算同一套(components/practice/PracticeResult): 上面按分数换颜色的一块 + 小鹰 + 分数数上来,
 * 下面 答对 / 用时 / 星星 → 要多练的词(带喇叭)→ 宠物粮 → 学习建议 → 底部按钮。
 *
 * 逻辑和改版前一样: 进来查一次成就(有新的 2 秒后弹)、领一次宠物粮(能喂就给「喂一次」)、
 * 「再练这几个词」带着要多练的词回到同一个练习、另一个按钮回到孩子来的地方(练习页去成绩页用的是 replace)。没有成绩数据(直接打开网址)时给空状态。
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { checkAchievements, type UnlockedAchievement } from '../api/achievements';
import { earnFood, feedPet, type EarnFoodResponse } from '../api/pet';
import AchievementModal from '../components/AchievementModal';
import PracticeResult, { type ResultAction, type ResultFact } from '../components/practice/PracticeResult';
import { familyOfMode } from '../utils/ehArt';
import EhState from '../components/eh/EhState';
import { useAudio } from '../hooks/useAudio';
import { getErrorMessage } from '../utils/errorMessage';
import '../styles/pages/completion.css';

interface CompletionData {
  mode: string;
  modeName: string;
  score: number;
  total: number;
  timeSpent?: number;
  weakWords?: Array<{
    word: string;
    meaning: string;
    attempts: number;
  }>;
  unitId: number;
  unitName?: string;
  totalUnitWords?: number;
}

const FEED_COST = 5;

function formatTime(seconds?: number): string {
  if (!seconds) return '未计时';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;
}

function starsOf(pct: number): number {
  if (pct >= 90) return 3;
  if (pct >= 70) return 2;
  if (pct >= 50) return 1;
  return 0;
}

const CompletionScreen = () => {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const location = useLocation();
  const data = location.state as CompletionData | null;

  const { playAudio } = useAudio();
  const [unlockedAchievements, setUnlockedAchievements] = useState<UnlockedAchievement[]>([]);
  const [showAchievementModal, setShowAchievementModal] = useState(false);
  const [foodResult, setFoodResult] = useState<EarnFoodResponse | null>(null);
  const [feedingPet, setFeedingPet] = useState(false);
  const [feedMessage, setFeedMessage] = useState('');
  const startedRef = useRef(false);

  useEffect(() => {
    // 成就和宠物粮都只领一次(开发模式下 effect 会跑两遍)
    if (!data || startedRef.current) return;
    startedRef.current = true;
    let timer = 0;
    checkAchievements({
      mode: data.mode,
      score: data.score,
      total: data.total,
      time_spent: data.timeSpent,
    })
      .then((achievements) => {
        if (achievements.length > 0) {
          setUnlockedAchievements(achievements);
          // 成绩先看一会儿,再弹成就
          timer = window.setTimeout(() => setShowAchievementModal(true), 2000);
        }
      })
      .catch((error) => console.error('检查成就失败:', error));
    earnFood({
      score: data.score,
      total: data.total,
      mode: data.mode as 'classify' | 'quiz' | 'fillblank' | 'spelling',
    })
      .then((res) => setFoodResult(res))
      .catch(() => {});
    return () => window.clearTimeout(timer);
  }, [data]);

  if (!data) {
    return (
      <div className="eh-root eh-cs-empty">
        <EhState
          kind="empty"
          title="还没有练习成绩"
          desc="做完一次练习后,这里会显示你的得分和要多练的单词。"
          action={(
            <button type="button" className="eh-btn eh-btn-primary" onClick={() => goBack()}>
              返回学习中心
            </button>
          )}
        />
      </div>
    );
  }

  const pct = data.total > 0 ? Math.round((data.score / data.total) * 100) : 0;
  const stars = starsOf(pct);
  const weak = data.weakWords ?? [];

  const handleFeedPet = async () => {
    setFeedingPet(true);
    try {
      const res = await feedPet();
      setFeedMessage(res.message);
      setFoodResult((prev) => (prev ? { ...prev, food_balance: res.pet.food_balance } : prev));
    } catch (err: unknown) {
      setFeedMessage(getErrorMessage(err, '这次没喂上,等一会儿再试'));
    } finally {
      setFeedingPet(false);
    }
  };

  const facts: ResultFact[] = [
    { v: <>{data.score}<small>/{data.total}</small></>, k: '答对', tone: 'green' },
    data.timeSpent !== undefined
      ? {
        v: <span className="eh-cs-time">{formatTime(data.timeSpent)}</span>,
        k: data.timeSpent > 0 && data.total > 0 ? `平均 ${(data.timeSpent / data.total).toFixed(1)} 秒一题` : '用时',
      }
      : { v: data.total - data.score, k: '没答对', tone: 'sky' },
    {
      v: (
        <span className="eh-cs-stars" aria-label={`${stars} 颗星`}>
          {[0, 1, 2].map((i) => (
            <span key={i} className={i < stars ? 'eh-on' : ''} aria-hidden="true">★</span>
          ))}
        </span>
      ),
      k: '星星',
      tone: 'orange',
    },
  ];

  const actions: ResultAction[] = [];
  if (weak.length > 0) {
    actions.push({
      label: `再练这 ${weak.length} 个词`,
      kind: 'primary',
      enter: true,
      // replace: 再练完回到成绩页时,「返回」仍是孩子最早来的地方(单元列表 / 作业),不在两张成绩页之间来回
      onClick: () => navigate(`/student/units/${data.unitId}/${data.mode}`, {
        state: { reviewWords: weak.map((w) => w.word) },
        replace: true,
      }),
    });
    actions.push({ label: '返回', kind: 'ghost', onClick: () => goBack() });
  } else {
    actions.push({ label: '返回', kind: 'primary', enter: true, onClick: () => goBack() });
  }

  const title = pct >= 90 ? '表现非常出色' : pct >= 70 ? '不错的成绩' : '继续努力会进步';

  const extra = (
    <div className="eh-cs-pair">
      {foodResult && (
        <section className="eh-card eh-pad eh-cs-food" aria-label="宠物粮">
          <div className="eh-row eh-between">
            <h2 className="eh-h3">得到宠物粮</h2>
            <span className="eh-num eh-cs-food-n">+{foodResult.food_earned}</span>
          </div>
          <div className="eh-cs-food-why">
            <span>基础 +{foodResult.breakdown.base}</span>
            <span>正确率 +{foodResult.breakdown.accuracy_bonus}</span>
            {foodResult.breakdown.mode_bonus > 0 && <span>模式 +{foodResult.breakdown.mode_bonus}</span>}
            {foodResult.is_first_today && <span>今天第一次练 +{foodResult.breakdown.daily_bonus}</span>}
          </div>
          <div className="eh-row eh-between eh-cs-food-foot">
            <span className="eh-muted">一共有 <b className="eh-num">{foodResult.food_balance}</b> 份</span>
            {foodResult.food_balance >= FEED_COST ? (
              <button type="button" className="eh-btn eh-btn-ghost eh-cs-feed" onClick={handleFeedPet} disabled={feedingPet}>
                {feedingPet ? '正在喂…' : `喂宠物一次(用 ${FEED_COST} 份)`}
              </button>
            ) : (
              <span className="eh-cs-food-low">攒够 {FEED_COST} 份就能喂</span>
            )}
          </div>
          {feedMessage && <p className="eh-cs-food-msg" role="status">{feedMessage}</p>}
        </section>
      )}

      <section className="eh-card eh-pad eh-cs-tip" aria-label="接下来怎么练">
        <h2 className="eh-h3 eh-row eh-gap-8"><img src="/eh/ico/bulb.webp" alt="" style={{ width: 26, height: 26, objectFit: 'contain' }} />接下来怎么练</h2>
        {pct >= 90 ? (
          <p>掌握得很好。可以去下一个单元,或者用拼写模式再练一遍,难度更高。</p>
        ) : pct >= 70 ? (
          <>
            <p>用拼写模式把下面这几个词再写一写:</p>
            {weak.length > 0 && (
              <div className="eh-cs-tipwords">
                {weak.map((w, i) => <span key={i} className="eh-chip eh-orange">{w.word}</span>)}
              </div>
            )}
          </>
        ) : (
          <p>先回到分类模式把这些词重新认一遍,熟了再回来做这个练习。</p>
        )}
      </section>
    </div>
  );

  return (
    <>
      <PracticeResult
        art={familyOfMode(data.mode)}
        where={<>{data.unitName ? `${data.unitName} · ` : ''}{data.modeName}</>}
        score={pct}
        title={title}
        sub={`${data.modeName}做完了`}
        facts={facts}
        words={weak.map((w, i) => ({
          key: `${w.word}-${i}`,
          head: w.word,
          line: <>{w.meaning}{w.attempts > 0 && <span className="eh-cs-miss"> · 错了 {w.attempts} 次</span>}</>,
          onSpeak: () => playAudio(w.word),
          speakLabel: `听 ${w.word}`,
        }))}
        actions={actions}
        onClose={() => goBack()}
        extra={extra}
      />

      {showAchievementModal && (
        <AchievementModal
          achievements={unlockedAchievements}
          onClose={() => setShowAchievementModal(false)}
        />
      )}
    </>
  );
};

export default CompletionScreen;
