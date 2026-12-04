import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { getBookProgress } from '../api/progress';
import type { BookProgress, UnitProgress } from '../api/progress';
import { getMyHomework, startHomework } from '../api/homework';
import type { StudentHomeworkResponse } from '../api/homework';
import { toast } from '../components/Toast';
import { getErrorMessage } from '../utils/errorMessage';
import { checkInToday, isNeedCheckin } from '../utils/checkin';
import useGoBack from '../hooks/useGoBack';
import EhTopbar from '../components/eh/EhTopbar';
import EhJacket from '../components/eh/EhJacket';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import '../styles/pages/book.css';

/**
 * 一本书(2026-12 新设计,原型 screens/home/book.html): 顶上一个进度 + 一个「接着学」,下面单元列表,
 * 点单元弹出选练法(分类记忆最大,其余按 基础巩固 / 进阶挑战 / 纸笔 分组)。
 * 规矩全部照旧(handleStartLearning / handleStartTask 一行没改):
 * - 严格模式 is_allowed=false 锁定;「只能从作业进入」的单元有待办作业就直接走作业入口
 * - 顺序解锁只在整本可学时生效,白名单模式或有作业的单元直接可学
 * - 没有例句的单元「填句」「跟读」置灰并写明原因
 * - 开始作业遇到「今天还没签到」→ 弹「先签个到」,签了接着开(签到仍是孩子自己点的)
 * - 按组作业把 groupIndex 带进学习页(navigate state)
 */

/** 按每天多少个新词估「还要几天」(原页面就是 10,改版只换样子,数没动) */
const DAILY_GOAL = 10;
/** 书架在「学习」tab */
const SHELF = '/student/learn';

const MODE_LABELS: Record<string, string> = {
  flashcard: '分类记忆', classify: '分类记忆', dictation: '听写', sentencefill: '填句', 'read-aloud': '跟读',
  quiz: '测试', spelling: '拼写', fillblank: '选词', handwriting: '纸笔听写', exam: '单元考试',
};
const MODE_EMOJI: Record<string, string> = {
  flashcard: '🧠', classify: '🧠', dictation: '🎧', sentencefill: '🧩', 'read-aloud': '🗣️',
  quiz: '📋', spelling: '✍️', fillblank: '🔤', handwriting: '📷', 'handwriting-sheet': '🖨️', exam: '🏁',
};
const MODE_TONE: Record<string, string> = {
  flashcard: 'eh-orange', classify: 'eh-orange', dictation: 'eh-sky', sentencefill: 'eh-yellow', 'read-aloud': 'eh-green',
  quiz: 'eh-navy', spelling: 'eh-sky', fillblank: 'eh-yellow', handwriting: 'eh-amber', exam: 'eh-navy',
};

type Mode = { key: string; name: string; desc: string };
const MODE_GROUPS: { title: string; hint: string; cols: 'eh-bk-4' | 'eh-bk-3' | 'eh-bk-2'; modes: Mode[] }[] = [
  {
    title: '基础巩固', hint: '分类做完再来巩固', cols: 'eh-bk-4', modes: [
      { key: 'dictation', name: '听写', desc: '听音写词' },
      { key: 'sentencefill', name: '填句', desc: '例句里填一个词' },
      { key: 'read-aloud', name: '跟读', desc: '跟着读例句' },
      { key: 'quiz', name: '测试', desc: '看词选意思' },
    ],
  },
  {
    title: '进阶挑战', hint: '想更准的时候', cols: 'eh-bk-3', modes: [
      { key: 'spelling', name: '拼写', desc: '看中文拼单词' },
      { key: 'fillblank', name: '选词', desc: '选对的那个词' },
      { key: 'exam', name: '单元考试', desc: '整个单元考一遍' },
    ],
  },
  {
    title: '纸笔', hint: '写在纸上,拍照批改', cols: 'eh-bk-2', modes: [
      { key: 'handwriting', name: '手写听写', desc: '写完拍照批改' },
      { key: 'handwriting-sheet', name: '打印默写纸', desc: '听写版 / 自默版' },
    ],
  },
];

type LockKind = 'homework' | 'assign' | 'seq';

