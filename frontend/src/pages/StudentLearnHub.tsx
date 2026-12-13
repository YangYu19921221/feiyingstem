import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Reorder } from 'framer-motion';
import { getStudentBooks, type StudentBook } from '../api/progress';
import { getMistakeBookStats } from '../api/mistakeBook';
import { getDailyReview, type DailyReview } from '../api/dailyReview';
import { getTutorStatus, type TutorStatus } from '../api/tutor';
import { getQuizStatus, type QuizStatus } from '../api/paperBank';
import { listMyExams } from '../api/schoolExam';
import api from '../api/client';
import EhIcon from '../components/eh/EhIcon';
import EhJacket from '../components/eh/EhJacket';
import EhState from '../components/eh/EhState';
import '../styles/pages/hubs.css';

/**
 * 学习 tab(2026-12 新设计): 接着学 → 我的书架 → 今日复习 / 错题本 → 按「想练什么」分组的专项练习。
 * 原来首页下半截的书架、学习工具格、音标卡都挪到这里;书架的排序(localStorage bookshelf_order)、搜索、
 * 按版本筛、没开通的书点了去兑换,全部照旧。学校没开的模块整行不出现。
 */
const ORDER_KEY = 'bookshelf_order';
const SHELF_PREVIEW = 12;

type Mod = { key: string; title: string; desc: string; route: string; thumb: string; contain?: boolean; tone?: string; note?: string; noteTone?: string };

