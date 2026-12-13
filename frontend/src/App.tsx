import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useState, useEffect, Suspense, lazy, type ComponentType } from 'react';
import { MotionConfig } from 'framer-motion';
import { LoaderCircle } from 'lucide-react';
import ErrorBoundary from './components/ErrorBoundary';
import FloatingPetWidget from './components/FloatingPetWidget';
import OldBrowserBanner from './components/OldBrowserBanner';
import UpdateNudge from './components/UpdateNudge';
import WhatsNewNudge from './components/WhatsNewNudge';
import ClassroomPing from './components/ClassroomPing';
import ContestNoticeBanner from './components/ContestNoticeBanner';
import StudentMobileNav from './components/student/StudentMobileNav';
import StaffMobileNav from './components/staff/StaffMobileNav';
// 可靠提交队列:App 启动即注册补交时机(上次没送达的学习数据开机自动补交)
import './api/submitQueue';

// chunk 加载失败时自动刷新一次（部署后旧 chunk 404）
function lazyWithRetry(factory: () => Promise<{ default: ComponentType<any> }>) {
  return lazy(() =>
    factory().catch(() => {
      const reloaded = sessionStorage.getItem('chunk_reload');
      if (!reloaded) {
        sessionStorage.setItem('chunk_reload', '1');
        window.location.reload();
      }
      sessionStorage.removeItem('chunk_reload');
      return factory();
    })
  );
}

