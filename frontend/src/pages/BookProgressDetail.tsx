import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../api/client';
import useGoBack from '../hooks/useGoBack';
import EhTopbar from '../components/eh/EhTopbar';
import EhJacket from '../components/eh/EhJacket';
import EhState from '../components/eh/EhState';
import EhIcon from '../components/eh/EhIcon';
import '../styles/pages/book.css';

/**
 * 书的进度(2026-12 新设计,和「一本书」同一套样子,样式在 styles/pages/book.css)。
 * 接下来要学的先列 4 个、其余点开;学完的单元收起来,要复习再展开。数据、跳转照旧。
 */
interface UnitProgress {
  unit_id: number;
  unit_number: number;
  unit_name: string;
  word_count: number;
  completed_words: number;
  progress_percentage: number;
  has_progress: boolean;
  current_word_index: number;
  last_studied_at: string | null;
  learning_mode: string | null;
  is_completed: boolean;
}

interface BookProgress {
  book_id: number;
  book_name: string;
  grade_level?: string | null;
  volume?: string | null;
  unit_count: number;
  word_count: number;
  completed_words: number;
  progress_percentage: number;
  units: UnitProgress[];
}

const modeNames: Record<string, string> = {
  flashcard: '分类记忆',
  classify: '分类记忆',
  spelling: '拼写练习',
  fillblank: '单词填空',
  quiz: '选择练习',
  dictation: '听写练习',
  sentencefill: '句子填空',
  exam: '单元测试',
  handwriting: '纸笔听写',
};

// 单元名本身就以 Unit 开头(如「Unit 3: Smart Learning」)时不再重复拼一遍
const unitTitle = (unit: { unit_number: number; unit_name: string }) => (
  /^\s*unit\b/i.test(unit.unit_name) ? unit.unit_name : `Unit ${unit.unit_number} · ${unit.unit_name}`
);

const formatStudyTime = (value: string) => new Date(value).toLocaleDateString('zh-CN', {
  month: 'long',
  day: 'numeric',
});

