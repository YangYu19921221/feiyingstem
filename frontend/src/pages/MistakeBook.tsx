import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import {
  getMistakeBookStats,
  getMistakeWords,
  getChallengeReviewDue,
  getChallengeLevels,
  type MistakeWordDetail,
  type MistakeBookStats,
} from '../api/mistakeBook';
import ColoredWord from '../components/ColoredWord';
import { toast } from '../components/Toast';
import { getTutorStatus } from '../api/tutor';
import WordPictureButton from '../components/tutor/WordPictureButton';
import { useAudio } from '../hooks/useAudio';
import { posMeaningParts } from '../utils/wordMeaning';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import { EhIpaText, StudentWho } from '../components/review/ReviewBits';
import '../styles/pages/mistakes.css';

const PAGE_SIZE = 20;

// 和分类记忆同一套叫法: 陌生(掌握度 0)/ 夹生(≤2)/ 差一点(其余);攻克了 = 已掌握
const categoryOf = (word: MistakeWordDetail) => (
  word.is_resolved ? { label: '攻克了', cls: 'eh-green' }
    : word.mastery_level === 0 ? { label: '陌生', cls: 'eh-coral' }
    : word.mastery_level <= 2 ? { label: '夹生', cls: 'eh-yellow' }
    : { label: '差一点', cls: 'eh-sky' }
);

const shortDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};

