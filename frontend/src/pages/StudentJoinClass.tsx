import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import axios from 'axios';
import { API_BASE_URL } from '../config/env';
import { toast } from '../components/Toast';
import { getErrorMessage } from '../utils/errorMessage';
import EhTopbar from '../components/eh/EhTopbar';
import '../styles/pages/join.css';

/**
 * 加入班级(2026-12 新设计,原型 screens/home/join-class.html,样式 styles/pages/join.css)。
 * 接口、判断照旧: 6 位数字邀请码 → POST /student/class/join-by-code(已在别的班会自动从原班转过来)→ 清空码、重取「我的班级」。
 * 改了样子的地方:
 * - 6 个格子盖一个看不见的输入框(手机弹数字键盘、电脑直接打、能粘贴),外面包 form,回车 = 加入,按住回车不连发、输入法组字不算
 * - 加入成功不再只弹一条提示,停在一张「加入了哪个班、从哪个班转过来」的卡上;出错写在格子下面,码不清空,改一位就能再试
 * - 「我的班级」取失败写「没加载出来」+ 重试,不再显示成「还没有加入任何班级」
 * 原型里「先查是哪个班、确认了再加入」那一步没做: 现在没有按邀请码查班级的接口,接口是查到就直接加入。
 */

interface MyClassItem {
  class_id: number;
  class_name: string;
  teacher_id: number;
  teacher_name: string | null;
}

interface JoinResult {
  class_id: number;
  class_name: string;
  teacher_name: string | null;
  transferred_from: string | null;
}

const CODE_LEN = 6;

/** 后端报错 → 一句标题(原话照样显示在下面) */
const errorTitle = (msg: string) => {
  if (/过期/.test(msg)) return '这个邀请码过期了';
  if (/其他机构|别的学校/.test(msg)) return '这个码是别的学校的';
  if (/不存在/.test(msg)) return '这个班已经没有了';
  if (/无效/.test(msg)) return '这个邀请码用不了';
  return '没加入成功';
};
const errorTip = (msg: string) => {
  if (/无效/.test(msg)) return '可能输错了一位,核对一下,或者找老师要一个新的。';
  if (/不存在/.test(msg)) return '找老师要一个新的邀请码。';
  return null;
};

