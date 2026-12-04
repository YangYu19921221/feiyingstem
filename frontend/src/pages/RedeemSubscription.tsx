import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { redeemCode } from '../api/subscription';
import { getErrorMessage } from '../utils/errorMessage';
import useGoBack from '../hooks/useGoBack';
import EhTopbar from '../components/eh/EhTopbar';
import EhJacket from '../components/eh/EhJacket';
import '../styles/pages/redeem.css';

/**
 * 兑换码(2026-12 新设计,原型 screens/home/redeem.html,样式 styles/pages/redeem.css)。
 * 接口、格式化、校验照旧(handleCodeChange / handleRedeem 的判断一行没改): 只认 2–9 和大写字母,4 位一组补「-」,满 19 位才能兑;
 * 兑完去哪儿以后端返回的 scope 为准(码是哪种只有后端知道),?for=phonetic 只换兑换前的文案。
 * 改了交互的一处: 原来成功后 2–3 秒自动跳走,孩子还没看清开了哪几本;现在停在成功页,列出每本是新开、续期还是本来就有,
 * 自己点「去书架看看」/「去看音标视频」(只开一节的音标码照旧带上 openVideoId,音标页到了直接打开那一节)。
 */

const SHELF = '/student/learn';
const CODE_GROUPS = 4;

type BookStatus = 'new' | 'renew' | 'owned' | 'skip' | null;

/** POST /subscription/redeem 的返回(api/client 已经解包,拿到的就是 body) */
interface RedeemResult {
  success: boolean;
  message: string;
  scope?: string;
  video_ids?: number[] | null;
  books?: { id: number; name: string }[] | null;
  granted?: string[] | null;
  renewed?: string[] | null;
  skipped?: string[] | null;
}

/** 一码多书: 后端逐本给一句话(都带《书名》),从里面认出这一本是新开、续期还是跳过,和后面那半句说明 */
function bookOutcome(name: string, granted: string[], renewed: string[], skipped: string[]): { status: BookStatus; detail: string } {
  const mark = `《${name}》`;
  const rest = (t: string) => t.slice(t.indexOf(mark) + mark.length).replace(/^[，,。\s]+/, '').trim();
  const g = granted.find((t) => t.includes(mark));
  if (g) return { status: 'new', detail: rest(g) ? `新开通 · ${rest(g)}` : '新开通' };
  const r = renewed.find((t) => t.includes(mark));
  if (r) return { status: 'renew', detail: rest(r) || '续期了' };
  const s = skipped.find((t) => t.includes(mark));
  if (s) return /已拥有/.test(s) ? { status: 'owned', detail: '你本来就有,没有重复开通' } : { status: 'skip', detail: rest(s) || s };
  return { status: null, detail: '' };
}
const STATUS_CHIP: Record<Exclude<BookStatus, null>, { text: string; tone: string }> = {
  new: { text: '新', tone: 'eh-green' },
  renew: { text: '续上了', tone: 'eh-orange' },
  owned: { text: '本来就有', tone: '' },
  skip: { text: '这次没开', tone: 'eh-yellow' },
};

/** 后端报错 → 一句标题(原话照样显示在下面) */
const errorTitle = (msg: string) => {
  if (/完整/.test(msg)) return '码还没输完';
  if (/已被使用/.test(msg)) return '这个码已经被用过了';
  if (/禁用|作废/.test(msg)) return '这张卡被停用了';
  if (/过期/.test(msg)) return '这张卡过期了';
  if (/不是你所在学校/.test(msg)) return '这张卡不是你们学校的';
  if (/兑换码不存在/.test(msg)) return '这个码不存在';
  if (/删除|不存在|下架/.test(msg)) return '这张卡开的内容没有了';
  if (/已拥有|已经开通|本来就能看/.test(msg)) return '这些你本来就有';
  if (/续期/.test(msg)) return '现在还续不上';
  return '没兑换成功';
};
const errorTip = (msg: string) => {
  if (/兑换码不存在/.test(msg)) return '检查一下有没有看错字母,或者把卡片拍给发码的老师看看。';
  if (/已被使用/.test(msg)) return '如果不是你兑的,把卡片拍给发码的老师看看。';
  if (/已被禁用/.test(msg)) return '老师停用了这张卡,找老师换一张。';
  if (/兑换码已过期/.test(msg)) return '找发码的老师换一张。';
  return null;
};