export default function StudentLearnHub() {
  const navigate = useNavigate();
  const [books, setBooks] = useState<StudentBook[] | null>(null);
  const [booksError, setBooksError] = useState(false);
  const [review, setReview] = useState<DailyReview | null>(null);
  const [mistakes, setMistakes] = useState<number | null>(null);
  const [tutor, setTutor] = useState<TutorStatus | null>(null);
  const [quiz, setQuiz] = useState<QuizStatus | null>(null);
  const [exams, setExams] = useState<{ n: number; todo: number } | null>(null);
  const [online, setOnline] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [series, setSeries] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [ordering, setOrdering] = useState(false);
  // 书架顺序: 孩子拖过的顺序存在这台设备上(和原来首页同一个键)
  const [order, setOrder] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem(ORDER_KEY) || '[]'); } catch { return []; }
  });

  const loadBooks = () => {
    setBooksError(false);
    getStudentBooks().then(setBooks).catch(() => setBooksError(true));
  };
  useEffect(() => {
    getStudentBooks().then(setBooks).catch(() => setBooksError(true));
    getDailyReview().then(setReview).catch(() => setReview(null));
    getMistakeBookStats().then((s) => setMistakes(s.unresolved_mistakes)).catch(() => setMistakes(null));
    getTutorStatus().then(setTutor).catch(() => setTutor(null));
    getQuizStatus().then(setQuiz).catch(() => setQuiz(null));
    listMyExams().then((r) => setExams(r.enabled ? { n: r.items.length, todo: r.items.filter((e) => e.can_upload && !e.sheet).length } : null))
      .catch(() => setExams(null));
    api.get<{ online_users: number }>('/competition/online-users', { params: { season_id: 1 } })
      .then((r) => setOnline(r.online_users)).catch(() => setOnline(null));
  }, []);

  const owned = useMemo(() => (books || []).filter((b) => b.owned), [books]);
  const unowned = useMemo(() => (books || []).filter((b) => !b.owned), [books]);
  const sorted = useMemo(() => {
    if (!order.length) return owned;
    const idx = new Map(order.map((id, i) => [id, i]));
    return [...owned].sort((x, y) => (idx.get(x.id) ?? Infinity) - (idx.get(y.id) ?? Infinity));
  }, [owned, order]);
  const onReorder = (list: StudentBook[]) => {
    const ids = list.map((b) => b.id);
    setOrder(ids);
    localStorage.setItem(ORDER_KEY, JSON.stringify(ids));
  };


  const seriesOptions = useMemo(() => {
    const s = new Set<string>();
    sorted.forEach((b) => { if (b.series) s.add(b.series); });
    return Array.from(s);
  }, [sorted]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sorted.filter((b) => (!series || b.series === series) && (!q || b.name.toLowerCase().includes(q)));
  }, [sorted, query, series]);
  const filtering = Boolean(query.trim() || series);
  const shown = filtering || showAll ? filtered : filtered.slice(0, SHELF_PREVIEW);
  const resume = useMemo(() => sorted.find((b) => b.progress_percentage > 0 && b.progress_percentage < 100) || null, [sorted]);

  const open = (b: StudentBook) => navigate(`/student/books/${b.id}/units`);

  const groups: Array<{ title: string; mods: Mod[] }> = [
    {
      title: '练耳朵和嘴',
      mods: [
        { key: 'phonetics', title: '音标', desc: '看视频 · 读音标 · 写音标 · 听力', route: '/student/phonetics', thumb: '/eh/art/hub-phonetics.jpg' },
        { key: 'sentences', title: '句子背诵', desc: '听读 → 排句子 → 开口背 → 默写', route: '/student/sentences', thumb: '/eh/art/hub-sentence.jpg' },
      ],
    },
    {
      title: '练读和写',
      mods: [
        { key: 'reading', title: '阅读理解', desc: '读一篇小短文,答几道题', route: '/student/reading', thumb: '/eh/art/hub-reading.jpg' },
        { key: 'picbook', title: '绘本', desc: '看图听故事,读到哪里哪里亮', route: '/student/picture-book', thumb: '/eh/art/em-reading.webp', contain: true, tone: 'var(--yellow-soft)' },
        { key: 'handwriting', title: '纸笔听写', desc: '纸上写、拍照,小鹰老师来批', route: '/student/handwriting', thumb: '/eh/art/exam.webp', contain: true, tone: 'var(--amber-soft)' },
      ],
    },
    {
      title: '考一考',
      mods: [
        { key: 'competition', title: '单词竞赛', desc: '和全校同学比答题,攒段位积分', route: '/student/competition', thumb: '/tools/competition.jpg',
          note: online ? `● 现在 ${online} 人在线` : undefined, noteTone: 'var(--green-deep)' },
        ...(quiz?.enabled ? [{ key: 'quiz', title: '今日小卷', route: '/student/paper-quiz', thumb: '/eh/art/exam.webp', contain: true, tone: 'var(--navy-soft)',
          desc: '每天 10 题,专练你容易错的',
          note: quiz.today?.status === 'done' ? `今天的做完了,对 ${quiz.today.right}/${quiz.today.total}` : quiz.today ? `做到 ${quiz.today.answered}/${quiz.today.total},接着做` : undefined,
          noteTone: 'var(--orange-deep)' }] : []),
        ...(exams?.n ? [{ key: 'school', title: '学校考卷', desc: '拍学校发回来的卷子,看丢分在哪', route: '/student/school-exams', thumb: '/eh/art/camera.webp', contain: true, tone: 'var(--sky-soft)',
          note: exams.todo ? `有 ${exams.todo} 次考试的卷子还没传` : undefined, noteTone: 'var(--orange-deep)' }] : []),
        ...(tutor?.enabled ? [{ key: 'hwcheck', title: '作业批改', desc: '做完的英语作业拍一页,逐题判', route: '/student/homework-check', thumb: '/eh/art/camera.webp', contain: true, tone: 'var(--orange-soft)' }] : []),
      ],
    },
    {
      title: '跟老师上课',
      mods: [
        { key: 'live', title: '线上课堂', desc: '看老师直播 · 看课件', route: '/student/live', thumb: '/eh/art/hub-live.jpg' },
      ],
    },
  ];

  return (
    <div className="eh-root eh-app">
      <main className="eh-page">
        <header className="eh-lh-head">
          <h1 className="eh-h1">学习</h1>
          {sorted.length > 3 && !ordering && (
            <div className="eh-search eh-grow eh-lh-search">
              <input className="eh-field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="找书" aria-label="按书名找书" />
              {query && <button type="button" className="eh-icon-btn eh-lh-clear" aria-label="清除" onClick={() => setQuery('')}><EhIcon name="close" /></button>}
            </div>
          )}
        </header>

        {resume && !ordering && (
          <button type="button" className="eh-card eh-tap eh-lh-cont" onClick={() => open(resume)}>
            <EhJacket book={resume} progress={resume.progress_percentage} reading />
            <div className="eh-grow">
              <div className="eh-h3 eh-lh-cont-t">接着学 · {resume.name}</div>
              <div className="eh-t-sm eh-muted">整本学了 {Math.round(resume.progress_percentage)}%</div>
              <div className="eh-bar eh-thin eh-mt-8"><i style={{ width: `${resume.progress_percentage}%` }} /></div>
            </div>
            <span className="eh-btn eh-btn-primary eh-sm">继续</span>
          </button>
        )}

        <section className="eh-section">
          <div className="eh-section-head">
            <h2 className="eh-h2">我的书架</h2>
            <div className="eh-row eh-gap-6">
              {sorted.length > 1 && (
                <button type="button" className="eh-btn eh-btn-text eh-lh-link" onClick={() => setOrdering((v) => !v)}>
                  {ordering ? '排好了' : '调整顺序'}
                </button>
              )}
              <button type="button" className="eh-btn eh-btn-text eh-lh-link" onClick={() => navigate('/subscription/redeem')}>输入兑换码</button>
            </div>
          </div>

          {!ordering && seriesOptions.length >= 2 && (
            <div className="eh-pill-tabs eh-lh-tabs" role="tablist" aria-label="按版本看">
              <button type="button" role="tab" aria-selected={!series} className={!series ? 'eh-on' : ''} onClick={() => setSeries('')}>全部</button>
              {seriesOptions.map((s) => (
                <button key={s} type="button" role="tab" aria-selected={series === s} className={series === s ? 'eh-on' : ''} onClick={() => setSeries(series === s ? '' : s)}>{s}</button>
              ))}
            </div>
          )}

          {booksError ? (
            <EhState kind="error" title="书架没取到" desc="网络慢或服务器忙,再试一次。" action={<button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={loadBooks}>再试一次</button>} />
          ) : books === null ? (
            <div className="eh-lh-shelf">{Array.from({ length: 6 }, (_, i) => <div key={i} className="eh-skel eh-lh-skel" />)}</div>
          ) : owned.length === 0 ? (
            <EhState kind="empty" art="/eh/art/em-shelf.webp" title="书架上还没有书" desc="老师给你开了书就会出现在这里;有兑换码的话,输入就能开通。"
              action={<>
                <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={() => navigate('/subscription/redeem')}>输入兑换码</button>
                <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => navigate('/student/join-class')}>加入班级</button>
              </>} />
          ) : ordering ? (
            <Reorder.Group axis="y" values={sorted} onReorder={onReorder} className="eh-card eh-list eh-lh-order">
              {sorted.map((b) => (
                <Reorder.Item key={b.id} value={b} className="eh-li eh-lh-order-li">
                  <span className="eh-lh-grip" aria-hidden>⋮⋮</span>
                  <div className="eh-lh-mini"><EhJacket book={b} /></div>
                  <div className="eh-grow eh-h3">{b.name}</div>
                </Reorder.Item>
              ))}
            </Reorder.Group>
          ) : filtered.length === 0 ? (
            <EhState kind="empty" title="没找到这本书" desc="换个字试试,或者看看全部的书。"
              action={<button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => { setQuery(''); setSeries(''); }}>看全部</button>} />
          ) : (
            <>
              <div className="eh-lh-shelf">
                {shown.map((b) => (
                  <button key={b.id} type="button" className="eh-lh-bk" onClick={() => open(b)}>
                    <EhJacket book={b} progress={b.progress_percentage} reading={resume?.id === b.id} />
                    <span className="eh-lh-bk-t">{b.name}</span>
                    <span className="eh-lh-bk-m">
                      {b.progress_percentage >= 100 ? '学完了 🎉' : b.progress_percentage > 0 ? `${b.unit_count} 单元 · 学了 ${Math.round(b.progress_percentage)}%` : `${b.unit_count} 单元 · 还没开始`}
                    </span>
                  </button>
                ))}
              </div>
              {!filtering && filtered.length > SHELF_PREVIEW && (
                <button type="button" className="eh-btn eh-btn-ghost eh-block eh-mt-12" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? '收起' : `看全部 ${filtered.length} 本`}
                </button>
              )}
            </>
          )}

          {!ordering && unowned.length > 0 && (
            <details className="eh-lh-more">
              <summary>还没开通的书({unowned.length} 本)</summary>
              <div className="eh-lh-shelf eh-mt-12">
                {unowned.map((b) => (
                  <button key={b.id} type="button" className="eh-lh-bk" onClick={() => navigate('/subscription/redeem')}>
                    <EhJacket book={b} locked />
                    <span className="eh-lh-bk-t">{b.name}</span>
                    <span className="eh-lh-bk-m eh-c-orange eh-b">输入兑换码 ›</span>
                  </button>
                ))}
              </div>
            </details>
          )}
        </section>

        <section className="eh-section eh-lh-duo">
          <button type="button" className="eh-card eh-tap eh-lh-duo-card" onClick={() => navigate('/student/memory-curve')}>
            <div className="eh-h3">今日复习</div>
            {review && review.total > 0 ? (
              review.completed
                ? <div className="eh-lh-big eh-c-green">做完了</div>
                : <div className="eh-lh-big eh-c-green">{review.remaining}<small> 个词</small></div>
            ) : <div className="eh-lh-big eh-c-green">0<small> 个词</small></div>}
            <div className="eh-t-sm eh-muted">{review?.completed ? '今天这一份做完了' : review && review.total > 0 ? '每天一份,做完就够' : '今天没有要复习的'}</div>
            <img src="/eh/art/review.webp" alt="" />
          </button>
          <button type="button" className="eh-card eh-tap eh-lh-duo-card" onClick={() => navigate('/student/mistake-book')}>
            <div className="eh-h3">错题本</div>
            <div className="eh-lh-big eh-c-coral">{mistakes ?? '—'}<small> 个</small></div>
            <div className="eh-t-sm eh-muted">{mistakes ? '一次攻克几个' : '没有要攻克的'}</div>
            <img src="/eh/art/mistakes.webp" alt="" />
          </button>
        </section>

        <section className="eh-section">
          <h2 className="eh-h2">专项练习</h2>
          {groups.filter((g) => g.mods.length).map((g) => (
            <div key={g.title}>
              <div className="eh-lh-group">{g.title}</div>
              <div className="eh-lh-mods">
                {g.mods.map((m) => (
                  <button key={m.key} type="button" className="eh-card eh-tap eh-lh-mod" onClick={() => navigate(m.route)}>
                    <span className="eh-lh-thumb" style={m.contain
                      ? { background: `${m.tone || 'var(--paper-2)'} url(${m.thumb}) center / contain no-repeat` }
                      : { backgroundImage: `url(${m.thumb})` }} />
                    <span className="eh-grow">
                      <span className="eh-h3 eh-lh-mod-t">{m.title}</span>
                      <span className="eh-t-sm eh-muted eh-lh-mod-d">{m.desc}</span>
                      {m.note && <span className="eh-t-xs eh-b eh-lh-mod-n" style={{ color: m.noteTone }}>{m.note}</span>}
                    </span>
                    <EhIcon name="chevron" className="eh-faint" size={20} />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
