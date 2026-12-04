/**
 * 学生端「学校考卷」(2026-11-26,/student/school-exams)。规则见后端 services/school_exam.py。
 *
 * 老师建了一次学校考试 → 孩子把老师批改过的卷子拍下来传上来(一页一张)→ 一两分钟读好 →
 * 「这次考试丢分在哪」: 分数、丢分最多的知识点、每道错题的正确答案和讲解。接下来每天的小卷先练这几个点。
 * 照片读完就丢,不存。不出现「弱」字。
 *
 * 2026-12 换成新设计「折纸课桌」(原型 screens/tasks/school-exams.html,样式 styles/pages/tasks.css):
 * 只换样子和交互 —— 接口、读卷时 4 秒问一次、照片先在浏览器里压成长边 2000 的 JPEG、一次最多 maxPages 页、
 * 传成功了才清掉照片,全部照旧。孩子版的报告和拍照在本页里单独画(老师页还在用 components/schoolExam 里那两个,没动它们):
 * 孩子版不出现「弱」字,也没有「每道题读成了什么」那张表。列表 / 报告没加载出来时单独一屏写原因 + 再试一次。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import CameraCapture from '../components/homework/CameraCapture';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import EhTopbar from '../components/eh/EhTopbar';
import { toast } from '../components/Toast';
import { getMyReport, listMyExams, uploadMySheet, type MyExam, type StudentReport } from '../api/schoolExam';
import { compressImage } from '../utils/compressImage';
import { getErrorMessage } from '../utils/errorMessage';
import '../styles/pages/tasks.css';
import PhotoTips from '../components/eh/PhotoTips';

const LETTERS = 'ABCDEF';
const SHOW_WRONG = 3;

function status(e: MyExam) {
  const s = e.sheet;
  if (!s) return e.can_upload ? '还没传卷子' : e.doc_id ? '老师来传卷子' : '老师还在准备题目';
  if (s.status === 'pending') return '正在读…';
  if (s.status === 'failed') return '没读出来,再拍一次';
  return '看看丢分在哪';
}

/** 列表每一行: 状态的颜色 + 右边写下一步(整行都能点,右边那个只是样子) */
function rowLook(e: MyExam): { tone: string; ico: string; act: 'shoot' | 'reshoot' | 'chev' | 'wait' } {
  const s = e.sheet;
  if (!s) return e.can_upload ? { tone: 'todo', ico: 'eh-orange', act: 'shoot' } : { tone: 'wait', ico: '', act: 'chev' };
  if (s.status === 'pending') return { tone: 'reading', ico: 'eh-sky', act: 'wait' };
  if (s.status === 'failed') return { tone: 'fail', ico: 'eh-coral', act: e.can_upload ? 'reshoot' : 'chev' };
  return { tone: 'done', ico: 'eh-green', act: 'chev' };
}

/** 2026-11-20 → 11 月 20 日(不是这个样子就原样写) */
function dateText(d: string | null | undefined) {
  if (!d) return '';
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(d);
  return m ? `${Number(m[1])} 月 ${Number(m[2])} 日` : d;
}

