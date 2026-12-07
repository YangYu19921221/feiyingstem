/**
 * 单词分类记忆学习模式 - 主页面
 * 管理各阶段的流转：分类 →(语音校验,现在跳过)→ 连连看 → 听写 → 过关检测 →(最后一组)单元复习 → 总结
 * 连连看(2026-12-08)不记分、不写学习记录,规则见 components/classify/matchModel.ts
 * 支持分组学习：小学每组10个，初中/高中每组20个
 */
import { getErrorMessage } from '../utils/errorMessage';
import { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect, type ReactNode } from 'react';
import { usePreventCopy } from '../hooks/usePreventCopy';
import {useParams, useLocation} from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { motion, AnimatePresence } from 'framer-motion';
import { startLearning, updateProgress } from '../api/progress';
import { homeworkGroupIndex } from '../utils/homeworkGroup';
import apiClient from '../api/client';
import {
  createLearningRecords,
  createStudySession,
  updateStudySession,
  submitGroupExamRecord,
  reportStudyTime,
  type WordAnswerCreate,
  type StudySessionResponse,
  reportStuckWord,
} from '../api/learningRecords';
import { earnFood } from '../api/pet';
import type { StartLearningResponse, WordData } from '../api/progress';
import { promoteReviewWords, demoteReviewWords } from '../utils/reviewTier';
import ClassificationPhase, { type WordCategory } from '../components/classify/ClassificationPhase';
import AchievementModal from '../components/AchievementModal';
import FocusReminder from '../components/FocusReminder';
import LiveRankBadge from '../components/LiveRankBadge';
import usePresence from '../hooks/usePresence';
import { toast } from '../components/Toast';
import { submitHomeworkAttempt, getMyHomework, type StudentHomeworkResponse } from '../api/homework';
import { submitReviewRecords } from '../api/memoryCurve';
import SpeechVerifyCard from '../components/classify/SpeechVerifyCard';
import DictationPhase, { type DictationResult } from '../components/classify/DictationPhase';
import ClassifySummary from '../components/classify/ClassifySummary';
import LearningReportDialog from '../components/classify/LearningReportDialog';
import TodayReportDialog from '../components/report/TodayReportDialog';
import { getTodayReport, type TodayReportData } from '../api/todayReport';
import { buildLearningReport, reportChildName, type LearningReport } from '../utils/learningReport';
import { learningReportGate } from '../utils/todayReport';
import type { ReportLocked } from '../components/classify/ClassifySummary';
import {
  clearDoneGroups, doneGroupsKeyOf, entrySeconds, loadDoneGroups, localDay, pickRestorableGroups,
  pruneStaleDoneGroups, saveDoneGroups, upsertDoneGroup,
} from '../utils/classifyDoneGroups';
import ChaseBanner from '../components/classify/ChaseBanner';
import { useAudio, preloadAudio } from '../hooks/useAudio';
import useIdleDetector from '../hooks/useIdleDetector';
import useNetActiveTime from '../hooks/useNetActiveTime';
import GroupExamPhase from '../components/classify/GroupExamPhase';
import MatchPhase from '../components/classify/MatchPhase';
import { shouldPlayMatch } from '../components/classify/matchModel';
import { autopilotApi } from '../api/autopilot';
import UnitRecapPhase from '../components/classify/recap/UnitRecapPhase';
import { dispatchPetEvent } from '../utils/petEventBus';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import { shortName } from '../utils/ehCover';
import { ClassifyStageContext, type StageReport } from '../components/classify/stageContext';
import '../styles/pages/classify.css';

type Phase = 'classify' | 'speechVerify' | 'match' | 'dictation' | 'exam' | 'unitRecap' | 'summary';
type DictationSource = 'normal' | 'recap';

/** 存档 key 用的当前用户标识(取不到时用 anon,不影响单人设备) */
function localProgressUid(): string {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return typeof u?.id === 'number' ? String(u.id) : 'anon';
  } catch { return 'anon'; }
}

function getGroupSize(gradeLevel: string | null, customGroupSize?: number): number {
  if (customGroupSize && customGroupSize > 0) return customGroupSize;
  return gradeLevel?.includes('小学') ? 10 : 20;
}

/** 根据年级将单词数组分组 */
function splitIntoGroups(words: WordData[], gradeLevel: string | null, customGroupSize?: number): WordData[][] {
  const groupSize = getGroupSize(gradeLevel, customGroupSize);
  const groups: WordData[][] = [];
  for (let i = 0; i < words.length; i += groupSize) {
    groups.push(words.slice(i, i + groupSize));
  }
  return groups;
}

/** 每组的学习结果 */
interface GroupResult {
  classifyResults: Map<number, WordCategory>;
  dictationResults: DictationResult[];
  words: WordData[];
}

