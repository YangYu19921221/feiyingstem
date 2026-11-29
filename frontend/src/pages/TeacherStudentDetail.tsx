import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { motion, AnimatePresence } from 'framer-motion';
import { Clock, BookOpen, Target, TrendingDown, Calendar, Sparkles, FileText, Loader2, UserRound } from 'lucide-react';
import StaffWorkspaceHeader from '../components/staff/StaffWorkspaceHeader';
import { toast } from '../components/Toast';
import api from '../api/client';
import { analyzeStudentMistakes, generatePersonalizedExam, getStudentWeeklyReport, regenerateStudentWeeklyReport, type WeeklyReport } from '../api/teacher';
import { getStudentWordTrends } from '../api/analytics';
import { getStudentAssignments, type BookAssignmentResponse } from '../api/assignments';
import SentenceSpeechPanel from '../components/teacher/SentenceSpeechPanel';
import ReadAloudPanel from '../components/teacher/ReadAloudPanel';
import TutorLogPanel from '../components/teacher/TutorLogPanel';
import HomeworkCheckPanel from '../components/teacher/HomeworkCheckPanel';
import PhoneticWatchPanel from '../components/teacher/PhoneticWatchPanel';
import PhoneticReportPanel from '../components/teacher/PhoneticReportPanel';
import SentenceFillReportPanel from '../components/teacher/SentenceFillReportPanel';
import WordTrendChart from '../components/WordTrendChart';
import WeeklyReportCard from '../components/WeeklyReportCard';
import type { StudentMistakeAnalysis } from '../types/exam';
import { getErrorMessage } from '../utils/errorMessage';

interface StudentStats {
  user_id: number;
  username: string;
  full_name: string;
  total_learning_time: number;
  words_learned: number;
  accuracy_rate: number;
  study_sessions: number;
  last_active: string | null;
  mastered_words: number;
  weak_words_count: number;
  /** 未达掌握线但没答错过(多是练习次数不够);已掌握+薄弱+待巩固 = 已学 */
  pending_words_count: number;
}

interface WeakPoint {
  word_id: number;
  word: string;
  meaning: string;
  mastery_level: number;
  correct_count: number;
  error_count: number;
  total_attempts: number;
  error_rate: number;
  accuracy_rate: number;
  learning_modes: string[];
  /** 真的最后一次答错的时间;没错过则为 null */
  last_error_at: string | null;
}

