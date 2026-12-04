import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getStudentPassages } from '../api/reading';
import type { StudentPassageListItem } from '../api/reading';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import '../styles/pages/reading.css';

/**
 * 阅读理解 · 选文章(2026-12 新设计「折纸课桌」,原型 screens/modules/reading.html)。
 * 学习 tab 下第一层列表页: 带全局导航,不画返回。
 * 筛选收成一排按钮(主题 / 难度 / 只看作业),点开在下面展开一排选项;接口和筛选参数照旧。
 * 老师布置的排在前面单独一组;封面按文章 id 固定一张(原来按列表里第几篇轮换,一筛选就变)。
 * 筛不出来和真没有文章分开写: 前者给「清空筛选」,后者才说老师还没发布。
 */

const TOPICS = ['', '故事', '科学', '历史', '日常'];
const DIFFS = [
  { v: 0, label: '全部' },
  { v: 1, label: '简单' },
  { v: 2, label: '一般' },
  { v: 3, label: '中等' },
  { v: 4, label: '困难' },
  { v: 5, label: '挑战' },
];
const COVERS = [
  { art: 'play', tone: 'eh-rd-cv-yellow' },
  { art: 'pet-friend', tone: 'eh-rd-cv-sky' },
  { art: 'classroom', tone: 'eh-rd-cv-green' },
  { art: 'checkin', tone: 'eh-rd-cv-orange' },
  { art: 'camera', tone: 'eh-rd-cv-paper' },
];

type Menu = 'topic' | 'difficulty' | null;

const diffLabel = (d: number) => DIFFS.find((x) => x.v === d)?.label || '';

function Dots({ n }: { n: number }) {
  const v = Math.max(0, Math.min(5, n));
  return (
    <i className="eh-rd-dots" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((k) => <span key={k} className={k <= v ? 'eh-rd-dot-on' : undefined} />)}
    </i>
  );
}