// 路由懒加载 — 按需拆包,减少首屏 bundle
const Login = lazyWithRetry(() => import('./pages/Login'));
const Register = lazyWithRetry(() => import('./pages/Register'));
const ForgotPassword = lazyWithRetry(() => import('./pages/ForgotPassword'));
const Assessment = lazyWithRetry(() => import('./pages/Assessment'));
const StudentDashboard = lazyWithRetry(() => import('./pages/StudentDashboard_New'));
// 学生端新设计的三个 tab 页(2026-12): 学习 / 乐园 / 我的
const StudentLearnHub = lazyWithRetry(() => import('./pages/StudentLearnHub'));
const StudentPlayHub = lazyWithRetry(() => import('./pages/StudentPlayHub'));
const StudentMe = lazyWithRetry(() => import('./pages/StudentMe'));
const TeacherDashboard = lazyWithRetry(() => import('./pages/TeacherDashboard'));
const AdminDashboard = lazyWithRetry(() => import('./pages/AdminDashboard'));
const UnitSelector = lazyWithRetry(() => import('./pages/UnitSelector'));
const TeacherBooks = lazyWithRetry(() => import('./pages/TeacherBooks'));
const TeacherUnitManagement = lazyWithRetry(() => import('./pages/TeacherUnitManagement'));
const PictureBookReader = lazyWithRetry(() => import('./pages/PictureBookReader'));
const PictureBookHome = lazyWithRetry(() => import('./pages/PictureBookHome'));
const TeacherPictureBooks = lazyWithRetry(() => import('./pages/TeacherPictureBooks'));
const TeacherStudents = lazyWithRetry(() => import('./pages/TeacherStudents'));
const TeacherClassManagement = lazyWithRetry(() => import('./pages/TeacherClassManagement'));
const TeacherCoins = lazyWithRetry(() => import('./pages/TeacherCoins'));
const TeacherAssistants = lazyWithRetry(() => import('./pages/TeacherAssistants'));
const TeacherParentBinding = lazyWithRetry(() => import('./pages/TeacherParentBinding'));
const TeacherTutorQuota = lazyWithRetry(() => import('./pages/TeacherTutorQuota'));
const TeacherTutorClass = lazyWithRetry(() => import('./pages/TeacherTutorClass'));
// 试卷库 + 专项小卷(2026-11-22)
const TeacherPaperBank = lazyWithRetry(() => import('./pages/TeacherPaperBank'));
const TeacherPaperReview = lazyWithRetry(() => import('./pages/TeacherPaperReview'));
const TeacherPaperClass = lazyWithRetry(() => import('./pages/TeacherPaperClass'));
const StudentPaperQuiz = lazyWithRetry(() => import('./pages/StudentPaperQuiz'));
// 学校考试 · 丢分分析(2026-11-26)
const TeacherSchoolExams = lazyWithRetry(() => import('./pages/TeacherSchoolExams'));
const TeacherSchoolExam = lazyWithRetry(() => import('./pages/TeacherSchoolExam'));
const TeacherSchoolExamStudent = lazyWithRetry(() => import('./pages/TeacherSchoolExamStudent'));
const StudentSchoolExams = lazyWithRetry(() => import('./pages/StudentSchoolExams'));
const TeacherTutor = lazyWithRetry(() => import('./pages/TeacherTutor'));
const AdminTutorAlerts = lazyWithRetry(() => import('./pages/AdminTutorAlerts'));
const TeacherCoach = lazyWithRetry(() => import('./pages/TeacherCoach'));
const TeacherAutopilot = lazyWithRetry(() => import('./pages/TeacherAutopilot'));
const TeacherCardRules = lazyWithRetry(() => import('./pages/TeacherCardRules'));
const TeacherPhonetics = lazyWithRetry(() => import('./pages/TeacherPhonetics'));
const TeacherPhoneticBooks = lazyWithRetry(() => import('./pages/TeacherPhoneticBooks'));
const PhoneticsHub = lazyWithRetry(() => import('./pages/PhoneticsHub'));
const ClassroomNet = lazyWithRetry(() => import('./pages/ClassroomNet'));
const PhoneticFillBlank = lazyWithRetry(() => import('./pages/PhoneticFillBlank'));
const PhoneticListening = lazyWithRetry(() => import('./pages/PhoneticListening'));
const TeacherPhoneticListening = lazyWithRetry(() => import('./pages/TeacherPhoneticListening'));
const TeacherPhoneticReport = lazyWithRetry(() => import('./pages/TeacherPhoneticReport'));
const TeacherSentenceFillReport = lazyWithRetry(() => import('./pages/TeacherSentenceFillReport'));
const PhoneticFlashCards = lazyWithRetry(() => import('./pages/PhoneticFlashCards'));
const PhoneticLessons = lazyWithRetry(() => import('./pages/PhoneticLessons'));
const PhoneticReading = lazyWithRetry(() => import('./pages/PhoneticReading'));
const TeacherLeads = lazyWithRetry(() => import('./pages/TeacherLeads'));
const ReferralLeads = lazyWithRetry(() => import('./pages/ReferralLeads'));
const ReferralLanding = lazyWithRetry(() => import('./pages/ReferralLanding'));
const PromoCardLanding = lazyWithRetry(() => import('./pages/PromoCardLanding'));
const PromoShareProgress = lazyWithRetry(() => import('./pages/PromoShareProgress'));
const SalesWorkbench = lazyWithRetry(() => import('./pages/SalesWorkbench'));
const AdminPromo = lazyWithRetry(() => import('./pages/AdminPromo'));
const AdminPromoSummary = lazyWithRetry(() => import('./pages/AdminPromoSummary'));
const SpellingPractice = lazyWithRetry(() => import('./pages/SpellingPractice'));
const FillBlankPractice = lazyWithRetry(() => import('./pages/FillBlankPractice'));
const QuizPractice = lazyWithRetry(() => import('./pages/QuizPractice'));
const CompetitionLearning = lazyWithRetry(() => import('./pages/CompetitionLearning'));
const CompletionScreen = lazyWithRetry(() => import('./pages/CompletionScreen'));
const AchievementsPage = lazyWithRetry(() => import('./pages/AchievementsPage'));
const LearningAnalytics = lazyWithRetry(() => import('./pages/LearningAnalytics'));
const TeacherCompetitionManager = lazyWithRetry(() => import('./pages/TeacherCompetitionManager'));
const TeacherAnalytics = lazyWithRetry(() => import('./pages/TeacherAnalytics'));
const TeacherStudentDetail = lazyWithRetry(() => import('./pages/TeacherStudentDetail'));
const TeacherStudentMonitor = lazyWithRetry(() => import('./pages/TeacherStudentMonitor'));
const MistakeBook = lazyWithRetry(() => import('./pages/MistakeBook'));
const MistakeChallenge = lazyWithRetry(() => import('./pages/MistakeChallenge'));
const MistakePractice = lazyWithRetry(() => import('./pages/MistakePractice'));
const BookProgressDetail = lazyWithRetry(() => import('./pages/BookProgressDetail'));
const StudentReadingList = lazyWithRetry(() => import('./pages/StudentReadingList'));
const StudentReadingPractice = lazyWithRetry(() => import('./pages/StudentReadingPractice'));
const StudentLeaderboard = lazyWithRetry(() => import('./pages/StudentLeaderboard'));
const StudentJoinClass = lazyWithRetry(() => import('./pages/StudentJoinClass'));
const TeacherSentenceBooks = lazyWithRetry(() => import('./pages/TeacherSentenceBooks'));
const TeacherSentenceEditor = lazyWithRetry(() => import('./pages/TeacherSentenceEditor'));
const StudentSentenceBooks = lazyWithRetry(() => import('./pages/StudentSentenceBooks'));
const StudentSentenceUnits = lazyWithRetry(() => import('./pages/StudentSentenceUnits'));
const SentenceLearning = lazyWithRetry(() => import('./pages/SentenceLearning'));
const ParentLogin = lazyWithRetry(() => import('./pages/ParentLogin'));
const ParentRegister = lazyWithRetry(() => import('./pages/ParentRegister'));
const ParentDashboard = lazyWithRetry(() => import('./pages/ParentDashboard'));
const TeacherReadingList = lazyWithRetry(() => import('./pages/TeacherReadingList'));
const TeacherReadingEditor = lazyWithRetry(() => import('./pages/TeacherReadingEditor'));
const TeacherReadingAssign = lazyWithRetry(() => import('./pages/TeacherReadingAssign'));
const TeacherBookAssignment = lazyWithRetry(() => import('./pages/TeacherBookAssignment'));
const StudentAssignments = lazyWithRetry(() => import('./pages/StudentAssignments'));
const TeacherHomework = lazyWithRetry(() => import('./pages/TeacherHomework'));
const TeacherActivities = lazyWithRetry(() => import('./pages/TeacherActivities'));
const TeacherLiveClassroom = lazyWithRetry(() => import('./pages/TeacherLiveClassroom'));
const TeacherCheckins = lazyWithRetry(() => import('./pages/TeacherCheckins'));
const TeacherBigScreen = lazyWithRetry(() => import('./pages/TeacherBigScreen'));
// 线上授课(直播)+ 课件资料 —— 媒体流量走独立 SRS 源站,不碰本服务
const TeacherLive = lazyWithRetry(() => import('./pages/TeacherLive'));
const TeacherLiveMaterials = lazyWithRetry(() => import('./pages/TeacherLiveMaterials'));
const StudentLiveHome = lazyWithRetry(() => import('./pages/StudentLiveHome'));
const StudentLiveWatch = lazyWithRetry(() => import('./pages/StudentLiveWatch'));
const StudentMaterialViewer = lazyWithRetry(() => import('./pages/StudentMaterialViewer'));
const StudentHomework = lazyWithRetry(() => import('./pages/StudentHomework'));
const AdminUserManagement = lazyWithRetry(() => import('./pages/AdminUserManagement'));
const AdminContentManagement = lazyWithRetry(() => import('./pages/AdminContentManagement'));
const AdminStatistics = lazyWithRetry(() => import('./pages/AdminStatistics'));
const AdminSettings = lazyWithRetry(() => import('./pages/AdminSettings'));
const AdminServerMonitor = lazyWithRetry(() => import('./pages/AdminServerMonitor'));
const AIConfig = lazyWithRetry(() => import('./pages/Admin/AIConfig'));
const TeacherExamPreview = lazyWithRetry(() => import('./pages/TeacherExamPreview'));
const RedeemSubscription = lazyWithRetry(() => import('./pages/RedeemSubscription'));
const AdminSubscriptions = lazyWithRetry(() => import('./pages/AdminSubscriptions'));
const AdminTeacherList = lazyWithRetry(() => import('./pages/AdminTeacherList'));
const AdminTeacherDetail = lazyWithRetry(() => import('./pages/AdminTeacherDetail'));
const AdminCheckins = lazyWithRetry(() => import('./pages/AdminCheckins'));
const AdminClassDetail = lazyWithRetry(() => import('./pages/AdminClassDetail'));
const AdminClassList = lazyWithRetry(() => import('./pages/AdminClassList'));
const AdminCompetition = lazyWithRetry(() => import('./pages/AdminCompetition'));
const AdminOrganizations = lazyWithRetry(() => import('./pages/AdminOrganizations'));
const AdminFranchiseLeads = lazyWithRetry(() => import('./pages/AdminFranchiseLeads'));
const AdminFranchiseKit = lazyWithRetry(() => import('./pages/AdminFranchiseKit'));
const AdminOperationLogs = lazyWithRetry(() => import('./pages/AdminOperationLogs'));
const OrgAdminDashboard = lazyWithRetry(() => import('./pages/OrgAdminDashboard'));
const MemoryCurve = lazyWithRetry(() => import('./pages/MemoryCurve'));
const PetPage = lazyWithRetry(() => import('./pages/PetPage'));
const PetBattleHallPage = lazyWithRetry(() => import('./pages/PetBattleHallPage'));
const PetBattlePage = lazyWithRetry(() => import('./pages/PetBattlePage'));
const PetHealingPage = lazyWithRetry(() => import('./pages/PetHealingPage'));
const WordClassifyLearning = lazyWithRetry(() => import('./pages/WordClassifyLearning'));
const UnitExam = lazyWithRetry(() => import('./pages/UnitExam'));
const UnitExamResult = lazyWithRetry(() => import('./pages/UnitExamResult'));
const DictationPractice = lazyWithRetry(() => import('./pages/DictationPractice'));
const HandwritingHub = lazyWithRetry(() => import('./pages/HandwritingHub'));
const StudentTutor = lazyWithRetry(() => import('./pages/StudentTutor'));
const StudentHomeworkCheck = lazyWithRetry(() => import('./pages/StudentHomeworkCheck'));
const StudentCatchup = lazyWithRetry(() => import('./pages/StudentCatchup'));
// 语法小课「句子积木」(2026-11-15 样课: 默认只有老师 / 管理员点得开,学生端还没有入口)
const GrammarHome = lazyWithRetry(() => import('./pages/GrammarHome'));
const GrammarLesson = lazyWithRetry(() => import('./pages/GrammarLesson'));
const StudentPlacement = lazyWithRetry(() => import('./pages/StudentPlacement'));
const TeacherPlacementOverview = lazyWithRetry(() => import('./pages/TeacherPlacementOverview'));
const TeacherPlacementStudent = lazyWithRetry(() => import('./pages/TeacherPlacementStudent'));
const HandwritingDictation = lazyWithRetry(() => import('./pages/HandwritingDictation'));
const HandwritingSheet = lazyWithRetry(() => import('./pages/HandwritingSheet'));
const SentenceFillPractice = lazyWithRetry(() => import('./pages/SentenceFillPractice'));
const ReadAloudPractice = lazyWithRetry(() => import('./pages/ReadAloudPractice'));
const PkLobby = lazyWithRetry(() => import('./pages/PkLobby'));
const TeacherTournaments = lazyWithRetry(() => import('./pages/TeacherTournaments'));
const PkArena = lazyWithRetry(() => import('./pages/PkArena'));
const NotFoundPage = lazyWithRetry(() => import('./pages/NotFoundPage'));

