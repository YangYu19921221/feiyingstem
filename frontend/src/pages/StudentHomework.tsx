/**
 * 学生端「全部任务」(/student/homework,2026-12-04 换成新设计「折纸课桌」,原型 screens/home/tasks.html)。
 *
 * 原来的「我的作业」+ 上面那块「句子 / 音标 / 复习 / 跟读作业」+「教材任务」入口放进一页:
 * 单词作业和句子 / 音标 / 复习这类作业排进同一张清单(排法见 components/studentTasks/taskModel.ts),
 * 右边(手机上在下面)是教材任务的前几本。叫法和颜色跟首页闯关地图一致。
 *
 * 照旧的硬规矩:
 * - 签到才能做作业(2026-10-31): 没签到顶上一张签到卡,每件的按钮写「签到并开始」,点了先签到再开。
 * - 还没开放的当日任务看得见、做不了: 按钮故意不 disabled,点了提示哪天开放(死按钮孩子会反复戳以为卡了)。
 * - 开始作业带的 navigate state、句子 / 视频作业的 state(openVideoId / fromContentHomework)和原来一字不差。
 * - 句子 / 音标那一块没取到时不整块消失,留一行「没加载出来 · 再试一次」;单词作业照常能看。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getMyHomework,
  startHomework,
  getMyHomeworkAttempts,
  type StudentHomeworkResponse,
  type HomeworkAttemptResponse,
} from '../api/homework';
import { getMyContentHomework, type StudentContentHomework } from '../api/contentHomework';
import { getMyAssignments, type StudentBookAssignmentResponse } from '../api/assignments';
import { getDailyReview, type DailyReview } from '../api/dailyReview';
import { toast } from '../components/Toast';
import { formatOpenDay } from '../utils/openDay';
import { getErrorMessage } from '../utils/errorMessage';
import { checkInToday, getTodayCheckin, isNeedCheckin, NEED_CHECKIN_TIP, type CheckinState } from '../utils/checkin';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import {
  buildTasks, CONTENT_KIND, GROUP_TITLE, leftText, parseLocal, parseUtc, dayDiff, timeParts, timeText, whenText,
  type TaskItem,
} from '../components/studentTasks/taskModel';
import { BookTaskRow } from '../components/studentTasks/BookTask';
import { groupAssignments, assignmentPath } from '../components/studentTasks/bookTaskModel';
import '../styles/pages/homework.css';

type Tab = 'todo' | 'done' | 'missed';
const DONE_PAGE = 8;

interface AttemptsBox {
  loading: boolean;
  error: boolean;
  list?: HomeworkAttemptResponse[];
}

function Time({ seconds }: { seconds: number }) {
  return (
    <>
      {timeParts(seconds).map(([n, u]) => <span key={u}>{n}<small>{u}</small></span>)}
    </>
  );
}

const StudentHomework = () => {
  const navigate = useNavigate();
  const [homeworks, setHomeworks] = useState<StudentHomeworkResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [content, setContent] = useState<StudentContentHomework[] | null>(null);
  const [contentError, setContentError] = useState(false);
  const [books, setBooks] = useState<StudentBookAssignmentResponse[] | null>(null);
  const [booksError, setBooksError] = useState(false);
  const [dailyReview, setDailyReview] = useState<DailyReview | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('todo');
  const [showAllDone, setShowAllDone] = useState(false);
  const [expandedHomework, setExpandedHomework] = useState<number | null>(null);
  const [attempts, setAttempts] = useState<Record<number, AttemptsBox>>({});
  const [starting, setStarting] = useState<number | null>(null);
  // 签到才能做作业(2026-10-31): 没签到顶上说清楚,按钮写「签到并开始」
  const [checkin, setCheckin] = useState<CheckinState | null>(null);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const needCheckin = checkin !== null && !checkin.checked_in;

  const loadCheckin = () => {
    getTodayCheckin().then(setCheckin).catch(() => { /* 取不到不挡: 后端开始作业时还会再判 */ });
  };

  const doCheckin = async (): Promise<boolean> => {
    if (checkinBusy) return false;
    setCheckinBusy(true);
    try {
      const r = await checkInToday();
      setCheckin({ checked_in: true, checkin_time: r.checkin_time });
      return true;
    } catch {
      toast.error('签到没成功,稍后再试');
      return false;
    } finally {
      setCheckinBusy(false);
    }
  };

  const loadHomeworks = async () => {
    try {
      setLoading(true);
      setError('');
      const data = await getMyHomework();
      setHomeworks(data);
    } catch (error) {
      console.error('加载作业失败:', error);
      setError(getErrorMessage(error, '作业列表暂时没有加载出来'));
    } finally {
      setLoading(false);
    }
  };

  // 句子 / 音标视频作业(2026-10-21): 学完自动算完成。没取到不挡单词作业,只在清单顶上留一行能重试的
  const loadContent = () => {
    setContentError(false);
    getMyContentHomework()
      .then((list) => { setContent(list); })
      .catch(() => { setContent((c) => c ?? []); setContentError(true); });
  };

  const loadBooks = () => {
    setBooksError(false);
    getMyAssignments()
      .then(setBooks)
      .catch((e) => { console.error('加载教材任务失败:', e); setBooksError(true); });
  };

  useEffect(() => {
    void loadHomeworks();
    loadContent();
    loadBooks();
    loadCheckin();
  }, []);

  // 今天的「每日复习」作业还没做完: 顺手取一下今天这一份做到第几个(和首页地图同一个接口)
  const reviewPending = useMemo(() => (content || []).some((c) => {
    if (c.kind !== 'daily_review' || c.status !== 'pending') return false;
    const from = parseLocal(c.available_from);
    return !!from && dayDiff(from, new Date()) === 0;
  }), [content]);
  useEffect(() => {
    if (reviewPending) getDailyReview().then(setDailyReview).catch(() => setDailyReview(null));
  }, [reviewPending]);

  const handleStartHomework = async (assignmentId: number) => {
    if (starting !== null) return;
    if (needCheckin && !(await doCheckin())) return;
    setStarting(assignmentId);
    try {
      const result = await startHomework(assignmentId);
      // 跳转到学习页面
      navigate(`/student/units/${result.unit_id}/${result.learning_mode}`, {
        state: { fromHomework: true, assignmentId, groupIndex: result.group_index ?? null },
      });
    } catch (error: unknown) {
      if (isNeedCheckin(error)) {
        toast.info(NEED_CHECKIN_TIP);
        loadCheckin();
      } else {
        toast.error(getErrorMessage(error, '开始作业失败'));
      }
    } finally {
      setStarting(null);
    }
  };

  // 句子 / 音标 / 复习 / 跟读 / 小卷作业: 视频进音标页并直接打开那一节,别的带 fromContentHomework
  const goContent = async (h: StudentContentHomework) => {
    if (needCheckin && !(await doCheckin())) return;
    if (h.kind === 'phonetic_video') {
      navigate(h.route, { state: { openVideoId: h.target_id } });
    } else {
      navigate(h.route, { state: { fromContentHomework: h.homework_id } });
    }
  };

  const loadAttempts = async (assignmentId: number) => {
    setAttempts((m) => ({ ...m, [assignmentId]: { loading: true, error: false, list: m[assignmentId]?.list } }));
    try {
      const list = await getMyHomeworkAttempts(assignmentId);
      setAttempts((m) => ({ ...m, [assignmentId]: { loading: false, error: false, list } }));
    } catch (error) {
      console.error('加载尝试记录失败:', error);
      setAttempts((m) => ({ ...m, [assignmentId]: { loading: false, error: true, list: m[assignmentId]?.list } }));
    }
  };

  const toggleAttempts = (assignmentId: number) => {
    if (expandedHomework === assignmentId) {
      setExpandedHomework(null);
      return;
    }
    setExpandedHomework(assignmentId);
    // 还没取过(或上次没取到)就取
    const box = attempts[assignmentId];
    if (!box || (!box.list && !box.loading)) void loadAttempts(assignmentId);
  };

  const lockedTip = (openDay: string) => toast.info(`这是${openDay}的任务，${openDay}才能开始做哦`);

  const reloadAll = () => {
    void loadHomeworks();
    loadContent();
    if (booksError) loadBooks();
  };

  const now = new Date();
  const view = useMemo(
    () => buildTasks(homeworks, content, new Date(), formatOpenDay),
    [homeworks, content],
  );
  const listReady = !loading && !error;
  const firstTodo = view.groups[0]?.items[0] ?? null;

  // ---- 回车 = 这一屏的主按钮(出错 = 重新加载;没签到 = 签到;签了 = 清单第一件;待完成是空的 = 去学习)。焦点在按钮 / 输入框上时让它们自己处理,按住不连发 ----
  const primaryRef = useRef<() => void>(() => {});
  primaryRef.current = () => {
    if (!loading && error) { reloadAll(); return; }
    if (!listReady || activeTab !== 'todo') return;
    if (needCheckin) { void doCheckin(); return; }
    if (!firstTodo) { navigate('/student/learn'); return; }
    if (firstTodo.type === 'word' && firstTodo.hw) {
      const h = firstTodo.hw;
      if (h.attempts_count < h.max_attempts) void handleStartHomework(h.id);
    } else if (firstTodo.ct) {
      void goContent(firstTodo.ct);
    }
  };
  const onKey = useCallback((e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const t = e.target as HTMLElement | null;
    if (t && t !== document.body && t.closest('input, textarea, select, button, a, [contenteditable="true"], [role="tab"]')) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    e.preventDefault();
    primaryRef.current();
  }, []);
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  const kbd = <kbd className="eh-kbd eh-hw-kbd" aria-hidden>↵</kbd>;

  // ---- 头上一句话 ----
  const headLine = (() => {
    if (loading) return '正在取任务…';
    if (error) return '';
    if (view.todoCount === 0) return view.doneToday > 0 ? '今天要做的都做完了' : '现在没有要做的任务';
    const parts = [`还有 ${view.todoCount} 件没做完`];
    if (view.todayCount > 0) parts.push(`今天要做完 ${view.todayCount} 件`);
    return parts.join(',') + (view.oldCount > 0 ? ` · ${view.oldCount} 件是之前布置的` : '');
  })();

  // ---- 一件任务的按钮 ----
  const wordAction = (item: TaskItem, primary: boolean) => {
    const h = item.hw!;
    if (h.status === 'completed' || h.status === 'overdue' || h.attempts_count >= h.max_attempts) return null;
    if (h.is_locked) {
      const openDay = item.openDay || formatOpenDay(h.available_from);
      // 故意保持可点击(不用 disabled):点了要给提示,死按钮会让孩子反复戳以为卡了
      return (
        <button
          type="button"
          className="eh-btn eh-sm eh-hw-btn-locked"
          onClick={() => lockedTip(openDay)}
          aria-label={`${h.title}，${openDay}才能开始`}
        >
          {openDay}才能做
        </button>
      );
    }
    const label = needCheckin ? '签到并开始' : h.status === 'pending' ? '开始做' : '继续做';
    return (
      <button
        type="button"
        className={`eh-btn eh-sm ${primary ? 'eh-btn-primary' : 'eh-btn-ghost'}`}
        onClick={() => { void handleStartHomework(h.id); }}
        disabled={starting !== null}
        aria-label={`${label}「${h.title}」`}
      >
        {starting === h.id ? '打开中…' : label}
        {primary && starting !== h.id && <kbd className="eh-kbd eh-hw-kbd" aria-hidden>↵</kbd>}
      </button>
    );
  };

  const contentAction = (item: TaskItem, primary: boolean) => {
    const c = item.ct!;
    const k = CONTENT_KIND[c.kind];
    if (c.status === 'completed' || c.status === 'overdue') return null;
    if (c.status === 'locked') {
      const openDay = item.openDay || formatOpenDay(c.available_from);
      return (
        <button type="button" className="eh-btn eh-sm eh-hw-btn-locked" onClick={() => lockedTip(openDay)}
          aria-label={`${c.title}，${openDay}才能开始`}>
          {openDay}才能做
        </button>
      );
    }
    const label = needCheckin ? '签到并开始' : (k?.verb || '去完成');
    return (
      <button
        type="button"
        className={`eh-btn eh-sm ${primary ? 'eh-btn-primary' : 'eh-btn-ghost'}`}
        onClick={() => { void goContent(c); }}
        aria-label={`去完成「${c.title}」`}
      >
        {label}
        {primary && <kbd className="eh-kbd eh-hw-kbd" aria-hidden>↵</kbd>}
      </button>
    );
  };

  // ---- 尝试记录 ----
  const history = (h: StudentHomeworkResponse, tutorLine: boolean) => {
    const box = attempts[h.id];
    const left = Math.max(0, h.max_attempts - h.attempts_count);
    const line = tutorLine ? '过关线' : '目标分';
    const lineScore = `${line} ${h.target_score} 分`;
    return (
      <div className="eh-hw-hist eh-fade" id={`eh-hw-hist-${h.id}`}>
        {(!box || box.loading) && !box?.list ? (
          <div className="eh-hw-hist-msg" aria-live="polite"><span className="eh-skel eh-hw-skel-line" />正在取记录…</div>
        ) : box?.error && !box.list ? (
          <div className="eh-hw-hist-msg" role="alert">
            记录没取到(网络慢或服务器忙)。
            <button type="button" className="eh-hw-link" onClick={() => { void loadAttempts(h.id); }}>再试一次</button>
          </div>
        ) : box?.list && box.list.length > 0 ? (
          box.list.map((a) => (
            <div className="eh-hw-hr" key={a.id}>
              <span className="eh-sb eh-t-sm">第 {a.attempt_number} 次</span>
              <span className="eh-t-xs eh-muted eh-hw-hrtext">
                <span>{whenText(parseUtc(a.completed_at))}</span>
                <span>对 {a.correct_count} 错 {a.wrong_count}</span>
                <span>共 {a.total_words} 题</span>
                <span>{timeText(a.time_spent)}</span>
              </span>
              <b className={`eh-num eh-hw-sc ${a.score >= h.target_score ? 'eh-c-green' : 'eh-c-orange'}`}>{a.score}</b>
            </div>
          ))
        ) : (
          <div className="eh-hw-hist-msg">还没有记录</div>
        )}
        {h.status === 'completed' || h.status === 'graded' ? (
          <p className="eh-hw-hist-note">用了 {h.attempts_count}/{h.max_attempts} 次,最好 {h.best_score} 分。</p>
        ) : h.status === 'pending' || h.status === 'in_progress' ? (
          <p className="eh-hw-hist-note">
            {left > 0 ? `还能做 ${left} 次。` : '次数用完了。'}到{lineScore}就算完成
            {h.max_attempts > 1 ? `,${h.max_attempts} 次都没到会算「没达标」` : ''}。
          </p>
        ) : null}
      </div>
    );
  };

  // ---- 一张任务卡 ----
  const taskCard = (item: TaskItem, primary: boolean, index: number) => {
    const delay = { animationDelay: `${Math.min(index * 35, 200)}ms` };
    if (item.type === 'word' && item.hw) {
      const h = item.hw;
      const expanded = expandedHomework === h.id;
      const action = wordAction(item, primary);
      const footText = item.bucket === 'locked' ? '先看一眼,到时候再来'
        : h.status === 'overdue' ? '过了截止时间就不能再做了。想补做,跟老师说一声。'
          : h.status === 'failed' ? `次数用完了,没到${item.tutor ? '过关线' : '目标分'}。想再做,找老师再开一次。`
            : (h.status === 'completed' && h.attempts_count >= h.max_attempts) ? '已经用完了所有次数'
              : h.location_type === 'home' ? (h.attempts_count === 0 ? '还没开始 · 成绩照常记给老师' : '在家做的成绩照常记给老师')
                : h.attempts_count === 0 ? `还没开始 · 能做 ${h.max_attempts} 次` : '';
      return (
        <article key={item.key} className={`eh-card eh-hw-task eh-fade ${item.bucket === 'locked' ? 'eh-hw-locked' : ''}`} style={delay}>
          <div className="eh-row-top eh-hw-top">
            <div className={`eh-tile-ico ${item.bucket === 'locked' ? 'eh-hw-ico-locked' : `eh-${item.tone}`}`} aria-hidden>{item.icon}</div>
            <div className="eh-grow">
              <h3 className="eh-h3 eh-hw-title">{item.title}</h3>
              <div className="eh-hw-meta">{item.meta}</div>
              {item.chips.length > 0 && (
                <div className="eh-hw-tags">
                  {item.chips.map((c) => <span key={c.text} className={`eh-chip ${c.tone && c.tone !== 'gray' ? `eh-${c.tone}` : ''}`}>{c.text}</span>)}
                </div>
              )}
              {item.note && <p className="eh-hw-note"><b>{item.note.who}说:</b>{item.note.text}</p>}
            </div>
          </div>
          {(h.attempts_count > 0 || item.bucket === 'missed') && <div className="eh-hw-facts">
            <div><b className="eh-num">{h.target_score}</b><span>{item.tutor ? '过关线' : '目标分'}</span></div>
            <div><b className={`eh-num ${h.attempts_count > 0 && h.best_score >= h.target_score ? 'eh-c-green' : ''}`}>{h.attempts_count > 0 ? h.best_score : '—'}</b><span>最好</span></div>
            <div><b className="eh-num">{h.attempts_count}<small>/{h.max_attempts}</small></b><span>尝试</span></div>
            <div><b className="eh-num"><Time seconds={h.total_time_spent} /></b><span>累计用时</span></div>
          </div>}
          <div className="eh-hw-foot">
            {h.attempts_count > 0 ? (
              <button
                type="button"
                className="eh-btn-text eh-hw-histbtn"
                onClick={() => toggleAttempts(h.id)}
                aria-expanded={expanded}
                aria-controls={`eh-hw-hist-${h.id}`}
              >
                {expanded ? '收起尝试记录' : `尝试记录 ${h.attempts_count} 次`}
                <span className={`eh-hw-chev ${expanded ? 'up' : ''}`} aria-hidden><EhIcon name="chevron" /></span>
              </button>
            ) : (
              <span className="eh-t-xs eh-muted eh-hw-foottext">{footText}</span>
            )}
            {action}
          </div>
          {h.attempts_count > 0 && footText && (
            <p className="eh-t-xs eh-muted eh-hw-footnote">{footText}</p>
          )}
          {expanded && history(h, item.tutor)}
        </article>
      );
    }
    const c = item.ct!;
    const k = CONTENT_KIND[c.kind];
    const action = contentAction(item, primary);
    const showReview = c.kind === 'daily_review' && item.bucket === 'todo' && dailyReview && dailyReview.total > 0;
    return (
      <article key={item.key} className={`eh-card eh-hw-task eh-fade ${item.bucket === 'locked' ? 'eh-hw-locked' : ''}`} style={delay}>
        <div className="eh-row-top eh-hw-top">
          <div className={`eh-tile-ico ${item.bucket === 'locked' ? 'eh-hw-ico-locked' : `eh-${item.tone}`}`} aria-hidden>{item.icon}</div>
          <div className="eh-grow">
            <h3 className="eh-h3 eh-hw-title">{item.title}</h3>
            <div className="eh-hw-meta">{item.meta}{item.bucket === 'todo' && k ? ` · ${k.auto}` : ''}</div>
            {item.chips.length > 0 && (
              <div className="eh-hw-tags">
                {item.chips.map((ch) => <span key={ch.text} className={`eh-chip ${ch.tone && ch.tone !== 'gray' ? `eh-${ch.tone}` : ''}`}>{ch.text}</span>)}
              </div>
            )}
            {item.note && <p className="eh-hw-note"><b>{item.note.who}说:</b>{item.note.text}</p>}
          </div>
        </div>
        <div className="eh-hw-foot">
          {showReview ? (
            <div className="eh-grow eh-hw-mini-progress">
              <div className="eh-bar eh-thin eh-green"><i style={{ width: `${Math.round((dailyReview!.done / dailyReview!.total) * 100)}%` }} /></div>
              <div className="eh-t-xs eh-muted eh-mt-4">
                {dailyReview!.done > 0 ? `做了 ${dailyReview!.done} 个,还剩 ${dailyReview!.remaining}` : `今天这一份 ${dailyReview!.total} 个词`}
              </div>
            </div>
          ) : (
            <span className="eh-t-xs eh-muted eh-hw-foottext">
              {item.bucket === 'locked' ? '先看一眼,到时候再来'
                : item.bucket === 'missed' ? '过了截止时间就不能再做了。想补做,跟老师说一声。'
                  : '还没开始'}
            </span>
          )}
          {action}
        </div>
      </article>
    );
  };

  // ---- 已完成的一行 ----
  const doneRow = (item: TaskItem) => {
    if (item.type === 'word' && item.hw) {
      const h = item.hw;
      const expanded = expandedHomework === h.id;
      const when = item.doneAt ? whenText(item.doneAt, now) : '';
      const metaParts = [
        item.chips[0]?.text,
        when ? `${when} 做完` : '',
        `${item.tutor ? '过关线' : '目标'} ${h.target_score}`,
      ].filter(Boolean);
      const inner = (
        <>
          <div className={`eh-tile-ico eh-${item.tone}`} aria-hidden>{item.icon}</div>
          <div className="eh-grow">
            <div className="eh-h3 eh-hw-title">{item.title}</div>
            <div className="eh-hw-meta eh-hw-hrtext">{metaParts.map((t, i) => <span key={i}>{t}</span>)}</div>
          </div>
          <div className={`eh-hw-donesc ${h.best_score >= h.target_score ? 'eh-c-green' : ''}`}>
            <b className="eh-num">{h.best_score}</b>
            <small>做了 {h.attempts_count} 次</small>
          </div>
          {h.attempts_count > 0 && <span className={`eh-hw-chev ${expanded ? 'up' : 'down'}`} aria-hidden><EhIcon name="chevron" /></span>}
        </>
      );
      return (
        <div key={item.key} className="eh-hw-doneitem">
          {h.attempts_count > 0 ? (
            <button type="button" className="eh-li eh-hw-doneli eh-hw-donebtn" onClick={() => toggleAttempts(h.id)}
              aria-expanded={expanded} aria-controls={`eh-hw-hist-${h.id}`} aria-label={`${item.title},${h.best_score} 分,看尝试记录`}>
              {inner}
            </button>
          ) : (
            <div className="eh-li eh-hw-doneli">{inner}</div>
          )}
          {expanded && <div className="eh-hw-donehist">{history(h, item.tutor)}</div>}
        </div>
      );
    }
    const c = item.ct!;
    const k = CONTENT_KIND[c.kind];
    const when = item.doneAt ? whenText(item.doneAt, now) : '';
    return (
      <div key={item.key} className="eh-hw-doneitem">
        <div className="eh-li eh-hw-doneli">
          <div className={`eh-tile-ico eh-${item.tone}`} aria-hidden>{item.icon}</div>
          <div className="eh-grow">
            <div className="eh-h3 eh-hw-title">{item.title}</div>
            <div className="eh-hw-meta eh-hw-hrtext">
              {[item.chips[0]?.text, when ? `${when} 做完` : ''].filter(Boolean).map((t, i) => <span key={i}>{t}</span>)}
            </div>
          </div>
          <span className="eh-chip eh-green">{k?.doneText || '做完了'}</span>
        </div>
      </div>
    );
  };

  const tabs: { key: Tab; label: string; n: number }[] = [
    { key: 'todo', label: '待完成', n: view.todoCount },
    { key: 'done', label: '已完成', n: view.done.length },
    { key: 'missed', label: '没做完的', n: view.missed.length },
  ];

  const switchTab = (t: Tab) => {
    setActiveTab(t);
    setExpandedHomework(null);
    if (t !== 'done') setShowAllDone(false);
  };

  // ---- 清单本体 ----
  const listBody = () => {
    if (loading) {
      return (
        <div className="eh-hw-tasks" aria-live="polite" aria-busy="true">
          {[0, 1, 2].map((i) => <div key={i} className="eh-skel eh-hw-skel-card" />)}
          <p className="eh-hw-loading">正在取任务…</p>
        </div>
      );
    }
    if (error) {
      return (
        <section className="eh-card eh-mt-12">
          <EhState
            kind="error"
            title="任务清单没加载出来"
            desc={<>不是没有任务,是这一次没取到({error})。你做过的记录都在,再试一次。</>}
            action={<button type="button" className="eh-btn eh-btn-primary eh-hw-statebtn" onClick={reloadAll}>重新加载{kbd}</button>}
          />
        </section>
      );
    }

    if (activeTab === 'done') {
      if (view.done.length === 0) {
        return (
          <section className="eh-card eh-mt-12">
            <EhState kind="empty" title="还没有做完的任务" desc="做完一件,它就会出现在这里。" />
          </section>
        );
      }
      const shown = showAllDone ? view.done : view.done.slice(0, DONE_PAGE);
      return (
        <>
          <div className="eh-hw-grp"><span>做完的</span><span className="eh-t-xs eh-muted">最近的在上面</span></div>
          <div className="eh-card eh-list eh-hw-donelist eh-fade">{shown.map(doneRow)}</div>
          {view.done.length > DONE_PAGE && (
            <button type="button" className="eh-btn eh-btn-ghost eh-block eh-mt-12" onClick={() => setShowAllDone((v) => !v)} aria-expanded={showAllDone}>
              {showAllDone ? '收起' : `再看以前的 ${view.done.length - DONE_PAGE} 件`}
            </button>
          )}
        </>
      );
    }

    if (activeTab === 'missed') {
      if (view.missed.length === 0) {
        return (
          <section className="eh-card eh-mt-12">
            <EhState kind="empty" art="/eh/art/result-good.webp" title="没有过期或没达标的任务" desc="每一件都按时做完了,真棒。" />
          </section>
        );
      }
      return (
        <>
          <p className="eh-hw-explain">放在这里的有两种: 过了截止时间的,和几次都没到目标分的。</p>
          <div className="eh-hw-tasks">{view.missed.map((t, i) => taskCard(t, false, i))}</div>
        </>
      );
    }

    // 待完成
    const empty = view.groups.length === 0;
    let n = 0;
    return (
      <>
        {empty && (
          <section className="eh-card eh-mt-12">
            <EhState
              kind="empty"
              art={view.doneToday > 0 ? '/eh/art/result-great.webp' : view.locked.length > 0 ? '/eh/art/st-tomorrow.webp' : '/eh/art/em-rest.webp'}
              title={view.doneToday > 0 ? '今天要做的都做完啦' : '现在没有要做的任务'}
              desc={view.locked.length > 0
                ? `下面 ${view.locked.length} 件还没开放,到那天再来。想多学一点,可以去「学习」接着背书里的词。`
                : view.doneToday > 0
                  ? '老师再布置会马上出现在这里。想多学一点,可以去「学习」接着背书里的词。'
                  : '老师布置了会马上出现在这里。想多学一点,可以去「学习」接着背书里的词。'}
              action={(
                <>
                  <button type="button" className="eh-btn eh-btn-primary eh-hw-statebtn" onClick={() => navigate('/student/learn')}>去学习{kbd}</button>
                  {view.done.length > 0 && (
                    <button type="button" className="eh-btn-text" onClick={() => switchTab('done')}>看已经完成的 {view.done.length} 件</button>
                  )}
                </>
              )}
            />
          </section>
        )}
        {view.groups.map((g) => (
          <section key={g.key} aria-labelledby={`eh-hw-g-${g.key}`}>
            <div className="eh-hw-grp">
              <span id={`eh-hw-g-${g.key}`}>{GROUP_TITLE[g.key]}</span>
              {g.key === 'today' && view.todayDeadline && (
                <span className="eh-t-xs eh-hw-countdown">{leftText(view.todayDeadline, now)}</span>
              )}
              <span className="eh-t-xs eh-muted eh-hw-grp-n">{g.items.length} 件</span>
            </div>
            <div className="eh-hw-tasks">
              {g.items.map((t) => {
                const i = n++;
                return taskCard(t, !needCheckin && i === 0, i);
              })}
            </div>
          </section>
        ))}
        {view.locked.length > 0 && (
          <section aria-labelledby="eh-hw-g-locked">
            <div className="eh-hw-grp">
              <span id="eh-hw-g-locked">还没开放</span>
              <span className="eh-t-xs eh-muted eh-hw-grp-n">{view.locked.length} 件</span>
            </div>
            <div className="eh-hw-tasks">{view.locked.map((t, i) => taskCard(t, false, n + i))}</div>
          </section>
        )}
      </>
    );
  };

  // ---- 教材任务(右边一栏 / 手机在下面) ----
  const bookPanel = () => {
    const g = books ? groupAssignments(books) : null;
    const active = g ? [...g.priority, ...g.other] : [];
    const shown = active.slice(0, 3);
    const rest = active.length - shown.length;
    const doneN = g?.completed.length ?? 0;
    return (
      <section className="eh-section eh-hw-books" aria-labelledby="eh-hw-books-h">
        <div className="eh-section-head">
          <h2 className="eh-h2" id="eh-hw-books-h">教材任务</h2>
          {books && books.length > 0 && (
            <button type="button" className="eh-link eh-hw-headlink" onClick={() => navigate('/student/assignments')}>
              全部 {books.length} 本 <EhIcon name="chevron" />
            </button>
          )}
        </div>
        {booksError && !books ? (
          <div className="eh-card eh-pad eh-hw-inline-err" role="alert">
            教材任务没加载出来(网络慢或服务器忙)。
            <button type="button" className="eh-hw-link" onClick={loadBooks}>再试一次</button>
          </div>
        ) : !books ? (
          <div className="eh-card eh-list">
            {[0, 1].map((i) => <div key={i} className="eh-li"><div className="eh-skel eh-hw-skel-book" /></div>)}
          </div>
        ) : books.length === 0 ? (
          <div className="eh-card eh-pad eh-t-sm eh-muted">老师还没给你分配要学的书。书架上的书照样能自己学。</div>
        ) : (
          <div className="eh-card eh-list">
            {shown.map((a) => <BookTaskRow key={a.id} a={a} onOpen={(x) => navigate(assignmentPath(x))} />)}
            {shown.length === 0 && (
              <div className="eh-li eh-t-sm eh-muted">分配给你的 {doneN} 本都学完了</div>
            )}
            {(rest > 0 || doneN > 0) && (
              <button type="button" className="eh-li eh-hw-morerow" onClick={() => navigate('/student/assignments')}>
                <span className="eh-grow eh-t-sm eh-sb eh-muted">
                  {[rest > 0 ? `还有 ${rest} 本不急的` : '', doneN > 0 && shown.length > 0 ? `已经学完的 ${doneN} 本` : ''].filter(Boolean).join(',') || '看全部教材任务'}
                </span>
                <EhIcon name="chevron" className="eh-faint" />
              </button>
            )}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="eh-root eh-app eh-hw-root">
      <main className="eh-page eh-hw">
        <header className="eh-hw-head">
          <button type="button" className="eh-icon-btn eh-hw-back" onClick={() => navigate('/student/dashboard')} aria-label="回今天">
            <EhIcon name="back" />
          </button>
          <img className="eh-headart" src="/eh/art/pg-homework.webp" alt="" />
          <div className="eh-grow">
            <h1 className="eh-h1">全部任务</h1>
            {headLine && <p className="eh-hw-sub" aria-live="polite">{headLine}</p>}
          </div>
        </header>

        {needCheckin && (
          <section className="eh-card eh-hw-checkin eh-fade" aria-labelledby="eh-hw-checkin-h">
            <img src="/eh/art/checkin.webp" alt="" />
            <div className="eh-grow">
              <h2 className="eh-h3" id="eh-hw-checkin-h">今天还没签到</h2>
              <p className="eh-t-sm eh-muted">签到后才能做作业,老师也能看到你来了。下面点任何一件都会先帮你签到。</p>
            </div>
            <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={() => { void doCheckin(); }} disabled={checkinBusy}>
              {checkinBusy ? '签到中…' : '签到'}
              {!checkinBusy && <kbd className="eh-kbd eh-hw-kbd" aria-hidden>↵</kbd>}
            </button>
          </section>
        )}

        <div className="eh-split eh-hw-split">
          <div className="eh-hw-main">
            <div className="eh-pill-tabs eh-hw-seg" role="tablist" aria-label="按状态看任务">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === t.key}
                  className={activeTab === t.key ? 'eh-on' : ''}
                  onClick={() => switchTab(t.key)}
                >
                  {t.label}
                  {listReady && <span className="eh-num eh-hw-segn">{t.n}</span>}
                </button>
              ))}
            </div>

            {listReady && contentError && (
              <div className="eh-warnline eh-hw-warn eh-mt-12" role="alert">
                <span className="eh-grow">句子 / 音标 / 复习这类作业没加载出来,单词作业照常能做。</span>
                <button type="button" className="eh-hw-link" onClick={loadContent}>再试一次</button>
              </div>
            )}

            <div role="tabpanel" aria-label={tabs.find((t) => t.key === activeTab)?.label}>
              {listBody()}
            </div>
          </div>

          <aside className="eh-side">{bookPanel()}</aside>
        </div>
      </main>
    </div>
  );
};

export default StudentHomework;
