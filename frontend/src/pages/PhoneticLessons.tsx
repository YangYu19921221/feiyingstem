/**
 * 音标教材目录:48 节。每节两种练法 —— 「读音标」练发音、「写音标」练拼读
 * 与音标视频同属音标模块,不挂在单词本单元下
 *
 * 12-04 改版(折纸课桌,原型 .impeccable/mocks/student-redesign/screens/modules/phonetic-lessons.html):
 * 电脑上左边「继续上次 + 每一节」、右边固定「我的音标学习 + 音标听力」;手机上照原来的顺序从上往下排。
 * 取数、跳转、「继续上次」的判据一行没动;样式在 styles/pages/phonetics.css(eh-pn-*)。
 * 出错原来只有一个「返回」,现在写明原因并能就地再试一次。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { segmentIpa, phonemeAudioUrl } from '../utils/ipaPhonemes';
import { listPhoneticBooks, type PhoneticBook, type LessonBrief } from '../api/phoneticPractice';
import { listListeningSets, type ListeningBookGroup } from '../api/phoneticListening';
import { myPhoneticReport, pct, DAYS_OPTIONS, type BriefReport, type ReportDays } from '../api/phoneticReport';
import { getErrorMessage } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import EhTopbar from '../components/eh/EhTopbar';
import '../styles/pages/phonetics.css';

/** 音标上色: 元音橙、辅音蓝,与角标 / 答题格同一套口径 */
function ipaSpans(raw: string) {
  return segmentIpa(raw).map((seg, i) => (
    <span key={i} className={seg.kind === 'vowel' ? 'eh-pn-v' : seg.kind === 'consonant' ? 'eh-pn-c' : 'eh-pn-o'}>
      {seg.text}
    </span>
  ));
}