const MistakeBook = () => {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const { playAudio } = useAudio();
  // 学习助手开放了才显示「问小鹰老师」
  const [tutorOn, setTutorOn] = useState(false);
  const [pictureOn, setPictureOn] = useState(false);
  useEffect(() => {
    getTutorStatus().then((st) => { setTutorOn(st.enabled); setPictureOn(st.enabled && st.picture_enabled); })
      .catch(() => setTutorOn(false));
  }, []);
  const location = useLocation();

  const [stats, setStats] = useState<MistakeBookStats | null>(null);
  const [mistakeWords, setMistakeWords] = useState<MistakeWordDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [reviewDueCount, setReviewDueCount] = useState(0);
  const [challengeSummary, setChallengeSummary] = useState<{ totalLevels: number; totalUnresolved: number } | null>(null);
  const [starting, setStarting] = useState(false);

  // 刷新统计数据（返回页面时调用）
  const refreshStats = useCallback(() => {
    getMistakeBookStats().then(setStats).catch(() => {});
    getChallengeReviewDue().then(d => setReviewDueCount(d.due_count)).catch(() => {});
    getChallengeLevels()
      .then(d => setChallengeSummary({ totalLevels: d.total_levels, totalUnresolved: d.total_unresolved }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshStats();
  }, [refreshStats, showResolved, location.key]);

  // 从练习/闯关页返回时自动刷新（页面重新可见时触发）
  useEffect(() => {
    const onVisible = () => { if (!document.hidden) refreshStats(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshStats]);

  // SPA 内从闯关页 goBack() 回来时，location.key 会变 → 刷新词列表（也负责首次挂载加载）
  useEffect(() => {
    loadWords(currentPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  // 筛选切换时重置到第1页。跳过首次挂载，避免和上面的 location.key effect 重复请求最重的查询
  const didMountFilter = useRef(false);
  useEffect(() => {
    if (!didMountFilter.current) {
      didMountFilter.current = true;
      return;
    }
    setCurrentPage(1);
    loadWords(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResolved]);

  // 切换筛选或翻页时，晚到的旧请求不能再替换列表或结束新请求的加载态。
  const listSeq = useRef(0);
  const loadWords = async (page: number) => {
    const seq = ++listSeq.current;
    try {
      setLoading(true);
      setLoadError('');
      // 词列表改为展示分类学习中的夹生/陌生词
      const data = await getMistakeWords(!showResolved, undefined, page, PAGE_SIZE, 'classify');
      if (seq !== listSeq.current) return;
      setMistakeWords(data.items || []);
      setTotalPages(data.total_pages);
      setTotalCount(data.total);
      setCurrentPage(data.page);
    } catch (error) {
      if (seq !== listSeq.current) return;
      console.error('加载错题集失败:', error);
      setLoadError('错题列表暂时没有加载出来，请检查网络后重试。');
    } finally {
      if (seq === listSeq.current) setLoading(false);
    }
  };

  const listTop = useRef<HTMLDivElement>(null);
  const handlePageChange = (page: number) => {
    if (page < 1 || page > totalPages) return;
    loadWords(page);
    // 翻页后回到列表开头(不是整页最上面: 上面那张大卡不用再看一遍)
    const top = listTop.current ? listTop.current.getBoundingClientRect().top + window.scrollY - 12 : 0;
    window.scrollTo({ top, behavior: 'smooth' });
  };

  // 分页页码（含省略号）
  const paginationPages = useMemo(() => {
    const pages: (number | 'dots')[] = [];
    const nums = Array.from({ length: totalPages }, (_, i) => i + 1)
      .filter(p => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 2);
    nums.forEach((p, i) => {
      if (i > 0 && p - nums[i - 1] > 1) pages.push('dots');
      pages.push(p);
    });
    return pages;
  }, [currentPage, totalPages]);

  const handleStartPractice = async () => {
    if (starting) return;
    setStarting(true);
    try {
      // 获取分类学习中未掌握的词（夹生+陌生）
      const data = await getMistakeWords(true, undefined, 1, 50, 'classify');

      if (!data.items || data.items.length === 0) {
        toast.info('没有分类学习中待攻克的词，先去做分类记忆法学习吧！');
        return;
      }

      // 转换为 WordClassifyLearning 需要的 WordData 格式
      const words = data.items.map(w => ({
        id: w.word_id,
        word: w.word,
        phonetic: w.phonetic,
        syllables: w.syllables,
        difficulty: 3,
        audio_url: null,
        image_url: null,
        order_index: 0,
        meaning: w.meaning,
        part_of_speech: w.part_of_speech,
        example_sentence: null,
        example_translation: null,
      }));

      // 走分类记忆法流程复习这些词
      sessionStorage.setItem('mistake_practice_words', JSON.stringify(words));
      sessionStorage.setItem('is_mistake_practice', 'true');
      navigate('/student/units/0/classify');
    } catch (error) {
      console.error('开始练习失败:', error);
      toast.error('开始练习失败,请重试');
    } finally {
      setStarting(false);
    }
  };

  const toConquer = stats?.classify_mistakes || 0;
  const canPractice = !!stats && toConquer > 0;

  // 回车 = 「先攻克」(焦点在按钮 / 输入框上时不接管,避免按一下开两次)
  const startRef = useRef(handleStartPractice);
  startRef.current = handleStartPractice;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing || !canPractice) return;
      const t = e.target as HTMLElement | null;
      if (t && t.closest('button, a, input, textarea, select, [role="dialog"]')) return;
      if (document.querySelector('.eh-scrim')) return;
      e.preventDefault();
      void startRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canPractice]);

  return (
    <div className="eh-root eh-app">
      <main className="eh-page eh-mk">
        <header className="eh-mk-head">
          <button type="button" className="eh-icon-btn" onClick={() => goBack()} aria-label="返回"><EhIcon name="back" /></button>
          <h1 className="eh-h1 eh-grow">错题本</h1>
          {/* 是谁(家长拍照时一眼知道是谁) */}
          <div className="eh-mk-who"><StudentWho size="sm" showDate={false} /></div>
        </header>

        {/* 上面这张卡只回答: 还有几个要攻克、先点哪个 */}
        <section className="eh-card eh-mk-top" aria-busy={!stats}>
          <div className="eh-mk-top-txt">
            {!stats ? (
              <>
                <div className="eh-skel" style={{ height: 40, width: '70%' }} />
                <div className="eh-skel eh-mt-8" style={{ height: 14, width: '55%' }} />
                <p className="eh-t-xs eh-muted eh-mt-8">正在整理你的错题,数据多的时候要几秒钟…</p>
              </>
            ) : toConquer > 0 ? (
              <>
                <div className="eh-mk-big"><span className="eh-num">{toConquer}</span><span className="eh-mk-big-u"> 个待攻克</span></div>
                <div className="eh-mk-stats eh-t-sm eh-muted eh-mt-8">
                  <span>一共错过 <b className="eh-num">{stats.total_mistakes}</b> 个</span>
                  <span>已经攻克 <b className="eh-num eh-c-green">{stats.resolved_mistakes}</b> 个</span>
                  <span>今天练了 <b className="eh-num">{stats.today_practice_count}</b> 个</span>
                </div>
              </>
            ) : (
              <>
                <h2 className="eh-h2">{stats.total_mistakes ? '暂时没有要攻克的词' : '还没有错题记录'}</h2>
                <p className="eh-t-sm eh-muted eh-mk-p">
                  {stats.total_mistakes
                    ? `一共错过 ${stats.total_mistakes} 个,已经攻克 ${stats.resolved_mistakes} 个。保持下去,多做练习就好。`
                    : '开始学习后,答错的单词会自动收录在这里。'}
                </p>
              </>
            )}
          </div>
          <img className="eh-mk-top-art" src="/eh/art/mistakes.webp" alt="" />
          {reviewDueCount > 0 && (
            <button type="button" className="eh-mk-due" onClick={() => navigate('/student/mistake-challenge')}>
              <span aria-hidden>⏰</span>
              <span className="eh-grow"><b className="eh-num">{reviewDueCount}</b> 个错词到了复习时间,现在去闯关记得最牢</span>
              <EhIcon name="chevron" className="eh-mk-due-chev" />
            </button>
          )}
          <div className="eh-mk-acts">
            <button
              type="button"
              className="eh-btn eh-btn-primary eh-block"
              onClick={() => { void handleStartPractice(); }}
              disabled={!canPractice || starting}
            >
              {starting ? '正在准备…' : canPractice ? `先攻克 ${Math.min(50, toConquer)} 个` : '没有要攻克的词'}
              {canPractice && !starting && <span className="eh-kbd eh-mk-fine">↵</span>}
            </button>
            {/* 闯关模式 */}
            {challengeSummary && challengeSummary.totalLevels > 0 && (
              <button type="button" className="eh-btn eh-btn-ghost eh-block eh-mk-challenge" onClick={() => navigate('/student/mistake-challenge')}>
                <span>错题闯关</span>
                <span className="eh-t-sm">{challengeSummary.totalUnresolved} 词 / {challengeSummary.totalLevels} 关</span>
              </button>
            )}
          </div>
        </section>

        {/* 错题列表 */}
        <section className="eh-section" ref={listTop} aria-busy={loading}>
          <div className="eh-mk-tabs-row">
            <div className="eh-pill-tabs eh-mk-tabs" role="tablist" aria-label="看哪些词">
              <button type="button" role="tab" aria-selected={!showResolved} className={!showResolved ? 'eh-on' : ''} onClick={() => setShowResolved(false)}>待攻克</button>
              <button type="button" role="tab" aria-selected={showResolved} className={showResolved ? 'eh-on' : ''} onClick={() => setShowResolved(true)}>全部(含已攻克)</button>
            </div>
            {!loading && !loadError && totalCount > 0 && <span className="eh-t-xs eh-muted">共 <b className="eh-num">{totalCount}</b> 个</span>}
          </div>

          {loading ? (
            <div role="status" aria-label="正在加载错题列表">
              <div className="eh-mk-words">
                {[0, 1, 2, 3].map((item) => (
                  <div key={item} className="eh-card eh-mk-wc">
                    <div className="eh-skel" style={{ height: 28, width: '50%' }} />
                    <div className="eh-skel" style={{ height: 16, width: '30%' }} />
                    <div className="eh-skel" style={{ height: 38 }} />
                    <div className="eh-skel" style={{ height: 40 }} />
                  </div>
                ))}
              </div>
              <p className="eh-t-sm eh-muted eh-center eh-mt-12">错题较多时,整理可能需要十几秒…</p>
            </div>
          ) : loadError ? (
            <div className="eh-card eh-mk-state">
              <EhState
                kind="error"
                title="错题本没加载出来"
                desc={<>不是没有错题,{loadError}你的错题都在。</>}
                action={<button type="button" className="eh-btn eh-btn-primary eh-mk-state-btn" onClick={() => loadWords(currentPage)}>重新加载</button>}
              />
            </div>
          ) : mistakeWords.length === 0 ? (
            <div className="eh-card eh-mk-state">
              {showResolved ? (
                <EhState kind="empty" art="/eh/art/em-mistakes-clear.webp" title="还没有错题记录" desc="开始学习后,答错的单词会自动收录在这里。" />
              ) : (
                <EhState
                  kind="empty"
                  art="/eh/art/em-mistakes-clear.webp"
                  title="没有要攻克的错题了"
                  desc={stats?.resolved_mistakes ? `错过的词你都拿下了,一共攻克了 ${stats.resolved_mistakes} 个。新的错题会自己出现在这里。` : '新的错题会自己出现在这里。'}
                  action={<button type="button" className="eh-btn-text" onClick={() => setShowResolved(true)}>看全部(含已攻克)</button>}
                />
              )}
            </div>
          ) : (
            <>
              <div className="eh-mk-words">
                {mistakeWords.map((word) => {
                  const cat = categoryOf(word);
                  const pm = posMeaningParts(word);
                  const tries = word.correct_count + word.wrong_count;
                  const rate = tries > 0 ? Math.round((word.correct_count / tries) * 100) : 0;
                  return (
                    <article key={word.word_id} className={`eh-card eh-mk-wc eh-fade ${word.is_resolved ? 'eh-mk-wc-done' : ''}`}>
                      <div className="eh-row eh-gap-8">
                        <ColoredWord word={word.word} syllables={word.syllables} className="eh-word eh-mk-w" />
                        <button type="button" className="eh-speak eh-sm" onClick={() => { void playAudio(word.word, 1, word.word_id); }} aria-label={`听 ${word.word}`}>
                          <EhIcon name="speaker" />
                        </button>
                      </div>
                      <div className="eh-row eh-between eh-gap-8">
                        <div className="eh-grow">{word.phonetic && <EhIpaText ipa={word.phonetic} className="eh-t-sm" />}</div>
                        <span className={`eh-chip ${cat.cls}`}>{cat.label}</span>
                      </div>
                      <div className="eh-mk-mean">
                        {pm.pos && <span className="eh-mk-pos">{pm.pos}</span>}{pm.text || word.meaning}
                      </div>
                      <div className="eh-mk-facts">
                        <span>分类时错了 <b className="eh-num">{word.total_mistakes}</b> 次</span>
                        <span className="eh-mk-meter" role="img" aria-label={`掌握度 ${word.mastery_level}/5`}>
                          {[0, 1, 2, 3, 4].map((level) => <i key={level} className={level < word.mastery_level ? 'eh-on' : ''} />)}
                        </span>
                        <span>答对 <b className="eh-num">{rate}%</b></span>
                        {word.last_mistake_at && <span>最近 {shortDate(word.last_mistake_at)}</span>}
                      </div>
                      {(tutorOn || pictureOn) && (
                        <div className="eh-mk-wacts">
                          {tutorOn && (
                            <button
                              type="button"
                              className="eh-btn eh-btn-ghost eh-sm eh-mk-act"
                              onClick={() => navigate('/student/tutor', { state: { q: `${word.word} 这个词我老是错,怎么记住它?` } })}
                            >
                              <span className="eh-avatar eh-mk-tav"><img src="/tutor-avatar.jpg" alt="" /></span>
                              问小鹰老师怎么记
                            </button>
                          )}
                          {pictureOn && <WordPictureButton wordId={word.word_id} word={word.word} />}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* 分页 */}
              {totalPages > 1 && (
                <div className="eh-mk-pager" role="navigation" aria-label="翻页">
                  <button
                    type="button"
                    className="eh-btn eh-btn-ghost eh-sm"
                    onClick={() => handlePageChange(currentPage - 1)}
                    disabled={currentPage <= 1}
                  >
                    上一页
                  </button>
                  <span className="eh-mk-pages eh-hide-m">
                    {paginationPages.map((p, i) =>
                      p === 'dots' ? (
                        <span key={`dots-${i}`} className="eh-mk-dots" aria-hidden>…</span>
                      ) : (
                        <button
                          type="button"
                          key={p}
                          onClick={() => handlePageChange(p)}
                          className={`eh-mk-pnum eh-num ${p === currentPage ? 'eh-on' : ''}`}
                          aria-current={p === currentPage ? 'page' : undefined}
                          aria-label={`第 ${p} 页`}
                        >
                          {p}
                        </button>
                      )
                    )}
                  </span>
                  <span className="eh-t-sm eh-muted eh-hide-d"><b className="eh-num">{currentPage}</b> / <span className="eh-num">{totalPages}</span> 页</span>
                  <button
                    type="button"
                    className="eh-btn eh-btn-ghost eh-sm"
                    onClick={() => handlePageChange(currentPage + 1)}
                    disabled={currentPage >= totalPages}
                  >
                    下一页
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
};

export default MistakeBook;
