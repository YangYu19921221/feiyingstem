/**
 * 独立句子填空练习页面(原型 learn/sentencefill.html)
 * 加载单元全部单词，使用 SentenceFillPhase 组件(学习舞台、题卡、底部按钮、电脑侧栏都由它画)
 *
 * 2026-10-23 起每个词第一轮的第一次作答记学习记录(learning_mode='sentencefill',此前一条都不记):
 * 错的进错题本和记忆曲线,老师学情/陪跑看板/今日学习报告都看得到。重试、后面的轮次、
 * 结束页「错的再练一遍」都不记 —— 看过答案再写对不算会了。
 *
 * 2026-11-29 起第一次写错之后「看提示改对了 / 还是看了答案」另报一条(sentencefill_retries),
 * 只给老师的「填句学情」用,不进正确率和掌握度。「错的再练一遍」同样不报。
 *
 * 2026-12-04 换成「折纸课桌」的样子: 加载 / 没签到 / 出错 / 没有例句都是学习舞台里的一屏,
 * 结束换成统一结算页(PracticeResult)。上面这些记录规矩一条没动。
 *
 * 2026-12-05 起老师能布置成作业(learning_mode='sentencefill'): 按组布置只出那一组;
 * 做完一轮按「第一次就写对」的比例交作业(百分制),「错的再练一遍」不交;达标以后这页里再来一次也不再交。
 * 按组作业不写整单元的进度(组内做完不等于整单元做完)。
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { startLearning, updateProgress } from '../api/progress';
import type { StartLearningResponse } from '../api/progress';
import { createLearningRecords, reportStudyTime } from '../api/learningRecords';
import useNetActiveTime from '../hooks/useNetActiveTime';
import useHomeworkSubmit from '../hooks/useHomeworkSubmit';
import { homeworkGroupIndex } from '../utils/homeworkGroup';
import { usePreventCopy } from '../hooks/usePreventCopy';
import SentenceFillPhase, { type FillBlankResult, type FirstAnswer, type RetryOutcome } from '../components/classify/SentenceFillPhase';
import PracticeStatus from '../components/practice/PracticeStatus';
import PracticeLoadError from '../components/practice/PracticeLoadError';
import PracticeResult, { type ResultAction } from '../components/practice/PracticeResult';
import { reportFillRetry } from '../api/sentenceFillReport';
import type { WordData } from '../api/progress';
import { useAudio } from '../hooks/useAudio';
import { getErrorMessage } from '../utils/errorMessage';

/** 结算页里整句显示,把空里该填的那个词标出来 */
function SentenceWithAnswer({ r }: { r: FillBlankResult }) {
  if (!r.sentence || !r.expected || !r.sentence.includes(r.expected)) {
    return <span className="eh-word">{r.word}</span>;
  }
  const at = r.sentence.indexOf(r.expected);
  return (
    <>
      {r.sentence.slice(0, at)}
      <b className="eh-c-green">{r.expected}</b>
      {r.sentence.slice(at + r.expected.length)}
    </>
  );
}

