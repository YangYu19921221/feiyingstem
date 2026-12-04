import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import {
  getMemoryCurveStats,
  getReviewDueWords,
  getReviewProgress,
  type MemoryCurveStats,
  type ReviewWord,
  type ReviewProgress,
} from '../api/memoryCurve';
import { getDailyReview, type DailyReview } from '../api/dailyReview';
import { startReviewSession } from '../utils/startReview';
import { readAllStages, tierByStage, isGraduated, stageFromMastery, initStagesIfMissing } from '../utils/reviewTier';
import { getErrorMessage } from '../utils/errorMessage';
import { posMeaning } from '../utils/wordMeaning';
import { useAudio } from '../hooks/useAudio';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import { EhIpaText, StudentWho } from '../components/review/ReviewBits';
import '../styles/pages/review.css';

const REVIEW_PAGE_SIZE = 20;

// 复习分组:优先按"最近一轮复习错几遍"分档(错≥3薄弱/2一般/≤1熟练,只错1遍多半是手滑,
// 仍算熟悉);该词还没复习过(无本轮记录)才回退按累计 mastery_level 分。
type ReviewTier = 'weak' | 'medium' | 'fluent';

// 逐级晋级分档:有晋级记录按档位(薄弱→一般→熟练),已毕业返回 'graduated'(从列表隐藏);
// 没复习过的词回退按 mastery_level 初始定档。
const tierOfWord = (
  w: { word_id: number; mastery_level: number },
  stageMap: Record<string, number>,
): ReviewTier | 'graduated' => {
  const stage = stageMap[String(w.word_id)];
  if (typeof stage === 'number') {
    if (isGraduated(stage)) return 'graduated';
    return tierByStage(stage);
  }
  return tierByStage(stageFromMastery(w.mastery_level));
};

// 三档: 快忘了(最该补) / 有点模糊 / 还记得。对孩子不说「薄弱」,颜色走 eh.css 的变量
const TIER_META: Record<ReviewTier, {
  key: ReviewTier; emoji: string; name: string; chip: string; hint: string; tone: 'coral' | 'yellow' | 'green';
}> = {
  weak: { key: 'weak', emoji: '🌱', name: '快忘了的', chip: '快忘了', hint: '错过的、刚学没几天的,先把它们拿下', tone: 'coral' },
  medium: { key: 'medium', emoji: '⚡', name: '有点模糊的', chip: '有点模糊', hint: '对过几次,再巩固一遍就稳了', tone: 'yellow' },
  fluent: { key: 'fluent', emoji: '✨', name: '还记得的', chip: '还记得', hint: '快毕业了,确认一遍就过', tone: 'green' },
};
const TIER_ORDER: ReviewTier[] = ['weak', 'medium', 'fluent'];

// 复习规则的台阶(和后端记忆曲线同一套: 每答对一次进下一档)
const LADDER = ['5 分钟', '30 分钟', '12 小时', '1 天', '2 天', '4 天', '7 天', '15 天', '30 天'];

/** 「今天这一份」里先露几个词,其余点开再看 */
const DAILY_PREVIEW = 5;

