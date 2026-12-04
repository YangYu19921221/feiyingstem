/**
 * 语法小课「句子积木」的课表(2026-11-15,样课)。规则真源 backend/app/services/grammar_course.py 文件头。
 *
 * 对孩子不叫语法,叫「句子积木」。一条线上的小课按顺序排着,点哪节上哪节(样课阶段不锁顺序)。
 * 样课阶段默认只有老师 / 机构管理员 / 平台管理员能点开(preview),学生那边还没有入口。
 *
 * 2026-12 换成新设计「折纸课桌」的外壳(原型 screens/modules/grammar.html): 课的数据、谁能进、点了去哪都没动。
 * 每条线顶上写上完几节;第一节还没上的标「该上这节了」;旁边放积木颜色 / 形状的说明(颜色照 components/grammar 的配色)。
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { grammarApi, type LessonsView } from '../api/grammar';
import { getErrorMessage } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import '../styles/pages/grammar-home.css';

/* 积木的帽子(和上课页同一套形状,这里只画说明用的小块) */
const CAP_FLAT = 'M12 0H10Q0 0 0 10V38Q0 48 10 48H12Z';
const HEAD = { round: 'M22 0H20Q14 0 14 6V12A12 12 0 0 0 14 36V42Q14 48 20 48H22Z', sharp: 'M22 0H20Q14 0 14 6V10L0 24L14 38V42Q14 48 20 48H22Z', square: 'M22 0H20Q14 0 14 6V12H2V36H14V42Q14 48 20 48H22Z' };
const MOUTH = { round: 'M20 0H6Q0 0 0 6V10.5A13.5 13.5 0 0 1 0 37.5V42Q0 48 6 48H20Z', sharp: 'M20 0H6Q0 0 0 6V8.5L15.5 24L0 39.5V42Q0 48 6 48H20Z', square: 'M20 0H6Q0 0 0 6V10.5H13.5V37.5H0V42Q0 48 6 48H20Z' };
type Shape = keyof typeof HEAD;

function Brick({ role, text, head, mouth, join }: { role: 'w' | 'd' | 'o' | 'p' | 'h'; text: string; head?: Shape; mouth?: Shape; join?: boolean }) {
  return (
    <span className={`eh-gh-gb eh-gh-${role}${join ? ' eh-gh-join' : ''}`} aria-hidden="true">
      {mouth ? <svg viewBox="0 0 20 48"><path d={MOUTH[mouth]} /></svg> : <svg viewBox="0 0 12 48"><path d={CAP_FLAT} /></svg>}
      <span className="eh-gh-m">{text}</span>
      {head ? <svg className="eh-gh-r" viewBox="0 0 22 48"><path d={HEAD[head]} /></svg> : <svg className="eh-gh-r" viewBox="0 0 12 48"><path d={CAP_FLAT} /></svg>}
    </span>
  );
}

function Legend() {
  return (
    <aside className="eh-gh-side">
      <section className="eh-card eh-gh-pad">
        <h2 className="eh-h2">积木的颜色</h2>
        <p className="eh-t-sm eh-muted eh-gh-lead">颜色说这一块在句子里干什么,形状说它能和谁扣在一起。</p>
        <div className="eh-gh-legend">
          <div className="eh-gh-it"><Brick role="w" text="I" head="round" /><span><b>谁</b> · 句子开头那个人</span></div>
          <div className="eh-gh-it"><Brick role="d" text="am" mouth="round" /><span><b>是 · 干什么</b></span></div>
          <div className="eh-gh-it"><Brick role="o" text="happy" /><span><b>什么 · 怎么样</b></span></div>
          <div className="eh-gh-it"><Brick role="p" text="at home" /><span><b>哪里 · 什么时候</b></span></div>
          <div className="eh-gh-it"><Brick role="h" text="does" /><span><b>小帮手</b> · do / does / not</span></div>
        </div>
      </section>
      <section className="eh-card eh-gh-pad">
        <h2 className="eh-h3">形状怎么扣</h2>
        <div className="eh-gh-brow eh-mt-12"><Brick role="w" text="I" head="round" /><Brick role="d" text="am" mouth="round" join /><span className="eh-t-xs eh-muted">圆头配圆口</span></div>
        <div className="eh-gh-brow eh-mt-8"><Brick role="w" text="he" head="sharp" /><Brick role="d" text="is" mouth="sharp" join /><span className="eh-t-xs eh-muted">尖头配尖口</span></div>
        <div className="eh-gh-brow eh-mt-8"><Brick role="w" text="you" head="square" /><Brick role="d" text="are" mouth="square" join /><span className="eh-t-xs eh-muted">方头配方口</span></div>
      </section>
    </aside>
  );
}