const TeacherStudentDetail = () => {
  const { studentId } = useParams<{ studentId: string }>();
  const navigate = useNavigate();
  // 从班级管理/数据分析等多个入口都能进本页,优先走浏览器历史回到来处;
  // 无历史(直开链接/刷新)才兜底到数据分析
  const goBack = useGoBack('/teacher/analytics');
  const [loading, setLoading] = useState(true);

  // 从「音标学习报告」「填句学情」全班页点名字过来带 #phonetic-report / #sentencefill-report:
  // 页面数据到了再滚过去(一开始那块还没渲染)
  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (loading || !['phonetic-report', 'sentencefill-report'].includes(target)) return;
    const t = window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    return () => window.clearTimeout(t);
  }, [loading]);
  const [stats, setStats] = useState<StudentStats | null>(null);
  const [weakPoints, setWeakPoints] = useState<WeakPoint[]>([]);
  const [generating, setGenerating] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<StudentMistakeAnalysis | null>(null);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationStage, setGenerationStage] = useState('');
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportRegenerating, setReportRegenerating] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  // 已开通书本(全量口径:含其他老师分配的)
  const [myBooks, setMyBooks] = useState<BookAssignmentResponse[]>([]);
  const [booksLoading, setBooksLoading] = useState(true);
  const [booksError, setBooksError] = useState<string | null>(null);
  // 用来区分"我分配的"和"其他老师分配的";取不到就当自己的,只影响一行小字
  const myTeacherId = (() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null')?.id ?? null;
    } catch {
      return null;
    }
  })();

  useEffect(() => {
    if (studentId) {
      fetchStudentData(parseInt(studentId));
      fetchStudentBooks(parseInt(studentId));
    }
  }, [studentId]);

  // 加载本周 AI 学情周报（与家长端共用同一份缓存）
  useEffect(() => {
    if (!studentId) return;
    const id = parseInt(studentId);
    setReport(null);
    setReportError(null);
    setReportLoading(true);
    getStudentWeeklyReport(id)
      .then(r => setReport(r))
      .catch(e => {
        console.error(e);
        setReportError('暂时无法生成周报，请稍后重试');
      })
      .finally(() => setReportLoading(false));
  }, [studentId]);

  const handleRegenerateReport = async () => {
    if (!studentId) return;
    setReportRegenerating(true);
    setReportError(null);
    try {
      const r = await regenerateStudentWeeklyReport(parseInt(studentId));
      setReport(r);
    } catch (e) {
      console.error(e);
      toast.error('重新生成失败，请稍后重试');
    } finally {
      setReportRegenerating(false);
    }
  };

  const fetchStudentData = async (id: number) => {
    try {
      setLoading(true);
      const token = localStorage.getItem('access_token');
      const headers = { Authorization: `Bearer ${token}` };

      const [statsData, weakPointsData] = await Promise.all([
        api.get(`/teacher/analytics/student/${id}/stats`, { headers }),
        api.get(`/teacher/analytics/student/${id}/weak-points`, { headers }),
      ]);

      setStats(statsData.data ?? statsData);
      setWeakPoints(weakPointsData.data ?? weakPointsData);
    } catch (error) {
      console.error('获取学生数据失败:', error);
    } finally {
      setLoading(false);
    }
  };

  /** 书本单独拉:失败不影响主页面其他区块 */
  const fetchStudentBooks = async (id: number) => {
    setBooksLoading(true);
    setBooksError(null);
    try {
      setMyBooks(await getStudentAssignments(id));
    } catch (error) {
      setBooksError(getErrorMessage(error, '书本列表加载失败'));
    } finally {
      setBooksLoading(false);
    }
  };

  const formatTime = (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return hours > 0 ? `${hours}小时${mins}分钟` : `${mins}分钟`;
  };

  const getModeIcon = (mode: string) => {
    switch (mode) {
      case 'classify': return '🧠';
      case 'quiz': return '📝';
      case 'spelling': return '✍️';
      case 'fillblank': return '📋';
      case 'sentencefill': return '📝';
      case 'exam': return '📄';
      default: return '📚';
    }
  };

  const getModeName = (mode: string) => {
    switch (mode) {
      case 'classify': return '分类';
      case 'quiz': return '选择题';
      case 'spelling': return '拼写';
      case 'fillblank': return '填空';
      case 'sentencefill': return '句子填空';
      case 'exam': return '单元考试';
      case 'handwriting': return '纸笔听写';
      default: return mode;
    }
  };

  const formatDate = (raw: string | null) =>
    raw ? new Date(raw).toLocaleDateString('zh-CN') : '—';

  // 分析学生错题
  const handleAnalyzeMistakes = async () => {
    if (!studentId) return;

    try {
      setAnalyzing(true);
      const result = await analyzeStudentMistakes(parseInt(studentId));
      setAnalysis(result);
      setShowAnalysis(true);
    } catch (error: any) {
      console.error('分析错题失败:', error);
      toast.error(getErrorMessage(error, '分析失败,请稍后重试'));
    } finally {
      setAnalyzing(false);
    }
  };

  // AI生成试卷(带进度显示)
  const handleGenerateExam = async () => {
    if (!studentId) return;

    try {
      setGenerating(true);
      setGenerationProgress(0);

      // 模拟生成进度
      const stages = [
        { progress: 15, text: '🔍 正在分析学生薄弱点...', duration: 800 },
        { progress: 30, text: '📊 评估学习数据...', duration: 600 },
        { progress: 45, text: '🎯 确定试题难度...', duration: 500 },
        { progress: 60, text: '🤖 AI生成选择题...', duration: 1200 },
        { progress: 75, text: '✍️ AI生成填空和拼写题...', duration: 1000 },
        { progress: 90, text: '📖 AI生成阅读理解题...', duration: 800 },
        { progress: 95, text: '✅ 整理试卷...', duration: 400 },
      ];

      // 启动进度动画
      let currentStage = 0;
      const updateProgress = () => {
        if (currentStage < stages.length) {
          const stage = stages[currentStage];
          setGenerationProgress(stage.progress);
          setGenerationStage(stage.text);
          currentStage++;
          setTimeout(updateProgress, stage.duration);
        }
      };
      updateProgress();

      // 实际API调用(不指定question_count,使用AI推荐的60题标准分布)
      const result = await generatePersonalizedExam({
        student_id: parseInt(studentId),
      });

      // 完成
      setGenerationProgress(100);
      setGenerationStage('🎉 试卷生成完成!');

      // 短暂延迟后跳转
      setTimeout(() => {
        navigate(`/teacher/exam-preview/${result.id}`);
      }, 500);

    } catch (error: any) {
      console.error('生成试卷失败:', error);
      toast.error(getErrorMessage(error, '生成失败,请稍后重试'));
      setGenerationProgress(0);
      setGenerationStage('');
    } finally {
      setTimeout(() => {
        setGenerating(false);
        setGenerationProgress(0);
        setGenerationStage('');
      }, 1000);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f5f8fc] flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          <p className="text-gray-500 mt-4">加载学生数据中...</p>
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="min-h-screen bg-[#f5f8fc] flex items-center justify-center">
        <div className="text-center">
          <span className="text-6xl mb-4 block">😕</span>
          <p className="text-gray-500">未找到学生数据</p>
          <button
            onClick={goBack}
            className="mt-4 px-6 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 transition"
          >
            返回
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f8fc] text-slate-800">
      <StaffWorkspaceHeader role="teacher" title={`${stats.full_name}的学习档案`} subtitle="查看学习表现、薄弱点与个性化建议" icon={UserRound} />

      <main className="teacher-workspace-main">
        {/* 学生信息卡片 */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 text-2xl font-bold text-blue-700 sm:h-20 sm:w-20 sm:text-4xl">
              {(stats.full_name || stats.username || '?').charAt(0)}
            </div>
            <div className="flex-1">
              <h1 className="mb-1 text-2xl font-bold text-slate-900 sm:text-3xl">{stats.full_name}</h1>
              <p className="text-slate-500">@{stats.username}</p>
              {stats.last_active && (
                <p className="mt-2 flex items-center gap-2 text-sm text-slate-400">
                  <Calendar className="w-4 h-4" />
                  最后活动: {new Date(stats.last_active).toLocaleString('zh-CN')}
                </p>
              )}
            </div>
          </div>
        </motion.div>

        {/* 学习统计卡片 */}
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-blue-100 flex items-center justify-center">
                <Clock className="w-6 h-6 text-blue-600" />
              </div>
              <div className="text-sm text-gray-600">学习时长</div>
            </div>
            <div className="text-3xl font-bold text-gray-800">{formatTime(stats.total_learning_time)}</div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.1 }}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-purple-100 flex items-center justify-center">
                <BookOpen className="w-6 h-6 text-purple-600" />
              </div>
              <div className="text-sm text-gray-600">已学单词</div>
            </div>
            <div className="text-3xl font-bold text-gray-800">{stats.words_learned}</div>
            <div className="mt-1 text-xs text-gray-500">
              已掌握 {stats.mastered_words}
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.2 }}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center">
                <Target className="w-6 h-6 text-green-600" />
              </div>
              <div className="text-sm text-gray-600">平均准确率</div>
            </div>
            <div className="text-3xl font-bold text-gray-800">{stats.accuracy_rate.toFixed(1)}%</div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.3 }}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-orange-100 flex items-center justify-center">
                <TrendingDown className="w-6 h-6 text-orange-600" />
              </div>
              <div className="text-sm text-gray-600">薄弱单词</div>
            </div>
            <div className="text-3xl font-bold text-gray-800">{stats.weak_words_count}</div>
            <div className="mt-1 text-xs text-gray-500">
              练过但答错过 · 另有 {stats.pending_words_count} 个待巩固
            </div>
          </motion.div>
        </div>

        {/* 三档口径说明:已掌握 + 薄弱 + 待巩固 = 已学单词,老师能自己对上账 */}
        {stats.words_learned > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-700">单词掌握分布</h3>
              <p className="text-xs text-slate-500">
                已掌握 {stats.mastered_words} + 薄弱 {stats.weak_words_count} + 待巩固{' '}
                {stats.pending_words_count} = 已学 {stats.words_learned}
              </p>
            </div>

            <div
              className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100"
              role="img"
              aria-label={`已掌握 ${stats.mastered_words} 个，薄弱 ${stats.weak_words_count} 个，待巩固 ${stats.pending_words_count} 个，共已学 ${stats.words_learned} 个单词`}
            >
              <div
                className="bg-emerald-500"
                style={{ width: `${(stats.mastered_words / stats.words_learned) * 100}%` }}
              />
              <div
                className="bg-red-500"
                style={{ width: `${(stats.weak_words_count / stats.words_learned) * 100}%` }}
              />
              <div
                className="bg-amber-400"
                style={{ width: `${(stats.pending_words_count / stats.words_learned) * 100}%` }}
              />
            </div>

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
                已掌握 · 答对 3 次以上
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden="true" />
                薄弱 · 做题错过,需要讲
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" aria-hidden="true" />
                待巩固 · 没错过,但练得还少
              </span>
            </div>
          </motion.div>
        )}

        <div id="sentencefill-report">{studentId && <SentenceFillReportPanel studentId={parseInt(studentId)} />}</div>
        {studentId && <ReadAloudPanel studentId={parseInt(studentId)} />}
        <div id="phonetic-report">{studentId && <PhoneticReportPanel studentId={parseInt(studentId)} />}</div>
        {studentId && <PhoneticWatchPanel studentId={parseInt(studentId)} />}
        {studentId && <SentenceSpeechPanel studentId={parseInt(studentId)} />}
        {studentId && <TutorLogPanel studentId={parseInt(studentId)} />}
        {studentId && <HomeworkCheckPanel studentId={parseInt(studentId)} />}

        {/* 已开通书本(只读;含其他老师分配的,即学生实际可学范围) */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xl font-bold text-gray-800">
              <BookOpen className="h-5 w-5 text-orange-500" />
              已开通书本
            </h2>
            <p className="text-xs text-slate-500">
              {booksLoading ? '加载中…' : `共 ${myBooks.length} 条 · 这就是学生能学的全部范围`}
            </p>
          </div>

          {booksLoading ? (
            <div className="py-6 text-center text-sm text-slate-400">加载中…</div>
          ) : booksError ? (
            <div className="py-6 text-center text-sm text-slate-500">{booksError}</div>
          ) : myBooks.length === 0 ? (
            <div className="rounded-lg bg-slate-50 py-6 text-center text-sm text-slate-500">
              还没有分配任何书本，学生登录后看不到可学内容。
              <button
                onClick={() => navigate('/teacher/assignments')}
                className="ml-2 font-semibold text-orange-600 hover:text-orange-700"
              >
                去分配 →
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {myBooks.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-800">
                      {a.book_name}
                      <span
                        className={`ml-2 rounded px-1.5 py-0.5 text-xs font-normal ${
                          a.scope_type === 'book'
                            ? 'bg-slate-100 text-slate-500'
                            : 'bg-orange-100 text-orange-700'
                        }`}
                      >
                        {a.scope_type === 'book'
                          ? '整本'
                          : a.scope_type === 'unit'
                            ? a.unit_name || `单元 ${a.unit_number ?? ''}`
                            : `第 ${(a.group_index ?? 0) + 1} 组`}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {new Date(a.assigned_at).toLocaleDateString('zh-CN')}
                      {a.deadline && ` · 截止 ${new Date(a.deadline).toLocaleDateString('zh-CN')}`}
                      {/* 开书人:自己开的不啰嗦,别人开的写清是谁、什么身份
                          (管理员开的书此前只显示「其他老师分配」,查账时对不上人) */}
                      {myTeacherId !== null && a.teacher_id !== myTeacherId && (
                        <span className="ml-2 text-slate-400">
                          · {a.assigner_role === 'admin' || a.assigner_role === 'org_admin'
                            ? `管理员 ${a.assigner_name ?? ''} 开通`.trim()
                            : `${a.assigner_name ?? '其他老师'} 分配`}
                        </span>
                      )}
                    </div>
                  </div>
                  {a.is_completed
                    ? <span className="shrink-0 text-xs text-green-600">✅ 已完成</span>
                    : <span className="shrink-0 text-xs text-yellow-600">⏳ 进行中</span>}
                </li>
              ))}
            </ul>
          )}
        </motion.div>

        {/* AI 学情周报 */}
        <WeeklyReportCard
          report={report}
          loading={reportLoading}
          regenerating={reportRegenerating}
          onRegenerate={handleRegenerateReport}
          error={reportError}
        />

        {/* 单词学习趋势（日/月/年） */}
        <WordTrendChart
          fetchData={(period, year, month) =>
            getStudentWordTrends(parseInt(studentId || '0'), period, year, month)
          }
        />

        {/* 薄弱点详情 */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="mb-4">
            <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
              📌 学习薄弱点分析
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              做题真答错过、且还没达到掌握线的词,错得最狠的排最前。分类环节自评"不认识"不计入错误。
            </p>
          </div>

          {weakPoints.length === 0 ? (
            <div className="text-center py-12">
              <span className="text-6xl mb-4 block">🎉</span>
              <p className="text-gray-500">该学生暂无明显薄弱点,继续保持!</p>
              {stats.pending_words_count > 0 && (
                <p className="mt-2 text-sm text-slate-400">
                  还有 {stats.pending_words_count} 个词练得较少,可以安排一轮巩固
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {weakPoints.map((weak, index) => (
                <motion.div
                  key={weak.word_id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.05 * index }}
                  className="flex items-center gap-4 rounded-lg border border-red-100 bg-red-50/70 p-4"
                >
                  <div className="w-12 h-12 rounded-full bg-red-500 text-white flex items-center justify-center font-bold text-lg">
                    {index + 1}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-baseline gap-2">
                      <span className="text-lg font-bold text-gray-800">{weak.word}</span>
                      {weak.meaning && weak.meaning !== '无释义' && (
                        <span className="text-sm text-gray-500">{weak.meaning}</span>
                      )}
                    </div>
                    {/* 对错口径:错 N 次 / 共答 M 次,两个数与右侧正确率同源,自己就能除出来 */}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-gray-600">
                      <span>
                        ❌ 答错 <strong className="text-red-600">{weak.error_count}</strong> 次
                        <span className="text-gray-400"> / 共答 {weak.total_attempts} 次</span>
                      </span>
                      {weak.last_error_at && <span>📅 最后答错 {formatDate(weak.last_error_at)}</span>}
                    </div>
                    {weak.learning_modes.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {weak.learning_modes.map(mode => (
                          <span
                            key={mode}
                            className="rounded-full bg-white px-2 py-1 text-xs font-medium text-gray-600"
                          >
                            {getModeIcon(mode)} {getModeName(mode)}错过
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 text-right">
                    <div className={`text-2xl font-bold ${
                      weak.accuracy_rate >= 50 ? 'text-orange-600' : 'text-red-600'
                    }`}>
                      {weak.accuracy_rate.toFixed(0)}%
                    </div>
                    <div className="text-xs text-gray-500">正确率</div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          {weakPoints.length > 0 && (
            <div className="mt-6 p-4 bg-blue-50 rounded-xl border border-blue-200">
              <p className="text-sm text-blue-800">
                💡 <strong>教学建议:</strong> 针对这些薄弱单词,建议:
              </p>
              <ul className="mt-2 text-sm text-blue-700 space-y-1 ml-6 list-disc">
                <li>增加针对性练习,特别是错误率高的学习模式</li>
                <li>安排复习计划,间隔重复帮助记忆</li>
                <li>提供更多例句和应用场景</li>
                <li>关注学生的学习方法,必要时提供个别辅导</li>
              </ul>
            </div>
          )}

          {/* AI试卷生成按钮 */}
          {weakPoints.length > 0 && (
            <div className="mt-6 flex gap-4">
              <button
                onClick={handleAnalyzeMistakes}
                disabled={analyzing}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-6 py-3 font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    AI分析中...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-5 h-5" />
                    AI深度分析
                  </>
                )}
              </button>

              <button
                onClick={handleGenerateExam}
                disabled={generating}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-orange-500 px-6 py-3 font-medium text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    生成中...
                  </>
                ) : (
                  <>
                    <FileText className="w-5 h-5" />
                    一键生成试卷
                  </>
                )}
              </button>
            </div>
          )}
        </motion.div>

        {/* AI分析结果弹窗 */}
        <AnimatePresence>
          {showAnalysis && analysis && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
              onClick={() => setShowAnalysis(false)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl p-8 max-w-2xl w-full max-h-[80vh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
                  <Sparkles className="w-6 h-6 text-yellow-500" />
                  AI错题深度分析
                </h2>

                <div className="space-y-6">
                  {/* 整体统计 */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-4 bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl">
                      <div className="text-sm text-blue-600 mb-1">学习单词数</div>
                      <div className="text-3xl font-bold text-blue-700">{analysis.total_words}</div>
                    </div>
                    <div className="p-4 bg-gradient-to-br from-green-50 to-green-100 rounded-xl">
                      <div className="text-sm text-green-600 mb-1">正确率</div>
                      <div className="text-3xl font-bold text-green-700">{analysis.accuracy_rate.toFixed(1)}%</div>
                    </div>
                  </div>

                  {/* 推荐难度 */}
                  <div className="p-4 bg-gradient-to-r from-purple-50 to-pink-50 rounded-xl">
                    <div className="text-sm text-purple-600 mb-2">推荐难度</div>
                    <div className="text-xl font-bold text-purple-700">
                      {analysis.difficulty_level === 'easy' && '🌱 简单'}
                      {analysis.difficulty_level === 'medium' && '🌿 中等'}
                      {analysis.difficulty_level === 'hard' && '🌳 困难'}
                    </div>
                  </div>

                  {/* 推荐题型分布 */}
                  <div>
                    <h3 className="font-bold text-lg mb-3">推荐题型分布</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 bg-orange-50 rounded-lg">
                        <div className="flex items-center justify-between">
                          <span className="text-orange-700">📝 选择题</span>
                          <span className="font-bold text-orange-800">{analysis.recommended_distribution.choice}题</span>
                        </div>
                      </div>
                      <div className="p-3 bg-blue-50 rounded-lg">
                        <div className="flex items-center justify-between">
                          <span className="text-blue-700">📋 填空题</span>
                          <span className="font-bold text-blue-800">{analysis.recommended_distribution.fill_blank}题</span>
                        </div>
                      </div>
                      <div className="p-3 bg-green-50 rounded-lg">
                        <div className="flex items-center justify-between">
                          <span className="text-green-700">✍️ 拼写题</span>
                          <span className="font-bold text-green-800">{analysis.recommended_distribution.spelling}题</span>
                        </div>
                      </div>
                      <div className="p-3 bg-purple-50 rounded-lg">
                        <div className="flex items-center justify-between">
                          <span className="text-purple-700">📖 阅读题</span>
                          <span className="font-bold text-purple-800">{analysis.recommended_distribution.reading}题</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 薄弱单词列表 */}
                  {analysis.weak_words.length > 0 && (
                    <div>
                      <h3 className="font-bold text-lg mb-3">薄弱单词 (Top 10)</h3>
                      <div className="space-y-2">
                        {analysis.weak_words.slice(0, 10).map((word, index) => (
                          <div key={index} className="flex items-center justify-between p-3 bg-red-50 rounded-lg">
                            <div>
                              <span className="font-bold text-gray-800">{word.word}</span>
                              <span className="text-gray-600 ml-2">({word.meaning})</span>
                            </div>
                            <span className="text-red-600 font-medium">错误 {word.wrong_count} 次</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 操作按钮 */}
                  <div className="flex gap-3 pt-4 border-t">
                    <button
                      onClick={() => setShowAnalysis(false)}
                      className="flex-1 px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-medium transition"
                    >
                      关闭
                    </button>
                    <button
                      onClick={() => {
                        setShowAnalysis(false);
                        handleGenerateExam();
                      }}
                      disabled={generating}
                      className="flex-1 px-6 py-3 bg-gradient-to-r from-orange-500 to-pink-500 hover:from-orange-600 hover:to-pink-600 text-white rounded-xl font-medium transition disabled:opacity-50"
                    >
                      立即生成试卷
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* AI生成试卷进度弹窗 */}
        <AnimatePresence>
          {generating && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 backdrop-blur-sm"
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="bg-white rounded-3xl p-8 max-w-md w-full mx-4 shadow-2xl"
              >
                {/* 标题 */}
                <div className="text-center mb-6">
                  <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-gradient-to-r from-orange-500 to-pink-500 mb-4">
                    <FileText className="w-8 h-8 text-white" />
                  </div>
                  <h3 className="text-2xl font-bold text-gray-800">AI智能出题中</h3>
                  <p className="text-gray-500 mt-2">正在为学生生成个性化试卷...</p>
                </div>

                {/* 进度条 */}
                <div className="mb-6">
                  <div className="relative h-3 bg-gray-200 rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${generationProgress}%` }}
                      transition={{ duration: 0.5, ease: "easeInOut" }}
                      className="absolute top-0 left-0 h-full bg-gradient-to-r from-orange-500 via-pink-500 to-purple-500 rounded-full"
                    >
                      {/* 光效动画 */}
                      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-shimmer" />
                    </motion.div>
                  </div>

                  {/* 进度百分比 */}
                  <div className="flex justify-between items-center mt-3">
                    <span className="text-sm font-medium text-gray-700">{generationStage}</span>
                    <span className="text-sm font-bold text-transparent bg-clip-text bg-gradient-to-r from-orange-500 to-pink-500">
                      {generationProgress}%
                    </span>
                  </div>
                </div>

                {/* 提示信息 */}
                <div className="bg-gradient-to-r from-orange-50 to-pink-50 rounded-xl p-4 border border-orange-100">
                  <div className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-orange-500 flex-shrink-0 mt-0.5" />
                    <div className="text-sm text-gray-700">
                      <p className="font-medium mb-1">智能分析中</p>
                      <p className="text-gray-600">AI正在根据学生的学习数据和薄弱点,精心设计每一道题目</p>
                    </div>
                  </div>
                </div>

                {/* 装饰性元素 */}
                <div className="absolute -top-2 -right-2 w-20 h-20 bg-gradient-to-br from-yellow-400 to-orange-500 rounded-full blur-2xl opacity-20 animate-pulse" />
                <div className="absolute -bottom-2 -left-2 w-24 h-24 bg-gradient-to-br from-pink-400 to-purple-500 rounded-full blur-2xl opacity-20 animate-pulse" style={{ animationDelay: '1s' }} />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
};

export default TeacherStudentDetail;
