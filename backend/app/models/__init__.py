# Database models
"""
导入所有模型以确保SQLAlchemy能正确解析关系引用
"""
from app.models.user import User, UserRole, Achievement, UserAchievement, StudyCalendar
from app.models.word import Word, WordDefinition, WordTag, WordBook, Unit, UnitWord
from app.models.learning import (
    LearningRecord,
    WordMastery,
    BookAssignment,
    AIQuizRecord,
    LearningProgress,
    StudySession,
    HomeworkAssignment,
    HomeworkStudentAssignment,
    HomeworkAttemptRecord,
    WeeklyReport,
)
from app.models.reading import (
    ReadingPassage,
    ReadingVocabulary,
    ReadingQuestion,
    QuestionOption,
    QuestionAnswer,
    ReadingAssignment,
    ReadingAttempt,
    ReadingProgress
)
from app.models.placement import PlacementTest
from app.models.system_config import AIProvider, SystemConfig
from app.models.competition import (
    CompetitionSeason,
    UserScore,
    AnswerRecord,
    UnitChallenge,
    ChallengeRanking,
    LeaderboardSnapshot,
    CompetitionQuestion,
    CompetitionQuestionOption,
    CompetitionQuestionSet,
    QuestionSetItem
)
from app.models.pk import PkRoom, PkRoomPlayer, PkAnswerRecord
from app.models.audit import OperationLog  # 操作日志(追责)
from app.models.referral import ReferralInvite, ReferralLead, OrgReferralSettings  # 家长推荐(老带新)
from app.models.card_pack import OrgCardLedger, PackCardGrant  # 新政策卡包
from app.models.read_aloud import ReadAloudRecording  # 例句跟读录音
# 音标听力: 外键指向 phonetic_books,所以音标教材模型要先导入(create_all 只认已导入的表)
from app.models.phonetic_practice import PhoneticBook, PhoneticLesson, PhoneticItem  # noqa: F401
from app.models.phonetic_listening import ListeningSet, ListeningItem, ListeningAttempt  # 音标听力
from app.models.tutor import (  # AI 学习助手对话 + 次数 + 机构次数池
    TutorAllowance, TutorConversation, TutorGrantLog, TutorMessage, TutorNote, TutorOrgPool, TutorPoolLedger,
    TutorPref, TutorQuiz, WordPicture, TutorHandoff, TeacherTutorUsage, HomeworkCheck,
)
from app.models.autopilot import (  # 小鹰老师自动布置作业
    AutopilotClass, AutopilotStudent, AutopilotGroup, AutopilotAttempt, AutopilotDispatch, AutopilotTask,
)
# 离开记录 / 摄像头同意。必须在这里导入: init_db 的 create_all 只建已导入的模型,
# 只在路由里导入的话本机测试库碰巧有表(应用先加载了路由),生产首次启动却建不出来
from app.models.focus_watch import FocusAwayEvent, CameraConsent, CameraDayStatus
# 宠物对战闯关进度。同上: 必须在这里导入,create_all 才建得出这张表
from app.models.pet_trial import PetTrialStage  # noqa: F401
from app.models.pet_shadow import PetShadowLog  # noqa: F401
from app.models.class_boss import ClassBossClaim  # noqa: F401
# 语法小课(句子积木)的上课记录。同上: 必须在这里导入,create_all 才建得出这张表
from app.models.grammar import GrammarRun  # noqa: F401
# 试卷库 + 专项小卷(2026-11-22)。同上: 必须在这里导入
from app.models.paper_bank import (  # noqa: F401
    PaperDoc, PaperPage, PaperItem, PaperQuiz, PaperAnswer, PaperKpMastery,
)
# 学校考试 · 丢分分析(2026-11-26)。同上
from app.models.school_exam import (  # noqa: F401
    SchoolExam, SchoolExamScore, SchoolExamSheet, SchoolExamAnswer,
)
# 填句「提示之后改对了没有」(2026-11-29)。同上
from app.models.sentencefill import SentenceFillRetry  # noqa: F401
# 绘本插图(2026-12-10)。同上
from app.models.picture_book import PictureBook, PictureBookPage  # noqa: F401
from app.models.promo import (  # 地推体验卡 + 销售跟单
    PromoSalesProfile, PromoChannel, PromoLead, PromoOrgSettings, PromoFollowUp, PromoCardDesign,
)
from app.models.live import (
    LiveSession,
    LiveMaterial,
    LiveAttendance,
    MaterialViewLog,
    LiveDanmaku,
    LiveDanmakuMute,
)

__all__ = [
    # User models
    "User",
    "UserRole",
    "Achievement",
    "UserAchievement",
    "StudyCalendar",
    # Word models
    "Word",
    "WordDefinition",
    "WordTag",
    "WordBook",
    "Unit",
    "UnitWord",
    # Learning models
    "LearningRecord",
    "WordMastery",
    "BookAssignment",
    "AIQuizRecord",
    "LearningProgress",
    "StudySession",
    "HomeworkAssignment",
    "HomeworkStudentAssignment",
    "HomeworkAttemptRecord",
    "WeeklyReport",
    # Reading models
    "ReadingPassage",
    "ReadingVocabulary",
    "ReadingQuestion",
    "QuestionOption",
    "QuestionAnswer",
    "ReadingAssignment",
    "ReadingAttempt",
    "ReadingProgress",
    # System config
    "AIProvider",
    "SystemConfig",
    # Competition models
    "CompetitionSeason",
    "UserScore",
    "AnswerRecord",
    "UnitChallenge",
    "ChallengeRanking",
    "LeaderboardSnapshot",
    "CompetitionQuestion",
    "CompetitionQuestionOption",
    "CompetitionQuestionSet",
    "QuestionSetItem",
    # PK arena models
    "PkRoom",
    "PkRoomPlayer",
    "PkAnswerRecord",
    # 线上授课(直播)与课件
    "LiveSession",
    "LiveMaterial",
    "LiveAttendance",
    "MaterialViewLog",
    "LiveDanmaku",
    "LiveDanmakuMute",
]
