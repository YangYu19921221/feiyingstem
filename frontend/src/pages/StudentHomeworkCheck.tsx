/**
 * 作业批改(2026-10-30): 拍一页做完的英语作业 → 小鹰老师逐题批改 → 错题自己改。规则真源 backend/services/homework_check.py
 *
 * - 手机: 「拍照」走系统相机(input capture=environment);电脑 / 平板: 「打开摄像头」在网页里拍(CameraCapture),
 *   都能「选一张照片」。拍完先给孩子看一眼清不清楚,再点「交给小鹰老师批」(扣 1 次)
 * - 批改在后台跑,页面每 3 秒问一次;关了页面再进来接着等(status.pending)
 * - 错题只给提示,孩子在框里写改好的答案;改对了看讲解,改了 2 次还不对才给答案。没写的题永远不给答案
 * - 「批错了?」只做记号给老师看
 *
 * 2026-12「折纸课桌」改版(样式 styles/pages/homework-check.css,类名 eh-hc-;原型 .impeccable/mocks/student-redesign/screens/ai/homework-check.html):
 *   上面这些逻辑没动,只换样子。有意改的交互:
 *   - 四条规矩一条一行写在拍照按钮上面;次数用完时拍照按钮的位置换成「请老师加次数」(和小鹰老师那页同一个请求)
 *   - 看照片 / 在批 / 看结果时,顶栏返回键回到作业批改首页(第一次进来那一屏才回上一页)
 *   - 批完的结果里错题、没写的排前面,全对的题收成一行,点「展开」才列出来(每题照样能点「批错了?」)
 *   - 没写的题试满了次数,给一个「问小鹰老师这一题」按钮(只把题目填进输入框,孩子自己发)
 *   - 没开放 / 用不了 / 网络没连上分开写原因,能「再试一次」
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { compressImage } from '../utils/compressImage';
import { getErrorMessage } from '../utils/errorMessage';
import { toast } from '../components/Toast';
import CameraCapture from '../components/homework/CameraCapture';
import EhIcon from '../components/eh/EhIcon';
import EhTopbar from '../components/eh/EhTopbar';
import { requestMoreTutor } from '../api/tutor';
import { homeworkCheckApi, type CheckItem, type CheckStatus, type HomeworkCheck } from '../api/homeworkCheck';
import '../styles/pages/homework-check.css';
import PhotoTips from '../components/eh/PhotoTips';

const POLL_MS = 3000;
/** 状态接口没连上时的那句(页面据此显示「网络没连上」那一屏) */
const NET_REASON = '现在打不开,稍后再试';

const fmt = (iso: string | null) =>
  iso ? new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }) : '';

/** 手机 / 平板上系统相机更好用;电脑上没有系统相机,只能在网页里开摄像头 */
const isTouch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

const RESULT_STYLE: Record<CheckItem['result'], { label: string; cls: string }> = {
  right: { label: '对', cls: 'eh-ok' },
  wrong: { label: '错', cls: 'eh-no' },
  unclear: { label: '没看清', cls: 'eh-unclear' },
  blank: { label: '没写', cls: 'eh-blank' },
};

function badgeOf(item: CheckItem) {
  if (item.fixed) return { label: '改对了', cls: 'eh-fixed' };
  if (!item.checkable && item.result !== 'right') return { label: '看建议', cls: 'eh-blank' };
  return RESULT_STYLE[item.result];
}