export default function SentenceFillPractice() {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const { unitId } = useParams<{ unitId: string }>();
  const goBack = useGoBack('/student/dashboard');
  // 按组作业: 只出这一组的词(自己从书本进来是整单元)
  const groupIndex = homeworkGroupIndex(useLocation().state);
  const { submit: submitHomework } = useHomeworkSubmit(unitId, 'sentencefill');
  // 这页里作业已经达标: 再来一次不再交(交了只会白白多算一次尝试)
  const homeworkPassedRef = useRef(false);
  const { playAudio } = useAudio();

  const [learningData, setLearningData] = useState<StartLearningResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState(false);
  const [results, setResults] = useState<FillBlankResult[]>([]);
  // 结束页「错的再练一遍」: 只练这几个词,不记学习记录、不改单元进度
  const [redoWords, setRedoWords] = useState<WordData[] | null>(null);
  const [runKey, setRunKey] = useState(0);

  // ── 学习时长上报:独立句子填空页按净活动时长计入学习日历 ──
  // 计时口径统一在 useNetActiveTime(发呆/切屏整段不计,含判定前的 60 秒)
  const { takeDelta, netSeconds } = useNetActiveTime();
  // 这一轮从第几秒开始(作业用时只算这一轮;「再来一次」重新起算)
  const roundStartSecRef = useRef(0);
  const reportDelta = useCallback(() => {
    const delta = takeDelta();
    if (delta > 0) reportStudyTime(delta).catch(() => {});
  }, [takeDelta]);
  useEffect(() => { if (completed) reportDelta(); }, [completed, reportDelta]);
  const reportRef = useRef(reportDelta);
  useEffect(() => { reportRef.current = reportDelta; }, [reportDelta]);
  useEffect(() => () => reportRef.current(), []);

  const loadLearningData = useCallback(async () => {
    if (!unitId) return;
    try {
      setLoading(true);
      setError('');
      const data = await startLearning({ unit_id: parseInt(unitId), learning_mode: 'sentencefill', group_index: groupIndex });
      setLearningData(data);
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError, '句子填空暂时没有加载出来'));
    } finally {
      setLoading(false);
    }
  }, [unitId, groupIndex]);

  useEffect(() => {
    void loadLearningData();
  }, [loadLearningData]);

  // 首答即记(与拼写/选择同口径): 时长按净活动增量走 session_seconds,结束时剩下的那段由 reportDelta 补
  const handleFirstAnswer = useCallback((a: FirstAnswer) => {
    if (!unitId) return;
    const delta = takeDelta();
    createLearningRecords({
      unit_id: parseInt(unitId),
      learning_mode: 'sentencefill',
      records: [{
        word_id: a.wordId,
        is_correct: a.isCorrect,
        time_spent: delta * 1000,
        learning_mode: 'sentencefill',
        user_answer: !a.isCorrect && a.userAnswer ? a.userAnswer : undefined,
      }],
      session_seconds: delta,
    }).catch(() => {});
  }, [unitId, takeDelta]);

  const handleRetryOutcome = useCallback((o: RetryOutcome) => {
    if (!unitId) return;
    reportFillRetry({
      word_id: o.wordId,
      unit_id: parseInt(unitId),
      fixed: o.fixed,
      second_answer: o.secondAnswer || undefined,
    }).catch(() => {});
  }, [unitId]);

  const handleComplete = async (fillResults: FillBlankResult[]) => {
    setResults(fillResults);
    setCompleted(true);

    // 一道题都没出(单元里没有能挖空的例句): 不记完成 —— 以前直接记「已完成」,
    // 孩子以为做完了、单元进度被顶到 100%,线上 261 条填句进度里 168 条是这么来的
    if (fillResults.length === 0) return;

    if (redoWords) return;  // 错词再练: 不交作业、不改单元进度

    if (!homeworkPassedRef.current) {
      const correct = fillResults.filter(r => r.isCorrect).length;
      void submitHomework({
        score: (correct / fillResults.length) * 100,
        timeSpent: netSeconds() - roundStartSecRef.current,
        correct,
        total: fillResults.length,
      }).then(res => { if (res?.is_passed) homeworkPassedRef.current = true; });
    }

    if (unitId && !groupIndex) {
      try {
        await updateProgress({
          unit_id: parseInt(unitId),
          learning_mode: 'sentencefill',
          current_word_index: (learningData?.words.length || 1) - 1,
          is_completed: true,
        });
      } catch (updateError) {
        console.error('句子填空进度保存失败:', updateError);
      }
    }
  };

  const where = `${learningData?.unit_info.name ?? '本单元'} · 句子填空`;

  if (loading) {
    return <PracticeStatus kind="loading" where={where} loadingText="正在准备句子…" onBack={() => goBack()} />;
  }

  if (error || !learningData) {
    return (
      <PracticeLoadError
        title="这组句子暂时没打开"
        message={error || '请稍后重试'}
        onRetry={() => void loadLearningData()}
        where={where}
      />
    );
  }

  // 单元里没有能挖空的例句: 说清楚原因,引导去别的练法
  if (completed && results.length === 0 && !redoWords) {
    return (
      <PracticeStatus
        kind="empty"
        where={where}
        title="这个单元还没有例句"
        message="句子填空要用单词的例句来出题,这个单元的单词还没有例句。先去练听写或测试吧。"
        onBack={() => goBack()}
        backText="返回单元"
      />
    );
  }

  if (!completed) {
    return (
      <SentenceFillPhase
        key={runKey}
        words={redoWords ?? learningData.words}
        onComplete={handleComplete}
        onFirstAnswer={redoWords ? undefined : handleFirstAnswer}
        onRetryOutcome={redoWords ? undefined : handleRetryOutcome}
        playAudio={(text, rate, wordId) => playAudio(text, rate, wordId)}
        where={redoWords ? `${learningData.unit_info.name} · 错词再练` : where}
        onExit={() => goBack()}
      />
    );
  }

  const correctCount = results.filter(r => r.isCorrect).length;
  const totalCount = results.length;
  const accuracy = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
  const wrongResults = results.filter(r => !r.isCorrect);

  const redoWrong = () => {
    const wrongIds = new Set(wrongResults.map(r => r.wordId));
    setRedoWords(learningData.words.filter(w => wrongIds.has(w.id)));
    setResults([]);
    setCompleted(false);
    setRunKey(k => k + 1);
  };
  const again = () => {
    roundStartSecRef.current = netSeconds();
    setCompleted(false);
    setResults([]);
    setRedoWords(null);
    setRunKey(k => k + 1);
    void loadLearningData();
  };

  const actions: ResultAction[] = wrongResults.length > 0
    ? [
      { label: '错的再练一遍', onClick: redoWrong, enter: true },
      { label: '再来一次', onClick: again, kind: 'ghost' },
      { label: '返回', onClick: () => goBack(), kind: 'text' },
    ]
    : [
      { label: '再来一次', onClick: again, enter: true },
      { label: '返回', onClick: () => goBack(), kind: 'text' },
    ];

  return (
    <PracticeResult
      art="spell"
      where={redoWords ? `${learningData.unit_info.name} · 错词再练` : where}
      score={accuracy}
      title={redoWords ? '错词再练完成' : '句子填空完成'}
      sub={`第一次就写对 ${correctCount}/${totalCount} 个`}
      facts={[
        { v: correctCount, k: '一次写对', tone: 'green' },
        { v: wrongResults.length, k: '要再练', tone: wrongResults.length > 0 ? 'orange' : undefined },
        { v: totalCount, k: '一共' },
      ]}
      wordsTitle={`要再练的 ${wrongResults.length} 个`}
      words={wrongResults.map(r => ({
        key: r.wordId,
        head: <SentenceWithAnswer r={r} />,
        sentence: true,
        line: r.userInput
          ? <>你写的 <span className="eh-strike eh-word">{r.userInput}</span></>
          : '当时点了看答案',
        onSpeak: r.sentence ? () => playAudio(r.sentence!) : () => playAudio(r.word, 1, r.wordId),
        speakLabel: r.sentence ? '朗读这句' : `听 ${r.word}`,
      }))}
      actions={actions}
      onClose={() => goBack()}
    />
  );
}