const StudentJoinClass = () => {
  const goBack = useGoBack('/student/dashboard');
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [my, setMy] = useState<MyClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [myError, setMyError] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [joined, setJoined] = useState<JoinResult | null>(null);
  const [shake, setShake] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wonRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    loadMy();
    // 电脑上进来就能直接打字;手机上不抢着弹键盘,点格子再弹
    if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (joined) wonRef.current?.focus();
  }, [joined]);

  // 输错了格子晃两下(只晃一次,不重挂输入框,焦点留在原处)
  useEffect(() => {
    if (!shake) return;
    const t = window.setTimeout(() => setShake(false), 420);
    return () => window.clearTimeout(t);
  }, [shake]);

  const loadMy = async () => {
    try {
      setLoading(true);
      setMyError(false);
      const token = localStorage.getItem('access_token');
      const res = await axios.get(`${API_BASE_URL}/student/class/my`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setMy(res.data?.classes || []);
    } catch {
      // 取不到不是「没有班级」,要分开说
      setMyError(true);
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async () => {
    const c = code.trim();
    if (c.length < 6) {
      toast.warning('请输入老师给的 6 位邀请码');
      return;
    }
    setSubmitting(true);
    setJoinError('');
    try {
      const token = localStorage.getItem('access_token');
      const res = await axios.post(
        `${API_BASE_URL}/student/class/join-by-code`,
        { code: c },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const d = res.data as JoinResult;
      setJoined({
        class_id: d.class_id,
        class_name: d.class_name,
        teacher_name: d.teacher_name ?? null,
        transferred_from: d.transferred_from ?? null,
      });
      setCode('');
      await loadMy();
    } catch (error: unknown) {
      setJoinError(getErrorMessage(error, '加入失败'));
      setShake(true);
    } finally {
      setSubmitting(false);
    }
  };

  const onCodeChange = (value: string) => {
    setCode(value.replace(/\D/g, '').slice(0, 6));
    if (joinError) setJoinError('');
  };

  // 光标永远放在最后: 格子是按顺序填的,点中间也从最后接着打
  const caretToEnd = () => {
    const el = inputRef.current;
    if (!el) return;
    // 长度在下一帧再取: 点下去马上打字时,这一帧之前已经多了一个字
    requestAnimationFrame(() => { const n = el.value.length; el.setSelectionRange(n, n); });
  };

  const again = () => {
    setJoined(null);
    setJoinError('');
    setCode('');
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const left = CODE_LEN - code.length;
  const bad = Boolean(joinError) && code.length === CODE_LEN;

  const myCard = (
    <section className="eh-section" aria-labelledby="eh-jc-my">
      <div className="eh-section-head">
        <h2 className="eh-h2" id="eh-jc-my">我现在的班级</h2>
        {!loading && !myError && my.length > 1 && <span className="eh-t-sm eh-muted">{my.length} 个</span>}
      </div>
      {loading ? (
        <div className="eh-card eh-jc-klass" aria-busy="true">
          <div className="eh-skel eh-jc-skel-ico" />
          <div className="eh-grow">
            <div className="eh-skel eh-jc-skel-line" />
            <div className="eh-skel eh-jc-skel-line eh-jc-skel-short" />
          </div>
        </div>
      ) : myError ? (
        <div className="eh-card eh-jc-klass" role="alert">
          <img className="eh-jc-err-art" src="/eh/art/error.webp" alt="" />
          <div className="eh-grow">
            <div className="eh-h3">没加载出来</div>
            <div className="eh-t-sm eh-muted">不是你没有班级,是网络没连上。</div>
          </div>
          <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => loadMy()}>再试一次</button>
        </div>
      ) : my.length === 0 ? (
        <div className="eh-card eh-jc-klass">
          <div className="eh-tile-ico eh-jc-ico-empty" aria-hidden><img src="/eh/ico/school.webp" alt="" /></div>
          <div className="eh-grow">
            <div className="eh-h3">还没有加入任何班级</div>
            <div className="eh-t-sm eh-muted">找老师要一个 6 位邀请码,输进上面的格子就能加入。</div>
          </div>
        </div>
      ) : (
        <>
          <div className="eh-card eh-list">
            {my.map((c, i) => (
              <div key={c.class_id} className="eh-li">
                <div className={`eh-tile-ico ${i % 2 ? 'eh-green' : 'eh-sky'}`} aria-hidden>🏫</div>
                <div className="eh-grow">
                  <div className="eh-h3 eh-trunc">{c.class_name}</div>
                  <div className="eh-meta eh-trunc">班主任 {c.teacher_name || '老师'}</div>
                </div>
                {joined && c.class_id === joined.class_id && <span className="eh-chip eh-green">刚加入</span>}
              </div>
            ))}
          </div>
          {my.length > 1 && <p className="eh-t-xs eh-muted eh-jc-note">几个班的老师布置的作业,都会出现在「今天」里。</p>}
        </>
      )}
    </section>
  );

  // 格子下面那句: 按「我现在的班级」说清加入后会怎样
  const hint = loading || myError
    ? '邀请码 24 小时有效;加入后如果你已在其它班级,会自动从原班转过来,学过的记录都跟着你。'
    : my.length === 0
      ? '进了班,老师才能给你布置作业、看到你学得怎么样。'
      : my.length === 1
        ? <>加入新班后,会从「{my[0].class_name}」转过去,学过的记录都跟着你。</>
        : <>加入新班后,会从现在这 <b>{my.length}</b> 个班<b>都</b>转出去,学过的记录都跟着你。</>;

  return (
    <div className="eh-root eh-jc">
      <EhTopbar title="加入班级" back={goBack} lined />
      <main className="eh-page eh-jc-page">
        <div className="eh-jc-wrap">
          {joined ? (
            <div className="eh-jc-done eh-fade">
              <section className="eh-card eh-jc-won" aria-live="polite">
                <img src="/eh/art/pg-join.webp" alt="" />
                <h1 className="eh-h1" ref={wonRef} tabIndex={-1}>加入「{joined.class_name}」了</h1>
                <p className="eh-t-sm eh-muted eh-jc-won-p">
                  班主任是{joined.teacher_name || '老师'}。以后老师布置的作业会出现在「今天」里,你以前学过的词和记录都还在。
                </p>
                {joined.transferred_from && (
                  <div className="eh-jc-move" aria-label={`从${joined.transferred_from}转到${joined.class_name}`}>
                    <div className="eh-inset"><div className="eh-t-xs eh-muted">原来</div><div className="eh-sb eh-t-sm">{joined.transferred_from}</div></div>
                    <div className="eh-jc-arrow" aria-hidden>→</div>
                    <div className="eh-inset eh-jc-now"><div className="eh-t-xs eh-c-green eh-b">现在</div><div className="eh-sb eh-t-sm">{joined.class_name}</div></div>
                  </div>
                )}
                <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-24" onClick={() => navigate('/student/dashboard')}>
                  回到今天
                </button>
                <button type="button" className="eh-btn eh-btn-text eh-block" onClick={again}>再输一个邀请码</button>
              </section>
              {myCard}
            </div>
          ) : (
            <div className="eh-jc-grid">
              <section className="eh-card eh-jc-code" aria-labelledby="eh-jc-title">
                <h1 className="eh-h2" id="eh-jc-title">输入老师给你的邀请码</h1>
                <p className="eh-t-sm eh-muted eh-jc-sub">6 位数字,24 小时内有效。</p>
                <form
                  id="eh-jc-form"
                  onSubmit={(e) => { e.preventDefault(); if (!submitting) handleJoin(); }}
                  aria-busy={submitting}
                >
                  <label className={`eh-jc-digits ${shake ? 'eh-jc-shake' : ''}`} htmlFor="eh-jc-code">
                    {Array.from({ length: CODE_LEN }, (_, i) => (
                      <span
                        key={i}
                        aria-hidden
                        className={`eh-jc-cell ${i === code.length ? 'eh-cur' : ''} ${bad ? 'eh-bad' : ''}`}
                      >
                        {code[i] || ''}
                      </span>
                    ))}
                    <input
                      ref={inputRef}
                      id="eh-jc-code"
                      className="eh-jc-in"
                      type="text"
                      value={code}
                      onChange={(e) => onCodeChange(e.target.value)}
                      onFocus={caretToEnd}
                      onClick={caretToEnd}
                      onKeyDown={(e) => {
                        // 按住回车不连发、输入法组字时的回车不算
                        if (e.key === 'Enter' && (e.repeat || e.nativeEvent.isComposing)) e.preventDefault();
                      }}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="one-time-code"
                      maxLength={6}
                      readOnly={submitting}
                      aria-label="邀请码,6 位数字"
                      aria-invalid={bad || undefined}
                      aria-describedby={joinError ? 'eh-jc-err' : 'eh-jc-hint'}
                    />
                  </label>
                </form>
                {joinError ? (
                  <div className="eh-fb eh-no eh-mt-12" role="alert" id="eh-jc-err">
                    <div className="eh-title">{errorTitle(joinError)}</div>
                    <div className="eh-t-sm">{joinError}{errorTip(joinError) ? `。${errorTip(joinError)}` : ''}</div>
                  </div>
                ) : (
                  <p className="eh-t-xs eh-muted eh-jc-hint" id="eh-jc-hint">{hint}</p>
                )}
              </section>

              <div className="eh-jc-aside">
                {myCard}
                <section className="eh-section eh-hide-m" aria-labelledby="eh-jc-help">
                  <div className="eh-section-head"><h2 className="eh-h2" id="eh-jc-help">加入后会怎样</h2></div>
                  <div className="eh-card eh-pad eh-jc-help">
                    <div className="eh-jc-why"><span aria-hidden>🔑</span><div className="eh-t-sm"><b>码从哪来</b><div className="eh-muted">新班的老师在「班级管理」里生成,当面或私信给你。</div></div></div>
                    {(loading || myError || my.length > 0) && (
                      <div className="eh-jc-why"><span aria-hidden>🔄</span><div className="eh-t-sm"><b>从原来的班转出</b><div className="eh-muted">加入新班,会从现在的班转出去,原来班的老师之后就看不到你了。</div></div></div>
                    )}
                    <div className="eh-jc-why"><span aria-hidden>📚</span><div className="eh-t-sm"><b>学过的都还在</b><div className="eh-muted">学过的词、错题、学习数据都跟着你。作业换成新班老师布置的。</div></div></div>
                  </div>
                </section>
              </div>

              <div className="eh-jc-dock">
                <button
                  type="submit"
                  form="eh-jc-form"
                  className="eh-btn eh-btn-primary eh-block eh-lg"
                  disabled={submitting || code.length < 6}
                >
                  {submitting ? '加入中…' : '加入班级'}
                  {!submitting && <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>}
                </button>
                <p className="eh-t-xs eh-muted eh-center eh-jc-left" aria-live="polite">
                  {submitting ? '正在加入…' : joinError ? '改一位就能再试' : left > 0 ? `还差 ${left} 位` : '码写好了'}
                </p>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default StudentJoinClass;