function fmt(n: number | null | undefined) {
  if (n === null || n === undefined) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** 后端时间是 UTC、常常不带时区后缀: 没写就当 UTC */
function parseServerTime(s: string | null | undefined): number | null {
  if (!s) return null;
  const t = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
  return Number.isFinite(t) ? t : null;
}

/** 选择题孩子写的是字母: 带上那个选项,一眼看出选的是什么 */
function givenText(w: StudentReport['wrong_items'][number]) {
  const i = w.kind === 'mc' && /^[A-F]$/.test(w.given.trim()) ? LETTERS.indexOf(w.given.trim()) : -1;
  return i >= 0 && w.options[i] ? `${w.given.trim()}. ${w.options[i]}` : w.given;
}

// ---------------------------------------------------------------- 拍卷子(孩子版)
/**
 * 一页一张,最多 maxPages 张;每张先在浏览器里压成长边 2000 的 JPEG(手机原图十几 MB,HEIC 也转成 JPEG)。
 * 手机「拍一页」走系统相机;电脑 / 平板「打开摄像头」在网页里拍;都能「从相册选」(可以一次选好几张)。
 * 逻辑和 components/schoolExam/SheetPhotoPicker 一样(那个老师页还在用),这里只换样子。
 */
interface Shot { blob: Blob; url: string }

function KidSheetPicker({ maxPages, sending, onSend }: { maxPages: number; sending: boolean; onSend: (photos: Blob[]) => Promise<boolean> }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [camera, setCamera] = useState(false);
  const [working, setWorking] = useState(false);
  const shotsRef = useRef<Shot[]>([]);
  const camInput = useRef<HTMLInputElement>(null);
  const pickInput = useRef<HTMLInputElement>(null);

  useEffect(() => { shotsRef.current = shots; }, [shots]);
  useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)), []);

  const add = async (files: Array<Blob | File>) => {
    const room = maxPages - shots.length;
    if (room <= 0) {
      toast.error(`一次最多 ${maxPages} 页`);
      return;
    }
    if (files.length > room) toast.error(`一次最多 ${maxPages} 页,多的没加进来`);
    setWorking(true);
    const out: Shot[] = [];
    for (const f of files.slice(0, room)) {
      try {
        const blob = await compressImage(f as File, 2000, 0.88);
        out.push({ blob, url: URL.createObjectURL(blob) });
      } catch {
        toast.error('有一张照片打不开,换一张试试');
      }
    }
    setShots((old) => [...old, ...out]);
    setWorking(false);
  };

  const remove = (i: number) => setShots((old) => {
    URL.revokeObjectURL(old[i].url);
    return old.filter((_, j) => j !== i);
  });

  const send = async () => {
    if (!shots.length || sending) return;
    // 传成功了才清掉(传失败照片还在,不用重拍)
    if (await onSend(shots.map((s) => s.blob))) {
      setShots((old) => { old.forEach((s) => URL.revokeObjectURL(s.url)); return []; });
    }
  };

  // 「再拍一页」: 手机走系统相机,电脑 / 平板打开网页摄像头(和上面两个按钮的分法一样,640 为界)
  const shootOne = () => {
    if (window.matchMedia?.('(min-width: 640px)').matches) setCamera(true);
    else camInput.current?.click();
  };
  const busy = working || sending;
  const full = shots.length >= maxPages;

  return (
    <div className="eh-col eh-gap-16">
      <div className="eh-tk-pick">
        <button type="button" className="eh-tk-main eh-tk-only-m" onClick={() => camInput.current?.click()} disabled={busy || full}>
          <EhIcon name="camera" />拍一页
        </button>
        <button type="button" className="eh-tk-main eh-tk-only-d" onClick={() => setCamera(true)} disabled={busy || full}>
          <EhIcon name="camera" />打开摄像头
        </button>
        <button type="button" onClick={() => pickInput.current?.click()} disabled={busy || full}>
          <EhIcon name="plus" />从相册选
        </button>
        <input ref={camInput} type="file" accept="image/*" capture="environment" hidden
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void add([f]); }} />
        <input ref={pickInput} type="file" accept="image/*" multiple hidden
          onChange={(e) => { const fs = Array.from(e.target.files || []); e.target.value = ''; if (fs.length) void add(fs); }} />
      </div>

      {(shots.length > 0 || working) && (
        <div className="eh-fade">
          <div className="eh-row eh-between">
            <span className="eh-h3">已经拍了 <span className="eh-num">{shots.length}</span> 页</span>
            <span className="eh-t-xs eh-faint">最多 {maxPages} 页</span>
          </div>
          <div className="eh-tk-thumbs eh-mt-8">
            {shots.map((s, i) => (
              <div key={s.url} className="eh-tk-thumb">
                <img src={s.url} alt={`第 ${i + 1} 页`} />
                <span className="eh-tk-pg">{i + 1}</span>
                <button type="button" className="eh-tk-x" aria-label={`去掉第 ${i + 1} 页`} onClick={() => remove(i)} disabled={sending}>
                  <EhIcon name="close" />
                </button>
              </div>
            ))}
            {working && <div className="eh-tk-thumb eh-tk-busy" aria-label="正在处理照片"><div className="eh-tk-spin" /></div>}
            {!working && !full && (
              <button type="button" className="eh-tk-thumb eh-tk-add" onClick={shootOne} disabled={busy}>再拍<br />一页</button>
            )}
          </div>
        </div>
      )}

      <div className="eh-inset eh-tk-lock">
        <span className="eh-tile-ico eh-green" aria-hidden="true"><img src="/eh/ico/lock.webp" alt="" /></span>
        <span>照片读完就删,不存。卷子上你的名字也会去掉。</span>
      </div>

      {shots.length > 0 && (
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => void send()} disabled={sending || working}>
          {sending ? '正在传…' : `传这 ${shots.length} 页`}
        </button>
      )}
      {camera && (
        <CameraCapture onClose={() => setCamera(false)} onCapture={(b) => { setCamera(false); void add([b]); }} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 丢分在哪(孩子版)
/** 口径在后端 services/school_exam.student_report;孩子版的话: 「接下来每天的小卷会先练这些」,不出现「弱」字 */
function KidReport({ report, side }: { report: StudentReport; side?: ReactNode }) {
  const s = report.score;
  const hasScore = s.total !== null || s.sections.some((x) => x.score !== null);
  const [allWrong, setAllWrong] = useState(false);
  const wrong = allWrong ? report.wrong_items : report.wrong_items.slice(0, SHOW_WRONG);
  const confirm = report.sheet?.status === 'done' ? report.sheet.confirm : 0;
  const ratio = s.total !== null && s.full ? s.total / s.full : null;
  const art = ratio === null ? 'exam' : ratio >= 0.95 ? 'result-great' : ratio >= 0.6 ? 'result-good' : 'result-retry';

  return (
    <div className="eh-tk-rep">
      <div className="eh-tk-rep-l">
        <section className="eh-card eh-pad-lg eh-tk-o1 eh-fade" aria-label="分数">
          {!hasScore ? (
            <>
              <h2 className="eh-h2">分数</h2>
              <p className="eh-t-sm eh-muted" style={{ margin: '6px 0 0' }}>还没有分数。拍好卷子传上来,卷子上写了分的会自动读出来。</p>
            </>
          ) : (
            <>
              <div className="eh-row eh-between">
                <div>
                  <div className="eh-t-sm eh-muted">这次考了</div>
                  <div className="eh-tk-bigscore">{fmt(s.total)}<small>/{fmt(s.full)}</small></div>
                </div>
                <img src={`/eh/art/${art}.webp`} alt="" className="eh-tk-scoreart" />
              </div>
              {s.sections.length > 0 && <div className="eh-divider" style={{ margin: '14px 0' }} />}
              {s.sections.map((x) => {
                const pct = x.score !== null && x.full ? Math.max(0, Math.min(100, (x.score / x.full) * 100)) : null;
                const allRight = x.lost === 0 && x.score !== null;
                return (
                  <div key={x.name} className="eh-tk-sec">
                    <span className="eh-tk-sec-name">{x.name}</span>
                    <div className={`eh-bar ${allRight ? 'eh-green' : ''}`} aria-hidden="true"><i style={{ width: `${pct ?? 0}%` }} /></div>
                    <span className="eh-tk-sec-n">
                      {fmt(x.score)}/{fmt(x.full)}
                      {x.lost !== null && x.lost > 0 && <span className="eh-tk-lost">丢 {fmt(x.lost)}</span>}
                      {allRight && <span className="eh-tk-lost eh-tk-zero">全对</span>}
                    </span>
                  </div>
                );
              })}
            </>
          )}
          {confirm > 0 && <div className="eh-inset eh-t-sm eh-mt-12">有 {confirm} 道题看不太清,等老师确认以后再算进来。</div>}
        </section>

        {report.wrong_items.length > 0 && (
          <section className="eh-card eh-tk-o4" aria-label="错了的题">
            <div style={{ padding: '14px 14px 0' }}><h2 className="eh-h2">错了的题(<span className="eh-num">{report.wrong_items.length}</span>)</h2></div>
            {wrong.map((w) => (
              <div key={w.item_id} className="eh-tk-wq">
                <div className="eh-t-sm eh-b">{w.section ? `${w.section} ` : ''}{w.no ? `第 ${w.no} 题` : ''}</div>
                <div className="eh-tk-wq-stem">{w.stem}</div>
                {w.kind === 'mc' && w.options.length > 0 && (
                  <div className="eh-tk-wq-opts">{w.options.map((o, i) => <span key={i}>{LETTERS[i]}. {o}</span>)}</div>
                )}
                <dl className="eh-tk-ans">
                  <dt>你写的</dt>
                  <dd>{w.given ? <span className="eh-strike">{givenText(w)}</span> : <span className="eh-muted">(没写)</span>}</dd>
                  <dt>正确答案</dt>
                  <dd className="eh-c-green">{w.answer}</dd>
                </dl>
                {w.why && <div className="eh-tk-explain"><b>选它错在:</b>{w.why}</div>}
                {w.explain && <div className="eh-tk-explain"><b>讲解:</b>{w.explain}</div>}
              </div>
            ))}
            {report.wrong_items.length > SHOW_WRONG && (
              <div style={{ padding: '0 14px 14px' }}>
                <button type="button" className="eh-btn eh-btn-ghost eh-block eh-sm" onClick={() => setAllWrong((v) => !v)} aria-expanded={allWrong}>
                  {allWrong ? '收起' : `再看 ${report.wrong_items.length - SHOW_WRONG} 道`}
                </button>
              </div>
            )}
          </section>
        )}

        {report.recorded > 0 && report.wrong_items.length === 0 && (
          <section className="eh-card eh-pad eh-row eh-tk-o4">
            <span className="eh-tile-ico eh-green" aria-hidden="true"><img src="/eh/ico/party.webp" alt="" /></span>
            <p className="eh-t-md" style={{ margin: 0 }}>拆出来的 <span className="eh-num">{report.recorded}</span> 道题都做对了。</p>
          </section>
        )}
      </div>

      <div className="eh-tk-rep-r">
        {report.kps.length > 0 && (
          <section className="eh-card eh-pad eh-tk-o2" aria-label="丢分最多的知识点">
            <h2 className="eh-h2">丢分最多的知识点</h2>
            <p className="eh-t-sm eh-muted" style={{ margin: '4px 0 0' }}>接下来每天的「今日小卷」会先练这几个。</p>
            {report.kps.map((k, i) => (
              <div key={k.kp} className="eh-tk-kpl">
                <span className="eh-tile-ico eh-orange" aria-hidden="true">{i + 1}</span>
                <div className="eh-grow">
                  <div className="eh-h3">{k.kid}</div>
                  <div className="eh-t-sm eh-muted">错 {k.wrong} 题,考了 {k.total} 题{k.codes.length > 0 ? ` · 常犯:${k.codes.join(';')}` : ''}</div>
                </div>
              </div>
            ))}
            {report.ok_kps.length > 0 && <div className="eh-t-sm eh-muted">这些考到了都做对了:{report.ok_kps.join('、')}</div>}
          </section>
        )}
        {report.untracked.length > 0 && (
          <section className="eh-card eh-pad eh-tk-o3" aria-label="只能看分数的大题">
            <h2 className="eh-h3">只能看分数的大题</h2>
            <p className="eh-t-sm" style={{ margin: '6px 0 0' }}>{report.untracked.map((u) => `${u.name}丢了 ${fmt(u.lost)} 分`).join(';')}。</p>
            <p className="eh-t-xs eh-muted" style={{ margin: '6px 0 0' }}>这几道大题没有拆成一道道题(听力、完形、阅读、作文这类),只能看出丢了多少分,看不出具体是哪个知识点。</p>
          </section>
        )}
        {side && <div className="eh-tk-o5 eh-col eh-gap-16">{side}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 页面
export default function StudentSchoolExams() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const examId = Number(params.get('exam')) || null;
  const [list, setList] = useState<{ enabled: boolean; reason: string; items: MyExam[] } | null>(null);
  const [listErr, setListErr] = useState('');
  // 报告带着是哪次考试的: 换了考试先不显示上一次的
  const [loaded, setLoaded] = useState<{ id: number; data: StudentReport } | null>(null);
  const rep = loaded && loaded.id === examId ? loaded.data : null;
  const [repErr, setRepErr] = useState<{ id: number; message: string } | null>(null);
  const [sending, setSending] = useState(false);
  const hasRep = useRef(false);
  hasRep.current = !!rep;

  const loadList = useCallback(() => {
    setListErr('');
    listMyExams().then(setList).catch((e) => setListErr(getErrorMessage(e, '没加载出来')));
  }, []);
  useEffect(() => { loadList(); }, [loadList]);

  const load = useCallback(async () => {
    if (!examId) return;
    try {
      const data = await getMyReport(examId);
      setLoaded({ id: examId, data });
      setRepErr(null);
    } catch (e) {
      // 已经在看报告(读卷时每 4 秒问一次)就只提示一下;还一次都没取到就单独一屏写原因
      if (hasRep.current) toast.error(getErrorMessage(e, '没加载出来'));
      else setRepErr({ id: examId, message: getErrorMessage(e, '没加载出来') });
    }
  }, [examId]);
  useEffect(() => { void load(); }, [load]);
  const pending = rep?.sheet?.status === 'pending';
  useEffect(() => {
    if (!pending) return undefined;
    const t = window.setInterval(() => { void load(); }, 4000);
    return () => window.clearInterval(t);
  }, [pending, load]);

  // 正在读: 走秒(从卷子传上来那一刻算;对不上就从打开这一页算)
  const [tick, setTick] = useState(() => Date.now());
  const seenPendingAt = useRef<number | null>(null);
  useEffect(() => {
    if (!pending) { seenPendingAt.current = null; return undefined; }
    if (seenPendingAt.current === null) seenPendingAt.current = Date.now();
    const t = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [pending]);

  const upload = async (photos: Blob[]) => {
    if (!examId) return false;
    setSending(true);
    try {
      await uploadMySheet(examId, photos);
      toast.success('传上去了,一两分钟就读好');
      await load();
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e, '没传上去'));
      return false;
    } finally {
      setSending(false);
    }
  };

  const back = () => (examId ? setParams({}) : navigate('/student/dashboard'));
  const toList = () => setParams({});

  // ---------- 顶栏
  const exam = rep?.exam;
  const sub = exam
    ? [dateText(exam.exam_date), exam.full_score ? `满分 ${fmt(exam.full_score)}` : ''].filter(Boolean).join(' · ')
    : examId ? '' : '拍老师批改过的卷子,看丢分丢在哪';
  const top = <EhTopbar title={exam ? exam.name : '学校考卷'} sub={sub || undefined} back={back} lined />;

  // ---------- 列表
  if (!examId) {
    return (
      <div className="eh-root eh-app">
        {top}
        <main className="eh-page">
          {listErr ? (
            <section className="eh-card eh-tk-card-state eh-fade">
              <EhState kind="error" title="考试列表没加载出来"
                desc={`${listErr.replace(/[。.!!]+$/, '')}。不是没有考试,传过的卷子都还在,再试一次。`}
                action={<button type="button" className="eh-btn eh-btn-primary" style={{ minWidth: 200 }} onClick={loadList}>再试一次</button>} />
            </section>
          ) : !list ? (
            <div className="eh-card eh-col eh-gap-12 eh-pad" aria-busy="true" aria-label="正在取考试列表">
              {[0, 1, 2].map((i) => <div key={i} className="eh-skel" style={{ height: 56 }} />)}
            </div>
          ) : !list.enabled ? (
            <section className="eh-card eh-tk-card-state eh-fade">
              <EhState kind="locked" art="/eh/art/pg-schoolexam.webp" title="学校考卷还没开放" desc={list.reason}
                action={<button type="button" className="eh-btn eh-btn-primary" style={{ minWidth: 200 }} onClick={() => navigate('/student/learn')}>回学习</button>} />
            </section>
          ) : list.items.length === 0 ? (
            <section className="eh-card eh-tk-card-state eh-fade">
              <EhState kind="empty" art="/eh/art/pg-schoolexam.webp" title="老师还没建考试"
                desc="在学校考完,老师把这次考试建好了,这里就会出现。到时候把批改过的卷子拍下来传上来。"
                action={<button type="button" className="eh-btn eh-btn-primary" style={{ minWidth: 200 }} onClick={() => navigate('/student/learn')}>回学习</button>} />
            </section>
          ) : (
            <div className="eh-split">
              <section className="eh-card eh-list eh-fade" aria-label="学校考试">
                {list.items.map((e) => {
                  const look = rowLook(e);
                  return (
                    <button key={e.id} type="button" className="eh-tk-exam" onClick={() => setParams({ exam: String(e.id) })}>
                      <span className={`eh-tile-ico ${look.ico}`} style={look.ico ? undefined : { background: 'var(--paper-2)' }} aria-hidden="true">📝</span>
                      <span className="eh-grow">
                        <span className="eh-h3" style={{ display: 'block' }}>{e.name}</span>
                        <span className="eh-tk-meta">
                          {e.exam_date && <span>{dateText(e.exam_date)}</span>}
                          <span className={`eh-tk-status eh-tk-${look.tone}`}>{look.act === 'reshoot' ? '没读出来' : status(e)}</span>
                        </span>
                      </span>
                      {look.act === 'shoot' && <span className="eh-btn eh-btn-primary eh-sm eh-tk-act">拍卷子</span>}
                      {look.act === 'reshoot' && <span className="eh-btn eh-btn-ghost eh-sm eh-tk-act">再拍一次</span>}
                      {look.act === 'wait' && <span className="eh-t-xs eh-faint">一两分钟</span>}
                      {look.act === 'chev' && <EhIcon name="chevron" className="eh-tk-chev" />}
                    </button>
                  );
                })}
              </section>
              <aside className="eh-side">
                <div className="eh-card eh-pad eh-tk-howto eh-section">
                  <div className="eh-row"><img src="/eh/art/exam.webp" alt="" /><h2 className="eh-h2">怎么用</h2></div>
                  <p className="eh-t-sm" style={{ margin: 0 }}>在学校考完、老师把卷子批改好发回来以后,把卷子拍下来传上来,就能看到这次丢分丢在哪,接下来每天的小卷先练这几个点。</p>
                  <p className="eh-t-xs eh-muted" style={{ margin: 0 }}>照片读完就删掉,不保存。</p>
                </div>
              </aside>
            </div>
          )}
        </main>
      </div>
    );
  }

  // ---------- 一次考试
  const sheet = rep?.sheet;
  const showReport = !!rep && (sheet?.status === 'done' || rep.score.total !== null);
  const sentAt = parseServerTime(sheet?.created_at);
  const startAt = sentAt !== null && sentAt <= tick ? sentAt : (seenPendingAt.current ?? tick);
  const waited = Math.max(0, Math.round((tick - startAt) / 1000));
  const teacher = rep?.exam.created_by_name || '老师';

  const uploadCard = rep && rep.can_upload && !pending ? (
    <section className="eh-card eh-pad-lg eh-col eh-gap-16 eh-fade" aria-label={sheet ? '再拍一次' : '拍你的卷子'}>
      <div>
        <h2 className="eh-h2">{sheet ? '再拍一次' : '拍老师批改过的那份'}</h2>
        <p className="eh-t-sm eh-muted" style={{ margin: '4px 0 0' }}>一页一张,整页摆平、开灯、离近一点。</p>
      </div>
      {!sheet && <PhotoTips />}
      <KidSheetPicker maxPages={rep.max_pages || 8} sending={sending} onSend={upload} />
    </section>
  ) : null;
  const tipsCard = (
    <div className="eh-card eh-pad eh-col eh-gap-8">
      <h2 className="eh-h3">拍得清楚,读得才准</h2>
      <div className="eh-tk-tips">
        <div>· 老师打的勾、叉、扣的分都要拍进去</div>
        <div>· 不要拍到别的同学的卷子</div>
        <div>· 拍歪了、糊了,点 ✕ 去掉重拍</div>
      </div>
    </div>
  );

  return (
    <div className="eh-root eh-app">
      {top}
      <main className="eh-page eh-col eh-gap-16">
        {!rep && repErr?.id === examId ? (
          <section className="eh-card eh-tk-card-state eh-fade">
            <EhState kind="error" title="这次考试没打开"
              desc={`${repErr.message.replace(/[。.!!]+$/, '')}。传过的卷子都还在,再试一次。`}
              action={(
                <>
                  <button type="button" className="eh-btn eh-btn-ghost" onClick={toList}>回考试列表</button>
                  <button type="button" className="eh-btn eh-btn-primary" onClick={() => void load()}>再试一次</button>
                </>
              )} />
          </section>
        ) : !rep ? (
          <div className="eh-card eh-col eh-gap-12 eh-pad-lg" aria-busy="true" aria-label="正在取这次考试">
            <div className="eh-skel" style={{ height: 56, width: '45%' }} />
            {[0, 1, 2].map((i) => <div key={i} className="eh-skel" style={{ height: 18 }} />)}
          </div>
        ) : (
          <>
            {pending && (
              <section className="eh-card eh-pad-lg eh-col eh-gap-16 eh-center eh-tk-card-state eh-fade" role="status">
                <div className="eh-tk-spin eh-tk-sky" aria-hidden="true" />
                <h1 className="eh-h1">正在读你的卷子…</h1>
                <div className="eh-t-sm eh-muted">已经 <b className="eh-num">{waited}</b> 秒 · 一般一两分钟</div>
                <p className="eh-t-sm" style={{ margin: 0 }}>可以先去做别的,读好了这里会变成「看看丢分在哪」。读不出来也会告诉你为什么。</p>
                <button type="button" className="eh-btn eh-btn-ghost eh-block" onClick={toList}>先去做别的</button>
              </section>
            )}

            {sheet?.status === 'failed' && (
              <section className="eh-card eh-pad-lg eh-col eh-gap-12 eh-center eh-tk-card-state eh-fade" role="alert">
                <img src="/eh/art/error.webp" alt="" className="eh-tk-art" />
                <h1 className="eh-h1">这份没读出来</h1>
                <p className="eh-muted" style={{ margin: 0 }}>{sheet.reason || '这份没读出来,再拍一次'}</p>
                {rep.can_upload && <div className="eh-inset eh-t-sm">这次不算数。在下面重新拍,开灯、离近一点。</div>}
              </section>
            )}

            {showReport ? (
              <KidReport report={rep} side={uploadCard} />
            ) : uploadCard ? (
              <div className="eh-split">
                <section>{uploadCard}</section>
                <aside className="eh-side"><div className="eh-section">{tipsCard}</div></aside>
              </div>
            ) : null}

            {!pending && !rep.can_upload && !sheet && (
              <section className="eh-card eh-pad-lg eh-tk-card-state eh-fade">
                <div className="eh-state" style={{ padding: '8px 0' }}>
                  <img src="/eh/art/exam.webp" alt="" />
                  {rep.exam.doc_id ? (
                    <>
                      <div className="eh-h2">这次考试由{teacher}来传卷子</div>
                      <p>{teacher}拍好传上来以后,这里就能看到丢分在哪。</p>
                    </>
                  ) : (
                    <>
                      <div className="eh-h2">{teacher}还在准备这次考试的题目</div>
                      <p>题目放进来以后,才能对着你的卷子一道一道看。准备好了就能拍卷子传上来。</p>
                      <div className="eh-inset eh-t-sm eh-mt-8" style={{ textAlign: 'left' }}>先把老师批改过的卷子收好,别弄丢、别折坏。要是这次老师直接录分数,就不用你拍了。</div>
                    </>
                  )}
                  <button type="button" className="eh-btn eh-btn-primary eh-mt-8" style={{ minWidth: 200 }} onClick={toList}>回考试列表</button>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