// 路由级 loading 占位
const PageLoading = () => (
  <div className="app-loading-screen" role="status" aria-live="polite">
    <div className="app-loading-card">
      <span className="app-loading-icon"><LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /></span>
      <div><p className="app-loading-title">正在打开页面</p><p className="app-loading-copy">内容很快就准备好</p></div>
    </div>
  </div>
);

// 路由保护组件
// 机构管理端复用的管理页面: 角色白名单集中一处,与后端27端点放行/机构导航卡保持同步
const ADMIN_AND_ORG = ['admin', 'org_admin'];

const ProtectedRoute = ({ children, allowedRoles }: { children: React.ReactNode; allowedRoles?: string[] }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userRole, setUserRole] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('access_token');
    const userStr = localStorage.getItem('user');

    if (token && userStr) {
      try {
        const user = JSON.parse(userStr);
        setUserRole(user.role);
        setIsAuthenticated(true);
      } catch {
        setIsAuthenticated(false);
      }
    } else {
      setIsAuthenticated(false);
    }
    setIsLoading(false);
  }, []);

  // 显示加载状态,避免闪烁
  if (isLoading) {
    return <PageLoading />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // 如果指定了允许的角色,检查用户角色
  if (allowedRoles && userRole && !allowedRoles.includes(userRole)) {
    // 如果角色不匹配,重定向到对应的仪表盘
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

// 根据用户角色重定向到对应的仪表盘
const DashboardRedirect = () => {
  const userStr = localStorage.getItem('user');

  if (!userStr) {
    return <Navigate to="/login" replace />;
  }

  try {
    const user = JSON.parse(userStr);

    switch (user.role) {
      case 'admin':
        return <AdminDashboard />;
      case 'org_admin':
        // 机构管理端(加盟商): 管本机构老师/配额/机构码
        return <OrgAdminDashboard />;
      case 'teacher':
        return <TeacherDashboard />;
      case 'display':
        // 大屏只读账号:登录后直接进大屏,无处可去
        return <Navigate to="/teacher/bigscreen" replace />;
      case 'parent':
        // 家长落到学生首页会满屏 403(家长号和孩子同手机号,主登录页也登得进来)
        return <Navigate to="/parent/dashboard" replace />;
      case 'sales':
        // 销售只有工作台一页;落到学生首页同样满屏 403
        return <Navigate to="/sales" replace />;
      case 'student':
      default:
        return <StudentDashboard />;
    }
  } catch {
    // localStorage 数据损坏,清理后跳转登录
    localStorage.removeItem('user');
    localStorage.removeItem('access_token');
    return <Navigate to="/login" replace />;
  }
};

function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <Router>
        <OldBrowserBanner />
        <StudentMobileNav />
        <StaffMobileNav />
        <Suspense fallback={<PageLoading />}>
          <Routes>
        {/* 登录页面 */}
        <Route path="/login" element={<Login />} />

        {/* 注册页面 */}
        <Route path="/register" element={<Register />} />

        {/* 忘记密码 */}
        <Route path="/forgot-password" element={<ForgotPassword />} />

        {/* 匿名测评（公开，无需登录） */}
        <Route path="/assessment" element={<Assessment />} />

        {/* 家长推荐落地页(公开,朋友家长扫码打开) */}
        <Route path="/invite/:code" element={<ReferralLanding />} />

        {/* 地推体验卡落地页(公开,家长扫卡背面的二维码打开)。路径短 = 二维码点阵稀,卡上印得小也扫得出 */}
        <Route path="/c/share/:viewCode" element={<PromoShareProgress />} />
        <Route path="/c/:code" element={<PromoCardLanding />} />

        {/* 销售工作台: 销售账号只有这一页;机构管理员自己发卡时也在这里传二维码 */}
        <Route
          path="/sales"
          element={
            <ProtectedRoute allowedRoles={['sales', 'org_admin', 'admin']}>
              <SalesWorkbench />
            </ProtectedRoute>
          }
        />

        {/* 根据角色显示不同的仪表盘 */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardRedirect />
            </ProtectedRoute>
          }
        />

        {/* 学生端路由 */}
        <Route
          path="/student/dashboard"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentDashboard />
            </ProtectedRoute>
          }
        />

        {/* 学生端 tab 页(2026-12 新设计): 学习 / 乐园 / 我的 */}
        <Route path="/student/learn" element={<ProtectedRoute allowedRoles={['student']}><StudentLearnHub /></ProtectedRoute>} />
        <Route path="/student/play" element={<ProtectedRoute allowedRoles={['student']}><StudentPlayHub /></ProtectedRoute>} />
        <Route path="/student/me" element={<ProtectedRoute allowedRoles={['student']}><StudentMe /></ProtectedRoute>} />

        {/* 教师端路由 */}
        <Route
          path="/teacher/dashboard"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherDashboard />
            </ProtectedRoute>
          }
        />

        {/* 管理员路由 */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/dashboard"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <Navigate to="/admin" replace />
            </ProtectedRoute>
          }
        />

        {/* 学习页面 - 所有已登录用户可访问 */}
        <Route
          path="/learn"
          element={
            <ProtectedRoute>
              <Navigate to="/student/dashboard" replace />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 单元选择页 */}
        <Route
          path="/student/books/:bookId/units"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <UnitSelector />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 拼写练习页 */}
        <Route
          path="/student/units/:unitId/spelling"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <SpellingPractice />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 闪卡记忆作业。学习体验已统一为分类记忆法,flashcard 路由同样指向分类页
            (老 FlashCardLearning 是历史版本 UI,不再挂载) */}
        <Route
          path="/student/units/:unitId/flashcard"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <WordClassifyLearning />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 填空练习页 */}
        <Route
          path="/student/units/:unitId/fillblank"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <FillBlankPractice />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 选择题测试页 */}
        <Route
          path="/student/units/:unitId/quiz"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <QuizPractice />
            </ProtectedRoute>
          }
        />

        {/* 语法小课「句子积木」: 课表 + 上一节课。老师 / 管理员也能进(试课);谁能学由后端 grammar_course.can_enter 判 */}
        <Route
          path="/student/grammar"
          element={
            <ProtectedRoute allowedRoles={['student', 'teacher', 'org_admin', 'admin']}>
              <GrammarHome />
            </ProtectedRoute>
          }
        />
        <Route
          path="/student/grammar/:lessonId"
          element={
            <ProtectedRoute allowedRoles={['student', 'teacher', 'org_admin', 'admin']}>
              <GrammarLesson />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 分类记忆学习页 */}
        <Route
          path="/student/units/:unitId/classify"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <WordClassifyLearning />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 独立听写 */}
        <Route
          path="/student/units/:unitId/dictation"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <DictationPractice />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 纸笔听写入口(选书选单元) */}
        <Route
          path="/student/handwriting"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <HandwritingHub />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 小鹰老师摸摸底(查缺补漏,11-01 试点) */}
        <Route
          path="/student/catchup"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentCatchup />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 入学摸底测评 */}
        <Route
          path="/student/placement"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentPlacement />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 班级摸底总览 */}
        <Route
          path="/teacher/placement"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherPlacementOverview />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 单学生摸底结果与规划 */}
        <Route
          path="/teacher/placement/student/:student_id"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherPlacementStudent />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 今日小卷(试卷库里按他的薄弱点挑的题) */}
        <Route
          path="/student/paper-quiz"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentPaperQuiz />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 学校考卷(拍学校批改过的卷子,看丢分在哪) */}
        <Route
          path="/student/school-exams"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentSchoolExams />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 作业批改(拍一页做完的英语作业,小鹰老师逐题批改) */}
        <Route
          path="/student/homework-check"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentHomeworkCheck />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - AI 学习助手「小鹰老师」 */}
        <Route
          path="/student/tutor"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentTutor />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 纸笔听写(手写拍照 AI 批改) */}
        <Route
          path="/student/units/:unitId/handwriting"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <HandwritingDictation />
            </ProtectedRoute>
          }
        />
        <Route
          path="/student/units/:unitId/handwriting-sheet"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <HandwritingSheet />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 独立句子填空 */}
        <Route
          path="/student/units/:unitId/sentencefill"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <SentenceFillPractice />
            </ProtectedRoute>
          }
        />

        {/* 绘本(2026-12-10): 老师写句子或小故事,每页一张图,读到哪里哪里亮 */}
        <Route
          path="/student/picture-book"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PictureBookHome />
            </ProtectedRoute>
          }
        />
        <Route
          path="/student/picture-books/:bookId"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PictureBookReader />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/picture-books/:bookId/read"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <PictureBookReader asTeacher />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/picture-books"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherPictureBooks />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/picture-books/:bookId"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherPictureBooks />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 例句跟读 */}
        <Route
          path="/student/units/:unitId/read-aloud"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <ReadAloudPractice />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 单元考试 */}
        <Route
          path="/student/units/:unitId/exam"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <UnitExam />
            </ProtectedRoute>
          }
        />

        <Route
          path="/student/exam/result/:paperId"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <UnitExamResult />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 竞赛模式学习页 */}
        <Route
          path="/student/competition"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <CompetitionLearning />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 学习完成页 */}
        <Route
          path="/student/completion"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <CompletionScreen />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 成就页面 */}
        <Route
          path="/student/achievements"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <AchievementsPage />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 音标学习(英语基础,首页有独立入口) */}
        <Route
          path="/student/phonetics"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PhoneticsHub />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 音标教材目录(48 节) */}
        <Route
          path="/student/phonetics/textbook"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PhoneticLessons />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 看音标读出来(跟读,第一期不打分) */}
        <Route
          path="/student/phonetics/textbook/:lessonId/read"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PhoneticReading />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 看单词写音标(卡片版):一次一个词,当场判、当场揭示答案+发音 */}
        <Route
          path="/student/phonetics/textbook/:lessonId/cards"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PhoneticFlashCards />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 音标听力(听一个词,写单词和音标) */}
        <Route
          path="/student/phonetics/listening/:setId"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PhoneticListening />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 看单词写音标(整页版,纸书那一页)。与音标视频同属音标模块 */}
        <Route
          path="/student/phonetics/textbook/:lessonId/fill"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PhoneticFillBlank />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 音标视频管理 */}
        <Route
          path="/teacher/phonetics"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherPhonetics />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 音标教材管理(Excel 上传;与上面的音标视频是两件事) */}
        <Route
          path="/teacher/phonetic-books"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherPhoneticBooks />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 音标学习报告(全班) */}
        <Route
          path="/teacher/phonetic-report"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherPhoneticReport />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 填句学情(全班) */}
        <Route
          path="/teacher/sentencefill-report"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherSentenceFillReport />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 音标听力(建题、录音、看学情) */}
        <Route
          path="/teacher/phonetic-listening"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherPhoneticListening />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 学习数据分析 */}
        <Route
          path="/student/analytics"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <LearningAnalytics />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 记忆曲线 */}
        <Route
          path="/student/memory-curve"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <MemoryCurve />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 错题集 */}
        <Route
          path="/student/mistake-book"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <MistakeBook />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 错题闯关 */}
        <Route
          path="/student/mistake-challenge"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <MistakeChallenge />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 统一错题练习 */}
        <Route
          path="/student/mistake-practice"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <MistakePractice />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 单词本进度详情 */}
        <Route
          path="/student/books/:bookId/progress"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <BookProgressDetail />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 阅读理解列表 */}
        <Route
          path="/student/reading"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentReadingList />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 光荣榜 */}
        <Route
          path="/student/leaderboard"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentLeaderboard />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 加入班级 */}
        <Route
          path="/student/join-class"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentJoinClass />
            </ProtectedRoute>
          }
        />

        {/* 句子背诵 */}
        <Route
          path="/teacher/sentences"
          element={<ProtectedRoute allowedRoles={['teacher', 'admin']}><TeacherSentenceBooks /></ProtectedRoute>}
        />
        <Route
          path="/teacher/sentences/:bookId"
          element={<ProtectedRoute allowedRoles={['teacher', 'admin']}><TeacherSentenceEditor /></ProtectedRoute>}
        />
        <Route
          path="/student/sentences"
          element={<ProtectedRoute allowedRoles={['student']}><StudentSentenceBooks /></ProtectedRoute>}
        />
        <Route
          path="/student/sentences/:bookId"
          element={<ProtectedRoute allowedRoles={['student']}><StudentSentenceUnits /></ProtectedRoute>}
        />
        <Route
          path="/student/sentences/:bookId/:unitId/learn"
          element={<ProtectedRoute allowedRoles={['student']}><SentenceLearning /></ProtectedRoute>}
        />

        {/* 家长端 - 登录 / 注册 / 看板 */}
        <Route path="/parent/login" element={<ParentLogin />} />
        <Route path="/parent/register" element={<ParentRegister />} />
        <Route
          path="/parent/dashboard"
          element={
            <ProtectedRoute allowedRoles={['parent']}>
              <ParentDashboard />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 阅读理解答题 */}
        <Route
          path="/student/reading/:passageId"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentReadingPractice />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 单词本管理 */}
        <Route
          path="/teacher/books"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherBooks />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 单元管理 */}
        <Route
          path="/teacher/books/:bookId/units"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherUnitManagement />
            </ProtectedRoute>
          }
        />


        {/* 教师端 - 学生管理 */}
        <Route
          path="/teacher/students"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherStudents />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 班级管理 */}
        <Route
          path="/teacher/classes"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherClassManagement />
            </ProtectedRoute>
          }
        />

        {/* 学习卡规则说明(新卡包政策,老师/机构管理员/平台都能看) */}
        <Route
          path="/teacher/card-rules"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherCardRules />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 小鹰老师自动布置(每天给每个孩子排任务、复习、点评) */}
        <Route
          path="/teacher/autopilot"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <TeacherAutopilot />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 每日陪跑(谁没来/没做完 + 每日点评) */}
        <Route
          path="/teacher/coach"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <TeacherCoach />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 家长绑定(给本班学生的家长发绑定链接) */}
        <Route
          path="/teacher/parent-binding"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <TeacherParentBinding />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 老师自己问小鹰老师(备课 / 出卷 / 看全班卡在哪,services/teacher_tutor) */}
        <Route
          path="/teacher/tutor"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <TeacherTutor />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 试卷库: 传卷子、核对拆出来的题、全班薄弱点和每日小卷 */}
        <Route
          path="/teacher/paper-bank"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherPaperBank />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/paper-bank/class"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherPaperClass />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/school-exams"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherSchoolExams />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/school-exams/:id"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherSchoolExam />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/school-exams/:id/students/:sid"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherSchoolExamStudent />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/paper-bank/:docId"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherPaperReview />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 小鹰老师本班情况(需要关心的孩子 / 谁问了什么 / 卡在哪 / 效果) */}
        <Route
          path="/teacher/tutor-class"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <TeacherTutorClass />
            </ProtectedRoute>
          }
        />
        {/* 管理端 / 机构管理端 - 学习助手里需要关心的孩子 */}
        <Route
          path="/admin/tutor-alerts"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminTutorAlerts />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 学习助手次数(给本班学生加「问小鹰老师」的次数) */}
        <Route
          path="/teacher/tutor-quota"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <TeacherTutorQuota />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 我的助教(只有主老师能进,助教账号后端会 403) */}
        <Route
          path="/teacher/assistants"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <TeacherAssistants />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 金币管理 */}
        <Route
          path="/teacher/coins"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin', 'org_admin']}>
              <TeacherCoins />
            </ProtectedRoute>
          }
        />

        {/* 家长推荐线索: 同一个页面挂两条路由 —— 工作台的布局/底部导航按路径前缀(/teacher、/admin)认角色,
            挂在中性路径下会变成没边距的裸页(StaffMobileNav)。老师看本班、机构管理员看全机构 + 推荐设置 */}
        <Route
          path="/teacher/referrals"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <ReferralLeads />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/promo"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminPromo />
            </ProtectedRoute>
          }
        />
        {/* 体验卡各校区汇总: 只给平台管理员(机构管理员只看自己那家,后端也 403) */}
        <Route
          path="/admin/promo-summary"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminPromoSummary />
            </ProtectedRoute>
          }
        />
        {/* 电教室网络(音标视频只能在电教室看): 同一页挂两条,工作台布局按路径前缀认角色 */}
        <Route
          path="/teacher/classroom-net"
          element={
            <ProtectedRoute allowedRoles={['teacher']}>
              <ClassroomNet />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/classroom-net"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <ClassroomNet />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/referrals"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <ReferralLeads />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 测评线索管理 */}
        <Route
          path="/teacher/leads"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherLeads />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 竞赛题库管理 */}
        <Route
          path="/teacher/competition"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherCompetitionManager />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 线上授课(直播)+ 课件资料
            ⚠️ 路径是 /teacher/livestream 不是 /teacher/live ——
            后者已被既有的「实时课堂监控」(TeacherLiveClassroom)占用,
            重名会让先定义的那条覆盖掉另一个功能 */}
        <Route
          path="/teacher/livestream"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherLive />
            </ProtectedRoute>
          }
        />
        <Route
          path="/teacher/livestream/:sessionId/materials"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherLiveMaterials />
            </ProtectedRoute>
          }
        />
        {/* 不挂在具体课堂下的资料库(机构公共课件) */}
        <Route
          path="/teacher/materials"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'org_admin', 'admin']}>
              <TeacherLiveMaterials />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 数据分析 */}
        <Route
          path="/teacher/analytics"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherAnalytics />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 学生详情 */}
        <Route
          path="/teacher/students/:studentId"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherStudentDetail />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 学生学习监控 */}
        <Route
          path="/teacher/students/:id/monitor"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherStudentMonitor />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 试卷预览 */}
        <Route
          path="/teacher/exam-preview/:examId"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherExamPreview />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 阅读理解列表 */}
        <Route
          path="/teacher/reading"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherReadingList />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 创建阅读文章 */}
        <Route
          path="/teacher/reading/create"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherReadingEditor />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 编辑阅读文章 */}
        <Route
          path="/teacher/reading/:passageId/edit"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherReadingEditor />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 分配阅读作业 */}
        <Route
          path="/teacher/reading/:passageId/assign"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherReadingAssign />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 单词本分配 */}
        <Route
          path="/teacher/assignments"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherBookAssignment />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 我的作业 */}
        <Route
          path="/student/assignments"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentAssignments />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 作业管理 */}
        <Route
          path="/teacher/homework"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherHomework />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 学生动态列表 */}
        <Route
          path="/teacher/activities"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherActivities />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 实时课堂 */}
        <Route
          path="/teacher/live"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherLiveClassroom />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 签到记录 */}
        <Route
          path="/teacher/checkins"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherCheckins />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - 教室大屏(投屏,独立URL: /teacher/bigscreen?class=ID;display=大屏只读账号) */}
        <Route
          path="/teacher/bigscreen"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin', 'display']}>
              <TeacherBigScreen />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 我的作业任务 */}
        <Route
          path="/student/homework"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentHomework />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 线上课堂入口(直播列表 + 课件列表)。
            必须排在 /student/live/:sessionId 之前 */}
        <Route
          path="/student/live"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentLiveHome />
            </ProtectedRoute>
          }
        />
        <Route
          path="/student/live/:sessionId"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentLiveWatch />
            </ProtectedRoute>
          }
        />
        <Route
          path="/student/materials/:materialId"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentMaterialViewer />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - 用户管理 */}
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminUserManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/organizations"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminOrganizations />
            </ProtectedRoute>
          }
        />
        {/* 管理员 - 加盟意向线索(平台级业务,org_admin 不可见) */}
        <Route
          path="/admin/franchise-leads"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminFranchiseLeads />
            </ProtectedRoute>
          }
        />
        {/* 操作记录(追责): admin 看全平台,机构管理员只看本机构(后端显式过滤) */}
        <Route
          path="/admin/operation-logs"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminOperationLogs />
            </ProtectedRoute>
          }
        />
        {/* 加盟资料: 平台 admin 看全部五份;机构管理员/老师只看「家长手册」「推荐运营方案」两份
            (标签过滤在 AdminFranchiseKit 的 DOC_TABS.partner,纯前端静态文档,不经后端) */}
        <Route
          path="/admin/franchise-kit"
          element={
            <ProtectedRoute allowedRoles={['admin', 'org_admin', 'teacher']}>
              <AdminFranchiseKit />
            </ProtectedRoute>
          }
        />
        <Route
          path="/org"
          element={
            <ProtectedRoute allowedRoles={['org_admin', 'admin']}>
              <OrgAdminDashboard />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - 内容管理 */}
        <Route
          path="/admin/content"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminContentManagement />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - 数据统计 */}
        <Route
          path="/admin/statistics"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminStatistics />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - 系统设置 */}
        <Route
          path="/admin/settings"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminSettings />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - 服务器监控 */}
        <Route
          path="/admin/server-monitor"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminServerMonitor />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - AI配置 */}
        <Route
          path="/admin/ai-config"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AIConfig />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - 订阅管理 */}
        <Route
          path="/admin/subscriptions"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminSubscriptions />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - 教师管理 */}
        <Route
          path="/admin/teachers"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminTeacherList />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/teachers/:id"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminTeacherDetail />
            </ProtectedRoute>
          }
        />

        {/* 管理员 - 签到与教学数据总览 */}
        <Route
          path="/admin/checkins"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminCheckins />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/classes"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminClassList />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/classes/:id"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminClassDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/competition"
          element={
            <ProtectedRoute allowedRoles={ADMIN_AND_ORG}>
              <AdminCompetition />
            </ProtectedRoute>
          }
        />

        {/* 订阅兑换页（学生） */}
        <Route
          path="/subscription/redeem"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <RedeemSubscription />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 宠物养成 */}
        <Route
          path="/student/pet"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PetPage />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 宠物对战大厅 */}
        <Route
          path="/student/pet/battle-hall"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PetBattleHallPage />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 宠物对战页面 */}
        <Route
          path="/student/pet/battle/:battleId"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PetBattlePage />
            </ProtectedRoute>
          }
        />

        {/* 学生端 - 宠物治疗 */}
        <Route
          path="/student/pet/heal"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <PetHealingPage />
            </ProtectedRoute>
          }
        />

        {/* 教师端 - PK 晋级赛 */}
        <Route
          path="/teacher/tournaments"
          element={
            <ProtectedRoute allowedRoles={['teacher', 'admin']}>
              <TeacherTournaments />
            </ProtectedRoute>
          }
        />

        {/* PK 大厅 - 教师建房(组织者),学生凭邀请码加入 */}
        <Route
          path="/pk/lobby"
          element={
            <ProtectedRoute allowedRoles={['student', 'teacher', 'admin']}>
              <PkLobby />
            </ProtectedRoute>
          }
        />

        {/* PK 竞技场 - 学生对战 / 教师监控 */}
        <Route
          path="/pk/arena/:roomId"
          element={
            <ProtectedRoute allowedRoles={['student', 'teacher', 'admin']}>
              <PkArena />
            </ProtectedRoute>
          }
        />

        {/* 默认路由 */}
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      </Suspense>
      <FloatingPetWidget />
      <UpdateNudge />
      <WhatsNewNudge />
      <ClassroomPing />
      <ContestNoticeBanner />
        </Router>
      </MotionConfig>
    </ErrorBoundary>
  );
}

export default App;