function deadlineText(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日截止`;
}

const StudentReadingList = () => {
  const navigate = useNavigate();
  const [passages, setPassages] = useState<StudentPassageListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState({
    topic: '',
    difficulty: 0,
    only_assigned: false,
  });
  const [menu, setMenu] = useState<Menu>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const topicBtn = useRef<HTMLButtonElement>(null);
  const diffBtn = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadPassages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const loadPassages = async () => {
    try {
      setLoading(true);
      setError('');
      const params: { topic?: string; difficulty?: number; only_assigned?: boolean } = {};
      if (filter.topic) params.topic = filter.topic;
      if (filter.difficulty) params.difficulty = filter.difficulty;
      if (filter.only_assigned) params.only_assigned = true;

      const data = await getStudentPassages(params);
      setPassages(data);
    } catch (error) {
      console.error('加载阅读文章失败:', error);
      setError('阅读文章暂时没有加载出来，请检查网络后重试。');
    } finally {
      setLoading(false);
    }
  };

  const closeMenu = (refocus: boolean) => {
    const which = menu;
    setMenu(null);
    if (refocus) (which === 'topic' ? topicBtn : diffBtn).current?.focus();
  };

  const pickTopic = (t: string) => {
    setFilter((f) => ({ ...f, topic: t }));
    closeMenu(true);
  };
  const pickDiff = (d: number) => {
    setFilter((f) => ({ ...f, difficulty: d }));
    closeMenu(true);
  };

  // 展开时: 光标放到当前选中那一项;数字键直接选(主题 1–5、难度 0–5),Esc 收起不改;点别处收起
  useEffect(() => {
    if (!menu) return;
    const el = menuRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    el?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (!/^[0-9]$/.test(e.key)) return;
      const n = Number(e.key);
      if (menu === 'topic' && n >= 1 && n <= TOPICS.length) { e.preventDefault(); pickTopic(TOPICS[n - 1]); }
      if (menu === 'difficulty' && n <= 5) { e.preventDefault(); pickDiff(n); }
    };
    const onDown = (e: PointerEvent) => {
      if (!toolbarRef.current?.parentElement?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu]);

  const filtered = Boolean(filter.topic || filter.difficulty || filter.only_assigned);
  const filterWords = [
    filter.topic,
    filter.difficulty ? diffLabel(filter.difficulty) : '',
    filter.only_assigned ? '只看作业' : '',
  ].filter(Boolean);
  const clearFilter = () => setFilter({ topic: '', difficulty: 0, only_assigned: false });

  const assigned = passages.filter((p) => p.is_assigned);
  const others = passages.filter((p) => !p.is_assigned);

  const renderCard = (passage: StudentPassageListItem) => {
    const cover = COVERS[Math.abs(passage.id) % COVERS.length];
    const action = passage.is_completed ? '看成绩' : passage.is_started ? '继续答题' : '开始阅读';
    const hasBest = passage.best_score !== null && passage.best_score !== undefined;
    const status = passage.is_completed
      ? <span className="eh-chip eh-green eh-rd-st">做完了</span>
      : passage.is_started
        ? <span className="eh-chip eh-orange eh-rd-st">进行中</span>
        : passage.is_assigned
          ? <span className="eh-chip eh-yellow eh-rd-st">已布置</span>
          : null;
    return (
      <Link
        key={passage.id}
        to={`/student/reading/${passage.id}`}
        className="eh-card eh-tap eh-rd-art"
        aria-label={`${passage.title}，${action}`}
      >
        <div className={`eh-rd-cv ${cover.tone}`} style={{ backgroundImage: `url(/eh/art/${cover.art}.webp)` }}>
          {status}
        </div>
        <div className="eh-rd-body">
          <div className="eh-rd-ttl">{passage.title}</div>
          {passage.deadline && deadlineText(passage.deadline) && (
            <div className="eh-rd-due">{deadlineText(passage.deadline)}</div>
          )}
          <div className="eh-rd-tags">
            {passage.topic && <span>{passage.topic}</span>}
            {passage.difficulty > 0 && <span>{diffLabel(passage.difficulty)} <Dots n={passage.difficulty} /></span>}
            {passage.grade_level && <span>{passage.grade_level}</span>}
          </div>
          <div className="eh-rd-meta">
            <span className="eh-num">{passage.word_count}</span> 词 · <span className="eh-num">{passage.question_count}</span> 题
          </div>
          <div className="eh-rd-foot">
            <span className="eh-rd-meta">
              {passage.is_started || passage.attempts_count > 0 ? (
                <>
                  做过 <span className="eh-num">{passage.attempts_count}</span> 次
                  {hasBest && <> · 最高 <b className="eh-num eh-c-green">{passage.best_score}</b> 分</>}
                </>
              ) : '还没做过'}
            </span>
            <span className={`eh-btn eh-sm ${passage.is_completed ? 'eh-btn-green' : 'eh-btn-primary'}`}>{action}</span>
          </div>
        </div>
      </Link>
    );
  };

  return (
    <div className="eh-root eh-app">
      <main className="eh-page">
        <section className="eh-scene" style={{ backgroundImage: 'url(/eh/art/hub-reading.jpg)' }}>
          <div className="eh-tag">
            <h1 className="eh-h1">阅读理解</h1>
            <p>读懂一篇,比刷十道题更重要。读完答几道题,马上看得分和解析。</p>
          </div>
        </section>

        <div className="eh-section eh-rd-filterwrap">
          <div className="eh-rd-filters" role="toolbar" aria-label="筛选文章" ref={toolbarRef}>
            <button
              ref={topicBtn}
              type="button"
              className={`eh-rd-fbtn${filter.topic ? ' eh-rd-on' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={menu === 'topic'}
              onClick={() => setMenu((m) => (m === 'topic' ? null : 'topic'))}
            >
              主题 <b>{filter.topic || '全部'}</b><EhIcon name="chevron" className={menu === 'topic' ? 'eh-rd-up' : ''} />
            </button>
            <button
              ref={diffBtn}
              type="button"
              className={`eh-rd-fbtn${filter.difficulty ? ' eh-rd-on' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={menu === 'difficulty'}
              onClick={() => setMenu((m) => (m === 'difficulty' ? null : 'difficulty'))}
            >
              难度 <b>{filter.difficulty ? diffLabel(filter.difficulty) : '全部'}</b><EhIcon name="chevron" className={menu === 'difficulty' ? 'eh-rd-up' : ''} />
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={filter.only_assigned}
              className={`eh-rd-fbtn${filter.only_assigned ? ' eh-rd-on' : ''}`}
              onClick={() => { setMenu(null); setFilter((f) => ({ ...f, only_assigned: !f.only_assigned })); }}
            >
              <span className="eh-rd-sw" aria-hidden="true" />只看作业
            </button>
          </div>

          {menu === 'topic' && (
            <div className="eh-card eh-rd-menu eh-fade" role="listbox" aria-label="选主题" ref={menuRef}>
              {TOPICS.map((t, i) => (
                <button
                  key={t || 'all'}
                  type="button"
                  role="option"
                  aria-selected={filter.topic === t}
                  className={`eh-rd-opt${filter.topic === t ? ' eh-rd-on' : ''}`}
                  onClick={() => pickTopic(t)}
                >
                  {t || '全部'}<span className="eh-rd-key" aria-hidden="true">{i + 1}</span>
                </button>
              ))}
            </div>
          )}
          {menu === 'difficulty' && (
            <div className="eh-card eh-rd-menu eh-fade" role="listbox" aria-label="选难度" ref={menuRef}>
              {DIFFS.map((d) => (
                <button
                  key={d.v}
                  type="button"
                  role="option"
                  aria-selected={filter.difficulty === d.v}
                  className={`eh-rd-opt${filter.difficulty === d.v ? ' eh-rd-on' : ''}`}
                  onClick={() => pickDiff(d.v)}
                >
                  {d.label}{d.v > 0 && <Dots n={d.v} />}<span className="eh-rd-key" aria-hidden="true">{d.v}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {loading ? (
          <section className="eh-section" aria-busy="true">
            <div className="eh-rd-arts">
              {[0, 1, 2].map((i) => <div key={i} className="eh-skel eh-rd-skel" />)}
            </div>
            <p className="eh-rd-loading">正在取文章…</p>
          </section>
        ) : error ? (
          <section className="eh-card eh-rd-state">
            <EhState kind="error" title="阅读列表暂时没打开"
              desc={<>{error}不是没有文章,做过的成绩都记着。</>}
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => void loadPassages()}>再试一次</button>} />
          </section>
        ) : passages.length === 0 && filtered ? (
          <section className="eh-card eh-rd-state">
            <EhState kind="empty" title="没有符合的文章"
              desc={filterWords.length > 1
                ? <>「{filterWords.join(' · ')}」一起筛,一篇都没有。放宽一点试试。</>
                : <>「{filterWords[0]}」筛不出文章。换一个试试。</>}
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={clearFilter}>清空筛选</button>} />
          </section>
        ) : passages.length === 0 ? (
          <section className="eh-card eh-rd-state">
            <EhState kind="empty" art="/eh/art/em-reading.webp" title="老师还没有发布阅读文章"
              desc="发布了这里就会出现。先去背今天的单词吧。"
              action={<button type="button" className="eh-btn eh-btn-ghost" onClick={() => navigate('/student/learn')}>回到学习</button>} />
          </section>
        ) : (
          <div className="eh-fade">
            {assigned.length > 0 && (
              <section className="eh-section">
                <div className="eh-section-head">
                  <h2 className="eh-h2">老师布置的</h2>
                  <span className="eh-t-xs eh-muted"><span className="eh-num">{assigned.length}</span> 篇</span>
                </div>
                <div className="eh-rd-arts">{assigned.map(renderCard)}</div>
              </section>
            )}
            {others.length > 0 && (
              <section className="eh-section">
                <div className="eh-section-head">
                  <h2 className="eh-h2">{assigned.length > 0 ? '自己挑一篇' : '挑一篇读'}</h2>
                  <span className="eh-t-xs eh-muted"><span className="eh-num">{others.length}</span> 篇</span>
                </div>
                <div className="eh-rd-arts">{others.map(renderCard)}</div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
};

export default StudentReadingList;
