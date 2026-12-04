/**
 * 「看不懂就问」—— 挂在音标视频下面的提问区。
 *
 * **刻意不做开放式论坛**(理由见后端 models/phonetic.PhoneticVideoQuestion):
 * 几十个学生的板子两周就会死掉,而未成年人 UGC 的审核是持续的人力成本。
 * 这里是**按视频提问**: 绑着课的上下文、自动带上播放位置,
 * 默认只有提问者和老师看得见,老师可一键公开成那节课的常见问答。
 *
 * 它能长成讨论区(把可见范围放开就是),反过来论坛缩不回这个形态。
 *
 * 10-28 看不清的根因: 学生端全站给 textarea 铺了白底(index.css `body.student-interface textarea`,
 * 优先级比 bg-white/10 高),而这里写的是白字 —— 白底白字。现在顺着全站口径用白底深字,
 * 字号 16px(iOS Safari 遇到小于 16px 的输入框,一聚焦就把整页放大)。
 * 深色播放器面板上的说明、时间、老师回答都提到 13–16px、对比度 ≥ 4.5:1。
 *
 * 「打音标」: 孩子要问的恰恰是 /æ/,而手机 / 电脑键盘打不出来。输入框下面一个按钮展开音标键
 * (IpaInsertPad,和写音标同一套键),点了插到光标处,连点拼成 /bæd/。
 *
 * 12-04 改版(折纸课桌): 整块换成播放器下面的一张白卡(样式在 styles/pages/phonetics.css,eh-pn-ask*),
 * 提问 / 打音标 / 光标 / Ctrl+回车 / 带播放位置这些逻辑一行没动。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  phoneticsApi, MAX_QUESTION_LEN, type VideoQuestion,
} from '../../api/phonetics';
import { insertIpaAt, backspaceIpaAt } from '../../utils/ipaPhonemes';
import IpaInsertPad from './IpaInsertPad';
import EhIcon from '../eh/EhIcon';
import { getErrorMessage } from '../../utils/errorMessage';

interface Props {
  videoId: number;
  /** 读「现在播到第几秒」。由 LessonStage 交上来,只在提交那一刻调 */
  getPosition?: () => number;
}

