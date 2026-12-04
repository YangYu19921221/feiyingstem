/**
 * 学生端「教材任务」(/student/assignments): 老师 / 学校分配给孩子的书和单元。
 * 2026-12-04 换成新设计「折纸课桌」(和「全部任务」同一套样子),排法、先学哪几本、点了去哪照原来的(见 components/studentTasks/BookTask)。
 * 原来没取到时只弹一下 toast、接着显示「还没有教材任务」—— 出错不能显示成「没有内容」,现在单独写原因 + 重试。
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { getMyAssignments } from '../api/assignments';
import type { StudentBookAssignmentResponse } from '../api/assignments';
import { getErrorMessage } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import { BookTaskCard } from '../components/studentTasks/BookTask';
import { groupAssignments, assignmentPath } from '../components/studentTasks/bookTaskModel';
import '../styles/pages/homework.css';

export default function StudentAssignments() {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const [assignments, setAssignments] = useState<StudentBookAssignmentResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAllPriority, setShowAllPriority] = useState(false);
  const [showAllOther, setShowAllOther] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);

  const loadAssignments = async () => {
    try {
      setLoading(true);
      setError('');
      setAssignments(await getMyAssignments());
    } catch (error: unknown) {
      console.error('加载作业失败:', error);
      setError(getErrorMessage(error, '教材任务加载失败'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAssignments();
  }, []);

  const groupedAssignments = useMemo(() => groupAssignments(assignments), [assignments]);

  const openAssignment = (assignment: StudentBookAssignmentResponse) => {
    navigate(assignmentPath(assignment));
  };

  const visiblePriority = showAllPriority ? groupedAssignments.priority : groupedAssignments.priority.slice(0, 3);
  const visibleOther = showAllOther ? groupedAssignments.other : groupedAssignments.other.slice(0, 6);
  // 一屏只有一个橙色主按钮: 给最该先学的那一本(先学的第一本,没有就是不急的第一本)
  const primaryId = (groupedAssignments.priority[0] ?? groupedAssignments.other[0])?.id;

  const headLine = loading ? '正在取…'
    : error ? ''
      : assignments.length === 0 ? ''
        : groupedAssignments.priority.length > 0
          ? `${groupedAssignments.priority.length} 本在学或快截止了,先学它们`
          : groupedAssignments.other.length > 0 ? '没有快到截止的,按顺序学就行'
            : `分配给你的 ${assignments.length} 本都学完了`;

  const moreBtn = (open: boolean, total: number, toggle: () => void) => (
    <button type="button" className="eh-btn-text eh-hw-histbtn" onClick={toggle} aria-expanded={open}>
      {open ? '收起' : `看全部 ${total} 本`}
      <span className={`eh-hw-chev ${open ? 'up' : 'down'}`} aria-hidden><EhIcon name="chevron" /></span>
    </button>
  );

  return (
    <div className="eh-root eh-app eh-hw-root">
      <main className="eh-page eh-hw eh-hw-bookspage">
        <header className="eh-hw-head">
          <button type="button" className="eh-icon-btn eh-hw-back" onClick={() => goBack()} aria-label="返回">
            <EhIcon name="back" />
          </button>
          <div className="eh-grow">
            <h1 className="eh-h1">教材任务</h1>
            {headLine && <p className="eh-hw-sub">{headLine}</p>}
          </div>
          <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-hw-headbtn" onClick={() => navigate('/student/homework')} aria-label="查看全部任务">
            全部任务
          </button>
        </header>

        {loading ? (
          <div className="eh-hw-bookgrid" aria-live="polite" aria-busy="true">
            {[0, 1, 2, 3].map((i) => <div key={i} className="eh-skel eh-hw-skel-card" />)}
          </div>
        ) : error ? (
          <section className="eh-card eh-mt-12">
            <EhState
              kind="error"
              title="教材任务没加载出来"
              desc={<>不是没有教材任务,是这一次没取到({error})。你学过的进度都在,再试一次。</>}
              action={<button type="button" className="eh-btn eh-btn-primary eh-hw-statebtn" onClick={() => { void loadAssignments(); }}>重新加载</button>}
            />
          </section>
        ) : assignments.length === 0 ? (
          <section className="eh-card eh-mt-12">
            <EhState
              kind="empty"
              title="还没有教材任务"
              desc="老师给你分配了书或单元以后,会出现在这里。书架上的书照样能自己学。"
              action={<button type="button" className="eh-btn eh-btn-primary eh-hw-statebtn" onClick={() => navigate('/student/learn')}>去书架看看</button>}
            />
          </section>
        ) : (
          <>
            {groupedAssignments.priority.length > 0 && (
              <section aria-labelledby="priority-assignment-title">
                <div className="eh-hw-grp">
                  <span id="priority-assignment-title">先学这几本</span>
                  <span className="eh-t-xs eh-muted">学了一半的、3 天内截止的</span>
                  <span className="eh-hw-grp-n">
                    {groupedAssignments.priority.length > 3
                      && moreBtn(showAllPriority, groupedAssignments.priority.length, () => setShowAllPriority((v) => !v))}
                  </span>
                </div>
                <div className="eh-hw-bookgrid">
                  {visiblePriority.map((a, i) => <BookTaskCard key={a.id} a={a} index={i} primary={a.id === primaryId} onOpen={openAssignment} />)}
                </div>
              </section>
            )}

            {groupedAssignments.other.length > 0 && (
              <section aria-labelledby="other-assignment-title">
                <div className="eh-hw-grp">
                  <span id="other-assignment-title">{groupedAssignments.priority.length > 0 ? '不急的' : '按顺序学'}</span>
                  <span className="eh-hw-grp-n">
                    {groupedAssignments.other.length > 6
                      && moreBtn(showAllOther, groupedAssignments.other.length, () => setShowAllOther((v) => !v))}
                  </span>
                </div>
                <div className="eh-hw-bookgrid">
                  {visibleOther.map((a, i) => <BookTaskCard key={a.id} a={a} index={i} primary={a.id === primaryId} onOpen={openAssignment} />)}
                </div>
              </section>
            )}

            {groupedAssignments.completed.length > 0 && (
              <section aria-labelledby="completed-assignment-title" className="eh-hw-donesec">
                <button
                  type="button"
                  onClick={() => setShowCompleted((visible) => !visible)}
                  aria-expanded={showCompleted}
                  className="eh-hw-foldbtn"
                >
                  <span className="eh-grow">
                    <span id="completed-assignment-title" className="eh-h3">学完的</span>
                    <span className="eh-t-xs eh-muted eh-hw-foldn">{groupedAssignments.completed.length} 本</span>
                  </span>
                  <span className={`eh-hw-chev ${showCompleted ? 'up' : 'down'}`} aria-hidden><EhIcon name="chevron" /></span>
                </button>
                {showCompleted && (
                  <div className="eh-hw-bookgrid eh-mt-12">
                    {groupedAssignments.completed.map((a, i) => <BookTaskCard key={a.id} a={a} index={i} onOpen={openAssignment} />)}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
