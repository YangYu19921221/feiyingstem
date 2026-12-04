/**
 * 独立听写练习页面(原型 learn/dictation.html,外面是学习舞台的顶栏)
 * 加载单元全部单词，使用 DictationPhase 组件(题目卡、底部按钮、电脑侧栏都由它画,键盘也由它管)
 *
 * 规矩(和改版前一样): 只记首次拼对没有;一整单元写完上报进度、按净活动时长计入学习日历;
 * 「再来一次」重新取一遍这个单元。结算换成统一结算页的样子(PracticeResult)。
 */
import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { startLearning, updateProgress } from '../api/progress';
import { getErrorMessage } from '../utils/errorMessage';
import type { StartLearningResponse } from '../api/progress';
import DictationPhase, { type DictationResult } from '../components/classify/DictationPhase';
import PracticeStage from '../components/practice/PracticeStage';
import PracticeStatus from '../components/practice/PracticeStatus';
import PracticeLoadError from '../components/practice/PracticeLoadError';
import PracticeResult from '../components/practice/PracticeResult';
import { useAudio } from '../hooks/useAudio';
import { usePreventCopy } from '../hooks/usePreventCopy';
import useStudyTimeReporter from '../hooks/useStudyTimeReporter';

export default function DictationPractice() {
  usePreventCopy();  // 防划走答案:禁右键/复制/选中(输入框内放行)
  const { unitId } = useParams<{ unitId: string }>();
  const goBack = useGoBack('/student/dashboard');
  const { playAudio } = useAudio();

  const [learningData, setLearningData] = useState<StartLearningResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState(false);
  const [results, setResults] = useState<DictationResult[]>([]);
  // 独立听写页此前既不落学习记录也不计时:听写一整单元 = 0 分钟 0 词。
  // 时长在此补上;词数仍缺(DictationPhase 不产出逐词记录),另行处理。
  useStudyTimeReporter(completed);

  const load = useCallback(async () => {
    if (!unitId) return;
    try {
      const data = await startLearning({ unit_id: parseInt(unitId), learning_mode: 'dictation' });
      setLearningData(data);
    } catch (e: unknown) {
      setError(getErrorMessage(e, '加载失败'));
    } finally {
      setLoading(false);
    }
  }, [unitId]);

  useEffect(() => { void load(); }, [load]);

  const retry = () => {
    setError('');
    setLoading(true);
    void load();
  };

  const handleComplete = async (dictResults: DictationResult[]) => {
    setResults(dictResults);
    setCompleted(true);

    // 上报进度
    if (unitId && learningData) {
      try {
        await updateProgress({
          unit_id: parseInt(unitId),
          learning_mode: 'dictation',
          current_word_index: learningData.words.length - 1,
          is_completed: true,
        });
      } catch {
        // 进度没存上不打扰孩子,下次进来照样能写
      }
    }
  };

  const playAudioSlow = useCallback((word: string, wordId?: number) => {
    playAudio(word, 0.75, wordId);
  }, [playAudio]);

  const where = `${learningData?.unit_info.name ?? '本单元'} · 听写练习`;

  if (loading) {
    return <PracticeStatus kind="loading" where={where} loadingText="正在准备听写…" onBack={() => goBack()} />;
  }

  if (error || !learningData) {
    return <PracticeLoadError title="听写暂时没打开" message={error || '加载失败'} onRetry={retry} where={where} />;
  }

  if (learningData.words.length === 0) {
    return (
      <PracticeStatus
        kind="empty"
        where={where}
        title="这个单元还没有单词"
        message="老师还没往这个单元里放单词,先去别的单元练吧。"
      />
    );
  }

  if (completed) {
    const correctCount = results.filter(r => r.isCorrect).length;
    const totalCount = results.length;
    const accuracy = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
    const wrongResults = results.filter(r => !r.isCorrect);
    return (
      <PracticeResult
        art="spell"
        where={where}
        score={accuracy}
        title={accuracy >= 100 ? '全部一次拼对!' : accuracy >= 60 ? '听写完成!' : '听写写完了,再来一次会更好'}
        sub={`一次拼对 ${correctCount}/${totalCount} 个`}
        facts={[
          { v: correctCount, k: '一次拼对', tone: 'green' },
          { v: wrongResults.length, k: '要多练', tone: wrongResults.length > 0 ? 'orange' : undefined },
          { v: totalCount, k: '一共' },
        ]}
        words={wrongResults.map(r => ({
          key: r.wordId,
          head: r.word,
          line: r.userInput && r.userInput !== r.word
            ? <>你写的 <span className="eh-strike eh-word">{r.userInput}</span></>
            : '第一次没写出来',
          onSpeak: () => playAudioSlow(r.word, r.wordId),
          speakLabel: `听 ${r.word}`,
        }))}
        actions={[
          {
            label: '再来一次',
            enter: true,
            onClick: () => {
              setCompleted(false);
              setResults([]);
              setLoading(true);
              startLearning({ unit_id: parseInt(unitId!), learning_mode: 'dictation' })
                .then(data => { setLearningData(data); setLoading(false); })
                .catch(() => setLoading(false));
            },
          },
          { label: '返回单元', kind: 'text', onClick: () => goBack() },
        ]}
        onClose={() => goBack()}
      />
    );
  }

  return (
    <PracticeStage
      where={where}
      count={`${learningData.words.length} 个词`}
      exitText="这次听写还没写完,退出后不保留,下次从头写。"
      onExit={() => goBack()}
      bare
      noKeys
    >
      <div className="eh-pr-bare">
        <DictationPhase
          words={learningData.words}
          onComplete={handleComplete}
          playAudioSlow={playAudioSlow}
        />
      </div>
    </PracticeStage>
  );
}