export default function BookProgressDetail() {
  const { bookId } = useParams<{ bookId: string }>();
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<BookProgress | null>(null);
  const [error, setError] = useState('');
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const [showCompletedUnits, setShowCompletedUnits] = useState(false);

  const fetchProgress = async () => {
    try {
      setLoading(true);
      setError('');
      const token = localStorage.getItem('access_token');
      const data = await api.get(`/student/books/${bookId}/progress`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setProgress(data);
    } catch (requestError) {
      console.error('获取进度失败:', requestError);
      setError('教材进度暂时没有加载出来，请重试一次。');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchProgress();
  }, [bookId]);

  const nextUnit = useMemo(() => {
    if (!progress) return null;
    return progress.units.find((unit) => !unit.is_completed)
      ?? progress.units.at(-1)
      ?? null;
  }, [progress]);

  if (loading) {
    return (
      <div className="eh-root eh-bk">
        <EhTopbar title="正在取进度…" back={goBack} lined />
        <main className="eh-page eh-bk-page" aria-busy="true" aria-label="正在加载教材进度">
          <div className="eh-bk-grid">
            <div className="eh-bk-main">
              <div className="eh-skel eh-bk-skel-hero" />
              <div className="eh-skel eh-bk-skel-row" style={{ marginTop: 26 }} />
              <div className="eh-skel eh-bk-skel-row" />
              <div className="eh-skel eh-bk-skel-row" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!progress || error) {
    return (
      <div className="eh-root eh-bk">
        <EhTopbar title="教材进度" back={goBack} lined />
        <main className="eh-page eh-bk-page">
          <div className="eh-card eh-bk-state">
            <EhState
              kind="error"
              title="进度暂时没打开"
              desc={error || '没有找到这本教材的进度数据。'}
              action={<>
                <button type="button" className="eh-btn eh-btn-primary" onClick={() => void fetchProgress()}>重新加载</button>
                <button type="button" className="eh-btn eh-btn-text" onClick={() => goBack()}>返回书架</button>
              </>}
            />
          </div>
        </main>
      </div>
    );
  }

  const remainingWords = Math.max(progress.word_count - progress.completed_words, 0);
  const completedUnits = progress.units.filter((unit) => unit.is_completed).length;
  const upcomingUnits = progress.units.filter((unit) => !unit.is_completed);
  const completedUnitItems = progress.units.filter((unit) => unit.is_completed);
  const visibleUpcomingUnits = showAllUpcoming ? upcomingUnits : upcomingUnits.slice(0, 4);
  const done = progress.progress_percentage >= 100;

  const renderUnit = (unit: UnitProgress, index: number) => (
    <article
      key={unit.unit_id}
      className="eh-li eh-bk-prow eh-fade"
      style={{ animationDelay: `${Math.min(index * 0.035, 0.2)}s` }}
    >
      <span className={`eh-bk-uno ${unit.is_completed ? 'eh-bk-done' : unit.has_progress ? 'eh-bk-now' : ''}`} aria-label={unit.is_completed ? '已完成' : undefined}>
        {unit.is_completed ? '✓' : unit.unit_number}
      </span>
      <div className="eh-grow">
        <h3 className="eh-h3 eh-bk-uname">{unitTitle(unit)}</h3>
        <div className="eh-bk-prow-m">
          <span>{unit.completed_words}/{unit.word_count} 个单词</span>
          {unit.last_studied_at && <span>{formatStudyTime(unit.last_studied_at)}学习过</span>}
          {unit.learning_mode && <span>上次：{modeNames[unit.learning_mode] || '学习练习'}</span>}
        </div>
        <div className="eh-bk-ubar">
          <span className={`eh-bar eh-thin ${unit.is_completed ? 'eh-green' : ''}`}><i style={{ width: `${Math.min(100, unit.progress_percentage)}%` }} /></span>
          <span className="eh-num">{unit.progress_percentage.toFixed(0)}%</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => navigate(`/student/units/${unit.unit_id}/classify`)}
        className="eh-btn eh-btn-ghost eh-sm eh-bk-prow-act"
      >
        {unit.is_completed ? '再次复习' : unit.has_progress ? '继续学习' : '开始学习'}
      </button>
    </article>
  );

  const stats = (
    <div className="eh-stat3" aria-label="教材进度概览">
      <div className="eh-stat"><div className="eh-v eh-c-orange">{progress.completed_words}</div><div className="eh-k">已学单词</div></div>
      <div className="eh-stat"><div className="eh-v">{progress.word_count}</div><div className="eh-k">全部单词</div></div>
      <div className="eh-stat"><div className="eh-v">{completedUnits}<span className="eh-bk-of">/{progress.unit_count}</span></div><div className="eh-k">完成单元</div></div>
    </div>
  );

  return (
    <div className="eh-root eh-bk">
      <EhTopbar title={progress.book_name} sub="学习进度" back={goBack} lined />
      <main className="eh-page eh-bk-page">
        <div className="eh-bk-grid">
          <div className="eh-bk-main">
            <section className="eh-card eh-bk-prog-hero" aria-label="整本进度">
              <div className="eh-bk-cover">
                <EhJacket
                  book={{ name: progress.book_name, grade_level: progress.grade_level, volume: progress.volume }}
                  progress={progress.progress_percentage}
                  reading={!done}
                />
              </div>
              <div className="eh-bk-info">
                <div className="eh-bk-pctrow">
                  <span className={`eh-bk-pct ${done ? 'eh-c-green' : 'eh-c-orange'}`}>{progress.progress_percentage.toFixed(0)}%</span>
                  <span className="eh-t-sm eh-muted eh-b">{done ? '整本教材已经完成' : '继续保持，今天再前进一步'}</span>
                </div>
                <div className={`eh-bar ${done ? 'eh-green' : ''} eh-mt-8`}><i style={{ width: `${Math.min(100, progress.progress_percentage)}%` }} /></div>
                <p className="eh-bk-pace">
                  {remainingWords > 0
                    ? <>还剩 <b>{remainingWords}</b> 个单词。先完成下一小段，不用一次学完。</>
                    : '所有单词都已完成，可以回到单元里复习和巩固。'}
                </p>
              </div>
              {nextUnit && (
                <button
                  type="button"
                  onClick={() => navigate(`/student/units/${nextUnit.unit_id}/classify`)}
                  className={`eh-btn ${nextUnit.is_completed ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-bk-cta`}
                >
                  <EhIcon name="play" size={18} />
                  <span className="eh-trunc">{nextUnit.is_completed ? '复习最后单元' : nextUnit.has_progress ? '继续下一单元' : '开始下一单元'}</span>
                </button>
              )}
            </section>

            <div className="eh-bk-prog-stats eh-hide-d">{stats}</div>

            <section className="eh-section" aria-labelledby="unit-progress-title">
              <div className="eh-section-head">
                <h2 id="unit-progress-title" className="eh-h2">单元进度</h2>
              </div>

              {progress.units.length === 0 ? (
                <div className="eh-card">
                  <EhState kind="empty" title="这本教材还没有单元" desc="老师添加单元后会显示在这里。" />
                </div>
              ) : (
                <>
                  {upcomingUnits.length > 0 && (
                    <section aria-labelledby="upcoming-unit-title">
                      <div className="eh-section-head">
                        <h3 id="upcoming-unit-title" className="eh-h3 eh-muted">接下来学习</h3>
                        <span className="eh-t-xs eh-muted">{upcomingUnits.length} 个单元</span>
                      </div>
                      <div className="eh-card eh-list">
                        {visibleUpcomingUnits.map(renderUnit)}
                      </div>
                      {upcomingUnits.length > 4 && (
                        <button
                          type="button"
                          onClick={() => setShowAllUpcoming((visible) => !visible)}
                          aria-expanded={showAllUpcoming}
                          className="eh-btn eh-btn-text eh-bk-more"
                        >
                          {showAllUpcoming ? '收起后续单元' : `查看其余 ${upcomingUnits.length - 4} 个单元`}
                        </button>
                      )}
                    </section>
                  )}

                  {completedUnitItems.length > 0 && (
                    <section aria-labelledby="completed-unit-title" className="eh-mt-16">
                      <button
                        type="button"
                        onClick={() => setShowCompletedUnits((visible) => !visible)}
                        aria-expanded={showCompletedUnits}
                        className="eh-bk-fold"
                      >
                        <span>
                          <b id="completed-unit-title">已完成 {completedUnitItems.length} 个单元</b>
                          <small>需要复习时再展开</small>
                        </span>
                        <EhIcon name="chevron" />
                      </button>
                      {showCompletedUnits && (
                        <div className="eh-card eh-list eh-mt-12 eh-fade">
                          {completedUnitItems.map((unit, index) => renderUnit(unit, visibleUpcomingUnits.length + index))}
                        </div>
                      )}
                    </section>
                  )}
                </>
              )}
            </section>
          </div>

          <aside className="eh-bk-side eh-hide-m">
            <section className="eh-section">
              <div className="eh-section-head"><h2 className="eh-h2">这本书</h2></div>
              {stats}
              <div className="eh-bk-links">
                <button type="button" className="eh-btn eh-btn-ghost eh-block" onClick={() => navigate(`/student/books/${progress.book_id}/units`)}>
                  看每个单元的练法
                </button>
              </div>
            </section>
          </aside>
        </div>
        <button type="button" className="eh-btn eh-btn-text eh-block eh-hide-d eh-mt-16" onClick={() => navigate(`/student/books/${progress.book_id}/units`)}>
          看每个单元的练法
        </button>
      </main>
    </div>
  );
}