export default function PhoneticLessons() {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/phonetics');
  const [books, setBooks] = useState<PhoneticBook[] | null>(null);
  const [error, setError] = useState('');
  // 「再试一次」: 加一就重新取目录
  const [reloadKey, setReloadKey] = useState(0);
  // 音标听力(老师建的): 拉不到不影响目录,当没有
  const [listening, setListening] = useState<ListeningBookGroup[]>([]);

  /** 最后练过的那一节(跨教材取最近一次)。没练过就不显示这条 */
  const resume = useMemo(() => {
    const all = (books ?? []).flatMap(b => b.lessons).filter(l => l.last_practiced_at);
    if (!all.length) return null;
    return all.reduce((a, b) =>
      (a.last_practiced_at! > b.last_practiced_at! ? a : b));
  }, [books]);

  useEffect(() => {
    let alive = true;
    listPhoneticBooks()
      .then(d => { if (alive) setBooks(d); })
      .catch(() => { if (alive) setError('目录加载失败,请检查网络后重试。'); });
    listListeningSets().then(d => { if (alive) setListening(d); }).catch(() => {});
    return () => { alive = false; };
  }, [reloadKey]);

  const retry = () => {
    setError('');
    setBooks(null);
    setReloadKey(k => k + 1);
  };

  // 顶栏: 标题必须说清这页有两种练法 —— 只写「看单词写音标」会让想练发音的孩子
  // 以为进错了页(这一页是目录,两个入口都在)
  const topbar = <EhTopbar title="音标练习" sub="先读音标练发音,再写音标练拼读" back={goBack} lined />;

  if (error) {
    return (
      <div className="eh-root eh-app eh-pn">
        {topbar}
        <main className="eh-page">
          <div className="eh-card eh-pad eh-mt-16">
            <EhState
              kind="error"
              title="目录没打开"
              desc={<>{error}<br />写过、读过的记录都还在。</>}
              action={<>
                <button type="button" className="eh-btn eh-btn-primary" onClick={retry}>
                  <EhIcon name="refresh" size={18} />再试一次
                </button>
                <button type="button" className="eh-btn eh-btn-text" onClick={goBack}>返回音标学习</button>
              </>}
            />
          </div>
        </main>
      </div>
    );
  }

  if (!books) {
    return (
      <div className="eh-root eh-app eh-pn">
        {topbar}
        <main className="eh-page" aria-busy="true" aria-label="正在取目录">
          <div className="eh-pn-lay">
            <div className="eh-pn-a-cont"><div className="eh-skel" style={{ height: 86 }} /></div>
            <div className="eh-pn-a-side"><div className="eh-skel eh-pn-report-skel" /></div>
            <div className="eh-pn-a-les">
              <div className="eh-skel" style={{ height: 22, width: '45%', marginBottom: 12 }} />
              <div className="eh-pn-lessons">
                {[0, 1, 2, 3].map(i => <div key={i} className="eh-skel eh-pn-skel-les" />)}
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!books.length) {
    return (
      <div className="eh-root eh-app eh-pn">
        {topbar}
        <main className="eh-page">
          <div className="eh-card eh-pad eh-mt-16">
            <EhState
              kind="empty"
              title="还没有音标教材"
              desc="老师导入教材后,这里会出现每一节的练习。先去看看音标视频。"
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => navigate('/student/phonetics')}>去看音标视频</button>}
            />
          </div>
        </main>
      </div>
    );
  }

  const hasListening = listening.some(g => g.sets.length);

  return (
    <div className="eh-root eh-app eh-pn">
      {topbar}
      <main className="eh-page">
        <div className="eh-pn-lay">
          {/* 「继续上次」:48 节在手机上是 9.7 屏,学到第 30 节的孩子每次进来都要划 6 屏
              才找到自己那一节 —— 而 48 张卡长得一样,划过去也认不出。这一条把它变成 0 屏 */}
          {resume && (
            <div className="eh-pn-a-cont">
              <button
                type="button"
                className="eh-card eh-tap eh-pn-cont"
                onClick={() => navigate(`/student/phonetics/textbook/${resume.id}/cards`)}
              >
                <span className="eh-pn-code" aria-hidden>{resume.code}</span>
                <span className="eh-grow">
                  <span className="eh-h3 eh-pn-cont-t">接着练 {resume.code} · 卡片写音标</span>
                  <span className="eh-t-sm eh-muted" style={{ display: 'block' }}>
                    {resume.mastered_count
                      ? <>写对 <span className="eh-num">{resume.mastered_count} / {resume.item_count}</span></>
                      : '上次练过,还没写对'}
                  </span>
                  {resume.item_count > 0 && !!resume.mastered_count && (
                    <span className="eh-bar eh-thin eh-mt-8" style={{ display: 'block' }}>
                      <i style={{ width: `${Math.min(100, (resume.mastered_count / resume.item_count) * 100)}%` }} />
                    </span>
                  )}
                </span>
                <span className="eh-btn eh-btn-primary eh-sm" aria-hidden>继续</span>
              </button>
            </div>
          )}

          <aside className="eh-pn-a-side">
            {/* 自己的音标报告: 哪几个音还要练 + 去练的按钮。一次都没练过不显示 */}
            <MyReport />

            {/* 音标听力放在目录上面(手机)/ 右边一栏(电脑): 一本书只有几套,不先放出来孩子要划过 48 节才看得到 */}
            {hasListening && (
              <section className="eh-card eh-pad" aria-labelledby="pn-listen-h">
                <div className="eh-row eh-between" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <h2 id="pn-listen-h" className="eh-h2">🎧 音标听力</h2>
                  <span className="eh-t-xs eh-muted">听一个词,写出单词和音标</span>
                </div>
                {listening.map(g => (
                  <div key={g.id}>
                    {listening.length > 1 && <p className="eh-pn-lgname">{g.name}</p>}
                    <div className="eh-pn-lsets">
                      {g.sets.map(st => (
                        <button
                          key={st.id}
                          type="button"
                          className="eh-pn-lset"
                          onClick={() => navigate(`/student/phonetics/listening/${st.id}`)}
                        >
                          <span className="eh-h3">{st.title}</span>
                          <span className="eh-t-xs eh-muted">
                            {st.done_count
                              ? `做了 ${st.done_count}/${st.item_count} · 对 ${st.right_count}`
                              : `${st.item_count} 题`}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </aside>

          <div className="eh-pn-a-les">
            {books.map(b => (
              <section key={b.id} className="eh-pn-book" aria-labelledby={`pn-book-${b.id}`}>
                <div className="eh-section-head">
                  <h2 id={`pn-book-${b.id}`} className="eh-h2">
                    {b.name}<span className="eh-pn-count">{b.lessons.length} 节</span>
                  </h2>
                  {b.lessons.some(l => l.has_video) && <span className="eh-t-xs eh-muted">有视频的节标了 🎬</span>}
                </div>
                <div className="eh-pn-lessons">
                  {b.lessons.map(ls => (
                    <LessonCard key={ls.id} ls={ls} isResume={resume?.id === ls.id} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}

function LessonCard({ ls, isResume }: { ls: LessonBrief; isResume: boolean }) {
  const navigate = useNavigate();
  const mastered = ls.mastered_count ?? 0;
  return (
    <article className={`eh-card eh-pn-les ${isResume ? 'eh-pn-les-now' : ''}`} aria-label={`第 ${ls.code} 节`}>
      <div className="eh-pn-les-top">
        <span className="eh-pn-cd">{ls.code}</span>
        <span className="eh-chip">{ls.item_count} 词</span>
        {/* 剔过敏感词的节要标出来,免得老师照纸书上课以为系统漏词 */}
        {ls.removed_count > 0 && <span className="eh-chip eh-yellow">已剔 {ls.removed_count}</span>}
        {ls.has_video && <span className="eh-chip eh-orange">🎬 有视频</span>}
        {isResume && <span className="eh-chip eh-sky">上次在这</span>}
      </div>

      {/* 这节教的音素 —— 48 张卡只有编号和词数时长得一模一样,
          挑不出该练哪节。元音橙、辅音蓝,与角标/答题格同一套口径 */}
      {!!ls.highlight?.length && (
        <div className="eh-pn-phs eh-pn-ipa">
          {ls.highlight.map(p => <span key={p}>{ipaSpans(p)}</span>)}
        </div>
      )}

      {/* 「练过没有」的判据是 last_practiced_at 而不是写对数:
          练了一整节但一个没写对(全点了「看答案」)的节,写对数是 0 ——
          按写对数判会让它跟从没练过的卡长得一模一样,恰恰这种节最该回去练。
          没练过的保持干净不占视觉 */}
      {ls.last_practiced_at && ls.item_count > 0 && (
        <div>
          <div className="eh-pn-prog-k">
            <span>写音标</span>
            <span className={mastered ? 'eh-c-green' : ''}>
              {mastered ? `写对 ${mastered}/${ls.item_count}` : '练过 · 还没写对'}
            </span>
          </div>
          <div className={`eh-bar eh-thin ${mastered ? 'eh-green' : 'eh-pn-bar-none'}`}>
            <i
              style={{
                width: `${Math.max(
                  mastered ? 0 : 4,   // 0 对也留一小截,示意"练过"
                  Math.min(100, (mastered / ls.item_count) * 100),
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* 三种练法。前两个是主入口(学 → 练),整页版是同一件事的考核版式,
          放第二排 —— 三个按钮挤一排在手机上字会小到点不准 */}
      <div className="eh-pn-btns">
        <button
          type="button"
          className="eh-btn eh-btn-ghost"
          onClick={() => navigate(`/student/phonetics/textbook/${ls.id}/read`)}
        >
          <EhIcon name="speaker" size={18} />读音标
        </button>
        <button
          type="button"
          className={`eh-btn ${isResume ? 'eh-btn-primary' : 'eh-btn-ghost'}`}
          onClick={() => navigate(`/student/phonetics/textbook/${ls.id}/cards`)}
        >
          卡片写音标
        </button>
      </div>
      <button
        type="button"
        className="eh-btn eh-btn-text eh-pn-whole"
        onClick={() => navigate(`/student/phonetics/textbook/${ls.id}/fill`)}
      >
        整页版 · {ls.item_count} 词一次交卷
      </button>
    </article>
  );
}

/**
 * 「我的音标学习」—— 目录页右边一栏(手机上在「继续上次」下面)。
 * 数据和 components/phonetics/PhoneticBriefReport 同一个接口、同一套口径(只读 brief,不显示录音 / 写成了什么 / 不和别人比);
 * 那个组件家长端也在用,所以这里另画一份新样式,不改它。
 * 一次都没练过整块不显示(满屏 0 对刚进来的孩子是一句「你什么都没做」);
 * 孩子自己换了时间范围以后,没数据也留着这一块,只写「近 7 天没有练过」
 * (原来换到没数据的范围整块会消失,时间选择也跟着没了,换不回去)。
 */
function MyReport() {
  const navigate = useNavigate();
  const [days, setDays] = useState<ReportDays>(30);
  const [r, setR] = useState<BriefReport | null>(null);
  const [err, setErr] = useState('');
  const [touched, setTouched] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    myPhoneticReport(days)
      .then(d => { if (alive) { setR(d); setErr(''); } })
      .catch(e => { if (alive) setErr(getErrorMessage(e, '音标报告加载失败')); });
    return () => { alive = false; };
  }, [days, tick]);

  // 第一次取: 还没取到 / 没练过 → 不占地方
  if (!touched && !err && (!r || !r.has_data)) return null;

  const pick = (v: ReportDays) => { setTouched(true); setDays(v); };

  return (
    <section className="eh-card eh-pad" aria-labelledby="pn-report-h">
      <h2 id="pn-report-h" className="eh-h2">我的音标学习</h2>
      <div className="eh-pill-tabs eh-pn-days" role="group" aria-label="时间范围">
        {DAYS_OPTIONS.map(o => (
          <button key={o.v} type="button" className={days === o.v ? 'eh-on' : ''} aria-pressed={days === o.v} onClick={() => pick(o.v)}>
            {o.label}
          </button>
        ))}
      </div>

      {err ? (
        <div className="eh-warnline eh-mt-12" role="alert">
          <span className="eh-grow">{err}</span>
          <button type="button" className="eh-btn eh-btn-text eh-sm" onClick={() => { setErr(''); setTick(t => t + 1); }}>再试一次</button>
        </div>
      ) : !r ? (
        <div className="eh-skel eh-mt-12" style={{ height: 120 }} />
      ) : !r.has_data ? (
        <p className="eh-t-sm eh-muted eh-mt-12">{days ? `近 ${days} 天` : '还'}没有练过音标。去「音标」先看一节视频,再读、再写。</p>
      ) : (
        <>
          <div className="eh-pn-tiles">
            <Tile label="练了" value={<>{r.active_days}<small> 天</small></>} sub={`约 ${r.minutes} 分钟`} />
            <Tile label="写音标" value={r.write.words ? pct(r.write.first_right, r.write.words) : '—'} sub={r.write.words ? `一遍写对 ${r.write.first_right} / ${r.write.words} 词` : '还没写过'} />
            <Tile label="读音标" value={r.read.words ? <>{r.read.green}<small> 次</small></> : '—'} sub={r.read.words ? `读到绿 · 读过 ${r.read.words} 个词` : '还没读过'} />
            <Tile label="听力" value={r.listen.items ? pct(r.listen.first_right, r.listen.items) : '—'} sub={r.listen.items ? `一遍全对 ${r.listen.first_right} / ${r.listen.items} 题` : '还没做过'} />
          </div>

          {r.practice.length > 0 && (
            <div className="eh-mt-16">
              <h3 className="eh-h3">还要多练这几个音</h3>
              {r.practice.map(p => {
                const isC = segmentIpa(p.phoneme)[0]?.kind === 'consonant';
                return (
                  <div key={p.phoneme} className="eh-pn-snd">
                    <button
                      type="button"
                      className={`eh-pn-key eh-pn-ipa ${isC ? 'eh-pn-is-c eh-pn-c' : 'eh-pn-v'}`}
                      onClick={() => { const u = phonemeAudioUrl(p.phoneme); if (u) new Audio(u).play().catch(() => {}); }}
                      aria-label={`听 ${p.phoneme} 这个音`}
                    >
                      <EhIcon name="speaker" size={16} />{p.phoneme}
                    </button>
                    <div className="eh-grow">
                      <div className="eh-t-sm eh-b">对 {p.right} / {p.seen}</div>
                      {p.words.length > 0 && <div className="eh-t-xs eh-muted eh-trunc">如 {p.words.join('、')}</div>}
                    </div>
                    {p.lesson && (
                      <button
                        type="button"
                        className="eh-btn eh-btn-ghost eh-sm"
                        onClick={() => navigate(`/student/phonetics/textbook/${p.lesson!.id}/cards`)}
                      >
                        去练 {p.lesson.code}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {r.advice.map((a, i) => (
            <p key={i} className="eh-pn-advice">💡 {a.text.replace(/^孩子/, '')}</p>
          ))}
        </>
      )}
    </section>
  );
}

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub: string }) {
  return (
    <div className="eh-pn-tile">
      <div className="eh-pn-tv">{value}</div>
      <div className="eh-pn-tk">{label} · {sub}</div>
    </div>
  );
}