function ItemCard({ checkId, item, onChange, revealAfter }: {
  checkId: number; item: CheckItem; onChange: (it: CheckItem, fixed?: number) => void; revealAfter: number;
}) {
  const navigate = useNavigate();
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const done = item.result === 'right' || item.fixed;
  const badge = badgeOf(item);
  const blank = item.result === 'blank';

  const submit = async () => {
    if (busy || !answer.trim()) return;
    setBusy(true);
    try {
      const r = await homeworkCheckApi.fix(checkId, item.idx, answer.trim());
      onChange(r.item, r.fixed);
      if (r.ok) {
        setMsg({ ok: true, text: '改对了!' });
      } else if (r.item.revealed) {
        setMsg({ ok: false, text: '还不对。下面是答案和讲解,照着在本子上改一遍' });
      } else {
        setMsg({ ok: false, text: r.item.tries_left > 0 ? `还不对,再想想提示(还能试 ${r.item.tries_left} 次)` : '还不对' });
      }
      setAnswer('');
    } catch (e) {
      setMsg({ ok: false, text: getErrorMessage(e, '没提交上,再试一次') });
    } finally {
      setBusy(false);
    }
  };

  const dispute = async () => {
    try {
      const r = await homeworkCheckApi.dispute(checkId, item.idx);
      onChange(r.item);
      toast.success('已经告诉老师了,老师会再看一下');
    } catch (e) {
      toast.error(getErrorMessage(e, '没提交上'));
    }
  };

  return (
    <li className="eh-hc-item">
      <div className="eh-row-top eh-between">
        <p className="eh-hc-q" style={{ margin: 0 }}><span className="eh-hc-no">{item.no}</span>{item.question}</p>
        <span className={`eh-hc-badge ${badge.cls}`}>{badge.label}</span>
      </div>

      {/* 孩子写的(和后来改的) */}
      {blank ? (
        <p className="eh-hc-mine" style={{ marginBottom: 0 }}>
          {item.fixed
            ? <>这题空着,后来自己写对了{item.last ? <>: <b className="eh-hc-ok">{item.last}</b></> : null}</>
            : item.tries > 0
              ? <>这题空着,后来自己写了 <span className="eh-num">{item.tries}</span> 次{item.last ? <>,最近一次写的 <b className="eh-strike">{item.last}</b></> : null}</>
              : item.checkable ? '这题空着,先自己做一个 —— 没写的题小鹰老师不给答案。' : '这题空着。'}
        </p>
      ) : (
        <p className="eh-hc-mine" style={{ marginBottom: 0 }}>
          你写的{' '}
          {item.answer
            ? <b className={item.result === 'right' ? 'eh-hc-ok' : item.checkable ? 'eh-strike' : ''}>{item.answer}</b>
            : <span className="eh-faint">(没看清)</span>}
          {item.fixed && item.last
            ? <> → 改成 <b className="eh-hc-ok">{item.last}</b></>
            : !done && item.tries > 0 && item.last ? <> · 改过 <b className="eh-strike">{item.last}</b></> : null}
        </p>
      )}

      {!done && item.hint && (
        <div className="eh-hc-hint">
          <span aria-hidden="true">💡</span>
          <span><b>{item.checkable ? '提示: ' : '修改建议: '}</b>{item.hint}</span>
        </div>
      )}

      {item.can_fix && (
        <div className="eh-hc-fix">
          <label htmlFor={`fix-${item.idx}`}>
            {blank ? '先自己写一个答案' : '写下改好的答案'}
            {!blank && item.tries === 0 && `(改 ${revealAfter} 次还不对,小鹰老师就告诉你答案)`}
            {blank && item.tries > 0 && `(还能试 ${item.tries_left} 次)`}
          </label>
          <div className="eh-row">
            <input
              id={`fix-${item.idx}`}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit(); }}
              maxLength={120}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="eh-field eh-word eh-hc-in"
              placeholder={item.question.includes('A.') ? '比如 A' : '在这里写'}
            />
            <button type="button" onClick={submit} disabled={busy || !answer.trim()} className="eh-btn eh-btn-primary">
              {busy ? '在看…' : '看看对不对'}
            </button>
          </div>
        </div>
      )}
      {msg && <p className={`eh-hc-msg ${msg.ok ? 'eh-ok' : 'eh-no'}`} role="status">{msg.text}</p>}
      {/* 刷新 / 换设备回来: 当场那句提示没了,改了还不对出了答案的这题照样写明为什么 */}
      {!msg && item.revealed && !item.fixed && (
        <div className="eh-fb eh-no eh-mt-8" style={{ padding: '10px 12px' }}>
          <div className="eh-t-sm eh-b">改了 {item.tries} 次还不对,下面是答案和讲解,照着在本子上改一遍。</div>
        </div>
      )}

      {/* 没写的题永远不给答案: 试满了次数,别让孩子对着这个框一直猜 */}
      {blank && item.checkable && !item.can_fix && !item.fixed && (
        <div className="eh-hc-ask" role="status">
          <span>这题试了好几次了,问问小鹰老师或者你的老师吧。没写的题,小鹰老师不会直接给答案。</span>
          <button
            type="button"
            className="eh-btn eh-btn-ghost eh-sm"
            onClick={() => navigate('/student/tutor', { state: { q: `作业里这一题我试了好几次还不会,能给我讲讲思路吗?\n${item.question}`.slice(0, 500) } })}
          >
            问小鹰老师这一题
          </button>
        </div>
      )}

      {(item.correct.length > 0 || item.explain) && (
        <div className="eh-hc-answer">
          {item.correct.length > 0 && (
            <div><b>答案: </b><span className="eh-word">{item.correct.join(' / ')}</span></div>
          )}
          {item.explain && <div className={item.correct.length > 0 ? 'eh-t-sm eh-mt-4' : 'eh-t-sm'}>{item.explain}</div>}
        </div>
      )}
      {!item.checkable && <p className="eh-t-xs eh-faint eh-mt-8" style={{ marginBottom: 0 }}>作文和开放题只给建议,在本子上改就好。</p>}

      <div className="eh-hc-foot">
        {item.disputed ? (
          <span className="eh-hc-flagged">已经告诉老师这题可能批错了</span>
        ) : (
          <button type="button" onClick={dispute} className="eh-hc-flag">
            <EhIcon name="flag" /> 批错了?
          </button>
        )}
      </div>
    </li>
  );
}