/** 秒 → 3:20。位置是这个功能比论坛好用的关键,要显示成能对照的时间 */
function fmtPos(sec?: number | null): string {
  if (sec == null) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function VideoQuestionPanel({ videoId, getPosition }: Props) {
  const [rows, setRows] = useState<VideoQuestion[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pos, setPos] = useState(0);
  const [padOpen, setPadOpen] = useState(false);
  const getPosRef = useRef(getPosition);
  getPosRef.current = getPosition;
  const taRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  // 光标位置: 点音标键时文字框常常没有焦点(手机上故意不聚焦,免得系统键盘弹回来),
  // 所以每次打字 / 点选都记下来,插音标插在这里
  const caretRef = useRef(0);
  // 上一次插完音标时光标停在哪: 光标还在这儿 = 接着拼进同一对斜杠
  const joinAtRef = useRef(-1);
  const pendingCaret = useRef<number | null>(null);
  const padId = `vq-ipa-${videoId}`;

  const reload = () => {
    phoneticsApi.listQuestions(videoId)
      .then(setRows)
      .catch(() => { /* 列表拉不到不打断看视频,静默 */ });
  };

  useEffect(() => {
    setRows([]);
    setText('');
    setDone(false);
    setErr('');
    setPadOpen(false);
    caretRef.current = 0;
    joinAtRef.current = -1;
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  // 正在写问题时,每秒看一眼播到哪了,写在输入框下面「问的是 3:20 这里」——
  // 孩子知道老师会看到是哪一段,就不用在问题里再描述「刚才那个」。只在写的时候看,平时不跑
  const composing = focused || padOpen || text.trim().length > 0;
  useEffect(() => {
    if (!composing) return;
    const tick = () => setPos(Math.floor(getPosRef.current?.() ?? 0));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [composing]);

  const submit = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setErr('');
    try {
      // 位置在**提交这一刻**读,不是打字开始那一刻 —— 孩子边看边打,
      // 打完往往已经过去十几秒,而他问的是眼前这个音
      const p = getPosition?.();
      const created = await phoneticsApi.askQuestion(videoId, content, p || undefined);
      setRows((prev) => [created, ...prev]);
      setText('');
      setPadOpen(false);
      caretRef.current = 0;
      joinAtRef.current = -1;
      setDone(true);
    } catch (e) {
      // 后端给的原因(比如问得太快被限速)优先,拿不到再说检查网络
      setErr(getErrorMessage(e, '没发出去,检查一下网络再点一次'));
    } finally {
      setSending(false);
    }
  };

  const left = MAX_QUESTION_LEN - text.length;

  // 程序改了文字之后把光标放回去(只在文字框有焦点时,也就是电脑上)
  useLayoutEffect(() => {
    const c = pendingCaret.current;
    const ta = taRef.current;
    if (c == null || !ta) return;
    pendingCaret.current = null;
    if (document.activeElement === ta) ta.setSelectionRange(c, c);
  }, [text]);

  const rememberCaret = () => {
    const ta = taRef.current;
    if (ta) caretRef.current = ta.selectionStart ?? ta.value.length;
  };

  const applyEdit = (next: { text: string; caret: number }) => {
    if (next.text.length > MAX_QUESTION_LEN) return;
    caretRef.current = next.caret;
    pendingCaret.current = next.caret;
    setText(next.text);
    setDone(false);
  };

  const insertIpa = (ph: string) => {
    const r = insertIpaAt(text, caretRef.current, joinAtRef.current, ph);
    if (r.text.length > MAX_QUESTION_LEN) return;
    joinAtRef.current = r.caret;
    applyEdit(r);
  };

  const backspaceIpa = () => {
    const r = backspaceIpaAt(text, caretRef.current, joinAtRef.current);
    joinAtRef.current = r.joined ? r.caret : -1;
    applyEdit(r);
  };

  // 展开音标键后把整个输入卡片(含「发给老师」)滚进屏幕: 视频面板比一屏高,
  // 键盘从输入框下面长出来,不滚的话下半截和发送键都在屏幕外,孩子以为键盘显示不全
  useEffect(() => {
    if (!padOpen) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => composerRef.current?.scrollIntoView({
      block: 'nearest', behavior: reduce ? 'auto' : 'smooth',
    }));
  }, [padOpen]);

  const togglePad = () => {
    setPadOpen((o) => {
      // 手机上收起系统键盘,否则它盖住音标键;电脑上焦点留在文字框里
      if (!o && window.matchMedia?.('(pointer: coarse)').matches) taRef.current?.blur();
      return !o;
    });
  };

  return (
    <section className="eh-pn-ask" aria-labelledby={`vq-title-${videoId}`}>
      <div className="eh-pn-ask-head">
        <h3 id={`vq-title-${videoId}`} className="eh-h2">听不懂就问老师</h3>
        <span className="eh-chip">🔒 只有你和老师看得到</span>
      </div>

      <div ref={composerRef} className="eh-pn-composer">
        <textarea
          ref={taRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value.slice(0, MAX_QUESTION_LEN));
            setDone(false);
            caretRef.current = e.target.selectionStart ?? e.target.value.length;
            joinAtRef.current = -1;     // 自己打了字,下一个音标另起一对斜杠
          }}
          onSelect={rememberCaret}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // 回车换行、Ctrl/Cmd+回车提交:孩子写两三行是常事,
          // 拿单独的回车当提交会让人问到一半就发出去
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
          // 音标键展开时输入框收成两行,省出地方让键盘和发送键一起放进一屏
          rows={padOpen ? 2 : 3}
          placeholder="哪里没听懂?比如: /æ/ 的嘴巴要张多大?"
          aria-label="向老师提问"
          aria-describedby={`vq-hint-${videoId}`}
          className="eh-pn-ta hide-scrollbar"
        />
        {padOpen && (
          <IpaInsertPad id={padId} onKey={insertIpa} onBackspace={backspaceIpa} onClose={() => setPadOpen(false)} />
        )}
        <div className="eh-pn-crow">
          <button
            type="button"
            onClick={togglePad}
            onMouseDown={(e) => e.preventDefault()}
            aria-expanded={padOpen}
            aria-controls={padId}
            className="eh-pn-ipabtn"
          >
            <span className="eh-pn-ipa">/æ/</span>
            {padOpen ? '收起音标' : '打音标'}
          </button>
          {left <= 60 && <span className="eh-pn-left eh-num">还能写 {left} 字</span>}
          <button
            type="button"
            onClick={submit}
            disabled={!text.trim() || sending}
            className="eh-btn eh-btn-primary eh-sm"
          >
            <EhIcon name="send" size={16} />
            {sending ? '发送中…' : '发给老师'}
          </button>
          {/* 位置提示单独一行: 孩子知道老师会看到是哪一段,就不用在问题里再描述「刚才那个」 */}
          <p id={`vq-hint-${videoId}`} className="eh-pn-askpos">
            <span aria-hidden>📍</span>
            {composing && pos > 0
              ? <span>老师会看到你问的是视频 <b className="eh-num">{fmtPos(pos)}</b> 这里</span>
              : <span>会自动带上视频播到的位置</span>}
          </p>
        </div>
      </div>

      <div className="eh-pn-askmsg" aria-live="polite">
        {err && <p className="eh-err">{err}</p>}
        {done && !err && <p className="eh-ok">已经发给老师了,老师回答后会显示在下面</p>}
      </div>

      {rows.length > 0 && (
        <>
          <h4 className="eh-t-sm eh-b eh-mt-8">这节课的问题</h4>
          <ul className="eh-pn-qs">
            {rows.map((q) => (
              <li key={q.id} className="eh-pn-qi">
                <div className="eh-pn-qmeta">
                  {/* 自己那条写「我」,公开的写提问者姓名 —— 别人的私有提问
                      根本不会出现在这个列表里,所以不存在"猜是谁"的情况 */}
                  <b>{q.is_mine ? '我问的' : q.asker_name || '同学'}</b>
                  {q.position_seconds != null && (
                    <span className="eh-chip eh-orange eh-num">📍 视频 {fmtPos(q.position_seconds)}</span>
                  )}
                  {q.is_public ? (
                    <span className="eh-chip eh-sky">大家都能看</span>
                  ) : q.is_mine ? (
                    <span className="eh-chip">只有老师能看</span>
                  ) : null}
                </div>
                <p>{q.content}</p>
                {q.answer ? (
                  <div className="eh-pn-qans">
                    <b>{q.answered_by_name || '老师'}回答</b>
                    <p>{q.answer}</p>
                  </div>
                ) : (
                  // 「等老师回答」必须写出来:不写的话孩子看到自己的问题静静躺着,
                  // 会以为没发出去,于是再问一遍
                  <p className="eh-pn-qwait">已经发给老师,等老师回答</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