export default function GrammarHome() {
  const navigate = useNavigate();
  const [data, setData] = useState<LessonsView | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // 老师 / 管理员没有学生的底部导航,给一个回去的按钮
  const isStudent = (() => {
    try { return (JSON.parse(localStorage.getItem('user') || 'null') as { role?: string } | null)?.role === 'student'; }
    catch { return false; }
  })();

  useEffect(() => {
    let alive = true;
    grammarApi.lessons()
      .then((d) => { if (alive) { setData(d); setError(''); } })
      .catch((e) => { if (alive) setError(getErrorMessage(e, '课表没打开,稍后再试')); });
    return () => { alive = false; };
  }, [attempt]);
  const load = useCallback(() => { setError(''); setData(null); setAttempt((n) => n + 1); }, []);

  const lessonCount = data?.lines.reduce((n, l) => n + l.lessons.length, 0) ?? 0;

  return (
    <div className="eh-root eh-app">
      <main className="eh-page">
        {!isStudent && (
          <div className="eh-gh-back">
            <button type="button" className="eh-btn eh-btn-text" onClick={() => navigate('/dashboard')}>
              <EhIcon name="back" />回工作台
            </button>
          </div>
        )}
        <section className="eh-scene" style={{ backgroundImage: 'url(/eh/art/hub-grammar.jpg)' }}>
          <div className="eh-tag">
            <h1 className="eh-h1">句子积木</h1>
            <p>跟小鹰老师用积木拼句子,一节大约 3 分钟。颜色和形状会告诉你怎么拼。</p>
          </div>
        </section>

        {error ? (
          <section className="eh-card eh-gh-state">
            <EhState kind="error" title="课表没打开"
              desc={<>{error}。不是课没了,上过的课都记着。</>}
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={load}>再试一次</button>} />
          </section>
        ) : !data ? (
          <div className="eh-gh-wrap" aria-busy="true">
            <div className="eh-skel eh-gh-skel" />
            <div className="eh-skel eh-gh-skel-side eh-hide-m" />
          </div>
        ) : !data.enabled ? (
          <section className="eh-card eh-gh-state">
            <EhState kind="locked" title="句子积木还没开放"
              desc={<>{data.reason}<br />开放了会在首页告诉你,先去背今天的单词吧。</>}
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => navigate('/dashboard')}>回首页</button>} />
          </section>
        ) : lessonCount === 0 ? (
          <section className="eh-card eh-gh-state">
            <EhState kind="empty" art="/eh/art/st-tomorrow.webp" title="课还没排好"
              desc="句子积木的课正在写,写好了会在首页告诉你。"
              action={<button type="button" className="eh-btn eh-btn-ghost" onClick={() => navigate(isStudent ? '/student/learn' : '/dashboard')}>{isStudent ? '回到学习' : '回工作台'}</button>} />
          </section>
        ) : (
          <>
            {data.preview && (
              <div className="eh-gh-banner">
                <img src="/tutor-avatar.jpg" alt="" />
                <div className="eh-grow">
                  <div className="eh-b">这是试课</div>
                  <div className="eh-t-sm">现在只有老师和管理员能看到这里,学生那边还没有入口。点一节进去,和孩子将来看到的一样。</div>
                </div>
              </div>
            )}
            <div className="eh-gh-wrap eh-fade">
              <div className="eh-gh-main">
                {data.lines.map((line) => {
                  const doneCount = line.lessons.filter((l) => l.done).length;
                  const nextId = line.lessons.find((l) => !l.done)?.id;
                  return (
                    <section key={line.id} className="eh-card eh-gh-line">
                      <div className="eh-gh-lhead">
                        <span className="eh-tile-ico eh-orange" aria-hidden="true">🧱</span>
                        <div className="eh-grow">
                          <h2 className="eh-h2">{line.name}</h2>
                          <div className="eh-t-sm eh-muted" lang="en">{line.sub}</div>
                          <div className="eh-t-xs eh-muted eh-mt-4">
                            <span className="eh-num">{line.lessons.length}</span> 节 · 上完 <span className="eh-num">{doneCount}</span> 节
                          </div>
                          <div className="eh-bar eh-gh-bar"><i style={{ width: `${line.lessons.length ? (doneCount / line.lessons.length) * 100 : 0}%` }} /></div>
                        </div>
                      </div>
                      <ol className="eh-gh-list">
                        {line.lessons.map((ls, n) => {
                          const now = ls.id === nextId;
                          return (
                            <li key={ls.id}>
                              <button type="button" onClick={() => navigate(`/student/grammar/${ls.id}`)}
                                className={`eh-tap eh-gh-les${ls.done ? ' eh-gh-done' : ''}${now ? ' eh-gh-now' : ''}`}>
                                <span className="eh-gh-no">
                                  {ls.done ? <span aria-label="学过了">✓</span> : <span className="eh-num">{n + 1}</span>}
                                </span>
                                <span className="eh-grow">
                                  <span className="eh-h3 eh-gh-name">{ls.name}</span>
                                  <span className="eh-gh-en" lang="en">{ls.title}</span>
                                  <span className="eh-gh-meta">
                                    {ls.done && ls.best !== null
                                      ? <>学过 <span className="eh-num">{ls.times}</span> 次 · 自己练最好一次做对 <b className="eh-num">{ls.best}/{ls.practice_count}</b></>
                                      : now ? <b className="eh-c-orange">该上这节了 · {ls.goal}</b> : ls.goal}
                                  </span>
                                </span>
                                {now
                                  ? <span className="eh-btn eh-btn-primary eh-sm">开始</span>
                                  : <EhIcon name="chevron" className="eh-gh-chev" />}
                              </button>
                            </li>
                          );
                        })}
                      </ol>
                    </section>
                  );
                })}
                <p className="eh-t-xs eh-muted eh-center eh-mt-12">后面的课还在写,写好了会在首页告诉你。</p>
              </div>
              <Legend />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