const MemoryCurve = () => {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const { playAudio } = useAudio();
  const [stats, setStats] = useState<MemoryCurveStats | null>(null);
  const [progress, setProgress] = useState<ReviewProgress | null>(null);
  const [reviewWords, setReviewWords] = useState<ReviewWord[]>([]);
  const [loading, setLoading] = useState(true);
  // 加载失败要单独说清楚(以前失败时页面写「今日复习已清零」,孩子以为做完了)
  const [loadError, setLoadError] = useState('');
  const [showWordList, setShowWordList] = useState(false);
  const [startingReview, setStartingReview] = useState(false);
  const [reviewPage, setReviewPage] = useState(1);
  const [showRules, setShowRules] = useState(false);
  const [showDailyAll, setShowDailyAll] = useState(false);
  // 复习完成小结：背完返回时对比快照，给"刚复习 N 个、X 个升档"的正反馈
  const [recap, setRecap] = useState<{ done: number; promoted: number } | null>(null);
  // 今天那一份(20 个,第一次打开时挑好、当天不变)。主按钮开练的是它,不是全部到期词的前 20 个
  const [daily, setDaily] = useState<DailyReview | null>(null);
  const [startingDaily, setStartingDaily] = useState(false);
  const hasDaily = !!daily && daily.total > 0;

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const [statsData, wordsData, progressData, dailyData] = await Promise.all([
        getMemoryCurveStats(),
        getReviewDueWords(500),  // 不限上限：把今日全部到期词都拿回来
        getReviewProgress().catch(() => null),
        getDailyReview(true).catch(() => null),
      ]);
      setDaily(dailyData);
      setStats(statsData);
      // 单元隔离后同一拼写在不同单元各有独立词条,到期会一起涌进复习列表,
      // 导致同一个词(如 name)在薄弱/一般里重复出现、要背好多遍。
      // 这里按拼写去重:同拼写只保留一条(取掌握度最低=最该补的那条)。
      const dedupBySpelling = (list: ReviewWord[]): ReviewWord[] => {
        const best = new Map<string, ReviewWord>();
        for (const w of list) {
          const key = (w.word || '').trim().toLowerCase();
          const prev = best.get(key);
          if (!prev || w.mastery_level < prev.mastery_level) best.set(key, w);
        }
        // 保持后端原有顺序(按 next_review_at 升序),只是滤掉重复拼写
        const kept = new Set<number>([...best.values()].map(w => w.word_id));
        return list.filter(w => kept.has(w.word_id));
      };
      setReviewWords(dedupBySpelling(wordsData || []));
      setProgress(progressData);

      // 背完返回：用复习前快照对比现状，给"刚复习 N 个、X 个升档"的正反馈
      try {
        const raw = sessionStorage.getItem('review_snapshot');
        if (raw) {
          sessionStorage.removeItem('review_snapshot');
          const snap: { id: number; level: number }[] = JSON.parse(raw);
          if (Array.isArray(snap) && snap.length > 0) {
            // 现在仍到期的词按 id 取最新掌握度；不在到期列表里 = 已答对推到未来 = 视为升档
            const nowLevel = new Map((wordsData || []).map(w => [w.word_id, w.mastery_level]));
            let promoted = 0;
            for (const s of snap) {
              const cur = nowLevel.get(s.id);
              if (cur === undefined || cur > s.level) promoted += 1;
            }
            setRecap({ done: snap.length, promoted });
          }
        }
      } catch { /* 快照坏了就不显示小结 */ }
    } catch (error) {
      console.error('加载记忆曲线数据失败:', error);
      setLoadError(getErrorMessage(error, '网络没连上,或者服务器这会儿忙'));
    } finally {
      setLoading(false);
    }
  };

  // 一批最多背多少:避免一档几百个词一次性涌出来。背完这批回到本页,列表会刷新出下一批。
  const REVIEW_BATCH = 20;

  const handleStartReview = async (subset?: ReviewWord[]) => {
    const source = subset && subset.length > 0 ? subset : reviewWords;
    if (source.length === 0) return;
    const list = source.slice(0, REVIEW_BATCH);  // 自动分批:这次只背前 20 个
    setStartingReview(true);
    try {
      // 预写入初始档位：没有 localStorage 记录的词按 mastery_level 定起点，
      // 确保 promoteReviewWords 从正确档位升级而非总从 0 开始
      initStagesIfMissing(list.map(w => ({ id: w.word_id, mastery_level: w.mastery_level })));
      // 把这一批待复习词传给 FlashCardLearning（可只传某一档）
      const wordData = list.map((w, index) => ({
        id: w.word_id,
        word: w.word,
        phonetic: w.phonetic || '',
        meaning: w.meaning || '',
        part_of_speech: w.part_of_speech || '',
        example_sentence: w.example_sentence || '',
        example_translation: w.example_translation || '',
        difficulty: w.difficulty,
        syllables: w.syllables || '',
        audio_url: '',
        image_url: '',
        tags: [],
        definitions: w.meaning ? [{
          id: 0,
          part_of_speech: w.part_of_speech || '',
          meaning: w.meaning,
          example_sentence: w.example_sentence || '',
          example_translation: w.example_translation || '',
          is_primary: true,
        }] : [],
        order_index: index,
      }));

      sessionStorage.setItem('review_practice_words', JSON.stringify(wordData));
      sessionStorage.setItem('is_review_practice', 'true');
      // 复习前快照：记下这批词的 id 与当前掌握度，背完返回时对比，给"进步了多少"的正反馈
      sessionStorage.setItem('review_snapshot', JSON.stringify(
        list.map(w => ({ id: w.word_id, level: w.mastery_level }))
      ));
      navigate('/student/units/0/classify');
    } catch (error) {
      console.error('开始复习失败:', error);
    } finally {
      setStartingReview(false);
    }
  };

  const startDaily = () => {
    if (!daily || startingDaily || !daily.words?.length) return;
    setStartingDaily(true);
    startReviewSession(daily.words || [], navigate);
  };

  // 门槛和原来一样(毕业 / 熟练 / 一般 / 薄弱),只是对孩子换成不带「弱」字的说法
  const getMasteryBadge = (level: number, stage: number) => {
    if (stage >= 9) return { text: '已毕业', cls: 'eh-green' };
    if (level >= 4) return { text: '还记得', cls: 'eh-sky' };
    if (level >= 2) return { text: '有点模糊', cls: 'eh-yellow' };
    return { text: '快忘了', cls: 'eh-coral' };
  };

  // 今日待复习词分三档:读一次晋级表,单遍分组;已毕业(熟练答对过)的词从列表隐藏
  const tierGroups = useMemo(() => {
    const stageMap = readAllStages();
    const groups: Record<ReviewTier, ReviewWord[]> = { weak: [], medium: [], fluent: [] };
    for (const w of reviewWords) {
      const tier = tierOfWord(w, stageMap);
      if (tier === 'graduated') continue;  // 毕业的不再出现在今日复习
      groups[tier].push(w);
    }
    return groups;
  }, [reviewWords]);

  // 「今天这一份」里每个词挂哪一档(只用来显示小标签)
  const dailyTiers = useMemo(() => {
    const stageMap = readAllStages();
    const map = new Map<number, ReviewTier | 'graduated'>();
    for (const w of daily?.words || []) map.set(w.word_id, tierOfWord(w, stageMap));
    return map;
  }, [daily]);

  const due = !!stats && stats.due_today > 0;
  const neverLearned = !!stats && stats.total_learned === 0;
  // 用去重后的实际待复习词数(reviewWords 已按拼写去重),与下方三档卡片口径一致
  const dueTotal = reviewWords.length || (progress?.review_due_today ?? stats?.due_today ?? 0);
  const batch = Math.min(REVIEW_BATCH, dueTotal);

  // 回车 = 这一屏的主按钮(弹层开着、焦点在按钮 / 输入框上时不接管,避免按一下开两次)
  const primaryRef = useRef<() => void>(() => {});
  primaryRef.current = () => {
    if (loadError) { void loadData(); return; }
    if (hasDaily && daily && !daily.completed) { startDaily(); return; }
    if (!hasDaily && due) { void handleStartReview(); }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing || showRules || loading) return;
      const t = e.target as HTMLElement | null;
      if (t && t.closest('button, a, input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      primaryRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showRules, loading]);

  const speak = (w: ReviewWord) => { void playAudio(w.word, 1, w.word_id); };

  const header = (
    <>
      <header className="eh-rv-head">
        <button type="button" className="eh-icon-btn" onClick={() => goBack()} aria-label="返回"><EhIcon name="back" /></button>
        <img className="eh-headart" src="/eh/art/pg-memory.webp" alt="" />
        <h1 className="eh-h1 eh-grow">今日复习</h1>
        <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => setShowRules(true)}>复习规则</button>
      </header>
      {/* 手机上把「是谁」放在最上面(家长拍照时一眼知道是谁);电脑上在右边那一栏 */}
      <div className="eh-rv-who-m eh-hide-d"><StudentWho size="sm" /></div>
    </>
  );

  if (loading) {
    return (
      <div className="eh-root eh-app">
        <main className="eh-page eh-rv" aria-busy="true" aria-label="正在取今天的复习">
          {header}
          <div className="eh-split">
            <div>
              <div className="eh-skel eh-rv-skel-slab" />
              <div className="eh-skel eh-mt-12" style={{ height: 64 }} />
              <div className="eh-skel eh-mt-24" style={{ height: 220 }} />
            </div>
            <aside className="eh-side eh-hide-m">
              <div className="eh-skel" style={{ height: 140 }} />
              <div className="eh-skel eh-mt-12" style={{ height: 160 }} />
            </aside>
          </div>
          <p className="eh-t-sm eh-muted eh-center eh-mt-16">正在取今天的复习…</p>
        </main>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="eh-root eh-app">
        <main className="eh-page eh-rv">
          {header}
          <section className="eh-card eh-rv-state">
            <EhState
              kind="error"
              title="复习计划没加载出来"
              desc={<>不是复习完了,是没取到数据({loadError})。今天这一份还在,再试一次。</>}
              action={<button type="button" className="eh-btn eh-btn-primary eh-rv-state-btn" onClick={() => { void loadData(); }}>重新加载</button>}
            />
          </section>
        </main>
      </div>
    );
  }

  const dailyWords = daily?.words || [];
  const dailyShown = showDailyAll ? dailyWords : dailyWords.slice(0, DAILY_PREVIEW);
  const dailyPct = daily && daily.total > 0 ? Math.round((daily.done / daily.total) * 100) : 0;
  const todayTotal = progress ? progress.review_done_today + progress.review_due_today : 0;
  const todayPct = todayTotal > 0 && progress ? Math.round((progress.review_done_today / todayTotal) * 100) : 0;

  // ===== 上面那一大块(只回答「今天还要复习几个、点哪里开始」) =====
  let slab: React.ReactNode = null;
  if (hasDaily && daily) {
    slab = daily.completed ? (
      <section className="eh-slab eh-green eh-rv-slab eh-fade">
        <img className="eh-mascot eh-rv-mascot" src="/eh/art/result-review-great.webp" alt="" />
        <h2 className="eh-h1 eh-rv-title">今天这一份做完了</h2>
        <div className="eh-rv-share">
          <span className="eh-rv-big eh-num">{daily.total}</span>
          <span className="eh-rv-of">个都复习过了</span>
        </div>
        <div className="eh-bar eh-on-color eh-mt-12 eh-rv-narrow"><i style={{ width: '100%' }} /></div>
        <p className="eh-muted-on eh-t-sm eh-mt-12 eh-rv-narrow">
          做完这一份就是今天完成了。明天会给你挑新的一份{stats?.due_tomorrow ? `,明天有 ${stats.due_tomorrow} 个到复习的时候` : ''}。
        </p>
      </section>
    ) : (
      <section className="eh-slab eh-green eh-rv-slab eh-fade">
        <img className="eh-mascot eh-rv-mascot" src="/eh/art/review.webp" alt="" />
        <h2 className="eh-h1 eh-rv-title">今天这一份</h2>
        <div className="eh-rv-share">
          <span className="eh-rv-big eh-num">{daily.remaining}</span>
          <span className="eh-rv-of">个还没复习 · 一共 {daily.total} 个</span>
        </div>
        <div className="eh-bar eh-on-color eh-mt-12 eh-rv-narrow" role="progressbar" aria-valuemin={0} aria-valuemax={daily.total} aria-valuenow={daily.done} aria-label="今天这一份做了几个">
          <i style={{ width: `${dailyPct}%` }} />
        </div>
        <p className="eh-muted-on eh-t-sm eh-mt-8 eh-rv-narrow">
          {daily.done > 0 ? `做了 ${daily.done} 个。` : ''}先复习最近学过、快要忘的,再捡回几个以前的。每天做完这一份就好。
        </p>
        <button
          type="button"
          className="eh-btn eh-btn-white eh-lg eh-mt-16 eh-rv-go"
          disabled={startingDaily || !daily.words?.length}
          onClick={startDaily}
        >
          {startingDaily ? '正在准备…' : daily.done > 0 ? `接着复习(还剩 ${daily.remaining} 个)` : `开始复习(${daily.remaining} 个)`}
          {!startingDaily && <span className="eh-kbd eh-hide-m eh-rv-kbd">↵</span>}
        </button>
      </section>
    );
  } else if (due) {
    // 今天这一份没取到(或今天没挑出来)时,退回原来的「先背 20 个」
    slab = (
      <section className="eh-slab eh-green eh-rv-slab eh-fade">
        <img className="eh-mascot eh-rv-mascot" src="/eh/art/review.webp" alt="" />
        <h2 className="eh-h1 eh-rv-title">今天要复习</h2>
        <div className="eh-rv-share">
          <span className="eh-rv-big eh-num">{batch}</span>
          <span className="eh-rv-of">个该回顾的词{dueTotal > batch ? ',背完自动出下一批' : ''}</span>
        </div>
        {progress && (progress.review_done_today > 0 || progress.review_due_today > 0) && (
          <>
            <div className="eh-bar eh-on-color eh-mt-12 eh-rv-narrow"><i style={{ width: `${todayPct}%` }} /></div>
            <p className="eh-muted-on eh-t-sm eh-mt-8 eh-rv-narrow">今天复习了 {progress.review_done_today} 个。先啃快忘了的,再确认还记得的。</p>
          </>
        )}
        <button
          type="button"
          className="eh-btn eh-btn-white eh-lg eh-mt-16 eh-rv-go"
          disabled={startingReview}
          onClick={() => { void handleStartReview(); }}
        >
          {startingReview ? '正在准备…' : `开始复习(${batch} 个)`}
          {!startingReview && <span className="eh-kbd eh-hide-m eh-rv-kbd">↵</span>}
        </button>
      </section>
    );
  } else if (!neverLearned) {
    slab = (
      <section className="eh-slab eh-green eh-rv-slab eh-fade">
        <img className="eh-mascot eh-rv-mascot" src="/eh/art/result-review-great.webp" alt="" />
        <h2 className="eh-h1 eh-rv-title">今天要复习的都做完了</h2>
        <div className="eh-rv-share">
          <span className="eh-rv-big eh-num">{progress?.review_done_today ?? 0}</span>
          <span className="eh-rv-of">个今天复习过了</span>
        </div>
        <p className="eh-muted-on eh-t-sm eh-mt-12 eh-rv-narrow">
          {stats?.due_tomorrow ? `明天有 ${stats.due_tomorrow} 个等你回顾。` : '继续保持节奏。'}
        </p>
      </section>
    );
  }

  const allPages = Math.ceil(reviewWords.length / REVIEW_PAGE_SIZE);
  const pagedWords = reviewWords.slice((reviewPage - 1) * REVIEW_PAGE_SIZE, reviewPage * REVIEW_PAGE_SIZE);

  return (
    <div className="eh-root eh-app">
      <main className="eh-page eh-rv">
        {header}

        {neverLearned ? (
          <section className="eh-card eh-rv-state eh-fade">
            <EhState
              kind="empty"
              title="还没开始学习"
              desc="学完新单词,到了该复习的时候,词会出现在这里。答对了隔得更久再考,答错了再练一遍,慢慢就背牢了。"
              action={<button type="button" className="eh-btn eh-btn-primary eh-rv-state-btn" onClick={() => navigate('/student/dashboard')}>去学新词</button>}
            />
          </section>
        ) : (
          <div className="eh-split">
            <div>
              {slab}

              {/* 背完回来: 刚复习了几个、几个记得更牢 */}
              {recap && (
                <section className="eh-card eh-rv-recap eh-mt-12 eh-fade" role="status">
                  <div className="eh-tile-ico eh-green" aria-hidden><img src="/eh/ico/star.webp" alt="" /></div>
                  <div className="eh-grow eh-t-sm">
                    <b>刚才复习了 {recap.done} 个</b>
                    {recap.promoted > 0 && <>,其中 {recap.promoted} 个记得更牢了</>}。
                    <span className="eh-muted">
                      {recap.promoted === recap.done ? '全对,下次会更晚再考。' : '答对的往后隔得更久才再考,答错的过一会儿再练一次。'}
                    </span>
                  </div>
                  <button type="button" className="eh-btn-text eh-rv-recap-x" onClick={() => setRecap(null)}>知道了</button>
                </section>
              )}

              {/* 这一份里还没复习的词 */}
              {hasDaily && daily && !daily.completed && dailyWords.length > 0 && (
                <section className="eh-section">
                  <div className="eh-section-head">
                    <h2 className="eh-h2">这份里还没复习的 {dailyWords.length} 个</h2>
                    <span className="eh-t-xs eh-muted">点喇叭先听一遍</span>
                  </div>
                  <div className="eh-card eh-list eh-rv-wl">
                    {dailyShown.map((w) => {
                      const tier = dailyTiers.get(w.word_id);
                      const meta = tier && tier !== 'graduated' ? TIER_META[tier] : null;
                      return (
                        <div className="eh-li" key={w.word_id}>
                          <div className="eh-grow">
                            <div className="eh-word eh-rv-w">{w.word}</div>
                            <div className="eh-meta eh-trunc">{posMeaning(w)}</div>
                          </div>
                          {meta && <span className={`eh-chip eh-${meta.tone}`}>{meta.chip}</span>}
                          <button type="button" className="eh-speak eh-sm" onClick={() => speak(w)} aria-label={`听 ${w.word}`}><EhIcon name="speaker" /></button>
                        </div>
                      );
                    })}
                    {dailyWords.length > DAILY_PREVIEW && (
                      <button type="button" className="eh-li eh-rv-more" onClick={() => setShowDailyAll((v) => !v)} aria-expanded={showDailyAll}>
                        <span className="eh-grow eh-t-sm eh-sb eh-muted">{showDailyAll ? '收起' : `看全部 ${dailyWords.length} 个`}</span>
                        <EhIcon name="chevron" className={`eh-rv-chev ${showDailyAll ? 'eh-rv-chev-up' : ''}`} />
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* 做完还想多复习: 按记得的程度分三组,各自开练 */}
              {due && (
                <section className="eh-section">
                  <div className="eh-section-head">
                    <h2 className="eh-h2">{hasDaily ? '做完还想多复习' : '按记得的程度挑着复习'}</h2>
                    {hasDaily && daily && !daily.completed && <span className="eh-t-xs eh-muted">先把今天这份做完</span>}
                  </div>
                  <div className="eh-rv-tiers">
                    {TIER_ORDER.map((t) => {
                      const meta = TIER_META[t];
                      const group = tierGroups[t];
                      const empty = group.length === 0;
                      return (
                        <button
                          type="button"
                          key={t}
                          className="eh-card eh-tap eh-rv-tier"
                          onClick={() => { if (!empty) void handleStartReview(group); }}
                          disabled={empty || startingReview}
                        >
                          <span className={`eh-tile-ico eh-${meta.tone}`} aria-hidden>{meta.emoji}</span>
                          <span className="eh-grow">
                            <span className="eh-h3 eh-rv-block">{meta.name}</span>
                            <span className="eh-t-sm eh-muted eh-rv-block">{empty ? '这组今天没有要复习的词' : meta.hint}</span>
                          </span>
                          {!empty && (
                            <span className="eh-btn eh-btn-ghost eh-sm eh-rv-tier-go" aria-hidden>
                              {group.length > REVIEW_BATCH ? `再背 ${REVIEW_BATCH} 个` : `复习这 ${group.length} 个`}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {hasDaily && (
                    <button
                      type="button"
                      className="eh-btn eh-btn-text eh-rv-anyway"
                      onClick={() => { void handleStartReview(); }}
                      disabled={startingReview}
                    >
                      {startingReview ? '正在准备…' : `不分组,再多复习 ${Math.min(REVIEW_BATCH, reviewWords.length)} 个`}
                    </button>
                  )}
                </section>
              )}

              {/* 到期的词都有哪些(收着,点开分页看) */}
              {reviewWords.length > 0 && (
                <section className="eh-section">
                  <div className="eh-card eh-rv-all">
                    <button
                      type="button"
                      className="eh-rv-all-head"
                      onClick={() => setShowWordList(!showWordList)}
                      aria-expanded={showWordList}
                    >
                      <span className="eh-tile-ico eh-sky" aria-hidden><img src="/eh/ico/clipboard.webp" alt="" /></span>
                      <span className="eh-grow">
                        <span className="eh-h3 eh-rv-block">到了复习时间的词</span>
                        <span className="eh-t-sm eh-muted eh-rv-block">想看看都有哪些,点开一页页翻</span>
                      </span>
                      <EhIcon name="chevron" className={`eh-rv-chev ${showWordList ? 'eh-rv-chev-up' : ''}`} />
                    </button>
                    {showWordList && (
                      <div className="eh-fade">
                        <div className="eh-list">
                          {pagedWords.map((word) => {
                            const badge = getMasteryBadge(word.mastery_level, word.review_stage);
                            return (
                              <div key={word.word_id} className="eh-li eh-rv-all-li">
                                <div className="eh-grow">
                                  <div className="eh-row eh-gap-8 eh-wrap">
                                    <span className="eh-word eh-rv-w">{word.word}</span>
                                    {word.phonetic && <EhIpaText ipa={word.phonetic} className="eh-t-sm" />}
                                  </div>
                                  {word.meaning && <div className="eh-meta">{posMeaning(word)}</div>}
                                </div>
                                <span className={`eh-chip ${badge.cls}`}>{badge.text}</span>
                              </div>
                            );
                          })}
                        </div>
                        {allPages > 1 && (
                          <div className="eh-rv-pager">
                            <button
                              type="button"
                              className="eh-btn eh-btn-ghost eh-sm"
                              onClick={() => setReviewPage(p => Math.max(1, p - 1))}
                              disabled={reviewPage <= 1}
                            >
                              上一页
                            </button>
                            <span className="eh-t-sm eh-muted"><b className="eh-num">{reviewPage}</b> / <span className="eh-num">{allPages}</span> 页</span>
                            <button
                              type="button"
                              className="eh-btn eh-btn-ghost eh-sm"
                              onClick={() => setReviewPage(p => Math.min(allPages, p + 1))}
                              disabled={reviewPage >= allPages}
                            >
                              下一页
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>

            <aside className="eh-side">
              <section className="eh-section">
                <div className="eh-card eh-pad">
                  <div className="eh-hide-m"><StudentWho /></div>
                  <div className="eh-rv-nums3">
                    <div><div className="eh-v eh-num">{stats?.total_learned ?? '—'}</div><div className="eh-k">学过的词</div></div>
                    <div><div className="eh-v eh-num eh-c-green">{stats?.total_mastered ?? '—'}</div><div className="eh-k">记住了</div></div>
                    <div><div className="eh-v eh-num eh-c-orange">{progress?.graduated_words ?? '—'}</div><div className="eh-k">已毕业</div></div>
                  </div>
                  <p className="eh-t-xs eh-muted eh-rv-foot">
                    今天复习了 <b className="eh-num">{progress?.review_done_today ?? 0}</b> 个
                    {stats ? <> · 保留率 <b className="eh-num">{stats.retention_rate}%</b></> : null}
                  </p>
                </div>
              </section>

              {/* 复习过 vs 没复习 的保持率对比——让孩子看到复习的回报(样本不足时后端返回 null,阈值只在后端一处) */}
              {stats?.retention_compare && (
                <section className="eh-section">
                  <div className="eh-card eh-pad eh-rv-retain">
                    <h2 className="eh-h3">复习有没有用?</h2>
                    <p className="eh-t-sm eh-muted eh-rv-p">一周前学的词,现在还记得多少:</p>
                    <div className="eh-rv-rb">
                      <span className="eh-sb">复习过的</span>
                      <div className="eh-bar eh-green"><i style={{ width: `${stats.retention_compare.reviewed.rate}%` }} /></div>
                      <span className="eh-num eh-c-green eh-rv-rv">{stats.retention_compare.reviewed.rate}%</span>
                    </div>
                    <div className="eh-rv-rb">
                      <span className="eh-sb">没复习的</span>
                      <div className="eh-bar eh-rv-bar-ink"><i style={{ width: `${stats.retention_compare.unreviewed.rate}%` }} /></div>
                      <span className="eh-num eh-rv-rv">{stats.retention_compare.unreviewed.rate}%</span>
                    </div>
                    <p className="eh-t-xs eh-muted eh-rv-p">
                      复习过的 {stats.retention_compare.reviewed.total} 个词 · 没复习的 {stats.retention_compare.unreviewed.total} 个词。每天做完一份,记住的就多一截。
                    </p>
                  </div>
                </section>
              )}
            </aside>
          </div>
        )}
      </main>

      {/* 复习规则(学生版) */}
      <EhSheet open={showRules} onClose={() => setShowRules(false)} title="复习是怎么安排的">
        <p className="eh-t-sm eh-muted eh-rv-p0">照着遗忘曲线排:刚学完忘得快,所以先隔得近,记住了再隔得远。</p>
        <div className="eh-rv-ladder" aria-label="复习间隔: 5 分钟、30 分钟、12 小时、1 天、2 天、4 天、7 天、15 天、30 天,然后毕业">
          {LADDER.map((s, i) => (
            <span key={s} className="eh-rv-step-wrap" aria-hidden>
              <span className="eh-rv-step">{s}</span>
              {i < LADDER.length - 1 && <i>›</i>}
            </span>
          ))}
          <span className="eh-rv-step-wrap" aria-hidden><i>›</i><span className="eh-rv-step eh-rv-step-end">🏆 已毕业</span></span>
        </div>
        <div className="eh-inset eh-mt-16">
          <div className="eh-rv-rule"><span className="eh-tile-ico eh-green" aria-hidden>✓</span><div className="eh-t-sm"><b>答对</b>:往上走一阶,下次隔得更久,越熟越少打扰你。</div></div>
          <div className="eh-rv-rule"><span className="eh-tile-ico eh-coral" aria-hidden>↩</span><div className="eh-t-sm"><b>答错</b>:退两阶,不会一下回到起点。</div></div>
          <div className="eh-rv-rule"><span className="eh-tile-ico eh-yellow" aria-hidden><img src="/eh/ico/trophy.webp" alt="" /></span><div className="eh-t-sm"><b>走完 9 阶就毕业</b>,之后每 30 天回来考一次,确认没忘。</div></div>
          <div className="eh-rv-rule"><span className="eh-tile-ico eh-sky" aria-hidden><img src="/eh/ico/box.webp" alt="" /></span><div className="eh-t-sm"><b>每天一份 20 个</b>:第一次打开时挑好,当天不变。先挑最近两周学过、快要忘的,再捡回几个以前的。做完这一份就是今天完成。</div></div>
          <div className="eh-rv-rule"><span className="eh-tile-ico eh-orange" aria-hidden><img src="/eh/ico/calendar.webp" alt="" /></span><div className="eh-t-sm"><b>没做完也不会丢</b>:剩下的词明天和明天到期的一起再排。</div></div>
        </div>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={() => setShowRules(false)}>知道了</button>
      </EhSheet>
    </div>
  );
};

export default MemoryCurve;