const WordClassifyLearning = () => {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const { unitId } = useParams<{ unitId: string }>();
  const goBack = useGoBack('/student/dashboard');
  const location = useLocation();
  // 从「老师布置的任务/我的作业」进来时带 assignmentId,学完整单元后回传成绩
  const homeworkAssignmentId: number | null =
    (location.state as any)?.fromHomework ? ((location.state as any)?.assignmentId ?? null) : null;
  // 按组布置的作业只学这一组(1 基);自学进同一单元照旧整单元
  const hwGroupIndex = homeworkGroupIndex(location.state);
  // 组作业的本地存档与整单元分开:共用一个 key 会让「第2组」捡到整单元的组游标(或反过来)
  const groupKeySuffix = hwGroupIndex ? `_hwg${hwGroupIndex}` : '';
  // 本单元的待办作业(实时横幅):不管从哪进来的,只要这个单元有任务就显示;完成后自动消失
  const [unitTask, setUnitTask] = useState<StudentHomeworkResponse | null>(null);
  const [taskDone, setTaskDone] = useState(false);

  // 拉本单元的待办作业:直接进单元学习(不经任务入口)也能看到任务横幅、完成也能交卷
  useEffect(() => {
    const uid = parseInt(unitId || '0');
    if (!uid) return;
    getMyHomework()
      .then(all => {
        // 未开放的当日任务不绑横幅/不交卷(后端也会拒),否则学生提前学了却交不上
        // 从作业入口进来时优先绑那一份(同单元按组布置会有好几份,只按单元找会绑错组)
        const t = (homeworkAssignmentId ? all.find(h => h.id === homeworkAssignmentId) : undefined)
          ?? all.find(h => h.unit_id === uid && !h.is_locked &&
            (h.status === 'pending' || h.status === 'in_progress'));
        setUnitTask(t ?? null);
      })
      .catch(() => {});
  }, [unitId, homeworkAssignmentId]);

  const [learningData, setLearningData] = useState<StartLearningResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // 签到门槛:后端 /units/{id}/start 会对未签到返回 403(兜底),
  // 这里不甩"加载失败",给一键签到、签完原地重试进入学习
  const [needCheckin, setNeedCheckin] = useState(false);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const isReviewRef = useRef(false);
  // 组末提交后端返回的新解锁成就 → 弹窗庆祝(成就检查已下沉到后端提交必经之路)
  const [newAchievements, setNewAchievements] = useState<any[] | null>(null);
  // 分类各轮已实时上报过"熟悉"正确记录的词:组末 saveGroupProgress 要跳过它们,防重复计
  const familiarSubmittedRef = useRef<Set<number>>(new Set());

  const [currentGroupIndex, setCurrentGroupIndex] = useState(0);
  const [allGroupResults, setAllGroupResults] = useState<GroupResult[]>([]);

  const [phase, setPhase] = useState<Phase>('classify');
  const [dictationSource, setDictationSource] = useState<DictationSource>('normal');
  const [recapRetryWords, setRecapRetryWords] = useState<WordData[] | null>(null);
  const [classifyResults, setClassifyResults] = useState<Map<number, WordCategory>>(new Map());
  const [dictationResults, setDictationResults] = useState<DictationResult[]>([]);

  const [speechVerifyIndex, setSpeechVerifyIndex] = useState(0);
  const [speechRoundWords, setSpeechRoundWords] = useState<WordData[]>([]);
  const [speechSkippedWords, setSpeechSkippedWords] = useState<WordData[]>([]);
  const [speechRound, setSpeechRound] = useState(1);
  const [showSpeechRoundSummary, setShowSpeechRoundSummary] = useState(false);
  const [examAttempt, setExamAttempt] = useState(0);
  const [speechRoundDone, setSpeechRoundDone] = useState(false);

  const [studySession, setStudySession] = useState<StudySessionResponse | null>(null);
  // 会话延迟创建:点进单元不建会话,第一组学完才建(避免"点了就有数据"的幽灵会话)。
  // ref 保存避免 setState 异步导致同一次 saveGroupProgress 里拿不到刚建的会话。
  const sessionRef = useRef<StudySessionResponse | null>(null);
  // 本次坐下(sitting)累计:学过词数/对/错,每组结束回写会话
  const sessionWordsRef = useRef(0);
  const sessionCorrectRef = useRef(0);
  const sessionWrongRef = useRef(0);
  // 净活动计时(全站唯一口径):发呆/切屏整段不计,含判定前的 60 秒。
  // isIdle 同时驱动专注力提醒与在线状态,与计时同源不会打架。
  const { idle: isIdle, netSeconds, takeDelta: takeSessionDelta } = useNetActiveTime();
  // 专注力提醒:30秒无操作先轻提醒(底部胶囊),60秒(isIdle)升级全屏拦截+提示音
  const isNudge = useIdleDetector(30_000);

  // 实时课堂:心跳 + 切屏即时上报,老师端可看到在学/切出/走神状态
  usePresence({
    unitId: learningData?.unit_info.id,
    unitName: learningData?.unit_info.name,
    idle: isIdle,
    enabled: !!learningData,
  });

  const [showExitDialog, setShowExitDialog] = useState(false);

  // 组内进度存档 key。必须带用户 id:培训机构常见共用一台平板/电脑,
  // 只按 unitId 存档会让后一个学生捡到前一个学生的组进度和分类结果(串档)。
  const progressKey = unitId ? `classify_progress_${localProgressUid()}_${unitId}${groupKeySuffix}` : '';
  // 今天已学完的组(刷新/重进后结算页、学习报告、作业交卷仍按整单元算,见 utils/classifyDoneGroups)。
  // 复习/错题(unit 0)每次词表不同,不存
  const doneGroupsKey = unitId && unitId !== '0'
    ? doneGroupsKeyOf(localProgressUid(), unitId, groupKeySuffix) : '';
  // 用时也要接上: netSeconds() 每次进页面从 0 起算。
  // 今天这个单元累计 = priorSecondsRef + netSeconds();当前组用时 = netSeconds() - groupStartNetRef
  const priorSecondsRef = useRef(0);   // 进页面前已学的时间(恢复的组 + 当前组刷新前那段)
  const groupStartNetRef = useRef(0);  // 当前组开始时的 netSeconds()(刷新续上时可为负)
  const unitSeconds = useCallback(() => priorSecondsRef.current + netSeconds(), [netSeconds]);

  // 保存组内进度到 localStorage（仅数据加载后生效）
  // 连同 classifyResults / dictationResults 一起存，恢复时能精确回到上次的阶段
  // familiarSubmitted 也要存:各轮已实时上报过正确记录的词,刷新丢了这个集合
  // 组末 saveGroupProgress 会把它们再报一遍(正确记录重复计)
  const saveLocalProgress = useCallback(() => {
    if (!progressKey || phase === 'summary' || !learningData) return;
    localStorage.setItem(progressKey, JSON.stringify({
      groupIndex: currentGroupIndex,
      phase,
      classifyResults: Array.from(classifyResults.entries()),
      dictationResults,
      dictationSource,
      recapRetryWords,
      familiarSubmitted: Array.from(familiarSubmittedRef.current),
      timestamp: Date.now(),
    }));
  }, [progressKey, currentGroupIndex, phase, classifyResults, dictationResults, dictationSource, recapRetryWords, learningData]);

  // phase / groupIndex / 阶段产出数据 变化时自动保存
  useEffect(() => {
    saveLocalProgress();
  }, [phase, currentGroupIndex, classifyResults, dictationResults, saveLocalProgress]);

  // 清除存档（一组完成或全部完成时);连同分类阶段的轮次断点档(_g*_round)一起扫掉
  const clearLocalProgress = useCallback(() => {
    if (!progressKey) return;
    localStorage.removeItem(progressKey);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`${progressKey}_g`)) localStorage.removeItem(k);
    }
  }, [progressKey]);

  // 从 learningData 派生分组（不存储在 state 中）
  const groups = useMemo(
    () => learningData ? splitIntoGroups(learningData.words, learningData.unit_info.grade_level, learningData.unit_info.group_size) : [],
    [learningData]
  );
  const currentGroupWords = groups[currentGroupIndex] || [];
  const totalGroups = groups.length;
  const isLastGroup = currentGroupIndex >= totalGroups - 1;
  const initRef = useRef(false);

  // 退出补尾巴:最后一次提交之后到离开页面这段净活动时长,原先整段丢失
  // (学生学到半组退出很常见)。走纯时长端点,不产生学习记录。
  const takeDeltaRef = useRef(takeSessionDelta);
  takeDeltaRef.current = takeSessionDelta;
  useEffect(() => () => {
    const tail = takeDeltaRef.current();
    if (tail > 0) reportStudyTime(tail).catch(() => {});
  }, []);

  useEffect(() => {
    if (unitId && !initRef.current) {
      initRef.current = true;
      initLearning(parseInt(unitId));
    }
  }, [unitId]);

  const initLearning = async (id: number) => {
    try {
      setLoading(true);

      const isReviewPractice = sessionStorage.getItem('is_review_practice') === 'true';
      // 双重判断：标志位 OR (unit_id=0 且有错题词数据)
      const isMistakePractice = sessionStorage.getItem('is_mistake_practice') === 'true'
        || (id === 0 && !!sessionStorage.getItem('mistake_practice_words'));
      if (isReviewPractice) isReviewRef.current = true;

      let data: StartLearningResponse;

      if ((isReviewPractice || isMistakePractice) && id === 0) {
        // 复习模式或错题模式：从 sessionStorage 读取单词
        const storageKey = isReviewPractice ? 'review_practice_words' : 'mistake_practice_words';
        const label = isReviewPractice ? '记忆曲线复习' : '错题练习';
        const wordsJson = sessionStorage.getItem(storageKey);

        sessionStorage.removeItem('is_review_practice');
        sessionStorage.removeItem('is_mistake_practice');

        if (!wordsJson) {
          setError(`${label}数据丢失，请返回重试`);
          setLoading(false);
          return;
        }

        const words = JSON.parse(wordsJson);
        // 注意:不在开练时预置档位。复习答对才升一档(saveGroupProgress 里 promoteReviewWord),
        // 答错跌回薄弱(demoteReviewWords)。逐级晋级 薄弱→一般→熟练→毕业。
        data = {
          has_existing_progress: false,
          current_word_index: 0,
          completed_words: 0,
          total_words: words.length,
          progress_percentage: 0,
          message: label,
          unit_info: {
            id: 0,
            unit_number: 0,
            name: label,
            description: null,
            book_id: 0,
            grade_level: null,
            group_size: 0,
          },
          words,
        };
      } else {
        data = await startLearning({ unit_id: id, learning_mode: 'classify', group_index: hwGroupIndex });
      }

      if (!data.words || data.words.length === 0) {
        setError('该单元没有单词');
        setLoading(false);
        return;
      }

      setLearningData(data);

      // 检查 localStorage 是否有组内进度存档(key 带用户 id,共用设备不串档)
      const savedKey = `classify_progress_${localProgressUid()}_${id}${groupKeySuffix}`;
      const savedJson = localStorage.getItem(savedKey);
      // 顺带清掉旧版无用户 id 的存档,避免共用设备上残留的别人进度被将来误用
      localStorage.removeItem(`classify_progress_${id}`);
      let resumedFromLocal = false;
      // 下面两条分支最终落到哪一组、哪个阶段(恢复「今天已学完的组」要用)
      let startIdx = 0;
      let startPhase: Phase = 'classify';

      if (savedJson) {
        try {
          const saved = JSON.parse(savedJson);
          // 存档不超过24小时才恢复
          if (saved.timestamp && Date.now() - saved.timestamp < 24 * 3600 * 1000) {
            const groupSize = getGroupSize(data.unit_info.grade_level, data.unit_info.group_size);
            const totalGroups = Math.ceil(data.words.length / groupSize);
            if (saved.groupIndex < totalGroups) {
              setCurrentGroupIndex(saved.groupIndex);
              startIdx = saved.groupIndex;

              // 恢复分类结果（若有）
              const savedClassify: Array<[number, WordCategory]> =
                Array.isArray(saved.classifyResults) ? saved.classifyResults : [];
              if (savedClassify.length > 0) {
                setClassifyResults(new Map(savedClassify));
              }
              if (Array.isArray(saved.dictationResults) && saved.dictationResults.length > 0) {
                setDictationResults(saved.dictationResults);
              }
              // 恢复"已实时上报正确记录"的词集,组末提交跳过它们防重复计
              if (Array.isArray(saved.familiarSubmitted)) {
                familiarSubmittedRef.current = new Set(saved.familiarSubmitted);
              }

              // 按存档阶段恢复；classify 阶段内部进度未持久化，所以回到 classify 从头
              // dictation / exam / unitRecap 依赖分类阶段的产出，能续上的前提是
              // 存档里的 classifyResults 已覆盖「当前组」的全部单词。
              // 否则（例如学生只误触进出、分类还没做完就退出）强制回落到 classify，
              // 避免出现「还没分类就直接进听写」。
              const validPhases: Phase[] = ['classify', 'match', 'dictation', 'exam', 'unitRecap'];
              let restored: Phase = validPhases.includes(saved.phase) ? saved.phase : 'classify';
              if (restored !== 'classify') {
                // 计算当前组应有的单词 id，校验分类是否完整
                const groupWords = data.words.slice(
                  saved.groupIndex * groupSize,
                  (saved.groupIndex + 1) * groupSize
                );
                const classifiedIds = new Set(savedClassify.map(([id]) => id));
                const classifyComplete =
                  groupWords.length > 0 && groupWords.every(w => classifiedIds.has(w.id));
                if (!classifyComplete) {
                  restored = 'classify';
                }
              }
              setPhase(restored);
              startPhase = restored;
              if (saved.dictationSource === 'recap' || saved.dictationSource === 'normal') {
                setDictationSource(saved.dictationSource);
              }
              if (Array.isArray(saved.recapRetryWords) && saved.recapRetryWords.length > 0) {
                setRecapRetryWords(saved.recapRetryWords);
              }
              resumedFromLocal = true;
            }
          }
        } catch { /* ignore */ }
      }

      if (!resumedFromLocal) {
        // 根据后端返回的进度计算起始组
        if (data.has_existing_progress && data.current_word_index > 0) {
          const groupSize = getGroupSize(data.unit_info.grade_level, data.unit_info.group_size);
          const resumeGroup = Math.floor((data.current_word_index + 1) / groupSize);
          const totalGroups = Math.ceil(data.words.length / groupSize);
          const startGroup = Math.min(resumeGroup, totalGroups - 1);
          setCurrentGroupIndex(startGroup);
          startIdx = startGroup;
          // 明确告知续学位置:上次背到哪一组学生自己记不住,
          // 直接跳到第3组又会让人怀疑"前两组白背了/系统串了"
          if (startGroup > 0) {
            toast.info(`接着上次继续:第 ${startGroup + 1}/${totalGroups} 组`);
          }
        } else {
          setCurrentGroupIndex(0);
        }
      }

      // 接上今天已学完的组: 组结果原先只在内存里,刷新/重进后结算页、学习报告、作业交卷
      // 都只算最后进页面之后的那几组(实案: 61 词学完 4 组,报告只剩最后一组 1 个词)
      if (doneGroupsKey) {
        const today = localDay();
        pruneStaleDoneGroups(today);
        const groupsNow = splitIntoGroups(data.words, data.unit_info.grade_level, data.unit_info.group_size);
        const picked = pickRestorableGroups(
          loadDoneGroups(doneGroupsKey), groupsNow.map(g => g.map(w => w.id)), startIdx, today,
        );
        // 恢复到过关检测/单元复习 = 当前组听写已交,它刷新前用掉的时间也要接上
        const carry = startPhase === 'exam' || startPhase === 'unitRecap' ? entrySeconds(picked.current) : 0;
        setAllGroupResults(picked.groups.map(e => ({
          classifyResults: new Map(e.classifyResults),
          dictationResults: e.dictationResults,
          words: groupsNow[e.groupIndex],
        })));
        priorSecondsRef.current = picked.seconds + carry;
        groupStartNetRef.current = -carry;
      }

      // 学习会话改为延迟创建:第一组真正学完时(saveGroupProgress)才建。
      // 之前在这里一进页面就 createStudySession,学生"点了单元没学"也会留下
      // 0词0秒的空会话,教师端每日学习内容就会出现幽灵单元(实测一天82%是空会话)。
    } catch (e: any) {
      const status = e?.response?.status;
      // detail 优先取 response,取不到退回 message:progress.ts 拦截器会把后端
      // detail 写进 message,不能只依赖 response 存在(曾因拦截器偷换对象而失效)
      // detail 可能是 {code, message}(书被删了 / 签到),getErrorMessage 两种都认
      const detail = getErrorMessage(e, '');
      if (detail.includes('签到')) {
        // 未签到(后端 403 兜底):显示签到引导页,不算错误
        setNeedCheckin(true);
      } else if ((status === 403 || status === 404) && detail) {
        // 其他 403(如"单元未分配")/ 404(书被删了)给真实原因,别让学生看"加载失败"干着急
        setError(detail);
      } else {
        console.error('初始化学习失败:', e);
        setError('加载失败，请重试');
      }
    } finally {
      setLoading(false);
    }
  };

  // 一键签到并原地重试进入学习(签到仍是显式动作,教师端签到名单照常有记录)
  const handleCheckinAndStart = async () => {
    if (checkinBusy) return;
    setCheckinBusy(true);
    try {
      await apiClient.post('/student/checkin', {});
      setNeedCheckin(false);
      setLoading(true);
      if (unitId) await initLearning(parseInt(unitId));
    } catch (err) {
      console.error('签到失败:', err);
      toast('签到失败,请返回首页重试', 'error');
    } finally {
      setCheckinBusy(false);
    }
  };

  // 音频播放：使用改进的 hook（预加载、缓存、重试、fallback）
  const { playAudio, playAudioLoop, stopAudio } = useAudio();

  const playAudioSlow = useCallback((word: string, wordId?: number) => {
    playAudio(word, 0.75, wordId);
  }, [playAudio]);

  // 进入新一组时预加载该组所有单词的发音
  useEffect(() => {
    if (currentGroupWords.length > 0) {
      preloadAudio(currentGroupWords.map(w => ({ word: w.word, id: w.id })));
    }
  }, [currentGroupWords]);


  // 实时提交错题到后端（不等整组结束）
  const submitMistakesRealtime = useCallback((records: WordAnswerCreate[]) => {
    const wrongRecords = records.filter(r => !r.is_correct);
    if (wrongRecords.length === 0 || !unitId) return;
    // 复习模式：答错的词直接跌回「薄弱」档,重新一档档往上爬;逐级晋级 薄弱→一般→熟练→毕业
    if (isReviewRef.current) {
      demoteReviewWords(wrongRecords.map(r => r.word_id));
    }
    // 填入实际用时(净活动时长均摊,不含发呆/切屏;逐题 time_spent 只用于
    // 教师端时间线回铺与质量分,日历时长走 session_seconds)
    const elapsed = Math.round((netSeconds() * 1000) / wrongRecords.length);
    // 听写带了这个词真实用时的就用真的(不然老师看到的每个词都一样长),其余照旧均摊
    const withTime = wrongRecords.map(r => ({ ...r, time_spent: r.time_spent > 0 ? r.time_spent : elapsed }));
    // 复习/错题模式(unit 0):/student/records 会因"单元ID 0 不存在"404,记录全丢。
    // 走专用 review-records 接口(不需要 unit_id,mastery/日历照常更新)。
    if (parseInt(unitId) === 0) {
      submitReviewRecords(withTime, takeSessionDelta()).catch(() => {});
      return;
    }
    createLearningRecords({
      unit_id: parseInt(unitId),
      learning_mode: withTime[0].learning_mode,
      records: withTime,
      session_seconds: takeSessionDelta(),  // 日历时长用净活动增量,不受逐题 time_spent 影响
    }).catch(() => {});
  }, [unitId, netSeconds, takeSessionDelta]);

  // 分类各轮标"熟悉"的正确记录实时提交(教师端实时课堂词数用);
  // 复习分档升级仍在组末 saveGroupProgress 统一做,这里只落记录
  const submitCorrectRealtime = useCallback((records: WordAnswerCreate[]) => {
    if (records.length === 0 || !unitId) return;
    const elapsed = Math.round((netSeconds() * 1000) / Math.max(records.length, 1));
    const withTime = records.map(r => ({ ...r, time_spent: elapsed }));
    if (parseInt(unitId) === 0) {
      submitReviewRecords(withTime, takeSessionDelta()).catch(() => {});
      return;
    }
    createLearningRecords({
      unit_id: parseInt(unitId),
      learning_mode: 'classify',
      records: withTime,
      session_seconds: takeSessionDelta(),
    }).catch(() => {});
  }, [unitId, netSeconds, takeSessionDelta]);

  // 阶段1完成：分类结束 → 跳过语音校验 → 连连看(一组不到 3 个词不玩)→ 听写
  const handleClassifyComplete = (results: Map<number, WordCategory>) => {
    setClassifyResults(results);
    setPhase(shouldPlayMatch(currentGroupWords.length) ? 'match' : 'dictation');
  };

  // 连连看连完 → 听写
  const handleMatchComplete = useCallback(() => {
    setPhase('dictation');
  }, []);

  const handleSpeechVerifyNext = () => {
    goToNextSpeechWord();
  };

  const handleSpeechSkip = () => {
    const currentWord = speechRoundWords[speechVerifyIndex];
    if (currentWord) {
      setSpeechSkippedWords(prev => [...prev, currentWord]);
    }
    goToNextSpeechWord();
  };

  const goToNextSpeechWord = () => {
    if (speechVerifyIndex + 1 < speechRoundWords.length) {
      setSpeechVerifyIndex(speechVerifyIndex + 1);
    } else {
      setSpeechRoundDone(true);
    }
  };

  useEffect(() => {
    if (!speechRoundDone || phase !== 'speechVerify') return;
    setSpeechRoundDone(false);

    // 全部通过 → 直接进入听写
    if (speechSkippedWords.length === 0) {
      setPhase('dictation');
      return;
    }

    // 有跳过的 → 显示轮次总结，让用户选择
    setShowSpeechRoundSummary(true);
  }, [speechRoundDone, phase, speechSkippedWords]);

  // 用户选择「重读」
  const handleSpeechRetry = () => {
    setSpeechRound(prev => prev + 1);
    setSpeechRoundWords([...speechSkippedWords]);
    setSpeechSkippedWords([]);
    setSpeechVerifyIndex(0);
    setShowSpeechRoundSummary(false);
  };

  // 用户选择「跳过语音，进入听写」
  const handleSkipSpeechPhase = () => {
    setShowSpeechRoundSummary(false);
    setPhase('dictation');
  };

  // 听写时卡住的词报给老师(每日数据「卡住」列);失败进本地队列补交,不挡学习
  const handleDictationStuck = useCallback((info: { wordId: number; ms: number; outcome: 'correct' | 'wrong' | 'gave_up' }) => {
    const uid = parseInt(unitId || '0');
    reportStuckWord({ word_id: info.wordId, unit_id: uid || undefined, ms: info.ms, outcome: info.outcome }).catch(() => {});
  }, [unitId]);

  // 听写完成 → 来自 recap 的二次听写直接进 summary, 否则进过关检测
  const handleDictationComplete = (results: DictationResult[]) => {
    const mistakes = results.filter(r => !r.isCorrect);
    const correct = results.filter(r => r.isCorrect);
    if (correct.length > 0) dispatchPetEvent('correct', { combo: correct.length });
    if (mistakes.length > 0) dispatchPetEvent('wrong');

    if (dictationSource === 'recap') {
      // recap 是单元复习内的自评再练, 不污染主流程统计/学习记录:
      // - 不 setDictationResults: 会用 M-个子集结果覆盖 last-group 的 N 个原结果,
      //   破坏 finalSummaryData 的准确率统计
      // - 不 submitMistakesRealtime: 这些 wrong 记录已在 normal dictation 中提交过,
      //   重复提交会让 word_mastery.wrong_count 和 review_stage 倒退翻倍
      // - 不 saveGroupProgress: 会重提 'familiar' 词的 classify correct 记录,
      //   并污染本组 records
      setPhase('summary');
      setDictationSource('normal');
      setRecapRetryWords(null);
      clearLocalProgress();
      return;
    }

    setDictationResults(results);
    // 本组听写首答已定,落本地:刷新/重进页面后结算页、学习报告、作业交卷仍按整单元算
    if (doneGroupsKey) {
      saveDoneGroups(doneGroupsKey, upsertDoneGroup(loadDoneGroups(doneGroupsKey), {
        groupIndex: currentGroupIndex,
        wordIds: currentGroupWords.map(w => w.id),
        dictationResults: results,
        classifyResults: Array.from(classifyResults.entries()),
        seconds: Math.max(0, netSeconds() - groupStartNetRef.current),
        day: localDay(),
      }));
    }
    submitMistakesRealtime(
      mistakes.map(r => ({ word_id: r.wordId, is_correct: false, time_spent: r.ms ?? 0, learning_mode: 'spelling' as string, user_answer: r.userInput || undefined }))
    );
    saveGroupProgress(results);
    setPhase('exam');
  };

  // 过关检测通过 → 最后一组进单元复习, 否则进组内总结
  const handleExamPass = (correct: number, total: number, scorePercent?: number, elapsedSeconds?: number) => {
    dispatchPetEvent('complete');
    // 上报小组过关检测成绩(仅正常学习流程:排除复习/错题练习;unitId=0 是错题练习)
    const isMistake = !unitId || unitId === '0';
    if (!isReviewRef.current && !isMistake && total > 0) {
      submitGroupExamRecord({
        unit_id: parseInt(unitId),
        group_index: currentGroupIndex,
        correct_count: correct,
        total_questions: total,
        score: scorePercent ?? Math.round((correct / total) * 100),
        time_spent: elapsedSeconds ?? 0,
      }).catch(() => {});  // 失败静默,不挡学习流程
    }
    // 组存档的用时补上过关检测这段(听写交卷时先记过一次)
    if (doneGroupsKey) {
      const list = loadDoneGroups(doneGroupsKey);
      const mine = list.find(e => e.groupIndex === currentGroupIndex);
      if (mine) {
        saveDoneGroups(doneGroupsKey, upsertDoneGroup(list, {
          ...mine, seconds: Math.max(0, netSeconds() - groupStartNetRef.current),
        }));
      }
    }
    if (isLastGroup) {
      setPhase('unitRecap');
      // 不 clearLocalProgress, 让 unitRecap 也能恢复
    } else {
      setPhase('summary');
      clearLocalProgress();
    }
  };

  // 每考完一次都报给小鹰老师(过了没过都报): 过关线按「当天第一次」的分数定,
  // 今天派的作业这几组都过了就在服务器那边标完成(不等整单元交卷)。复习/错题(unit 0)不报
  const handleExamFinish = useCallback((scorePercent: number) => {
    const uid = parseInt(unitId || '0');
    if (!uid || isReviewRef.current) return;
    autopilotApi.attempt({
      unit_id: uid,
      word_ids: currentGroupWords.map(w => w.id),
      score: scorePercent,
    }).then(r => {
      if (r?.coin_awarded) toast.success('🪙 今天的任务全部完成,金币 +1!');
    }).catch(() => {});  // 失败进本地队列,联网后补交;不挡学习
  }, [unitId, currentGroupWords]);

  // 过关检测重考
  const handleExamRetry = () => {
    setExamAttempt(a => a + 1);
    setPhase('exam');
  };

  // 过关检测重学 → 回到分类
  const handleExamRelearn = () => {
    setPhase('classify');
  };

  // 保存当前组的进度到后端
  const saveGroupProgress = async (dictResults: DictationResult[]) => {
    if (!learningData || !unitId) return;

    // 净活动时长(已扣发呆/切屏),同时用于会话回写与逐题均摊
    const totalTime = netSeconds();
    const avgTime = Math.round(totalTime * 1000 / learningData.words.length);

    // 只提交正确记录（错题已在各阶段实时提交过，避免重复）
    const records: WordAnswerCreate[] = [];
    const dictMap = new Map(dictResults.map(r => [r.wordId, r]));
    const passedWordIds: number[] = [];  // 本组确实答对/已会的词,用于复习分档标熟练

    for (const w of currentGroupWords) {
      const category = classifyResults.get(w.id) || 'unknown';

      const dictResult = dictMap.get(w.id);
      if (dictResult?.isCorrect) {
        // 用这个词真实的用时;卡住过才拼对的带 stuck,后端把下次复习排到明天
        records.push({
          word_id: w.id, is_correct: true, time_spent: dictResult.ms ?? avgTime, learning_mode: 'spelling',
          ...(dictResult.stuck ? { stuck: true } : {}),
        });
        passedWordIds.push(w.id);
      }

      if (category === 'familiar' && !dictResult) {
        // 分类轮末已实时提交过的熟悉词不再重复落记录(防 word_mastery/日历双计),
        // 但仍计入 passedWordIds 参与复习分档升级
        if (!familiarSubmittedRef.current.has(w.id)) {
          records.push({ word_id: w.id, is_correct: true, time_spent: avgTime, learning_mode: 'classify' });
        }
        passedWordIds.push(w.id);
      }
    }
    // 本组结束,清空已提交集合供下一组使用
    familiarSubmittedRef.current = new Set();

    // 复习模式:本组答对/已会的词逐级升一档(薄弱→一般→熟练→毕业)。
    // 答错的词已在 submitMistakesRealtime 里 demoteReviewWords 跌回薄弱,不会被这里覆盖升级。
    if (isReviewRef.current) {
      promoteReviewWords(passedWordIds, 0);
    }

    try {
      // 复习/错题模式(unit 0):走专用 review-records(unit_id=0 会 404,存档全丢)
      let resp: any;
      if (parseInt(unitId) === 0) {
        resp = await submitReviewRecords(records, takeSessionDelta());
      } else {
        resp = await createLearningRecords({
          unit_id: parseInt(unitId),
          learning_mode: 'classify',
          records,
          session_seconds: takeSessionDelta(),  // 日历时长用净活动增量,不受逐题 time_spent 影响
        });
      }
      // 后端在提交时顺带做了成就检查,有新解锁就弹窗
      if (resp?.new_achievements?.length) {
        setNewAchievements(resp.new_achievements);
      }
    } catch (e) {
      console.error('提交学习记录失败:', e);
    }

    // 计算当前组在全局的最后一个单词索引
    let globalEndIndex = 0;
    for (let i = 0; i <= currentGroupIndex; i++) {
      globalEndIndex += groups[i].length;
    }

    // 更新进度(复习/错题模式 unit 0 没有单元进度,跳过,否则 404)。
    // 按组作业也跳过:这里的游标是组内下标,写进整单元进度会把「学完一组」记成学完整单元
    if (parseInt(unitId) !== 0 && !hwGroupIndex) {
      try {
        await updateProgress({
          unit_id: parseInt(unitId),
          learning_mode: 'classify',
          current_word_index: globalEndIndex - 1,
          is_completed: isLastGroup,
        });
      } catch (e) {
        console.error('更新进度失败:', e);
      }
    }

    // 每组结束都回写会话(不再只等最后一组):本次坐下的累计词数/对错/净时长。
    // 会话在第一组学完时才创建 → 点了单元没学不会留下空会话;
    // 中途退出也有真实 words_studied/time_spent,教师端内容明细与时长不再缺数。
    const uid = parseInt(unitId);
    if (uid !== 0 && !isReviewRef.current) {
      sessionWordsRef.current += currentGroupWords.length;
      sessionCorrectRef.current += passedWordIds.length;
      sessionWrongRef.current += currentGroupWords.length - passedWordIds.length;
      try {
        if (!sessionRef.current) {
          sessionRef.current = await createStudySession({
            unit_id: uid,
            learning_mode: 'classify',
            total_words: learningData.words.length,
          });
          setStudySession(sessionRef.current);
        }
        await updateStudySession(sessionRef.current.id, {
          // 只写本次坐下的真实累计。勿写整单元词数:分多次学完时最后一次会把
          // 前几次坐下的词重复计入,教师端按会话求和就虚高(实测一天120对超标)。
          // 轮数判定已改为后端按「单元累计词数 ÷ 单元词数」计算,不依赖单会话满额。
          completed_words: sessionWordsRef.current,
          correct_count: sessionCorrectRef.current,
          wrong_count: sessionWrongRef.current,
          total_time: totalTime,
        });
      } catch (e) {
        console.error('更新会话失败:', e);
      }
    }
  };

  // 进入下一组
  const handleNextGroup = () => {
    // 保存当前组结果
    setAllGroupResults(prev => [
      ...prev,
      {
        classifyResults,
        dictationResults,
        words: currentGroupWords,
      },
    ]);

    // 重置当前组的阶段状态
    groupStartNetRef.current = netSeconds();
    setCurrentGroupIndex(prev => prev + 1);
    setPhase('classify');
    setClassifyResults(new Map());
    setDictationResults([]);
    setSpeechVerifyIndex(0);
    setSpeechRoundWords([]);
    setSpeechSkippedWords([]);
    setSpeechRound(1);
    setSpeechRoundDone(false);
    setShowSpeechRoundSummary(false);
  };

  const handleBack = () => {
    if (phase === 'summary' && isLastGroup) {
      clearLocalProgress();
      goBack();
    } else {
      saveLocalProgress();
      setShowExitDialog(true);
    }
  };

  /** 汇总所有组结果（含当前组），用于最终总结页 */
  const buildAllResults = useCallback((): GroupResult[] => [
    ...allGroupResults,
    { classifyResults, dictationResults, words: currentGroupWords },
  ], [allGroupResults, classifyResults, dictationResults, currentGroupWords]);

  // 最终总结页的汇总数据
  const finalSummaryData = useMemo(() => {
    if (phase !== 'summary' || !isLastGroup) return null;
    const all = buildAllResults();
    return {
      allDictation: all.flatMap(gr => gr.dictationResults),
      totalWords: all.reduce((sum, gr) => sum + gr.words.length, 0),
    };
  }, [phase, isLastGroup, buildAllResults]);

  // 学习报告(给家长的分享图)。点按钮那一刻定格数据,弹层开着时不跟着状态变
  const [report, setReport] = useState<LearningReport | null>(null);
  // 今日学习报告(一天一张,含今天全部任务): 进结算页、交完作业各查一次,今天全做完才给入口
  const [todayReport, setTodayReport] = useState<TodayReportData | null>(null);
  const [showTodayReport, setShowTodayReport] = useState(false);
  const openTodayReport = useCallback(() => setShowTodayReport(true), []);
  const closeTodayReport = useCallback(() => setShowTodayReport(false), []);
  const closeReport = useCallback(() => setReport(null), []);

  // 学习报告也要先做完老师今天布置的任务(用户 10-22),判据与今日学习报告同一份数据(utils/todayReport)。
  // 进结算页查一次;作业交卷后再查一次(这份可能就是最后一份)。连发时只认最后一次请求的结果
  // na = 不是学生(老师备课进来,接口 403): 没有「老师布置的任务」这回事,不拦
  const [todayReportStatus, setTodayReportStatus] = useState<'idle' | 'loading' | 'ok' | 'error' | 'na'>('idle');
  const [submittingHomework, setSubmittingHomework] = useState(false);
  const todayReportSeq = useRef(0);
  const refreshTodayReport = useCallback(() => {
    const seq = ++todayReportSeq.current;
    setTodayReportStatus('loading');
    getTodayReport()
      .then(d => {
        if (seq !== todayReportSeq.current) return;
        setTodayReport(d);
        setTodayReportStatus('ok');
      })
      .catch(err => {
        if (seq !== todayReportSeq.current) return;
        setTodayReportStatus(err?.response?.status === 403 ? 'na' : 'error');
      });
  }, []);
  const inSummary = phase === 'summary';
  useEffect(() => {
    if (inSummary) refreshTodayReport();
  }, [inSummary, currentGroupIndex, refreshTodayReport]);
  const reportGate = todayReportStatus === 'na'
    ? { open: true, left: 0 }
    : todayReport ? learningReportGate(todayReport) : null;
  const reportLocked: ReportLocked | null = (() => {
    if (reportGate?.open) return null;
    if (submittingHomework) return { text: '正在交卷,稍等一下…' };
    // 交完卷正在重查时,手里那份还是交卷前的(差 1 份),先别说「没做完」
    if (todayReportStatus === 'loading') return { text: '正在查今天的任务…' };
    if (reportGate) {
      return {
        text: `老师今天布置的任务还有 ${reportGate.left} 份没做完,全部做完才能生成学习报告。`,
        onRetry: refreshTodayReport,
      };
    }
    if (todayReportStatus === 'error') {
      return { text: '没查到今天的任务做没做完,学习报告暂时生成不了。', onRetry: refreshTodayReport };
    }
    return { text: '正在查今天的任务…' };
  })();
  const openReport = useCallback(() => {
    if (!learningData) return;
    const all = buildAllResults();
    // 学了哪几组: allGroupResults 含今天刷新/重进前学完的组(classifyDoneGroups 恢复);
    // 前几天学的、或换设备学的组不在里面,报告也不算它们
    const firstGroup = Math.max(0, currentGroupIndex - allGroupResults.length);
    let progressText: string | null = null;
    if (totalGroups > 1) {
      if (isLastGroup && firstGroup === 0) progressText = `${totalGroups} 组全部学完`;
      else if (firstGroup === currentGroupIndex) progressText = `第 ${currentGroupIndex + 1}/${totalGroups} 组`;
      else progressText = `第 ${firstGroup + 1}–${currentGroupIndex + 1} 组(共 ${totalGroups} 组)`;
    }
    let childName = '';
    try {
      // 姓名优先,没填姓名用用户名,带数字的用户名(常是手机号)不用 —— 图会发到群里
      childName = reportChildName(JSON.parse(localStorage.getItem('user') || 'null'));
    } catch { /* 取不到就不写名字 */ }
    setReport(buildLearningReport({
      childName,
      bookName: learningData.unit_info.book_name,
      unitName: learningData.unit_info.name,
      progressText,
      words: all.flatMap(gr => gr.words.map(w => ({ id: w.id, word: w.word, meaning: w.meaning }))),
      dictation: all.flatMap(gr => gr.dictationResults),
      elapsedSeconds: unitSeconds(),
    }));
  }, [learningData, buildAllResults, currentGroupIndex, allGroupResults.length, totalGroups, isLastGroup, unitSeconds]);

  // 进入 finalSummary 时给宠物发粮（每个会话仅一次）
  const foodEarnedRef = useRef(false);
  useEffect(() => {
    if (!finalSummaryData || foodEarnedRef.current) return;
    foodEarnedRef.current = true;
    // 整单元结算了,今天的组存档用完(再学一遍从第 1 组算起)
    clearDoneGroups(doneGroupsKey);
    const correct = finalSummaryData.allDictation.filter(r => r.isCorrect).length;
    const total = Math.max(finalSummaryData.totalWords, 1);
    earnFood({ score: correct, total, mode: 'classify' })
      .then(() => {
        dispatchPetEvent('complete');
      })
      .catch(err => {
        console.error('赚粮失败:', err);
        foodEarnedRef.current = false;
      });

    // 作业模式:学完整单元自动交卷(听写正确率作为百分制得分)。
    // 交卷目标:导航带来的 assignmentId 优先,否则用本单元查到的待办任务——
    // 学生自己点进单元学完,任务同样算完成
    const submitId = homeworkAssignmentId ?? unitTask?.id ?? null;
    if (submitId) {
      setSubmittingHomework(true);
      submitHomeworkAttempt(submitId, {
        score: Math.round((correct / total) * 100),
        // 作业耗时同样用净活动时长:此前是墙上时钟,发呆两小时也照记
        time_spent: Math.max(1, unitSeconds()),
        correct_count: correct,
        wrong_count: total - correct,
        total_words: total,
      })
        .then(r => {
          if (r.is_passed) {
            setTaskDone(true);  // 横幅变绿打勾后淡出
          }
          toast.success(r.is_passed
            ? `🎉 作业达标!得分 ${r.score}`
            : `作业已提交,得分 ${r.score}(目标未达,还可再试 ${r.remaining_attempts} 次)`);
          if (r.coin_awarded) {
            setTimeout(() => toast.success('🪙 今天的任务全部完成,金币 +1!'), 900);
          } else if (r.is_passed && r.coin_hint?.message) {
            // 达标但没发币:主动说清为什么,免得又变成一次"是不是漏发了"的询问
            const msg = r.coin_hint.message;
            setTimeout(() => toast(`🪙 ${msg}`, 'info'), 900);
          }
        })
        .catch(err => {
          console.error('提交作业成绩失败:', err);
          // 网络/服务器故障:成绩已进本地补交队列,联网后自动送达,给孩子吃个定心丸
          if (!err?.response || err.response.status >= 500) {
            toast.success('📡 网络不稳,成绩已保存,恢复后会自动提交');
          }
        })
        .finally(() => {
          setSubmittingHomework(false);
          // 这份可能是今天最后一份: 交完再查一次,全做完了学习报告和「今日学习报告」才放出来
          refreshTodayReport();
        });
    }
  }, [finalSummaryData]);

  // ── 学习舞台外壳 ─────────────────────────────────────────────
  // 顶栏 ✕ / 在哪一单元第几组 / 第几个 + 步骤条 + 作业一行;下面放当前这一步(分类 / 听写 / 过关 / 复习 / 小结)

  const exitBlocked = showExitDialog;
  // 退出确认开着时,别的键都不给下面的题(数字键会把词分掉、回车会交卷);Esc 和 Tab 照常给弹层
  useEffect(() => {
    if (!exitBlocked) return;
    const swallow = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') return;
      e.stopPropagation();
    };
    window.addEventListener('keydown', swallow, true);
    return () => window.removeEventListener('keydown', swallow, true);
  }, [exitBlocked]);

  // Esc = 左上角 ✕(先问一句)。别的弹层(学习报告 / 成绩图 / 拍照)自己管 Esc,
  // 等它们处理完再看(它们的监听比这里晚挂,先到这里也要让一下)
  const handleBackRef = useRef(handleBack);
  useEffect(() => { handleBackRef.current = handleBack; });
  const escAllowed = !loading && !needCheckin && !error && !!learningData && phase !== 'summary'
    && !showExitDialog && !report && !showTodayReport && !newAchievements && !isIdle;
  useEffect(() => {
    if (!escAllowed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat || e.isComposing) return;
      window.setTimeout(() => {
        if (e.defaultPrevented) return;
        if (document.querySelector('[aria-modal="true"]')) return;
        handleBackRef.current();
      }, 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [escAllowed]);

  // 阶段组件报上来的「第几个」和这一步走了多少
  const [stageReport, setStageReport] = useState<StageReport>({});
  const stageCtx = useMemo(() => ({ report: setStageReport, rankBadge: <LiveRankBadge /> }), []);

  // 顶栏有多高(作业那一行有没有、会不会换行都不一定):给侧栏和听写那几步算「一屏放下」用
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [topEl, setTopEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!topEl || !root) return;
    const put = () => {
      const h = Math.ceil(topEl.getBoundingClientRect().height);
      root.style.setProperty('--cl-top', `${h}px`);
      root.style.setProperty('--eh-cs-top', `${h}px`);
      root.style.setProperty('--eh-cs-side-top', `${h + 4}px`);
    };
    put();
    const ro = new ResizeObserver(put);
    ro.observe(topEl);
    return () => ro.disconnect();
  }, [topEl]);

  const unitInfo = learningData?.unit_info;
  const bookShort = unitInfo?.book_name ? shortName({ name: unitInfo.book_name, grade_level: unitInfo.grade_level }).t : '';
  const unitName = unitInfo?.name || '分类记忆';
  const groupText = totalGroups > 1
    ? `· 第 ${currentGroupIndex + 1} 组(共 ${totalGroups} 组)`
    : hwGroupIndex ? `· 第 ${hwGroupIndex} 组` : '';
  const groupLabel = totalGroups > 1
    ? `第 ${currentGroupIndex + 1} 组 · ${currentGroupWords.length} 个词`
    : hwGroupIndex ? `第 ${hwGroupIndex} 组 · ${currentGroupWords.length} 个词` : `${currentGroupWords.length} 个词`;

  // 步骤条: 每一组 分类 → 连连看 → 听写 → 过关 →(最后一组多一步复习)→ 小结。
  // 语音校验算在分类里(现在是跳过的);一组不到 3 个词没有连连看那一格
  const hasMatch = shouldPlayMatch(currentGroupWords.length);
  const stepNames = [
    '分类', ...(hasMatch ? ['连连看'] : []), '听写', '过关', ...(isLastGroup ? ['复习'] : []), '小结',
  ];
  const stepNow = (() => {
    const at = (name: string) => Math.max(0, stepNames.indexOf(name));
    if (phase === 'classify' || phase === 'speechVerify') return 0;
    if (phase === 'match') return at('连连看');
    if (phase === 'dictation') return dictationSource === 'recap' ? at('复习') : at('听写');
    if (phase === 'exam') return at('过关');
    if (phase === 'unitRecap') return at('复习');
    return stepNames.length; // 小结: 全部走完
  })();

  // 进来之前的几种画面(加载 / 签到 / 出错)也用同一个舞台,只是顶栏没有步骤
  const shell = (body: ReactNode, opts?: { where?: string; narrow?: boolean }) => (
    <div className="eh-root eh-cl-root no-select">
      <div className={`eh-stage eh-cl-stage${opts?.narrow ? ' is-narrow' : ''}`}>
        <header className="eh-stage-top eh-cl-top">
          <div className="eh-line1">
            <button type="button" className="eh-icon-btn" aria-label="返回" onClick={() => goBack()}><EhIcon name="close" /></button>
            <div className="eh-where eh-cl-where"><span className="eh-cl-wherename">{opts?.where ?? '分类记忆'}</span></div>
            <div className="eh-count eh-num" aria-hidden="true" />
          </div>
        </header>
        {body}
      </div>
    </div>
  );

  if (loading) {
    return shell(
      <>
        <main className="eh-stage-body eh-cl-body" aria-busy="true" aria-label="正在准备单词">
          <div className="eh-qcard eh-cl-skelcard">
            <div className="eh-skel" style={{ height: 6 }} />
            <div className="eh-cl-skelrow">
              <div className="eh-skel eh-cl-skelpic" />
              <div className="eh-cl-skelcol">
                <div className="eh-skel" style={{ height: 46, width: '62%' }} />
                <div className="eh-skel" style={{ height: 18, width: '40%' }} />
                <div className="eh-skel" style={{ height: 22, width: '52%' }} />
                <div className="eh-skel" style={{ height: 40 }} />
              </div>
            </div>
          </div>
        </main>
        <div className="eh-stage-dock eh-cl-dock">
          <div className="eh-sort3 eh-cl-sort is-skel" aria-hidden="true">
            <span className="eh-skel" /><span className="eh-skel" /><span className="eh-skel" />
          </div>
        </div>
        {/* 电脑 ≥1100 才显示(eh.css): 侧栏的位置先占上 */}
        <aside className="eh-stage-side eh-cl-side" aria-hidden="true">
          <div className="eh-side-card eh-cl-skelside"><div className="eh-skel" style={{ height: 18, width: '58%' }} /><div className="eh-skel" style={{ height: 70 }} /></div>
          <div className="eh-side-card eh-cl-skelside"><div className="eh-skel" style={{ height: 18, width: '42%' }} /><div className="eh-skel" style={{ height: 96 }} /></div>
        </aside>
      </>,
    );
  }

  if (needCheckin) {
    return shell(
      <>
        <main className="eh-stage-body eh-cl-body eh-cl-statebody">
          <div className="eh-qcard eh-state eh-cl-state">
            <img src="/eh/art/checkin.webp" alt="" width={150} height={150} />
            <h1 className="eh-h2">今天还没签到</h1>
            <p>先签到再开始学习,老师那边就能看到你来了。</p>
          </div>
        </main>
        <div className="eh-stage-dock eh-cl-dock">
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={handleCheckinAndStart} disabled={checkinBusy} data-autofocus>
            {checkinBusy ? '签到中…' : '签到并开始学习'}
          </button>
          <button type="button" className="eh-btn eh-btn-text eh-block" onClick={() => goBack()}>返回</button>
        </div>
      </>,
      { narrow: true },
    );
  }

  if (error || !learningData) {
    const empty = error === '该单元没有单词';
    const network = !error || error === '加载失败，请重试';
    return shell(
      <>
        <main className="eh-stage-body eh-cl-body eh-cl-statebody">
          <div className="eh-qcard eh-state eh-cl-state" role="alert">
            <img src={empty ? '/eh/art/empty.webp' : '/eh/art/error.webp'} alt="" width={150} height={150} />
            <h1 className="eh-h2">{empty ? '这个单元还没有单词' : network ? '没连上,单词没取到' : '这个单元现在进不去'}</h1>
            <p>
              {empty
                ? '老师还没往这个单元里放词,先去学别的单元吧。'
                : network
                  ? '可能是网络不稳。学过的进度都还在,再试一次就好。'
                  : error}
            </p>
          </div>
        </main>
        <div className="eh-stage-dock eh-cl-dock">
          {network && unitId && (
            <button
              type="button"
              className="eh-btn eh-btn-primary eh-block eh-lg"
              onClick={() => { setError(''); setLoading(true); initLearning(parseInt(unitId)); }}
            >
              再试一次
            </button>
          )}
          <button type="button" className={network && unitId ? 'eh-btn eh-btn-text eh-block' : 'eh-btn eh-btn-primary eh-block eh-lg'} onClick={() => goBack()}>
            返回单元
          </button>
        </div>
      </>,
      { narrow: true },
    );
  }

  const currentSpeechWord = speechRoundWords[speechVerifyIndex];
  const stepFill = stageReport.progress == null ? null : Math.max(0.06, Math.min(1, stageReport.progress));
  const deadlineText = unitTask?.deadline
    ? new Date(unitTask.deadline).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
    : '';

  return (
    <ClassifyStageContext.Provider value={stageCtx}>
    <div ref={rootRef} className="eh-root eh-cl-root no-select">
      {/* 专注力提醒:30秒轻提醒 → 60秒全屏拦截(计时同步暂停);总结页不提醒 */}
      {phase !== 'summary' && <FocusReminder nudge={isNudge} block={isIdle} />}
      {/* 新解锁成就弹窗(后端随组末提交返回) */}
      {newAchievements && (
        <AchievementModal achievements={newAchievements} onClose={() => setNewAchievements(null)} />
      )}
      {/* 实时班级排名浮标(激励)。电脑上分类这一步把它放进右边侧栏,这里就不再浮一个 */}
      {!stageReport.ownsRank && <LiveRankBadge />}

      <div className="eh-stage eh-cl-stage">
        {!stageReport.hideTop && (
          <header ref={setTopEl} className="eh-stage-top eh-cl-top">
            <div className="eh-line1">
              <button type="button" className="eh-icon-btn" aria-label="退出(Esc)" onClick={handleBack}>
                <EhIcon name="close" />
              </button>
              <div className="eh-where eh-cl-where" title={`${bookShort ? `${bookShort} ` : ''}${unitName}${groupText ? ` ${groupText}` : ''}`}>
                <span className="eh-cl-wherename">{bookShort && <>{bookShort} </>}{unitName}</span>
                {groupText && <span className="eh-cl-wheregroup">{groupText}</span>}
              </div>
              <div className="eh-count eh-num" aria-live="off">{stageReport.count ?? ''}</div>
            </div>
            <div
              className="eh-steps eh-cl-steps"
              role="img"
              aria-label={`这一组${stepNames.length}步:${stepNames.join('、')},${stepNow < stepNames.length ? `现在在${stepNames[stepNow]}` : '都走完了'}`}
            >
              {stepNames.map((name, i) => {
                const done = i < stepNow;
                const now = i === stepNow;
                return (
                  <div key={name} className={`eh-s${done ? ' eh-done' : ''}${now ? ' eh-now' : ''}${now && stepFill == null ? ' is-open' : ''}`}>
                    <i><b style={now && stepFill != null ? { width: `${stepFill * 100}%` } : undefined} /></i>
                    <span>{name}</span>
                  </div>
                );
              })}
            </div>
            {/* 本单元任务:实时写目标,达标后变绿打勾再淡出 */}
            <AnimatePresence>
              {unitTask && !taskDone && (
                <motion.div
                  key="task"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, height: 0, marginTop: 0, paddingTop: 0, paddingBottom: 0 }}
                  className="eh-task-strip eh-cl-task"
                >
                  <span aria-hidden>📌</span>
                  <span className="eh-cl-tasktext">
                    <b>{unitTask.title}</b>
                    <span> · 目标 {unitTask.target_score} 分</span>
                    {unitTask.attempts_count > 0 && (
                      <span className="eh-cl-taskgap"> · 上次 {unitTask.best_score} 分,差 {Math.max(0, unitTask.target_score - unitTask.best_score)} 分</span>
                    )}
                    {deadlineText && <span> · 截止 {deadlineText}</span>}
                  </span>
                  {/* 必须学完**整个单元的每一组**才会交卷。只写"学完自动交卷"学生会以为做完当前这组就算完成
                      (实际发生过:单组过关拿了 80 分,以为达标了但任务还在) */}
                  <span className="eh-cl-taskrule">
                    {totalGroups > 1 ? `${totalGroups} 组都学完才交卷` : `学完自动交卷,到 ${unitTask.target_score} 分任务消除`}
                  </span>
                </motion.div>
              )}
              {unitTask && taskDone && (
                <motion.div
                  key="task-done"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, height: 0, marginTop: 0, paddingTop: 0, paddingBottom: 0 }}
                  transition={{ exit: { delay: 2.5 } }}
                  onAnimationComplete={() => setTimeout(() => setUnitTask(null), 2500)}
                  className="eh-task-strip eh-cl-task is-done"
                  role="status"
                >
                  <span aria-hidden>✅</span>
                  <span className="eh-cl-tasktext"><b>任务完成!</b> {unitTask.title}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </header>
        )}

        {/* 阶段1：分类 */}
        {phase === 'classify' && (
          <div key={`classify-${currentGroupIndex}`} className="eh-cl-phase">
            <ClassificationPhase
              words={currentGroupWords}
              groupLabel={groupLabel}
              persistKey={progressKey ? `${progressKey}_g${currentGroupIndex}_round` : undefined}
              onComplete={handleClassifyComplete}
              onRoundMistakes={(wordIds) => {
                submitMistakesRealtime(
                  wordIds.map(id => ({ word_id: id, is_correct: false, time_spent: 0, learning_mode: 'classify' }))
                );
              }}
              onRoundFamiliar={(wordIds) => {
                // 每轮标熟悉的词实时落正确记录:教师端实时课堂的"今日词数"
                // 才能组中就涨,不再等整组学完才批量跳变。
                // 记录进 familiarSubmittedRef,组末 saveGroupProgress 跳过防重复计。
                const fresh = wordIds.filter(id => !familiarSubmittedRef.current.has(id));
                if (fresh.length === 0) return;
                fresh.forEach(id => familiarSubmittedRef.current.add(id));
                // ref 变化不触发存档 effect,这里手动存一次,刷新后集合不回退
                saveLocalProgress();
                submitCorrectRealtime(
                  fresh.map(id => ({ word_id: id, is_correct: true, time_spent: 0, learning_mode: 'classify' }))
                );
              }}
              playAudio={playAudio}
              playAudioLoop={playAudioLoop}
              stopAudio={stopAudio}
              paused={isIdle}
            />
          </div>
        )}

        {/* 阶段2：语音校验(现在分类完直接进听写,这里留着兼容) */}
        {phase === 'speechVerify' && showSpeechRoundSummary && (
          <div key="speech-summary" className="eh-cl-phase">
            <main className="eh-stage-body eh-cl-body">
              <article className="eh-qcard eh-cl-round">
                <img src="/eh/art/result-retry.webp" alt="" width={120} height={120} className="eh-cl-tutart" />
                <h1 className="eh-h1">语音第 {speechRound} 轮完成</h1>
                <div className="eh-stat3 eh-cl-stat2">
                  <div className="eh-stat"><div className="eh-v eh-c-green">{speechRoundWords.length - speechSkippedWords.length}</div><div className="eh-k">读对了</div></div>
                  <div className="eh-stat"><div className="eh-v eh-c-coral">{speechSkippedWords.length}</div><div className="eh-k">要再读</div></div>
                </div>
                <p className="eh-muted eh-cl-roundnote">还有 {speechSkippedWords.length} 个词没读过关</p>
              </article>
            </main>
            <div className="eh-stage-dock eh-cl-dock">
              <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={handleSpeechRetry}>再读一遍这些词</button>
              <button type="button" className="eh-btn eh-btn-text eh-block" onClick={handleSkipSpeechPhase}>跳过,进入听写</button>
            </div>
          </div>
        )}
        {phase === 'speechVerify' && !showSpeechRoundSummary && currentSpeechWord && (
          <div key={`speech-${speechRound}-${currentSpeechWord.id}`} className="eh-cl-phase eh-cl-legacy">
            <p className="eh-cl-legacycount eh-num">
              {speechRound > 1 && <span className="eh-chip eh-orange">第 {speechRound} 轮</span>}
              {speechVerifyIndex + 1} / {speechRoundWords.length}
            </p>
            <SpeechVerifyCard
              key={`${speechRound}-${currentSpeechWord.id}`}
              word={currentSpeechWord}
              onNext={handleSpeechVerifyNext}
              onSkip={handleSpeechSkip}
              playAudio={playAudio}
            />
          </div>
        )}

        {/* 阶段2.5：连连看(英文和中文对上,再去听写) */}
        {phase === 'match' && (
          <div key={`match-${currentGroupIndex}`} className="eh-cl-phase">
            <MatchPhase
              words={currentGroupWords}
              onComplete={handleMatchComplete}
              playAudio={playAudio}
              bestKey={unitId && unitId !== '0'
                ? `eh_match_best_${localProgressUid()}_${unitId}${groupKeySuffix}_g${currentGroupIndex}` : undefined}
              paused={isIdle}
            />
          </div>
        )}

        {/* 阶段3：听写 */}
        {phase === 'dictation' && (
          <div key={`dictation-${currentGroupIndex}`} className="eh-cl-phase">
            <DictationPhase
              words={recapRetryWords ?? currentGroupWords}
              onComplete={handleDictationComplete}
              playAudioSlow={playAudioSlow}
              copyRequired={isReviewRef.current ? 1 : 3}
              onStuck={dictationSource === 'recap' ? undefined : handleDictationStuck}
            />
          </div>
        )}

        {/* 阶段4：过关检测 */}
        {phase === 'exam' && (
          <div key={`exam-${currentGroupIndex}`} className="eh-cl-phase">
            <GroupExamPhase
              key={`exam-${currentGroupIndex}-${examAttempt}`}
              words={currentGroupWords}
              onPass={handleExamPass}
              onRetry={handleExamRetry}
              onRelearn={handleExamRelearn}
              passLine={isReviewRef.current ? 80 : (learningData?.pass_line ?? 80)}
              onFinish={handleExamFinish}
            />
          </div>
        )}

        {/* 阶段5：单元复习 (仅最后一组通关后) */}
        {phase === 'unitRecap' && learningData && (
          <div key={`recap-${currentGroupIndex}`} className="eh-cl-phase">
            <UnitRecapPhase
              words={learningData.words}
              unitName={learningData.unit_info?.name}
              playAudio={playAudio}
              onRetryDictation={(words) => {
                setRecapRetryWords(words);
                setDictationSource('recap');
                setPhase('dictation');
              }}
              onSkipToSummary={() => {
                setPhase('summary');
                clearLocalProgress();
              }}
            />
          </div>
        )}

        {/* 阶段6：总结 */}
        {phase === 'summary' && !isLastGroup && (
          <div key={`group-summary-${currentGroupIndex}`} className="eh-cl-phase">
            {/* 追赶战报: 身后的人差几个词追上我(keyed 重挂载,每组重新拉榜) */}
            <ChaseBanner />
            <ClassifySummary
              dictationResults={dictationResults}
              fillBlankResults={[]}
              totalWords={currentGroupWords.length}
              elapsedSeconds={unitSeconds()}
              onBack={() => goBack()}
              mode="groupSummary"
              groupIndex={currentGroupIndex}
              totalGroups={totalGroups}
              onNextGroup={handleNextGroup}
              taskTargetScore={unitTask?.target_score ?? null}
              onShowReport={reportGate?.open ? openReport : undefined}
              reportLocked={reportLocked}
            />
          </div>
        )}
        {phase === 'summary' && isLastGroup && finalSummaryData && (
          <div key="final-summary" className="eh-cl-phase">
            <ChaseBanner />
            <ClassifySummary
              dictationResults={finalSummaryData.allDictation}
              fillBlankResults={[]}
              totalWords={finalSummaryData.totalWords}
              elapsedSeconds={unitSeconds()}
              onBack={() => goBack()}
              mode="finalSummary"
              onShowReport={reportGate?.open ? openReport : undefined}
              reportLocked={reportLocked}
              onShowTodayReport={todayReport?.all_done ? openTodayReport : undefined}
            />
          </div>
        )}
      </div>

      {report && (
        <LearningReportDialog
          report={report}
          orgName={learningData.unit_info.org_name ?? null}
          onClose={closeReport}
        />
      )}
      {showTodayReport && todayReport && (
        <TodayReportDialog data={todayReport} onClose={closeTodayReport} />
      )}

      {/* 退出确认(所有学习模式同一个样子) */}
      <EhSheet open={showExitDialog} onClose={() => setShowExitDialog(false)} title="先退出吗?" label="确认退出">
        <div className="eh-cl-exit">
          <div className="eh-row eh-cl-exithead">
            <img src="/eh/art/result-retry.webp" alt="" width={76} height={76} />
            <p className="eh-t-sm eh-muted">
              学到哪儿都记下了,24 小时内回来从这里接着学。
              {totalGroups > 1 && `现在是第 ${currentGroupIndex + 1} 组(共 ${totalGroups} 组)。`}
            </p>
          </div>
          {/* 中途退出是"任务没消除"的最常见原因:必须学完全部组才会交卷,这里是学生放弃前最后一次提醒 */}
          {unitTask && !taskDone && (
            <div className="eh-warnline eh-cl-exitwarn">
              <span aria-hidden>📣</span>
              <span>
                <b>现在退出,任务不会完成。</b>
                「{unitTask.title}」要<b>学完本单元全部 {totalGroups} 组</b>才会自动交卷{totalGroups > 1 && `(还剩 ${totalGroups - currentGroupIndex - 1} 组)`},达到 {unitTask.target_score} 分老师那边的任务才会消除。
              </span>
            </div>
          )}
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-autofocus onClick={() => setShowExitDialog(false)}>
            接着学
          </button>
          <button type="button" className="eh-btn eh-btn-text eh-block" onClick={() => goBack()}>
            先退出
          </button>
        </div>
      </EhSheet>
    </div>
    </ClassifyStageContext.Provider>
  );
};

export default WordClassifyLearning;
