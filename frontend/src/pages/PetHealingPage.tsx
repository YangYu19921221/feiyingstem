/**
 * 恢复训练(宠物受伤后答题回体力)。2026-12 换成新设计「折纸课桌」,原型 screens/play/heal.html。
 *
 * 逻辑没变: 题由服务器出、服务器判,答案不下发,一道题只能交一次(别的页面答过的回 409,提示换下一题);
 * HP / 还要几题一律用服务器返回的值(已经包含本次回血,前端别再叠加)。
 * 改了的交互: ①答完不再 1.6 秒自己跳下一题,一行写清对错,按「下一题」继续(换题 350ms 内的余点不算)
 * ②恢复好了不再弹窗 3 秒后自己跳走,停在这里给「回去对战 / 回宠物页」③单词旁边加了喇叭(空格再听)。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getHealingStatus,
  getHealingWords,
  healPet,
  type HealingStatus,
  type HealingWord,
  type HealResponse,
} from '../api/petHealing';
import { getMyPet } from '../api/pet';
import { getPetImage, getPetStage } from '../config/petSpecies';
import PetArtwork from '../components/PetArtwork';
import PracticeStage from '../components/practice/PracticeStage';
import PracticeStatus from '../components/practice/PracticeStatus';
import { SideKeysCard, SideMapCard, Kbd } from '../components/practice/SideCards';
import { cellsFromResults } from '../components/practice/stepStates';
import { modalOpen } from '../components/practice/stageKeys';
import EhIcon from '../components/eh/EhIcon';
import useGoBack from '../hooks/useGoBack';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import { useAudio } from '../hooks/useAudio';
import { getErrorMessage } from '../utils/errorMessage';
import '../styles/pages/pet.css';

const WHERE = '恢复训练';

function hpClass(pct: number) {
  if (pct >= 80) return 'eh-pt-full';
  if (pct >= 35) return 'eh-pt-mid';
  return '';
}

function HpBar({ pct }: { pct: number }) {
  return (
    <div className={`eh-pt-hpbar ${hpClass(pct)}`} aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

export default function PetHealingPage() {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/pet');
  const queryClient = useQueryClient();
  const { playAudio } = useAudio();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();

  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [result, setResult] = useState<HealResponse | null>(null);
  const [healedTotal, setHealedTotal] = useState(0);
  /** 这次答过的每一题对不对(侧栏题号格、恢复好了那句「这次答对 N 题」) */
  const [answers, setAnswers] = useState<boolean[]>([]);
  /** 这一次在这页上恢复好了: 服务器那边已经不算受伤,但页面停在「恢复好了」,不自己跳走 */
  const [healedHere, setHealedHere] = useState(false);

  const healingStatusQuery = useQuery<HealingStatus>({
    queryKey: ['healingStatus'],
    queryFn: getHealingStatus,
  });
  const healingStatus = healingStatusQuery.data;

  const petQuery = useQuery({
    queryKey: ['myPet'],
    queryFn: getMyPet,
  });
  const pet = petQuery.data;

  const wordsQuery = useQuery<HealingWord[]>({
    queryKey: ['healingWords'],
    queryFn: () => getHealingWords(20),
    // 每次拉题服务端都会新出一批题(旧题作废),别让 react-query 在切回标签页时偷偷重拉
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    // 健康状态下后端会返回 400「宠物不需要治疗」；不要把这个正常状态当成网络错误。
    enabled: healingStatus?.is_injured === true && !healedHere,
  });
  const words = wordsQuery.data ?? [];

  // 新的一批题到了(第一次或做完一批再出一批)就从第一题开始;
  // 按数据时间判,出新一批失败后再点「再试一次」拿到的也从第一题开始
  const [batchAt, setBatchAt] = useState(wordsQuery.dataUpdatedAt);
  if (batchAt !== wordsQuery.dataUpdatedAt) {
    setBatchAt(wordsQuery.dataUpdatedAt);
    setCurrentQuestionIndex(0);
  }

  const currentWord = words[currentQuestionIndex];
  // 选项由服务端给(已打乱),对错也由服务端判 —— 前端拿不到答案,改 JS 刷不了血
  const options = currentWord?.options ?? [];

  const healMutation = useMutation({
    mutationFn: ({ questionId, answer }: { questionId: number; answer: string }) =>
      healPet(questionId, answer),
    onSuccess: (data) => {
      setResult(data);
      setAnswers((prev) => [...prev, data.is_correct]);
      if (data.healed > 0) setHealedTotal((prev) => prev + data.healed);
      if (data.is_healthy) setHealedHere(true);
      markShown();
      queryClient.invalidateQueries({ queryKey: ['healingStatus'] });
      queryClient.invalidateQueries({ queryKey: ['myPet'] });
    },
  });

  const errStatus = (healMutation.error as { response?: { status?: number } } | null)?.response?.status;
  const alreadyAnswered = healMutation.isError && errStatus === 409;

  const nextQuestion = useCallback(() => {
    if (isAccidentalTap()) return;
    healMutation.reset();
    setSelectedAnswer(null);
    setResult(null);
    markShown();
    if (currentQuestionIndex < words.length - 1) {
      setCurrentQuestionIndex((p) => p + 1);
    } else {
      // 一批题做完还没恢复:服务端再出一批(每题只能用一次,不能重做旧题)
      void wordsQuery.refetch();
    }
  }, [isAccidentalTap, healMutation, markShown, currentQuestionIndex, words.length, wordsQuery]);

  // 对错 / 没交上的那一行出来时滚进屏幕(手机上题卡下半截常在底栏后面)
  const fbRef = useRef<HTMLDivElement>(null);
  const hasFeedback = !!result || healMutation.isError;
  useEffect(() => {
    if (hasFeedback) fbRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [hasFeedback]);

  // Esc 回宠物页(答过的题已经记下了,不用先问)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat || modalOpen()) return;
      e.preventDefault();
      goBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goBack]);

  const pageLoading = healingStatusQuery.isLoading || petQuery.isLoading || wordsQuery.isLoading;
  const pageError = healingStatusQuery.isError || petQuery.isError
    || (healingStatus?.is_injured === true && !healedHere && wordsQuery.isError);

  if (pageLoading) {
    return <PracticeStatus kind="loading" where={WHERE} loadingText="正在准备恢复训练…" onBack={goBack} backText="回宠物页" />;
  }

  if (pageError || !healingStatus || !pet) {
    const err = healingStatusQuery.error || petQuery.error || wordsQuery.error;
    return (
      <PracticeStatus
        kind="error"
        where={WHERE}
        title="恢复训练暂时没准备好"
        message={pet === null && !pageError ? '还没有领养伙伴。' : `${getErrorMessage(err, '网络好像不太顺')}。`}
        onRetry={() => void Promise.all([healingStatusQuery.refetch(), petQuery.refetch(), wordsQuery.refetch()])}
        onBack={() => navigate('/student/pet')}
        backText="回宠物页"
      />
    );
  }

  const petImage = getPetImage(pet.species, pet.evolution_stage);
  const petStage = getPetStage(pet.species, pet.evolution_stage);
  const pct = healingStatus.hp_percent;
  const correctCount = answers.filter(Boolean).length;

  // ---------- 这一次恢复好了 / 本来就健康 ----------
  if (healedHere || !healingStatus.is_injured) {
    const fresh = healedHere;
    return (
      <PracticeStage
        where={fresh ? `${WHERE} · ${pet.name}` : WHERE}
        onExit={() => navigate('/student/pet')}
        dock={fresh ? (
          <div className="eh-col eh-gap-8" style={{ width: '100%' }}>
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={() => navigate('/student/pet/battle-hall')}>
              回去对战 <span className="eh-kbd">↵</span>
            </button>
            <button type="button" className="eh-btn eh-btn-text eh-block" onClick={() => navigate('/student/pet')}>回宠物页</button>
          </div>
        ) : (
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={() => navigate('/student/pet')}>
            回宠物页 <span className="eh-kbd">↵</span>
          </button>
        )}
      >
        <article className="eh-qcard eh-col eh-gap-12 eh-center eh-pt-healdone eh-fade" role="status">
          <span className="eh-pt-bighp">
            <PetArtwork image={petImage} stage={petStage} alt={pet.name} containerClassName="eh-pt-art" imageClassName="h-full w-full" eager />
          </span>
          {fresh ? (
            <>
              <h1 className="eh-h1">{pet.name}恢复好了!</h1>
              <div className="eh-pt-healbar"><HpBar pct={100} /></div>
              <div className="eh-t-sm eh-muted">
                体力 {healingStatus.current_hp} / {healingStatus.max_hp}
                {answers.length > 0 && ` · 这次答对 ${correctCount} 题`}
                {healedTotal > 0 && ` · 回了 ${healedTotal} 体力`}
              </div>
              <div className="eh-row eh-gap-8 eh-pt-healnote">
                <img src="/eh/art/pl-pet-healed.webp" alt="" />
                <span className="eh-t-sm eh-muted">现在可以接着对战了。</span>
              </div>
            </>
          ) : (
            <>
              <h1 className="eh-h1">伙伴状态很好</h1>
              <p className="eh-muted" style={{ margin: 0 }}>今天不需要恢复训练,接着完成学习任务就好。</p>
            </>
          )}
        </article>
      </PracticeStage>
    );
  }

  if (words.length === 0) {
    return (
      <PracticeStatus
        kind="empty"
        where={WHERE}
        title="暂时没有恢复题目"
        message={`稍后再来试试,${pet.name}的状态不会因此变差。`}
        onBack={() => navigate('/student/pet')}
        backText="回宠物页"
      />
    );
  }

  if (!currentWord) return null;

  const handleAnswer = (answer: string) => {
    if (result || healMutation.isPending || healMutation.isError) return;
    if (isAccidentalTap()) return;
    setSelectedAnswer(answer);
    // 提交给服务端判分;结果回来后再显示对错(onSuccess)
    healMutation.mutate({ questionId: currentWord.question_id, answer });
  };

  const retrySubmit = () => {
    if (!selectedAnswer || healMutation.isPending) return;
    healMutation.mutate({ questionId: currentWord.question_id, answer: selectedAnswer });
  };

  const speak = () => { void playAudio(currentWord.word, 1, currentWord.id); };

  const grayScale = Math.max(0, 1 - pct / 80);
  const needed = Math.max(0, healingStatus.questions_needed);
  const selfHeal = healingStatus.hours_to_self_heal ?? 0;
  const fetchingNext = wordsQuery.isFetching;
  const locked = !!result || healMutation.isPending || healMutation.isError;
  const answeredNo = answers.length + (result ? 0 : 1);

  const needLine = (
    <>还要答对约 <b className="eh-num eh-c-orange">{needed}</b> 题恢复健康{selfHeal > 0 && <> · 不答也没关系,休息约 {selfHeal} 小时它会自己好</>}</>
  );

  let dock;
  if (result) {
    dock = (
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={nextQuestion} disabled={fetchingNext}>
        {fetchingNext ? '正在出新的一批题…' : <>下一题 <span className="eh-kbd">↵</span></>}
      </button>
    );
  } else if (healMutation.isError) {
    dock = alreadyAnswered ? (
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={nextQuestion} disabled={fetchingNext}>
        换下一题 <span className="eh-kbd">↵</span>
      </button>
    ) : (
      <div className="eh-pt-dock2">
        <button type="button" className="eh-btn eh-btn-ghost" onClick={nextQuestion} disabled={fetchingNext}>换下一题</button>
        <button type="button" className="eh-btn eh-btn-primary" data-key="enter" onClick={retrySubmit} disabled={healMutation.isPending}>
          重新交 <span className="eh-kbd">↵</span>
        </button>
      </div>
    );
  } else {
    dock = (
      <div className="eh-t-xs eh-faint eh-center eh-pt-docknote" role="status">
        {healMutation.isPending ? '正在交…' : '点一个意思就交了 · 电脑上按 1–4'}
      </div>
    );
  }

  const side = (
    <>
      <div className="eh-side-card">
        <h3>{pet.name}的体力<small>{healingStatus.current_hp} / {healingStatus.max_hp}</small></h3>
        <HpBar pct={pct} />
        <div className="eh-row eh-gap-12 eh-mt-12">
          <span className="eh-num eh-pt-bignum">{needed}</span>
          <span className="eh-t-sm eh-muted">题还要答对,答对 1 题回 {healingStatus.heal_per_question} 体力,答错不扣</span>
        </div>
        {selfHeal > 0 && <div className="eh-inset eh-t-sm eh-mt-12">不想答也没关系,休息约 {selfHeal} 小时它会自己好。</div>}
      </div>
      {answers.length > 0 && (
        <SideMapCard
          title="这次"
          small={`答了 ${answers.length} 题`}
          cells={cellsFromResults([...answers, ...(result ? [] : [null])], answers.length)}
          legend={[
            { swatch: 'var(--green-soft)', text: '答对' },
            { swatch: 'var(--coral-soft)', text: '答错' },
            { swatch: 'cur', text: '现在' },
          ]}
        />
      )}
      <SideKeysCard rows={[
        <><Kbd>1</Kbd>–<Kbd>4</Kbd> 选意思(选了就交)</>,
        <><Kbd>空格</Kbd> 再听一遍</>,
        <><Kbd>↵</Kbd> 下一题</>,
        <><Kbd>Esc</Kbd> 回宠物页</>,
      ]} />
    </>
  );

  return (
    <PracticeStage
      where={`${WHERE} · ${pet.name}`}
      count={healedTotal > 0 ? <span aria-label={`这次已经恢复 ${healedTotal} 体力`}>+{healedTotal}</span> : undefined}
      onExit={goBack}
      steps={(
        <div className="eh-pt-hpwrap">
          <div className="eh-row eh-between"><span>体力</span><span className="eh-num">{healingStatus.current_hp} / {healingStatus.max_hp}</span></div>
          <HpBar pct={pct} />
          <div className="eh-t-xs eh-muted eh-mt-4">{needLine}</div>
        </div>
      )}
      dock={dock}
      side={side}
    >
      <div className="eh-card eh-pt-petbox">
        <span style={{ filter: `grayscale(${grayScale}) brightness(${0.6 + grayScale * 0.4})` }} className="eh-pt-petimg">
          <PetArtwork image={petImage} stage={petStage} alt={pet.name} containerClassName="eh-pt-art" imageClassName="h-full w-full" eager />
        </span>
        <div className="eh-grow">
          <div className="eh-h3">{pet.name}{grayScale > 0.5 ? '在休息…' : '状态越来越好了'}</div>
          <div className="eh-t-sm eh-muted">每答对 1 题回 {healingStatus.heal_per_question} 体力,越答它越精神</div>
        </div>
      </div>

      <article className="eh-qcard eh-col eh-gap-12 eh-pt-healq" key={currentWord.question_id}>
        <div className="eh-pt-ask">第 {answeredNo} 题 · 选出意思</div>
        <div className="eh-pt-word-row">
          <div className="eh-bigword eh-pt-healword">{currentWord.word}</div>
          <button type="button" className="eh-speak" aria-label={`听 ${currentWord.word}(空格)`} data-key="space" onClick={speak}>
            <EhIcon name="speaker" />
          </button>
        </div>
        {currentWord.phonetic && <div className="eh-ipa eh-center">{currentWord.phonetic}</div>}

        <div className="eh-opts eh-two" role="group" aria-label="选一个意思">
          {options.map((option, index) => {
            const isSelected = selectedAnswer === option;
            const isRight = !!result && option === result.correct_answer;
            const isWrongPick = !!result && isSelected && !isRight;
            let cls = '';
            if (result) cls = isRight ? 'eh-right' : isWrongPick ? 'eh-wrong' : 'eh-dim';
            else if (isSelected) cls = 'eh-pick';
            return (
              <button
                key={`${currentWord.question_id}-${index}`}
                type="button"
                className={`eh-opt ${cls}`}
                data-key={String(index + 1)}
                disabled={locked}
                aria-pressed={isSelected}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleAnswer(option)}
              >
                <span className="eh-letter">{index + 1}</span>
                <span>{option}</span>
                {isRight && <span className="eh-pt-opt-tail eh-c-green">✓</span>}
                {isWrongPick && <span className="eh-pt-opt-tail eh-c-coral">你选的</span>}
              </button>
            );
          })}
        </div>

        <div ref={fbRef} className="eh-pt-fbslot">
        {result && (
          result.is_correct ? (
            <div className="eh-pt-one eh-ok" role="status">
              答对了,{pet.name}回了 {result.healed > 0 ? result.healed : healingStatus.heal_per_question} 体力
            </div>
          ) : (
            <div className="eh-pt-one eh-no" role="status">
              {currentWord.word} 是「{result.correct_answer}」,不扣体力,下一题再来
            </div>
          )
        )}
        {healMutation.isError && (
          <div className="eh-fb eh-no" role="alert">
            <div className="eh-title">{alreadyAnswered ? '这道题已经答过了' : '刚才这题没交上去'}</div>
            <div className="eh-t-sm">
              {alreadyAnswered
                ? '它已经在别的页面交过了,换下一题吧。'
                : `${getErrorMessage(healMutation.error, '网络断了一下')}。这题不会跳过,点「重新交」再交一次。`}
            </div>
          </div>
        )}
        </div>
      </article>
    </PracticeStage>
  );
}