export default function StudentHomeworkCheck() {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const [status, setStatus] = useState<CheckStatus | null>(null);
  const [history, setHistory] = useState<HomeworkCheck[]>([]);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [camera, setCamera] = useState(false);
  const [sending, setSending] = useState(false);
  const [current, setCurrent] = useState<HomeworkCheck | null>(null);
  const [waitSec, setWaitSec] = useState(0);
  // 次数用完时「请老师加次数」(和小鹰老师那页同一个请求)
  const [asked, setAsked] = useState(false);
  const [asking, setAsking] = useState(false);
  // 全对的题默认收成一行
  const [showRight, setShowRight] = useState(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pollRef = useRef<number | null>(null);
  const touch = isTouch();

  const loadHistory = useCallback(() => {
    homeworkCheckApi.list().then(setHistory).catch(() => {});
  }, []);

  const stopPoll = () => {
    if (pollRef.current) window.clearTimeout(pollRef.current);
    pollRef.current = null;
  };

  const open = useCallback(async (id: number) => {
    stopPoll();
    try {
      const c = await homeworkCheckApi.get(id);
      setCurrent(c);
      if (c.status === 'pending') {
        pollRef.current = window.setTimeout(() => { void open(id); }, POLL_MS);
      } else {
        loadHistory();
        homeworkCheckApi.status().then(setStatus).catch(() => {});
      }
    } catch (e) {
      toast.error(getErrorMessage(e, '打不开这一页'));
    }
  }, [loadHistory]);

  const loadStatus = useCallback(() => {
    homeworkCheckApi.status().then((s) => {
      setStatus(s);
      if (s.pending) void open(s.pending);
    }).catch(() => setStatus({ enabled: false, reason: NET_REASON, left: 0, cost: 1, reveal_after: 2, pending: null }));
  }, [open]);

  useEffect(() => {
    loadStatus();
    loadHistory();
    return stopPoll;
  }, [loadStatus, loadHistory]);

  // 等批改时走秒(孩子知道没卡住)
  useEffect(() => {
    if (current?.status !== 'pending') { setWaitSec(0); return; }
    const t = window.setInterval(() => setWaitSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [current?.status, current?.id]);

  // 换了一页结果: 全对的题重新收起来
  useEffect(() => { setShowRight(false); }, [current?.id]);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  // 预览照片时 Esc = 重拍(摄像头开着时它自己管 Esc)
  const previewing = !!photo && !current && !camera;
  useEffect(() => {
    if (!previewing) return;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setPhoto(null); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [previewing]);

  const takePhoto = async (file: Blob | undefined) => {
    if (!file) return;
    try {
      // 手机原图十几 MB: 先在浏览器里压成长边 2000 的 JPEG(手写字够看清,HEIC 也转成 JPEG)
      const blob = await compressImage(file as File, 2000, 0.88);
      setPhoto((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { blob, url: URL.createObjectURL(blob) };
      });
      setCurrent(null);
    } catch {
      toast.error('这张照片打不开,换一张试试');
    }
  };

  const send = async () => {
    if (!photo || sending) return;
    setSending(true);
    try {
      const { id } = await homeworkCheckApi.start(photo.blob);
      setPhoto(null);
      setStatus((s) => (s ? { ...s, left: Math.max(0, s.left - s.cost), pending: id } : s));
      await open(id);
    } catch (e) {
      toast.error(getErrorMessage(e, '没交上去,再试一次'));
    } finally {
      setSending(false);
    }
  };

  const onItem = (it: CheckItem, fixed?: number) => {
    setCurrent((c) => {
      if (!c?.items) return c;
      const items = c.items.map((x) => (x.idx === it.idx ? it : x));
      return { ...c, items, fixed: fixed ?? c.fixed };
    });
  };

  const askMore = async () => {
    if (asking || asked) return;
    setAsking(true);
    try {
      await requestMoreTutor();
      setAsked(true);
      toast.success('已经告诉老师了');
    } catch (e) {
      toast.error(getErrorMessage(e, '没发出去,再点一次'));
    } finally {
      setAsking(false);
    }
  };

  const reset = () => { stopPoll(); setCurrent(null); setPhoto(null); };

  const enabled = !!status?.enabled;
  const noTimes = enabled && (status?.left ?? 0) < (status?.cost ?? 1);
  const todo = current?.items?.filter((x) => x.can_fix).length ?? 0;
  const cost = status?.cost ?? 1;
  const pages = Math.floor((status?.left ?? 0) / (status?.cost || 1));
  // 看照片 / 在批 / 看结果时,返回键先回作业批改首页
  const inSub = !!photo || !!current;
  const netDown = !!status && !enabled && status.reason === NET_REASON;
  const closed = !!status && !enabled && !netDown && /没开放/.test(status.reason || '');

  const pickFromHistory = (id: number) => {
    setPhoto(null);
    void open(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const historyBlock = (history.length > 0 && !photo && current?.status !== 'pending') ? (
    <section aria-labelledby="hw-history">
      <div className="eh-section-head"><h2 id="hw-history" className="eh-h2">批过的作业</h2></div>
      <div className="eh-card eh-hc-hist">
        {history.map((h) => (
          <button
            key={h.id}
            type="button"
            onClick={() => pickFromHistory(h.id)}
            className={`eh-hc-hrow ${current?.id === h.id ? 'eh-on' : ''}`}
            aria-current={current?.id === h.id ? 'true' : undefined}
          >
            <span className={`eh-tile-ico ${h.status === 'done' ? 'eh-green' : h.status === 'pending' ? 'eh-sky' : 'eh-hc-plain'}`} aria-hidden="true">
              {h.status === 'done' ? '✅' : h.status === 'pending' ? '⏳' : '📷'}
            </span>
            <span className="eh-grow">
              <span className="eh-h3" style={{ display: 'block' }}>
                {fmt(h.created_at)}{h.status === 'done' ? ` · ${h.total} 题` : ''}
              </span>
              <span className="eh-t-sm eh-muted" style={{ display: 'block' }}>
                {h.status === 'done' ? `对 ${h.right}${h.fixed ? ` · 改对 ${h.fixed}` : ''}`
                  : h.status === 'failed' ? '没批出来(次数已退回)' : '在批…'}
              </span>
            </span>
            <span className="eh-hc-go">看 →</span>
          </button>
        ))}
      </div>
    </section>
  ) : null;

  const items = current?.items || [];
  const todoItems = items.filter((x) => x.result !== 'right');
  const rightItems = items.filter((x) => x.result === 'right');
  const allRight = current?.status === 'done' && current.total > 0 && current.right === current.total;
  const stats: { k: string; v: number; c: string }[] = current?.status === 'done' ? [
    { k: '对了', v: current.right, c: 'eh-c-green' },
    ...(current.wrong > 0 ? [{ k: '错了', v: current.wrong, c: 'eh-c-coral' }] : []),
    ...(current.blank > 0 ? [{ k: '没写', v: current.blank, c: '' }] : []),
    ...(current.fixed > 0 ? [{ k: '改对了', v: current.fixed, c: 'eh-c-sky' }] : []),
  ] : [];
  const failReason = current?.reason || '这页没批出来,次数已经退回';

  return (
    <div className="eh-root eh-hc">
      <EhTopbar
        lined
        title="作业批改"
        back={inSub ? reset : () => goBack()}
        right={enabled ? (
          <span className={`eh-hc-quota ${noTimes ? 'eh-hc-none' : ''}`}>还能批 <b className="eh-num">{pages}</b> 页</span>
        ) : <span style={{ width: 44, flex: 'none' }} />}
      />

      <main className="eh-hc-page">
        {!status && (
          <div className="eh-hc-narrow eh-col eh-gap-12" aria-live="polite">
            <div className="eh-skel" style={{ height: 180, borderRadius: 22 }} />
            <div className="eh-skel" style={{ height: 56, borderRadius: 16 }} />
            <span className="eh-hc-sr">正在打开作业批改</span>
          </div>
        )}

        {status && !enabled && !current && (
          <div className="eh-hc-narrow eh-col eh-gap-16">
            {netDown ? (
              <section className="eh-card eh-pad-lg eh-col eh-gap-12 eh-center" role="alert">
                <img className="eh-hc-art" src="/eh/art/error.webp" alt="" />
                <h1 className="eh-h1">作业批改这会儿打不开</h1>
                <p className="eh-muted" style={{ margin: 0 }}>多半是网络没连上,连上了再点一次。</p>
                <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={loadStatus}>再试一次</button>
                <button type="button" className="eh-btn eh-btn-text" onClick={() => goBack()}>先回去</button>
              </section>
            ) : closed ? (
              <section className="eh-card eh-pad-lg eh-col eh-gap-12 eh-center">
                <img className="eh-hc-art" src="/eh/art/st-tutor-out.webp" alt="" />
                <h1 className="eh-h1">你们学校还没开放作业批改</h1>
                <p className="eh-muted" style={{ margin: 0 }}>作业批改是小鹰老师帮你批的。{status.reason}。不是你哪里没做好。</p>
                <div className="eh-inset eh-t-sm">做完的作业照常交给你的老师批。开放以后,「学习」里会有「作业批改」这张卡。</div>
                <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => navigate('/student/learn')}>回学习</button>
              </section>
            ) : (
              <section className="eh-card eh-pad-lg eh-col eh-gap-12 eh-center" role="alert">
                <img className="eh-hc-art" src="/eh/art/error.webp" alt="" />
                <h1 className="eh-h1">作业批改暂时用不了</h1>
                <p className="eh-muted" style={{ margin: 0 }}>
                  {status.reason || '作业批改现在用不了'}。{/老师/.test(status.reason || '') ? '不是你弄错了什么。' : '不是你弄错了什么,跟你的老师说一声。'}
                </p>
                <div className="eh-inset eh-t-sm">次数一次都没扣;以前批过的作业还能看。</div>
                <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={loadStatus}>再试一次</button>
                <button type="button" className="eh-btn eh-btn-text" onClick={() => goBack()}>先回去</button>
              </section>
            )}
            {historyBlock}
          </div>
        )}

        {enabled && !current && !photo && (
          <div className="eh-split">
            <section className="eh-card eh-pad-lg eh-col eh-gap-16">
              <div className="eh-row-top">
                <img className="eh-hc-intro-art" src="/eh/art/tu-check.webp" alt="" />
                <div>
                  <h1 className="eh-h1">英语作业做完了?拍一页给小鹰老师批</h1>
                  <p className="eh-t-sm eh-muted" style={{ margin: '6px 0 0' }}>一次拍一页,整页放进画面,摆正、光线亮一点。只批英语作业。</p>
                </div>
              </div>
              <PhotoTips />
              <ul className="eh-hc-rules">
                <li><span className="eh-hc-n eh-num">1</span><span><b>做完再拍</b>。这里不是搜答案的地方。</span></li>
                <li><span className="eh-hc-n eh-num">2</span><span><b>错题先给提示</b>,你自己改。</span></li>
                <li><span className="eh-hc-n eh-num">3</span><span><b>改 {status?.reveal_after ?? 2} 次还不对</b>,小鹰老师才告诉你答案和为什么。</span></li>
                <li><span className="eh-hc-n eh-num">4</span><span><b>没写的题不给答案</b>,先自己做一个。</span></li>
              </ul>
              <div className="eh-inset eh-t-sm eh-row">
                <span className="eh-tile-ico eh-green eh-hc-lock" aria-hidden="true"><img src="/eh/ico/lock.webp" alt="" /></span>
                <span>照片批完就删,不保存。批一页用 {cost} 次「问小鹰老师」的次数,照片看不清会退回。</span>
              </div>
              {noTimes ? (
                <div className="eh-col eh-gap-8">
                  <div className="eh-warnline" role="status">「问小鹰老师」的次数用完了,批一页要用 {cost} 次。请老师加了次数,就能接着拍。</div>
                  <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={askMore} disabled={asked || asking}>
                    {asked ? '已经告诉老师了,加好就能拍' : asking ? '正在告诉老师…' : '请老师加次数'}
                  </button>
                  <p className="eh-t-xs eh-muted eh-center" style={{ margin: 0 }}>和「问小鹰老师」用的是同一份次数,在哪边请都一样。</p>
                  <button type="button" className="eh-btn eh-btn-text" onClick={() => navigate('/student/tutor')}>去问小鹰老师 →</button>
                </div>
              ) : (
                <div className="eh-col eh-gap-8">
                  {touch && (
                    <button type="button" onClick={() => cameraInput.current?.click()} className="eh-btn eh-btn-primary eh-block eh-lg">
                      <EhIcon name="camera" className="eh-hc-ico" /> 拍照
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCamera(true)}
                    className={`eh-btn eh-block ${touch ? 'eh-btn-ghost' : 'eh-btn-primary eh-lg'}`}
                  >
                    {!touch && <EhIcon name="camera" className="eh-hc-ico" />} 打开摄像头
                  </button>
                  <button type="button" onClick={() => fileInput.current?.click()} className="eh-btn eh-btn-ghost eh-block">
                    选一张照片
                  </button>
                </div>
              )}
              <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden
                onChange={(e) => { void takePhoto(e.target.files?.[0]); e.target.value = ''; }} />
              <input ref={fileInput} type="file" accept="image/*" hidden
                onChange={(e) => { void takePhoto(e.target.files?.[0]); e.target.value = ''; }} />
            </section>
            <aside className="eh-side">
              {historyBlock || (
                <section>
                  <div className="eh-section-head"><h2 className="eh-h2">批过的作业</h2></div>
                  <div className="eh-inset eh-t-sm eh-muted">还没批过作业。批过的会列在这里,随时回来接着改。</div>
                </section>
              )}
            </aside>
          </div>
        )}

        {photo && !current && (
          <section className="eh-hc-narrow eh-col eh-gap-16">
            <h1 className="eh-h2 eh-center">看一眼:字都看得清吗?</h1>
            <img src={photo.url} alt="要批改的作业" className="eh-hc-photo" />
            <div className="eh-grid-2">
              <button type="button" onClick={() => setPhoto(null)} className="eh-btn eh-btn-ghost">
                重拍 <span className="eh-kbd eh-hide-m">Esc</span>
              </button>
              <button type="button" onClick={send} disabled={sending} className="eh-btn eh-btn-primary">
                {sending ? '在上传…' : '交给小鹰老师批'}
              </button>
            </div>
            <p className="eh-t-xs eh-faint eh-center" style={{ margin: '-6px 0 0' }}>
              交了用 {cost} 次,还剩 {Math.max(0, (status?.left ?? 0) - cost)} 次
            </p>
          </section>
        )}

        {current?.status === 'pending' && (
          <section className="eh-hc-narrow eh-card eh-pad-lg eh-col eh-gap-12 eh-center" role="status">
            <img className="eh-hc-av tutor-bob" src="/tutor-avatar.jpg" alt="" />
            <h1 className="eh-h1">小鹰老师在一题一题看…</h1>
            <div className="eh-t-sm eh-muted">
              一般 15–30 秒<span aria-hidden="true"> · 已经 <b className="eh-num">{waitSec}</b> 秒</span>
            </div>
            <div className="eh-bar eh-hc-bar" aria-hidden="true"><i style={{ width: `${Math.min(95, Math.round((waitSec / 30) * 100))}%` }} /></div>
            {waitSec >= 40 && <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>这页题有点多,再等一会儿</p>}
            <p className="eh-t-xs eh-faint" style={{ margin: 0 }}>关掉页面也会接着批完,回来接着看</p>
          </section>
        )}

        {current?.status === 'failed' && (
          <div className="eh-hc-narrow eh-col eh-gap-16">
            <section className="eh-card eh-pad-lg eh-col eh-gap-12 eh-center" role="alert">
              <img className="eh-hc-art" src="/eh/art/error.webp" alt="" />
              <h1 className="eh-h1">这页没批出来</h1>
              <p className="eh-muted" style={{ margin: 0 }}>{failReason}</p>
              <div className="eh-inset eh-t-sm">
                {/退回/.test(failReason) ? '' : <><b>次数已经退回</b>。</>}
                {enabled ? <>现在还能批 <b className="eh-num">{pages}</b> 页。</> : null}开灯、摆正、离近一点再拍一次。
              </div>
              <button type="button" onClick={reset} className="eh-btn eh-btn-primary eh-block eh-lg">再拍一页</button>
            </section>
            {historyBlock}
          </div>
        )}

        {current?.status === 'done' && (
          <div className="eh-split">
            <section className="eh-col eh-gap-16" aria-labelledby="hw-result">
              <div className="eh-card eh-pad-lg">
                <div className="eh-row eh-between eh-wrap eh-gap-8">
                  <h1 id="hw-result" className="eh-h1">这页批完了</h1>
                  <span className="eh-t-sm eh-muted">一共 <b className="eh-num">{current.total}</b> 题</span>
                </div>
                {/* 全对时只有「对了」一格,和右上角的「一共 N 题」重复,不摆 */}
                {!allRight && (
                  <div className="eh-hc-sum eh-mt-12" style={{ ['--n' as string]: Math.max(stats.length, 2) }}>
                    {stats.map((s) => (
                      <div key={s.k} className="eh-stat"><div className={`eh-v ${s.c}`}>{s.v}</div><div className="eh-k">{s.k}</div></div>
                    ))}
                  </div>
                )}
                {allRight ? (
                  <div className="eh-inset eh-mt-12 eh-hc-great">
                    <img src="/eh/art/result-great.webp" alt="" />
                    <span className="eh-h3">全对,真棒!</span>
                  </div>
                ) : (
                  <div className="eh-inset eh-t-sm eh-mt-12">
                    {todo > 0 ? `还有 ${todo} 题等你改,看提示自己想一想` : '能改的都改完了,记得在本子上也改过来'}
                  </div>
                )}
                {current.reason && <p className="eh-t-xs eh-faint eh-mt-8" style={{ marginBottom: 0 }}>{current.reason}</p>}
              </div>

              {items.length > 0 && (
                <div className="eh-card eh-hc-items">
                  <ul>
                    {todoItems.map((it) => (
                      <ItemCard key={it.idx} checkId={current.id} item={it} onChange={onItem} revealAfter={status?.reveal_after ?? 2} />
                    ))}
                    {rightItems.length > 0 && !showRight && (
                      <li className="eh-hc-item eh-hc-rest">
                        <span className="eh-t-sm eh-muted">
                          {todoItems.length > 0 ? `还有 ${rightItems.length} 题全对` : `${rightItems.length} 题全对`}:
                          {' '}{rightItems.slice(0, 6).map((x) => x.no).join('、')}{rightItems.length > 6 ? ' …' : ''}
                        </span>
                        <button type="button" className="eh-btn eh-btn-text" onClick={() => setShowRight(true)} aria-expanded={false}>展开</button>
                      </li>
                    )}
                    {showRight && rightItems.map((it) => (
                      <ItemCard key={it.idx} checkId={current.id} item={it} onChange={onItem} revealAfter={status?.reveal_after ?? 2} />
                    ))}
                  </ul>
                </div>
              )}
              <p className="eh-t-xs eh-muted" style={{ margin: 0 }}>小鹰老师也可能看错,觉得哪题批错了点那题的「批错了?」,老师会再看。</p>
            </section>
            <aside className="eh-side eh-col eh-gap-12">
              <button type="button" onClick={reset} className="eh-btn eh-btn-primary eh-block eh-lg">
                <EhIcon name="camera" className="eh-hc-ico" /> 再批一页
              </button>
              <button type="button" onClick={() => navigate('/student/tutor', { state: { q: '我作业里有一题还是不会,能讲讲吗?' } })}
                className="eh-btn eh-btn-ghost eh-block">
                还有不会的,问小鹰老师
              </button>
              {historyBlock && <div className="eh-mt-12">{historyBlock}</div>}
            </aside>
          </div>
        )}
      </main>

      {camera && (
        <CameraCapture
          onClose={() => setCamera(false)}
          onCapture={(blob) => { setCamera(false); void takePhoto(blob); }}
        />
      )}
    </div>
  );
}
