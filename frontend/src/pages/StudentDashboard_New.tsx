import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { API_BASE_URL } from '../config/env';
import { getStudentBooks } from '../api/progress';
import type { StudentBook } from '../api/progress';
import { getMistakeBookStats } from '../api/mistakeBook';
import type { StudentHomeworkResponse } from '../api/homework';
import { getTutorStatus, type TutorStatus } from '../api/tutor';
import TodayQuest from '../components/home/TodayQuest';
import MilestoneCard from '../components/home/MilestoneCard';
import MyCoinsCard from '../components/MyCoinsCard';
import EhIcon from '../components/eh/EhIcon';
import { pendingCount, flushQueue } from '../api/submitQueue';
import '../styles/pages/home.css';

// 学生首页 = 「今天」这一格(2026-12-04 改版): 只放今天要做的事(闯关地图)和金币。
// 原来首页下面的书架、学习工具、音标、宠物、学习概览、成就、光荣榜横幅、改用户名 / 改密码 / 退出,
// 分到了底部导航的「学习」(pages/StudentLearnHub)、「乐园」(StudentPlayHub)、「我的」(StudentMe)。

interface UserData {
  id: number;
  username: string;
  full_name: string;
  role: string;
}

interface DashboardStats {
  streak_days: number;
  /** 背过的不同词条数(12-04 起才有) */
  unique_words?: number;
}

const StudentDashboard = () => {
  const navigate = useNavigate();
  const [user] = useState<UserData | null>(() => {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
  });

  const [books, setBooks] = useState<StudentBook[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [mistakeStats, setMistakeStats] = useState<{ unresolved_mistakes: number } | null>(null);
  const [pendingHomeworkCount, setPendingHomeworkCount] = useState<number | null>(null);
  const [pendingSync, setPendingSync] = useState<number>(0);  // 本机未上传的学习记录数
  // 学习助手只在开放给本校时才放入口(试用期只开直营;没开放的学校点进去只会看到「暂时用不了」)
  const [tutorStatus, setTutorStatus] = useState<TutorStatus | null>(null);

  useEffect(() => {
    getTutorStatus().then(setTutorStatus).catch(() => setTutorStatus(null));
    getStudentBooks().then(setBooks).catch((error) => console.error('加载单词本失败:', error));
    const token = localStorage.getItem('access_token');
    axios.get(`${API_BASE_URL}/student/stats`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => setStats(r.data))
      .catch((error) => console.error('加载统计数据失败:', error));
    getMistakeBookStats().then(setMistakeStats).catch((error) => console.error('加载错题统计失败:', error));

    // 未上传学习记录:进页刷一次 + 每 10 秒刷(补交成功后数字会自动降到 0)
    const refreshPendingSync = () => { void flushQueue().finally(() => setPendingSync(pendingCount())); };
    const onVisible = () => { if (!document.hidden) refreshPendingSync(); };
    document.addEventListener('visibilitychange', onVisible);
    refreshPendingSync();
    const syncInterval = setInterval(refreshPendingSync, 10000);
    return () => {
      clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // 「我的作业」那格: 只数现在能做的(未开放的不算,否则显示 2 却一个都点不动)。作业列表由闯关地图取(60 秒刷一次)
  const onHomeworkLoaded = useCallback((list: StudentHomeworkResponse[]) => {
    setPendingHomeworkCount(list.filter((h) =>
      !h.is_locked && h.status !== 'completed' && h.status !== 'graded' && h.status !== 'failed' && h.status !== 'overdue',
    ).length);
  }, []);

  const resumeBook = useMemo(
    () => books.filter((b) => b.owned).find((book) => book.progress_percentage > 0 && book.progress_percentage < 100),
    [books],
  );

  return (
    <div className="eh-root eh-app">
      <main className="eh-page eh-home">
        {pendingSync > 0 && (
          <div className="eh-card eh-pad eh-row eh-home-sync" role="status">
            <div className="eh-tile-ico eh-yellow" aria-hidden="true"><img src="/eh/ico/cloud.webp" alt="" /></div>
            <div className="eh-grow">
              <div className="eh-h3">还有 {pendingSync} 条学习记录正在上传</div>
              <div className="eh-t-sm">请保持联网,暂时别换设备或关掉页面,不然这部分学习数据会丢</div>
            </div>
            <button
              type="button"
              className="eh-btn eh-btn-ghost eh-sm"
              onClick={() => { void flushQueue().finally(() => setPendingSync(pendingCount())); }}
            >
              现在传
            </button>
          </div>
        )}

        {/* 今天的闯关地图(2026-12-04): 签到、老师和小鹰老师布置的、今日复习排成一条路,宠物站在现在该做的那一格。
            原来这里的签到卡、Hero、「小鹰老师今天给你排的」、「老师布置的任务」、老师的话、问小鹰老师、今日学习报告
            都收进了地图和它旁边那几行(components/home/TodayQuest)。 */}
        <TodayQuest
          name={user?.full_name || user?.username || '同学'}
          userId={user?.id ?? null}
          streakDays={stats?.streak_days ?? 0}
          tutorStatus={tutorStatus}
          unresolvedMistakes={mistakeStats?.unresolved_mistakes ?? 0}
          resumeBook={resumeBook ? { id: resumeBook.id, name: resumeBook.name } : null}
          onHomework={onHomeworkLoaded}
        />

        {stats && (
          <MilestoneCard
            userId={user?.id ?? null}
            streakDays={stats.streak_days ?? 0}
            uniqueWords={typeof stats.unique_words === 'number' ? stats.unique_words : null}
          />
        )}

        <div className="eh-home-more">
          {/* 所有作业(包括以前没做完的、还没开放的)按天列在「我的作业」页 */}
          <button type="button" className="eh-card eh-tap eh-row eh-home-hw" onClick={() => navigate('/student/homework')}>
            <div className="eh-tile-ico eh-orange" aria-hidden="true"><img src="/eh/ico/clipboard.webp" alt="" /></div>
            <div className="eh-grow">
              <div className="eh-h3">我的作业</div>
              <div className="eh-t-sm eh-muted">
                {pendingHomeworkCount === null ? '老师布置的都在这里,按天排好'
                  : pendingHomeworkCount > 0 ? <>现在能做的还有 <b className="eh-num eh-c-orange">{pendingHomeworkCount}</b> 份</>
                  : '能做的都做完了,看看以前的'}
              </div>
            </div>
            <EhIcon name="chevron" className="eh-muted" />
          </button>

          {/* 我的金币 — 地图上那枚金币点了跳到这里 */}
          <section id="my-coins" className="eh-home-coins">
            <MyCoinsCard />
          </section>
        </div>
      </main>
    </div>
  );
};

export default StudentDashboard;