const RedeemSubscription = () => {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  // 从音标页 🔒 弹窗进来带 ?for=phonetic:页面文案换成「开通音标视频」。
  // 只影响兑换前的文案;兑换后去哪儿一律以后端返回的 scope 为准(码是哪种只有后端知道)
  const [searchParams] = useSearchParams();
  const forPhonetic = searchParams.get('for') === 'phonetic';
  const [successScope, setSuccessScope] = useState<'phonetic' | 'book' | null>(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  // 一码多书:兑换成功后把拿到的书与"已拥有未重复开通"的部分显示出来
  const [gotBooks, setGotBooks] = useState<{ id: number; name: string }[]>([]);
  const [skippedNotes, setSkippedNotes] = useState<string[]>([]);
  const [grantedNotes, setGrantedNotes] = useState<string[]>([]);
  const [renewedNotes, setRenewedNotes] = useState<string[]>([]);
  // 音标码这次开的那几节: 只开一节时「去看」直接打开它
  const [videoIds, setVideoIds] = useState<number[]>([]);
  const [shake, setShake] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wonRef = useRef<HTMLHeadingElement>(null);

  // 自动格式化兑换码输入
  const handleCodeChange = (value: string) => {
    const clean = value.toUpperCase().replace(/[^2-9A-HJ-NP-Z]/g, '');
    const parts = [];
    for (let i = 0; i < clean.length && i < 16; i += 4) {
      parts.push(clean.slice(i, i + 4));
    }
    setCode(parts.join('-'));
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (code.length !== 19) {
      setError('请输入完整的兑换码（格式：XXXX-XXXX-XXXX-XXXX）');
      return;
    }
    setError('');
    setSuccess('');
    setLoading(true);

    try {
      const res = (await redeemCode(code)) as unknown as RedeemResult;
      if (res.success) {
        setSuccess(res.message);
        // 音标码(scope=phonetic)开的是音标视频,不进书架 —— 成功页的按钮回音标页,不然学生
        // 被送回首页还以为没开成。只开一节的码带上那一节,音标页到了直接打开它;
        // 开了好几节的不替学生挑,成功文案里已列出是哪几节,回到列表它们就是解锁的
        if (res.scope === 'phonetic') {
          setSuccessScope('phonetic');
          setVideoIds(res.video_ids || []);
          return;
        }
        setSuccessScope('book');
        setGotBooks(res.books || []);
        setSkippedNotes(res.skipped || []);
        setGrantedNotes(res.granted || []);
        setRenewedNotes(res.renewed || []);
      } else {
        setError(res.message);
        setShake(true);
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err, '兑换失败，请稍后重试'));
      setShake(true);
    } finally {
      setLoading(false);
    }
  };

  // 输错了格子晃两下(不重挂输入框,焦点留在原处)
  useEffect(() => {
    if (!shake) return;
    const t = window.setTimeout(() => setShake(false), 420);
    return () => window.clearTimeout(t);
  }, [shake]);

  useEffect(() => {
    // 电脑上进来就能直接打字;手机上不抢着弹键盘
    if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (success) wonRef.current?.focus();
  }, [success]);

  const openPhonetics = () => {
    const state = videoIds.length === 1 ? { openVideoId: videoIds[0] } : undefined;
    navigate('/student/phonetics', { state });
  };

  const again = () => {
    setSuccess('');
    setSuccessScope(null);
    setError('');
    setCode('');
    setGotBooks([]);
    setSkippedNotes([]);
    setGrantedNotes([]);
    setRenewedNotes([]);
    setVideoIds([]);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  // 光标永远放在最后: 4 组是按顺序填的,点中间也从最后接着打
  const caretToEnd = () => {
    const el = inputRef.current;
    if (!el) return;
    // 长度在下一帧再取: 点下去马上打字时,这一帧之前已经多了一个字
    requestAnimationFrame(() => { const n = el.value.length; el.setSelectionRange(n, n); });
  };

  const raw = code.replace(/-/g, '');
  const left = 16 - raw.length;
  const full = code.length === 19;
  const bad = Boolean(error) && full;
  const phoneticPage = forPhonetic || successScope === 'phonetic';
  const title = phoneticPage ? '开通音标视频' : '兑换教材';
  const onBack = () => (forPhonetic ? navigate('/student/phonetics') : goBack());

  // ---------- 开通了书 ----------
  const okCount = grantedNotes.length + renewedNotes.length;
  const booksTitle = gotBooks.length === 0 ? '兑换成功'
    : grantedNotes.length > 0 ? `开通了 ${okCount} 本书`
      : `续上了 ${okCount} 本书`;

  const renderBooksWon = () => (
    <div className="eh-rd-won-grid eh-fade">
      <section className="eh-card eh-rd-won" aria-live="polite">
        <img src="/eh/art/result-great.webp" alt="" />
        <h1 className="eh-h1" ref={wonRef} tabIndex={-1}>{booksTitle}</h1>
        <p className="eh-t-sm eh-muted eh-rd-won-p">{success}</p>
      </section>
      <section className="eh-section eh-rd-after">
        {gotBooks.length > 0 && (
          <div className="eh-card eh-list eh-rd-books" aria-label="这张卡开的书">
            {gotBooks.map((b) => {
              const o = bookOutcome(b.name, grantedNotes, renewedNotes, skippedNotes);
              const chip = o.status ? STATUS_CHIP[o.status] : null;
              return (
                <div key={b.id} className="eh-li">
                  <div className="eh-rd-mini"><EhJacket book={{ name: b.name }} locked={o.status === 'skip'} /></div>
                  <div className="eh-grow">
                    <div className="eh-h3 eh-rd-bname">{b.name}</div>
                    {o.detail && <div className="eh-meta">{o.detail}</div>}
                  </div>
                  {chip && <span className={`eh-chip ${chip.tone}`}>{chip.text}</span>}
                </div>
              );
            })}
          </div>
        )}
        {gotBooks.length === 0 && skippedNotes.length > 0 && (
          <p className="eh-t-xs eh-muted">其中 {skippedNotes.length} 本你已经拥有，没有重复开通</p>
        )}
        {/* 手机上书一多按钮会掉到屏幕外,这两个按钮停在底部导航上面 */}
        <div className="eh-rd-won-acts">
          <button type="button" className="eh-btn eh-btn-primary eh-block" onClick={() => navigate(SHELF)}>去书架看看</button>
          <button type="button" className="eh-btn eh-btn-text eh-block" onClick={again}>再兑一张</button>
        </div>
      </section>
    </div>
  );

  // ---------- 开通了音标视频 ----------
  const renderPhoneticWon = () => (
    <section className="eh-card eh-rd-won eh-rd-solo eh-fade" aria-live="polite">
      <img src="/eh/art/result-great.webp" alt="" />
      <h1 className="eh-h1" ref={wonRef} tabIndex={-1}>音标视频开通了</h1>
      <p className="eh-t-sm eh-muted eh-rd-won-p">{success}</p>
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={openPhonetics}>
        {videoIds.length === 1 ? '去看这一节' : '去看音标视频'}
      </button>
      <button type="button" className="eh-btn eh-btn-text eh-block" onClick={again}>再兑一张</button>
    </section>
  );

  return (
    <div className="eh-root eh-rd">
      <EhTopbar title={title} back={onBack} lined />
      <main className="eh-page eh-rd-page">
        <div className="eh-rd-wrap">
          {success && successScope === 'phonetic' ? renderPhoneticWon() : success ? renderBooksWon() : (
            <div className="eh-rd-grid">
              <section className="eh-card eh-rd-code" aria-labelledby="eh-rd-title">
                <div className="eh-row eh-rd-head">
                  <img className="eh-rd-art" src="/eh/art/pg-redeem.webp" alt="" />
                  <div className="eh-grow">
                    <h1 className="eh-h2" id="eh-rd-title">输入 16 位兑换码</h1>
                    <p className="eh-t-sm eh-muted eh-rd-sub">
                      {forPhonetic ? '输入老师给的音标兑换码,开通音标视频。分隔符会自己补上,直接粘贴也行。' : '卡片背面那串,分隔符会自己补上,直接粘贴也行。'}
                    </p>
                  </div>
                </div>
                <form id="eh-rd-form" onSubmit={handleRedeem} aria-busy={loading}>
                  <label className={`eh-rd-groups ${shake ? 'eh-rd-shake' : ''}`} htmlFor="redeem-code">
                    {Array.from({ length: CODE_GROUPS }, (_, i) => {
                      const part = raw.slice(i * 4, i * 4 + 4);
                      const cur = !full && Math.floor(raw.length / 4) === i;
                      return [
                        <span key={`g${i}`} aria-hidden className={`eh-rd-grp ${cur ? 'eh-cur' : ''} ${bad ? 'eh-bad' : ''}`}>
                          {part}
                          {part.length < 4 && <span className="eh-rd-ph">{'····'.slice(part.length)}</span>}
                        </span>,
                        i < CODE_GROUPS - 1 ? <span key={`d${i}`} aria-hidden className="eh-rd-dash">-</span> : null,
                      ];
                    })}
                    <input
                      ref={inputRef}
                      id="redeem-code"
                      className="eh-rd-in"
                      type="text"
                      value={code}
                      onChange={(e) => { handleCodeChange(e.target.value); if (error) setError(''); }}
                      onFocus={caretToEnd}
                      onClick={caretToEnd}
                      onKeyDown={(e) => {
                        // 按住回车不连发、输入法组字时的回车不算
                        if (e.key === 'Enter' && (e.repeat || e.nativeEvent.isComposing)) e.preventDefault();
                      }}
                      maxLength={19}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      readOnly={loading}
                      aria-label="兑换码,16 位"
                      aria-invalid={bad || undefined}
                      aria-describedby={error ? 'redeem-code-err' : 'redeem-code-help'}
                    />
                  </label>
                </form>
                {error ? (
                  <div className="eh-fb eh-no eh-mt-12" role="alert" id="redeem-code-err">
                    <div className="eh-title">{errorTitle(error)}</div>
                    <div className="eh-t-sm">{error}{errorTip(error) ? `。${errorTip(error)}` : ''}</div>
                  </div>
                ) : (
                  <p className="eh-t-xs eh-muted eh-rd-hint" id="redeem-code-help">
                    只有数字 2–9 和大写字母,没有 0、1、I、O,免得看错。打小写也会自动变大写。
                  </p>
                )}
              </section>

              <div className="eh-rd-aside">
                <section className="eh-section">
                  <div className="eh-card eh-list">
                    {forPhonetic ? (
                      <div className="eh-li"><div className="eh-tile-ico eh-amber" aria-hidden><img src="/eh/ico/clapper.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">开通后回音标页就能看</div><div className="eh-meta">有的卡开整个音标视频库,有的只开几节,成功后会写清楚</div></div></div>
                    ) : (
                      <div className="eh-li"><div className="eh-tile-ico eh-amber" aria-hidden><img src="/eh/ico/gift.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">兑换后自动放进书架</div><div className="eh-meta">一张卡可能开好几本书,成功后会列出来;已有的书和进度不受影响</div></div></div>
                    )}
                    <div className="eh-li"><div className="eh-tile-ico eh-sky" aria-hidden><img src="/eh/ico/hand.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">一人一码,别发给同学</div><div className="eh-meta">提示用过了或者无效,找发码的老师</div></div></div>
                    <div className="eh-li eh-hide-m"><div className="eh-tile-ico eh-green" aria-hidden><img src="/eh/ico/calendar.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">天数从兑换那天开始算</div><div className="eh-meta">{forPhonetic ? '永久卡不算天数;再兑一张同样的卡会接着往后加' : '永久卡不算天数;同一本书再兑一张会接着往后加'}</div></div></div>
                  </div>
                </section>
                <section className="eh-section eh-hide-m">
                  <div className="eh-section-head">
                    <h2 className="eh-h2">{forPhonetic ? '音标视频' : '我的书架'}</h2>
                    <button type="button" className="eh-link eh-rd-link" onClick={() => navigate(forPhonetic ? '/student/phonetics' : SHELF)}>去看 ›</button>
                  </div>
                  <div className="eh-card eh-pad eh-t-sm eh-muted">
                    {forPhonetic ? '兑换成功后,锁着的视频马上就能点开看。' : '兑换成功的书马上就能在书架上看到,选单元就能开始学。'}
                  </div>
                </section>
              </div>

              <div className="eh-rd-dock">
                <button
                  type="submit"
                  form="eh-rd-form"
                  disabled={loading || Boolean(success) || code.length !== 19}
                  className="eh-btn eh-btn-primary eh-block eh-lg"
                >
                  {loading ? '正在兑换…' : forPhonetic ? '兑换并开通' : '兑换并加入书架'}
                  {!loading && <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>}
                </button>
                <p className="eh-t-xs eh-muted eh-center eh-rd-left" aria-live="polite">
                  {loading ? '正在兑换…' : error ? '改一下再兑' : left > 0 ? `还差 ${left} 位` : '码写好了'}
                </p>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default RedeemSubscription;
