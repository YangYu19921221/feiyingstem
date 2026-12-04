/**
 * 测试(选择题,原型 learn/quiz.html): 看中文选英文,点一个选项就交、当场判。
 *
 * 规矩(和改版前一样): 只认点下去的那一个;判完记学习记录、错的进错题本;第 10 题做完自动交作业、去结算页。
 * 改版新加的: 电脑上按 1–4 或 A–D 选、回车下一题(按住不连发、输入法组字不算);
 * 换题 / 判完 350ms 内的点击和按键不算(「下一题」和选项在同一片位置);
 * 「连对 N」挪到右上角题号旁边,只换数字不挪版面;答错手机震一下;答完读一遍这个词。
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import PracticeLayout from '../components/practice/PracticeLayout';
import PracticeLoadError from '../components/practice/PracticeLoadError';
import AnswerFeedback from '../components/practice/AnswerFeedback';
import { Kbd, type SideWord } from '../components/practice/SideCards';
import { vibrateWrong } from '../components/practice/stageKeys';
import { usePracticeState } from '../hooks/usePracticeState';
import { usePracticeQuestions, type QuizQuestion } from '../hooks/usePracticeQuestions';
import { useAudio } from '../hooks/useAudio';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import { posMeaningParts } from '../utils/wordMeaning';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** 后端的题是「'确实；真正地' 的英文是?」: 中文拆出来放大,拆不出来原样显示 */
function promptOf(q: QuizQuestion | undefined): { pos: string; text: string; ask: string } {
  if (!q) return { pos: '', text: '', ask: '' };
  const m = q.question.match(/^['‘"“](.+)['’"”]\s*的英文是[?？]?$/);
  if (!m && !q.meaning) return { pos: '', text: q.question, ask: '' };
  const { pos, text } = posMeaningParts({ meaning: (m?.[1] || q.meaning || '').trim() });
  return { pos, text, ask: '选出它的英文' };
}

const QuizPractice = () => {
  const { unitId } = useParams<{ unitId: string }>();
  const fromHomework = !!(useLocation().state as { fromHomework?: boolean } | null)?.fromHomework;
  const { playAudio } = useAudio();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();

  const { questions, unitInfo, unitWords, loading, error, retry } = usePracticeQuestions({
    unitId,
    questionType: 'choice',
    questionCount: 10,
  });

  const {
    currentIndex, isChecking, isCorrect, score, answered,
    timeSpent, results, accuracy, formatTime,
    recordAnswer, goToNext,
  } = usePracticeState({
    mode: 'quiz',
    modeName: 'AI测试',
    unitId,
    questions,
    unitName: unitInfo?.name,
    totalUnitWords: unitWords.length || undefined,
  });

  const [selectedAnswer, setSelectedAnswer] = useState('');
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [wrongs, setWrongs] = useState<SideWord[]>([]);

  const currentQuestion = questions[currentIndex];
  const prompt = useMemo(() => promptOf(currentQuestion), [currentQuestion]);

  // 换题、判完都重新计 350ms(上一下点在同一片位置,会直接点穿下一步)
  useEffect(() => {
    if (currentQuestion) markShown();
  }, [currentQuestion, markShown]);
  useEffect(() => {
    if (isChecking) markShown();
  }, [isChecking, markShown]);

  const handleSelectAnswer = (answer: string) => {
    if (isChecking || !currentQuestion || isAccidentalTap()) return;
    setSelectedAnswer(answer);
    const correct = answer === currentQuestion.correct_answer;
    recordAnswer(correct);
    playAudio(currentQuestion.word, 1, currentQuestion.word_id);
    if (correct) {
      const newCombo = combo + 1;
      setCombo(newCombo);
      if (newCombo > maxCombo) setMaxCombo(newCombo);
    } else {
      setCombo(0);
      vibrateWrong();
      setWrongs(prev => [...prev, {
        key: `${currentIndex}-${currentQuestion.word_id}`,
        word: currentQuestion.word,
        line: `${prompt.text} · 选成了 ${answer}`,
        onSpeak: () => playAudio(currentQuestion.word, 1, currentQuestion.word_id),
      }]);
    }
  };

  const handleNext = () => {
    if (!isChecking || isAccidentalTap()) return;
    goToNext(() => setSelectedAnswer(''));
  };

  const isLast = currentIndex >= questions.length - 1;
  const where = `${unitInfo?.name ?? (unitId === '0' ? '错题' : '本单元')} · 测试`;

  if (error) {
    return <PracticeLoadError title="测试题暂时没准备好" message={error} onRetry={retry} where={where} />;
  }

  const comboChip = (
    <span
      key={combo}
      className={`eh-chip eh-orange eh-pr-combo${combo >= 2 ? ' eh-pr-bump' : ' eh-pr-off'}`}
      aria-label={combo >= 2 ? `连对 ${combo} 题` : '连对还没开始'}
    >
      {combo >= 2 ? `🔥 连对 ${combo}` : `连对 ${combo}`}
    </span>
  );

  const phon = currentQuestion?.phonetic
    ? (currentQuestion.phonetic.startsWith('/') || currentQuestion.phonetic.startsWith('[') ? currentQuestion.phonetic : `/${currentQuestion.phonetic}/`)
    : undefined;

  const dock = !currentQuestion ? null : isChecking ? (
    <>
      <AnswerFeedback
        isCorrect={!!isCorrect}
        title={isCorrect
          ? (combo >= 2 ? `答对了!连对 ${combo} 题` : '答对了!')
          : <>你选了「<span className="eh-word">{selectedAnswer}</span>」,这题是「<span className="eh-word">{currentQuestion.correct_answer}</span>」</>}
        note={isCorrect ? undefined : '这个词进了错题本,结算时再看一眼'}
        word={currentQuestion.word}
        wordId={currentQuestion.word_id}
        phonetic={phon}
        meaning={`${prompt.pos ? `${prompt.pos} ` : ''}${prompt.text || currentQuestion.meaning || ''}`}
        correctAnswer={currentQuestion.correct_answer}
        onNext={handleNext}
        isLast={isLast}
        hideNext
      />
      <button
        type="button"
        className={`eh-btn ${isCorrect ? 'eh-btn-green' : 'eh-btn-primary'} eh-block eh-lg`}
        data-key="enter"
        onClick={handleNext}
      >
        {isLast ? '看结算' : '下一题'} <span className="eh-kbd">↵</span>
      </button>
    </>
  ) : (
    <p className="eh-pr-dock-hint">点一个选项就交卷<span className="eh-pr-fine"> · 电脑上按 1–4 也行</span></p>
  );

  const exitText = answered > 0
    ? `做过的 ${answered} 题已经记下了,错的进了错题本。下次进来会重新出 ${questions.length} 题${fromHomework ? ',作业要做完一整轮才交' : ''}。`
    : `下次进来会重新出 ${questions.length} 题。`;

  return (
    <PracticeLayout
      loading={loading || questions.length === 0}
      loadingText="正在出测试题…"
      where={where}
      sub={answered > 0 ? `正确率 ${accuracy}% · ${formatTime(timeSpent)}` : `用时 ${formatTime(timeSpent)}`}
      right={comboChip}
      total={questions.length}
      results={results}
      currentIndex={currentIndex}
      dock={dock}
      wrongs={wrongs}
      wrongsTitle="刚才选错的"
      sideNote={maxCombo >= 2 ? `这一轮最多连对 ${maxCombo} 题 · 已经答对 ${score} 题` : undefined}
      exitText={exitText}
      keys={[
        <><Kbd>1</Kbd>–<Kbd>4</Kbd> 选 A–D,点了就交</>,
        <><Kbd>↵</Kbd> 下一题</>,
        <><Kbd>Esc</Kbd> 先退出(会先问一句)</>,
      ]}
    >
      {currentQuestion && (
        <article key={currentIndex} className="eh-qcard eh-pr-card eh-fade" aria-label={`第 ${currentIndex + 1} 题`}>
          <div className="eh-pr-prompt">
            <div className="eh-pr-mean">
              {prompt.pos && <span className="eh-pr-pos">{prompt.pos}</span>}{prompt.text}
            </div>
            {prompt.ask && <p className="eh-pr-ask">{prompt.ask}</p>}
          </div>

          <div className="eh-opts eh-two eh-pr-opts" role="group" aria-label="四个选项">
            {currentQuestion.options?.map((option, idx) => {
              const isSelected = selectedAnswer === option;
              const isRight = option === currentQuestion.correct_answer;
              let cls = '';
              let mark: React.ReactNode = null;
              if (isChecking) {
                if (isRight) {
                  cls = 'eh-right';
                  mark = <span className="eh-pr-mark" aria-label={isSelected ? '正确答案,你选的' : '正确答案'}>✓</span>;
                } else if (isSelected) {
                  cls = 'eh-wrong';
                  mark = <span className="eh-pr-mark" aria-label="你选的">✗</span>;
                } else {
                  cls = 'eh-dim';
                }
              }
              const letter = LETTERS[idx] ?? String(idx + 1);
              return (
                <button
                  key={`${currentIndex}-${idx}`}
                  type="button"
                  className={`eh-opt ${cls}`}
                  onClick={() => handleSelectAnswer(option)}
                  disabled={isChecking}
                  data-key={`${idx + 1} ${letter.toLowerCase()}`}
                >
                  <span className="eh-letter">{letter}</span>
                  <span className="eh-pr-optword">{option}</span>
                  {mark ?? <span className="eh-kbd eh-pr-optkbd" aria-hidden="true">{idx + 1}</span>}
                </button>
              );
            })}
          </div>
        </article>
      )}
    </PracticeLayout>
  );
};

export default QuizPractice;