const UnitSelector = () => {
  const { bookId } = useParams<{ bookId: string }>();
  const navigate = useNavigate();
  const goBack = useGoBack(SHELF);
  const [searchParams] = useSearchParams();
  // 「我的作业」单元级分配跳转过来时定位到指定单元
  const focusUnitId = searchParams.get('focus') ? parseInt(searchParams.get('focus')!) : null;
  const [bookProgress, setBookProgress] = useState<BookProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const hasLoadedOnce = useRef(false);
  const hasFocused = useRef(false);
  const rowsAnimated = useRef(false);
  const ctaRef = useRef<HTMLButtonElement>(null);
  // 选练法弹层(原来是行内展开)/ 锁着的单元说明 / 开始作业前先签到
  const [sheetUnitId, setSheetUnitId] = useState<number | null>(null);
  const [lockInfo, setLockInfo] = useState<{ unitId: number; index: number } | null>(null);
  const [checkinTask, setCheckinTask] = useState<StudentHomeworkResponse | null>(null);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const [flashUnitId, setFlashUnitId] = useState<number | null>(null);
  const [showBookComplete, setShowBookComplete] = useState(false);
  // 老师布置的任务(本书未完成的作业),常驻在单元列表上方
  const [bookTasks, setBookTasks] = useState<StudentHomeworkResponse[]>([]);

  useEffect(() => {
    if (bookId) {
      loadBookProgress(parseInt(bookId));
    }
  }, [bookId]);

  // 拉本书的待办作业:pending/in_progress 都算「今日任务」;失败静默不影响主流程
  useEffect(() => {
    let cancelled = false;
    getMyHomework()
      .then((all) => {
        if (cancelled || !bookProgress) return;
        const unitIds = new Set(bookProgress.units.map(u => u.unit_id));
        // 排掉未开放的当日任务:接口现在会返回它们(作业页要展示"明天做什么"),
        // 但这里是「今日任务」入口,点了也做不了,不能混进来
        setBookTasks(
          all.filter(h => unitIds.has(h.unit_id) && !h.is_locked &&
            (h.status === 'pending' || h.status === 'in_progress'))
        );
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [bookProgress]);

  const handleStartTask = async (task: StudentHomeworkResponse) => {
    try {
      const result = await startHomework(task.id);
      navigate(`/student/units/${result.unit_id}/${result.learning_mode}`, {
        state: { fromHomework: true, assignmentId: task.id, groupIndex: result.group_index ?? null },
      });
    } catch (error: unknown) {
      // 签到才能做作业(后端 require_checkin):先弹「先签个到」,签好接着开这一份
      if (isNeedCheckin(error)) {
        setCheckinTask(task);
        return;
      }
      toast.error(getErrorMessage(error, '开始作业失败'));
    }
  };

  const checkinAndStart = async () => {
    if (!checkinTask || checkinBusy) return;
    setCheckinBusy(true);
    try {
      await checkInToday();
    } catch {
      setCheckinBusy(false);
      toast.error('签到没成功,稍后再试');
      return;
    }
    const task = checkinTask;
    setCheckinBusy(false);
    setCheckinTask(null);
    await handleStartTask(task);
  };

  // 整本书 100% 完成 → 一次性庆祝(每本书每个学生只触发一次)
  useEffect(() => {
    if (!bookProgress || !bookId) return;
    if (bookProgress.progress_percentage < 100) return;
    const key = `book-complete-fx-${bookId}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    setShowBookComplete(true);
  }, [bookProgress, bookId]);

  const loadBookProgress = async (id: number) => {
    try {
      setLoading(true);
      setLoadError('');
      const data = await getBookProgress(id);
      setBookProgress(data);
    } catch (error) {
      console.error('加载单词本进度失败:', error);
      setLoadError(getErrorMessage(error, '网络断了一下'));
    } finally {
      setLoading(false);
      hasLoadedOnce.current = true;
    }
  };

  const formatStudyTime = (s: number) => {
    if (!s) return '--';
    return s >= 60 ? `${Math.floor(s / 60)}分${s % 60}秒` : `${s}秒`;
  };

  const sortedUnits = bookProgress
    ? [...bookProgress.units].sort((a, b) => (a.unit_number || 0) - (b.unit_number || 0))
    : [];

  // 严格模式:后端 is_allowed=false 的单元未被分配,锁定不可学。
  // 白名单模式(存在锁定单元)下,被分配的单元不受「前一单元完成」顺序约束——老师点名的直接可学。
  const whitelistMode = (bookProgress?.units ?? []).some(u => u.is_allowed === false);
  // 有待办作业的单元:豁免顺序锁(老师点名的单元直接可学,即使前面单元没学完)
  const taskUnitIds = new Set(bookTasks.map(t => t.unit_id));

  /** 单元现在能不能学、为什么不能(和 handleStartLearning 同一套判断) */
  const lockOf = (unit: UnitProgress, index: number) => {
    const isNotAllowed = unit.is_allowed === false;
    const hasTask = taskUnitIds.has(unit.unit_id);
    const isSeqLocked = !whitelistMode && !hasTask && index > 0
      && !sortedUnits[index - 1].has_progress && !sortedUnits[index - 1].is_completed;
    const isLocked = isNotAllowed || isSeqLocked;
    // 「只能从作业进入」且有待办作业:点了直接走作业入口(handleStartLearning 里分流)
    const viaHomework = isNotAllowed && !!unit.homework_only && hasTask;
    const kind: LockKind | null = !isLocked ? null : isNotAllowed ? (unit.homework_only ? 'homework' : 'assign') : 'seq';
    return { isNotAllowed, hasTask, isSeqLocked, isLocked, viaHomework, kind };
  };

  const openUnit = (unit: UnitProgress, index: number, fromFocus = false) => {
    const l = lockOf(unit, index);
    if (l.viaHomework && !fromFocus) {
      handleStartLearning(unit.unit_id, 'classify', index);
      return;
    }
    if (l.kind) {
      setLockInfo({ unitId: unit.unit_id, index });
      return;
    }
    setSheetUnitId(unit.unit_id);
  };

  // ?focus= 定位:数据加载后滚到指定单元并打开它的练法(只执行一次)
  useEffect(() => {
    if (!bookProgress || !focusUnitId || hasFocused.current) return;
    hasFocused.current = true;
    const index = sortedUnits.findIndex(u => u.unit_id === focusUnitId);
    // 等待列表渲染完成后滚动定位
    setTimeout(() => {
      document.getElementById(`unit-row-${focusUnitId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlashUnitId(focusUnitId);
      if (index >= 0) openUnit(sortedUnits[index], index, true);
    }, 150);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookProgress, focusUnitId]);

  // 说明弹层开着时作业取到了、单元其实能学了: 换成选练法
  useEffect(() => {
    if (!lockInfo) return;
    const u = sortedUnits[lockInfo.index];
    if (u && !lockOf(u, lockInfo.index).kind) {
      setLockInfo(null);
      setSheetUnitId(u.unit_id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockInfo, bookTasks]);

  useEffect(() => {
    if (flashUnitId === null) return;
    const t = window.setTimeout(() => setFlashUnitId(null), 1800);
    return () => window.clearTimeout(t);
  }, [flashUnitId]);

  useEffect(() => {
    if (bookProgress) rowsAnimated.current = true;
  }, [bookProgress]);

  const handleStartLearning = (unitId: number, mode: string, unitIndex: number) => {
    const unit = sortedUnits[unitIndex];
    // 未分配的单元锁定
    if (unit && unit.is_allowed === false) {
      // 「只能从作业进入」的单元:有待办作业就直接走作业入口,否则说清去哪儿进
      const task = bookTasks.find(t => t.unit_id === unitId);
      if (unit.homework_only && task) {
        handleStartTask(task);
        return;
      }
      toast.warning(unit.homework_only
        ? '这个单元要从作业里进入:回首页点「我的作业」开始'
        : '这个单元还没有分配,请联系老师');
      return;
    }
    // 顺序解锁只在整本可学时生效;白名单模式或有作业的单元直接可学
    if (!whitelistMode && !taskUnitIds.has(unitId) && unitIndex > 0) {
      const prevUnit = sortedUnits[unitIndex - 1];
      if (!prevUnit.has_progress && !prevUnit.is_completed) {
        toast.warning('请先完成上一个单元的学习');
        return;
      }
    }
    navigate(`/student/units/${unitId}/${mode}`);
  };

  const handleBack = () => {
    goBack();
  };

  // 「当前」单元:第一个未完成且可学的单元
  const firstIncompleteIndex = sortedUnits.findIndex(u => !u.is_completed && u.is_allowed !== false);
  const current = firstIncompleteIndex >= 0 ? sortedUnits[firstIncompleteIndex] : null;
  const anySheet = sheetUnitId !== null || lockInfo !== null || checkinTask !== null || showBookComplete;
  const bookDone = (bookProgress?.progress_percentage ?? 0) >= 100;

  const goShelf = () => navigate(SHELF);
  const heroAction = () => {
    if (current) handleStartLearning(current.unit_id, 'classify', firstIncompleteIndex);
    else goShelf();
  };

  // 电脑上: 页面上没有焦点时按回车 = 主按钮(按住不连跳、输入法组字不算、弹层开着不管)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing || anySheet) return;
      const el = document.activeElement;
      if (el && el !== document.body) return;
      e.preventDefault();
      ctaRef.current?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anySheet]);

  const closeSheet = useCallback(() => setSheetUnitId(null), []);
  const closeLock = useCallback(() => setLockInfo(null), []);
  const closeCheckin = useCallback(() => setCheckinTask(null), []);
  const closeComplete = useCallback(() => setShowBookComplete(false), []);

  if (loading && !bookProgress) {
    return (
      <div className="eh-root eh-bk">
        <EhTopbar title="正在打开这本书…" back={handleBack} lined />
        <main className="eh-page eh-bk-page" aria-busy="true" aria-label="正在打开这本书">
          <div className="eh-bk-grid">
            <div className="eh-bk-main">
              <div className="eh-skel eh-bk-skel-hero" />
              <div className="eh-skel eh-bk-skel-row" style={{ marginTop: 26 }} />
              <div className="eh-skel eh-bk-skel-row" />
              <div className="eh-skel eh-bk-skel-row" />
              <div className="eh-skel eh-bk-skel-row" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!bookProgress) {
    return (
      <div className="eh-root eh-bk">
        <EhTopbar title="这本书" back={handleBack} lined />
        <main className="eh-page eh-bk-page">
          <div className="eh-card eh-bk-state">
            <EhState
              kind="error"
              title="这本书没打开"
              desc={<>{loadError || '没取到这本书的单元'}。你的进度都在,再试一次;不行就先回书架。</>}
              action={<>
                <button type="button" className="eh-btn eh-btn-primary" onClick={() => bookId && loadBookProgress(parseInt(bookId))}>再试一次</button>
                <button type="button" className="eh-btn eh-btn-text" onClick={handleBack}>回书架</button>
              </>}
            />
          </div>
        </main>
      </div>
    );
  }

  const allowedUnits = sortedUnits.filter(u => u.is_allowed !== false);
  const doneUnits = allowedUnits.filter(u => u.is_completed).length;
  const remainingWords = Math.max(bookProgress.word_count - bookProgress.completed_words, 0);
  const daysLeft = Math.ceil(remainingWords / DAILY_GOAL);
  const pct = bookProgress.progress_percentage;
  const totalSeconds = sortedUnits.reduce((s, u) => s + (u.total_study_time || 0), 0);
  const totalTimeText = !totalSeconds ? '--'
    : totalSeconds >= 3600 ? `${(totalSeconds / 3600).toFixed(1)}` : `${Math.max(1, Math.round(totalSeconds / 60))}`;
  const totalTimeUnit = totalSeconds >= 3600 ? '小时' : '分钟';
  const animateRows = !rowsAnimated.current;
  const sheetIndex = sheetUnitId === null ? -1 : sortedUnits.findIndex(u => u.unit_id === sheetUnitId);
  const sheetUnit = sheetIndex >= 0 ? sortedUnits[sheetIndex] : null;
  const lockUnit = lockInfo ? sortedUnits[lockInfo.index] : null;
  const lockTask = lockUnit ? bookTasks.find(t => t.unit_id === lockUnit.unit_id) : undefined;
  // 锁的原因每次现算: 作业晚一步取到时,「先学上一单元」可能变成「有作业,直接可学」
  const lockKind = lockInfo && lockUnit ? lockOf(lockUnit, lockInfo.index).kind : null;
  const unitTitle = (u: UnitProgress) => (/^\s*unit\b/i.test(u.unit_name) ? u.unit_name : `Unit ${u.unit_number} · ${u.unit_name}`);

  const ctaLabel = current
    ? `${current.has_progress ? '接着学' : '开始学'} ${unitTitle(current)}`
    : '去书架选下一本';

  const renderTasks = (where: 'm' | 'd') => bookTasks.length > 0 && (
    <section className={`eh-section eh-bk-tasks ${where === 'm' ? 'eh-hide-d' : ''}`} aria-labelledby={`bk-tasks-${where}`}>
      <div className="eh-section-head">
        <h2 className="eh-h2" id={`bk-tasks-${where}`}>这本书里老师布置的 <span className="eh-badge-dot eh-bk-count">{bookTasks.length}</span></h2>
        <span className="eh-t-xs eh-muted">做完自动消失</span>
      </div>
      <div className="eh-card eh-list">
        {bookTasks.map((task) => {
          const overdue = task.deadline && new Date(task.deadline) < new Date();
          return (
            <div key={task.id} className="eh-li eh-bk-task">
              <div className={`eh-tile-ico ${MODE_TONE[task.learning_mode] || 'eh-orange'}`} aria-hidden>{MODE_EMOJI[task.learning_mode] || '📘'}</div>
              <div className="eh-grow">
                <div className="eh-h3 eh-bk-task-t">
                  <span>{task.title}</span>
                  <span className="eh-chip eh-bk-chip">{MODE_LABELS[task.learning_mode] || task.learning_mode}</span>
                </div>
                <div className="eh-meta eh-bk-task-m">
                  <span>{task.unit_name}</span>
                  {task.teacher_name && <span>{task.teacher_name}</span>}
                  <span>目标 {task.target_score} 分</span>
                  {task.deadline && (
                    <span className={overdue ? 'eh-c-coral eh-b' : ''}>
                      {overdue ? '已逾期' : `截止 ${new Date(task.deadline).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}`}
                    </span>
                  )}
                  {task.attempts_count > 0 && <span>已试 {task.attempts_count}/{task.max_attempts} 次</span>}
                </div>
              </div>
              <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-bk-pill" onClick={() => handleStartTask(task)}>
                {task.status === 'in_progress' ? '继续做' : '去做'}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="eh-root eh-bk">
      <EhTopbar
        title={bookProgress.book_name}
        sub={`${bookProgress.unit_count} 单元 · ${bookProgress.word_count} 词`}
        back={handleBack}
        lined
      />
      <main className="eh-page eh-bk-page">
        <div className="eh-bk-grid">
          <div className="eh-bk-main">
            {/* 进度:一个百分比 + 一个「还要几天」+ 一个主按钮 */}
            <section className="eh-card eh-bk-hero" aria-label="这本书学到哪了">
              <div className="eh-bk-cover">
                <EhJacket
                  book={{ name: bookProgress.book_name, grade_level: bookProgress.grade_level, volume: bookProgress.volume }}
                  progress={pct}
                  reading={!bookDone}
                />
              </div>
              <div className="eh-bk-info">
                <div className="eh-bk-pctrow">
                  <span className={`eh-bk-pct ${bookDone ? 'eh-c-green' : 'eh-c-orange'}`}>{pct.toFixed(0)}%</span>
                  <span className="eh-t-sm eh-muted eh-b">
                    {bookDone ? `${bookProgress.word_count} 个词都学过了` : `学过 ${bookProgress.completed_words} / ${bookProgress.word_count} 个词`}
                  </span>
                </div>
                <div className={`eh-bar ${bookDone ? 'eh-green' : ''} eh-mt-8`}><i style={{ width: `${Math.min(100, pct)}%` }} /></div>
                {remainingWords > 0 ? (
                  <p className="eh-bk-pace">
                    {whitelistMode
                      ? <>老师给你开了 <b>{allowedUnits.length}</b> 个单元,学完 <b>{doneUnits}</b> 个</>
                      : <>学完 <b>{doneUnits}</b> / {allowedUnits.length} 个单元</>}
                    <br />按每天 <b>{DAILY_GOAL}</b> 个新词,还要 <b className="eh-bk-nw">{daysLeft} 天</b>学完
                  </p>
                ) : (
                  <p className="eh-bk-pace">{allowedUnits.length} 个单元都学过了,隔几天回来复习一遍</p>
                )}
              </div>
              {sortedUnits.length > 0 && (
                <button
                  ref={ctaRef}
                  type="button"
                  className={`eh-btn ${current ? 'eh-btn-primary' : 'eh-btn-green'} eh-block eh-bk-cta`}
                  onClick={heroAction}
                >
                  <span className="eh-trunc">{ctaLabel}</span>
                  <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
                </button>
              )}
            </section>

            {renderTasks('m')}

            {/* 单元列表 */}
            <section className="eh-section" aria-labelledby="bk-units">
              <div className="eh-section-head">
                <h2 className="eh-h2" id="bk-units">单元</h2>
                {sortedUnits.length > 0 && <span className="eh-t-xs eh-muted">点一个单元选练法</span>}
              </div>
              {sortedUnits.length === 0 ? (
                <div className="eh-card">
                  <EhState kind="empty" title="这本书还没有单元" desc="老师加好单元就会出现在这里,不是你那边出了问题。" />
                </div>
              ) : (
                <div className="eh-card eh-list eh-bk-units">
                  {sortedUnits.map((unit, index) => {
                    const isCurrent = index === firstIncompleteIndex;
                    const l = lockOf(unit, index);
                    const inProgress = !unit.is_completed && unit.progress_percentage > 0;
                    const n = unit.attempt_count || 0;
                    const why = l.viaHomework ? '老师设成了从作业里进,有一份作业等你'
                      : l.kind === 'homework' ? '老师设成了只能从作业里进'
                      : l.kind === 'assign' ? '老师还没给你开这个单元'
                      : l.kind === 'seq' ? '先把上一个单元学一学就能开'
                      : null;
                    const pill = l.viaHomework ? '去作业' : l.isLocked ? '怎么开' : '学这单元';
                    return (
                      <button
                        key={unit.unit_id}
                        id={`unit-row-${unit.unit_id}`}
                        type="button"
                        onClick={() => openUnit(unit, index)}
                        aria-label={`${unitTitle(unit)},${why || (unit.is_completed ? '学完了' : `学了 ${unit.progress_percentage.toFixed(0)}%`)},${pill}`}
                        className={`eh-li eh-bk-unit ${isCurrent ? 'eh-bk-cur' : ''} ${l.isLocked ? 'eh-bk-off' : ''} ${flashUnitId === unit.unit_id ? 'eh-bk-flash' : ''} ${animateRows ? 'eh-fade' : ''}`}
                        style={animateRows ? { animationDelay: `${Math.min(0.03 * index, 0.3)}s` } : undefined}
                      >
                        <span className={`eh-bk-uno ${unit.is_completed ? 'eh-bk-done' : l.isLocked ? 'eh-bk-lock' : isCurrent ? 'eh-bk-now' : ''}`} aria-hidden>
                          {unit.is_completed ? '✓' : l.isLocked ? '🔒' : unit.unit_number || index + 1}
                        </span>
                        <span className="eh-grow eh-bk-ubody">
                          <span className="eh-h3 eh-bk-uname">{unitTitle(unit)}</span>
                          {(isCurrent || inProgress) && !l.isLocked && (
                            <span className="eh-bk-ubar">
                              <span className="eh-bar eh-thin"><i style={{ width: `${Math.min(100, unit.progress_percentage)}%` }} /></span>
                              <span className="eh-num">{unit.progress_percentage.toFixed(0)}%</span>
                            </span>
                          )}
                          {why && <span className="eh-bk-why">{why}</span>}
                          {(isCurrent || l.hasTask || unit.is_perfect || unit.best_accuracy != null || n > 0) && (
                            <span className="eh-bk-tags">
                              {isCurrent && <span className="eh-chip eh-orange eh-bk-chip">现在学这个</span>}
                              {l.hasTask && <span className="eh-chip eh-yellow eh-bk-chip">有作业</span>}
                              {unit.is_perfect && <span className="eh-chip eh-green eh-bk-chip">满分</span>}
                              {!unit.is_perfect && unit.best_accuracy != null && (
                                <span className="eh-chip eh-bk-chip">最好 {unit.best_accuracy.toFixed(0)}%</span>
                              )}
                              {n > 0 && (
                                <span className={`eh-chip eh-bk-chip ${n >= 5 ? 'eh-yellow' : n >= 2 ? 'eh-orange' : ''}`}>
                                  学了 {n} 轮{n >= 5 ? ' · 高手' : ''}
                                </span>
                              )}
                            </span>
                          )}
                        </span>
                        <span className="eh-btn eh-btn-ghost eh-sm eh-bk-pill" aria-hidden>{pill}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* 电脑上的右栏: 老师布置的 + 这本书的几个数 */}
          <aside className="eh-bk-side eh-hide-m">
            {renderTasks('d')}
            <section className="eh-section">
              <div className="eh-section-head"><h2 className="eh-h2">这本书</h2></div>
              <div className="eh-stat3">
                <div className="eh-stat"><div className="eh-v eh-c-orange">{bookProgress.completed_words}</div><div className="eh-k">学过的词</div></div>
                <div className="eh-stat"><div className="eh-v">{doneUnits}<span className="eh-bk-of">/{allowedUnits.length}</span></div><div className="eh-k">学完的单元</div></div>
                <div className="eh-stat"><div className="eh-v">{totalTimeText}{!!totalSeconds && <span className="eh-bk-of"> {totalTimeUnit}</span>}</div><div className="eh-k">一共学了</div></div>
              </div>
              <p className="eh-t-xs eh-muted eh-bk-sidetip">回车 = {current ? '接着学' : '去书架'};点单元可以换别的练法。</p>
            </section>
          </aside>
        </div>
      </main>

      {/* 选练法 */}
      <EhSheet open={sheetUnit !== null} onClose={closeSheet} title={sheetUnit ? unitTitle(sheetUnit) : ''} label={sheetUnit ? `${unitTitle(sheetUnit)} 选练法` : undefined}>
        {sheetUnit && (() => {
          const unit = sheetUnit;
          const index = sheetIndex;
          const l = lockOf(unit, index);
          const remaining = unit.word_count - unit.completed_words;
          const upct = unit.word_count > 0 ? Math.round((unit.completed_words / unit.word_count) * 100) : 0;
          const resume = unit.has_progress && !unit.is_completed;
          const start = () => { setSheetUnitId(null); handleStartLearning(unit.unit_id, 'classify', index); };
          return (
            <div className="eh-bk-sheet">
              <p className="eh-t-sm eh-muted eh-bk-sheet-meta">
                {unit.word_count} 个词 · 学过 {unit.completed_words} 个
                {unit.has_progress && unit.best_accuracy != null && <> · 最好 {unit.best_accuracy.toFixed(0)}%</>}
                {unit.has_progress && !!unit.total_study_time && <> · 学了 {formatStudyTime(unit.total_study_time)}</>}
              </p>
              <div className="eh-bk-sheet-bar">
                <span className="eh-bar eh-thin"><i style={{ width: `${upct}%` }} /></span>
                <span className="eh-num eh-t-xs">{upct}%</span>
              </div>

              <div className="eh-bk-big">
                <div className="eh-tile-ico" aria-hidden>🧠</div>
                <div className="eh-grow">
                  <div className="eh-h3 eh-bk-big-t">分类记忆</div>
                  <div className="eh-t-sm eh-muted">
                    先分熟悉 / 夹生 / 陌生,再听写、过关。
                    {resume && (
                      <>上次学到第 <b className="eh-num">{unit.current_word_index + 1}</b> 个词{unit.last_studied_at && <>({new Date(unit.last_studied_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })})</>}</>
                    )}
                    {unit.is_completed && '这个单元学完了,可以再复习一遍。'}
                  </div>
                </div>
              </div>
              <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-12" data-autofocus onClick={start} disabled={l.isLocked}>
                {resume ? `从第 ${unit.current_word_index + 1} 个词接着学` : unit.is_completed ? '再复习一遍' : '开始学这个单元'}
                <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
              </button>

              {MODE_GROUPS.map((group) => (
                <section key={group.title} aria-label={group.title}>
                  <div className="eh-bk-gtitle"><span className="eh-h3">{group.title}</span><span className="eh-t-xs eh-muted">{group.hint}</span></div>
                  <div className={`eh-bk-modes ${group.cols}`}>
                    {group.modes.map((mode) => {
                      // 没有例句的单元出不了句子填空(全站 47 本书是这样),置灰并说明,别点进去白跑
                      const noExamples = (mode.key === 'sentencefill' || mode.key === 'read-aloud') && unit.has_examples === false;
                      const off = l.isLocked || noExamples;
                      return (
                        <button
                          key={mode.key}
                          type="button"
                          className={`eh-bk-mt ${off ? 'eh-bk-mt-off' : ''}`}
                          onClick={() => { setSheetUnitId(null); handleStartLearning(unit.unit_id, mode.key, index); }}
                          disabled={off}
                          title={noExamples ? `这个单元还没有例句,暂时不能做${mode.name}` : undefined}
                        >
                          <span className="eh-bk-mt-e" aria-hidden>{MODE_EMOJI[mode.key]}</span>
                          <span className="eh-bk-mt-txt">
                            <span className="eh-bk-mt-n">{mode.name}</span>
                            <span className="eh-bk-mt-d">{noExamples ? '这个单元还没有例句' : mode.desc}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
              {remaining > 0 && (
                <p className="eh-t-xs eh-muted eh-center eh-bk-sheet-foot">按每天 {DAILY_GOAL} 个新词,这个单元还要 {Math.ceil(remaining / DAILY_GOAL)} 天</p>
              )}
            </div>
          );
        })()}
      </EhSheet>

      {/* 锁着的单元: 写明为什么锁、怎么开 */}
      <EhSheet open={lockInfo !== null && lockUnit !== null && lockKind !== null} onClose={closeLock} title="这个单元现在还不能学">
        {lockInfo && lockUnit && lockKind && (
          <div className="eh-bk-lock">
            <div className="eh-row eh-bk-lock-head">
              <img src={lockKind === 'homework' ? '/eh/art/st-homework-only.webp' : lockKind === 'assign' ? '/eh/art/st-lock-book.webp' : '/eh/art/locked.webp'} alt="" />
              <div className="eh-grow">
                <div className="eh-h3">{unitTitle(lockUnit)}</div>
                <p className="eh-t-sm eh-muted">
                  {lockKind === 'homework' && '老师把这个单元设成了「只能从作业里进」,去作业里点它就能学。'}
                  {lockKind === 'assign' && '这个单元还没有分配,请联系老师。老师给你开了就能学。'}
                  {lockKind === 'seq' && '要按顺序学:先把上一个单元学一学,这个就自动打开。'}
                </p>
                {lockUnit.has_progress && (
                  <p className="eh-t-xs eh-muted">你以前在这里学过 {lockUnit.completed_words} / {lockUnit.word_count} 个词,记录都还在。</p>
                )}
              </div>
            </div>
            {lockKind === 'homework' && (lockTask ? (
              <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={() => { setLockInfo(null); handleStartTask(lockTask); }}>
                去做这份作业
              </button>
            ) : (
              <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={() => navigate('/student/homework')}>
                去「我的作业」
              </button>
            ))}
            {lockKind === 'seq' && lockInfo.index > 0 && (
              <button
                type="button"
                className="eh-btn eh-btn-primary eh-block eh-mt-16"
                onClick={() => { setLockInfo(null); openUnit(sortedUnits[lockInfo.index - 1], lockInfo.index - 1); }}
              >
                <span className="eh-trunc">先去学 {unitTitle(sortedUnits[lockInfo.index - 1])}</span>
              </button>
            )}
            {lockKind === 'assign' && (
              <button type="button" className="eh-btn eh-btn-ghost eh-block eh-mt-16" onClick={closeLock}>知道了,去跟老师说</button>
            )}
            <div className="eh-inset eh-mt-16">
              <div className="eh-t-sm eh-b">单元锁着,一般是这几种情况</div>
              <div className="eh-bk-whyrow"><span aria-hidden>📌</span><div className="eh-t-sm"><b>只能从作业里进</b><div className="eh-muted">去「我的作业」找这份作业,从那里进。</div></div></div>
              <div className="eh-bk-whyrow"><span aria-hidden>🔢</span><div className="eh-t-sm"><b>先把上一单元学一学</b><div className="eh-muted">按顺序学,上一个学了这个自动打开。</div></div></div>
              <div className="eh-bk-whyrow"><span aria-hidden>🙋</span><div className="eh-t-sm"><b>老师还没分配</b><div className="eh-muted">跟老师说一声;手上有学习卡的,输兑换码也能开。</div></div></div>
            </div>
            {lockKind === 'assign' ? (
              <button type="button" className="eh-btn eh-btn-text eh-block eh-mt-8" onClick={() => navigate('/subscription/redeem')}>我有兑换码,去兑换</button>
            ) : (
              <button type="button" className="eh-btn eh-btn-text eh-block eh-mt-8" onClick={closeLock}>知道了</button>
            )}
          </div>
        )}
      </EhSheet>

      {/* 做作业前先签到 */}
      <EhSheet open={checkinTask !== null} onClose={closeCheckin} title="先签个到">
        {checkinTask && (
          <div>
            <div className="eh-row eh-bk-lock-head">
              <img src="/eh/art/checkin.webp" alt="" />
              <div className="eh-grow">
                <p className="eh-t-sm eh-muted">签到后才能做作业,老师也能看到你今天来了。签好马上开始「{checkinTask.title}」。</p>
              </div>
            </div>
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-16" onClick={checkinAndStart} disabled={checkinBusy}>
              {checkinBusy ? '正在签到…' : '签到并开始'}
            </button>
            <button type="button" className="eh-btn eh-btn-text eh-block" onClick={closeCheckin}>先不做</button>
          </div>
        )}
      </EhSheet>

      {/* 整本学完: 只庆祝这一次 */}
      <EhSheet open={showBookComplete} onClose={closeComplete} label="整本学完了">
        <div className="eh-center eh-bk-won">
          <img src="/eh/art/result-great.webp" alt="" />
          <h2 className="eh-h1 eh-mt-8">{bookProgress.book_name}学完啦</h2>
          <p className="eh-t-sm eh-muted">{allowedUnits.length} 个单元、{bookProgress.word_count} 个词,你都过了一遍。只庆祝这一次,以后再进来不会再弹。</p>
          <div className="eh-stat3 eh-mt-16">
            <div className="eh-stat"><div className="eh-v eh-c-green">{bookProgress.completed_words}</div><div className="eh-k">学过的词</div></div>
            <div className="eh-stat"><div className="eh-v">{doneUnits}/{allowedUnits.length}</div><div className="eh-k">单元</div></div>
            <div className="eh-stat"><div className="eh-v">{totalTimeText}{!!totalSeconds && <span className="eh-bk-of"> {totalTimeUnit}</span>}</div><div className="eh-k">一共学了</div></div>
          </div>
          <button type="button" className="eh-btn eh-btn-green eh-block eh-mt-16" onClick={goShelf}>去书架选下一本</button>
          <button type="button" className="eh-btn eh-btn-text eh-block" onClick={closeComplete}>留在这里复习</button>
        </div>
      </EhSheet>
    </div>
  );
};

export default UnitSelector;
