/**
 * 选词填空(原型 learn/fillblank.html): 一个词库 + 6 句话,每空一词、每词只用一次,填满一起交。
 *
 * 规矩(和改版前一样): 句子和词表按组作业只取这一组;交卷时每句记一条学习记录(错的进错题本),
 * 时长按净活动时长平摊;结算去 /student/completion,带的成绩和改版前一样。
 * 改版换了的(原型说明):
 * - 词库手机上钉在主按钮上面(原来在最上面,填第 5 句要滑上去挑词再滑下来),电脑上放进右边侧栏;
 * - 点已经填了的空,词退回词库,下面出一条「撤销」(点错了一键放回去);
 * - 交卷后不再 2.2 秒自动跳走(错在哪还没看清),结果一直留在屏幕上,看完自己点「看结算」;
 *   「提交答案」和「看结算」在同一个位置,判完 350ms 内的点击 / 回车不算。
 *
 * 2026-12-05(用户「布置的填空选的词时态不对,做完结算一直在第一个单元循环」):
 * - 词库里的词是句子要的那个样子(helps / went),不是原形,后端 generate-unit-cloze 给;错了的旁边写原形;
 * - 交卷时交作业(以前这页从来不交,作业一直挂着);
 * - 去结算页用 replace: 结算页「返回」回到孩子来的地方,不再退回这一页重新出题。
 */
import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { homeworkGroupIndex } from '../utils/homeworkGroup';
import { generateUnitCloze, type UnitClozeResponse } from '../api/cloze';
import { startLearning } from '../api/progress';
import { createLearningRecords } from '../api/learningRecords';
import useNetActiveTime from '../hooks/useNetActiveTime';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import useHomeworkSubmit from '../hooks/useHomeworkSubmit';
import { useAudio } from '../hooks/useAudio';
import type { CompletionNavState } from '../hooks/usePracticeState';
import ClozeBank from '../components/practice/ClozeBank';
import SentenceCard from '../components/practice/SentenceCard';
import PracticeLoadError from '../components/practice/PracticeLoadError';
import PracticeStage from '../components/practice/PracticeStage';
import PracticeStatus from '../components/practice/PracticeStatus';
import ProgressDots from '../components/practice/ProgressDots';
import { Kbd, SideKeysCard, SideMapCard, SideWordsCard } from '../components/practice/SideCards';
import type { StepState, MapCell } from '../components/practice/stepStates';

const BLANK_COUNT = 6;

/** 句子里要的不是原形(helps / went)。老后端没给 base 时当作没变 */
const isInflected = (it: { answer: string; base?: string }) =>
  !!it.base && it.base.toLowerCase() !== it.answer.toLowerCase();

type Phase = 'loading' | 'filling' | 'checked';

const FillBlankPractice = () => {
  const { unitId } = useParams<{ unitId: string }>();
  // 按组作业:句子和词表都只取这一组
  const groupIndex = homeworkGroupIndex(useLocation().state);
  const navigate = useNavigate();
  const { playAudio } = useAudio();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const { submit: submitHomework } = useHomeworkSubmit(unitId, 'fillblank');

  const [data, setData] = useState<UnitClozeResponse | null>(null);
  const [unitName, setUnitName] = useState<string | undefined>();
  const [totalUnitWords, setTotalUnitWords] = useState<number | undefined>();
  const [phase, setPhase] = useState<Phase>('loading');
  // 净活动计时(发呆/切屏整段不计),口径见 hooks/useNetActiveTime
  const { takeDelta } = useNetActiveTime();
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  // 每个句子(item index) → 填入的 word_id；activeIndex 是当前选中的空格
  const [fills, setFills] = useState<Record<number, number>>({});
  const [activeIndex, setActiveIndex] = useState(0);
  // 刚从哪一空拿回词库的词(给「撤销」用);再填一个词 / 再点一个空就作废
  const [undo, setUndo] = useState<{ index: number; wordId: number } | null>(null);
  // 判完以后带去结算页的成绩(交卷那一刻算好,点「看结算」才走)
  const [navState, setNavState] = useState<CompletionNavState | null>(null);
  const checkedRef = useRef(false);

  // 地址本身就不对: 不用请求,直接说清楚
  const unitNum = unitId ? Number.parseInt(unitId, 10) : NaN;
  const badUnit = !unitId
    ? '没有找到这个单元，请返回单元列表重新进入。'
    : !Number.isFinite(unitNum) ? '这个单元地址不正确，请返回单元列表重新进入。' : '';

  useEffect(() => {
    if (badUnit) return;
    const id = unitNum;
    let cancelled = false;
    (async () => {
      try {
        const [cloze, unitData] = await Promise.all([
          generateUnitCloze(id, BLANK_COUNT, groupIndex),
          startLearning({ unit_id: id, learning_mode: 'fillblank', group_index: groupIndex }).catch(() => null),
        ]);
        if (cancelled) return;
        setData(cloze);
        if (unitData) {
          setUnitName(unitData.unit_info?.name);
          setTotalUnitWords(unitData.words?.length);
        }
        setPhase('filling');
      } catch (e) {
        console.error('加载选词填空失败:', e);
        if (!cancelled) setError('题目暂时没有生成出来，请检查网络后重试。');
      }
    })();
    return () => { cancelled = true; };
  }, [unitNum, badUnit, retryCount, groupIndex]);

  const retry = () => {
    setPhase('loading');
    setError('');
    setRetryCount((count) => count + 1);
  };

  const usedIds = useMemo(() => new Set(Object.values(fills)), [fills]);
  const filledCount = Object.keys(fills).length;
  const allFilled = data ? filledCount === data.items.length : false;

  // 点词库里的词 → 填入当前空格，并自动跳到下一个未填的空
  const handlePick = useCallback((wordId: number) => {
    if (!data || phase !== 'filling') return;
    setUndo(null);
    setFills(prev => {
      const next = { ...prev, [activeIndex]: wordId };
      const nextEmpty = data.items.findIndex((_, i) => next[i] === undefined);
      if (nextEmpty !== -1) setActiveIndex(nextEmpty);
      return next;
    });
  }, [data, activeIndex, phase]);

  // 点已填的空 → 取回那个词；点空的空 → 选中它
  const handleBlankClick = useCallback((index: number) => {
    if (phase !== 'filling') return;
    const taken = fills[index];
    setUndo(taken !== undefined ? { index, wordId: taken } : null);
    setFills(prev => {
      if (prev[index] !== undefined) {
        const next = { ...prev };
        delete next[index];
        return next;
      }
      return prev;
    });
    setActiveIndex(index);
  }, [phase, fills]);

  // 撤销: 把刚拿回来的词放回原来那一空(那一空还空着、词还没被别处用掉才放得回去)
  const handleUndo = () => {
    if (!data || !undo || phase !== 'filling') return;
    const { index, wordId } = undo;
    setUndo(null);
    if (fills[index] !== undefined || usedIds.has(wordId)) return;
    const next = { ...fills, [index]: wordId };
    setFills(next);
    const nextEmpty = data.items.findIndex((_, i) => next[i] === undefined);
    setActiveIndex(nextEmpty !== -1 ? nextEmpty : index);
  };

  // 选中的空滚进屏幕里(手机上词库钉在底部,句子在上面滑)
  useEffect(() => {
    if (phase !== 'filling') return;
    const el = document.querySelector<HTMLElement>(`[data-blank="${activeIndex}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dock = document.querySelector('.eh-stage-dock')?.getBoundingClientRect();
    const bottom = dock && dock.top > 0 && dock.top < window.innerHeight ? dock.top : window.innerHeight;
    if (r.top < 130 || r.bottom > bottom - 12) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeIndex, phase]);

  const wordOf = useCallback((wordId?: number) =>
    data?.bank.find(b => b.word_id === wordId)?.word ?? '', [data]);

  const isItemCorrect = useCallback((i: number) =>
    !!data && fills[i] === data.items[i].word_id, [data, fills]);

  const correctCount = useMemo(() =>
    data ? data.items.reduce((n, _, i) => n + (isItemCorrect(i) ? 1 : 0), 0) : 0,
    [data, isItemCorrect]);

  // 全部填完 → 判分、写学习记录(错的进错题集)、结果留在屏幕上,点「看结算」再去完成页
  const handleCheck = async () => {
    if (!data || !unitId || checkedRef.current || !allFilled || isAccidentalTap()) return;
    checkedRef.current = true;
    setPhase('checked');
    setUndo(null);
    markShown();
    // 净活动时长(已扣发呆/切屏),口径见 hooks/useNetActiveTime
    const timeSpent = takeDelta();
    createLearningRecords({
      unit_id: parseInt(unitId),
      learning_mode: 'fillblank',
      records: data.items.map((it, i) => ({
        word_id: it.word_id,
        is_correct: isItemCorrect(i),
        time_spent: Math.round((timeSpent * 1000) / data.items.length),
        learning_mode: 'fillblank',
      })),
      session_seconds: timeSpent,  // 此前不传,日历时长只能退回按逐题累加
    }).catch(() => {});

    const weakWords = data.items
      .map((it, i) => ({ it, i }))
      .filter(({ i }) => !isItemCorrect(i))
      .map(({ it }) => ({ word: it.answer, meaning: it.meaning || '', attempts: 1 }));

    const right = data.items.reduce((n, _, i) => n + (isItemCorrect(i) ? 1 : 0), 0);
    // 作业: 交卷就交(百分制),以前这页不交,作业一直挂着
    void submitHomework({
      score: (right / Math.max(data.items.length, 1)) * 100,
      timeSpent,
      correct: right,
      total: data.items.length,
    });

    setNavState({
      mode: 'fillblank',
      modeName: '选词填空',
      score: right,
      total: data.items.length,
      timeSpent,
      weakWords,
      unitId: parseInt(unitId),
      unitName,
      totalUnitWords,
    });
  };

  const goResult = () => {
    if (!navState || isAccidentalTap()) return;
    // replace: 结算页「返回」要回到孩子来的地方,退回这一页会重新出一组题,看着像出不去
    navigate('/student/completion', { state: navState, replace: true });
  };

  const where = `${unitName ?? data?.unit_name ?? '本单元'} · 选词填空`;

  if (badUnit || error) {
    return <PracticeLoadError title="选词填空暂时没准备好" message={badUnit || error} onRetry={retry} where={where} />;
  }

  if (phase === 'loading' || !data) {
    return <PracticeStatus kind="loading" where={where} loadingText="正在准备选词填空…" />;
  }

  if (data.items.length === 0) {
    return (
      <PracticeStatus
        kind="empty"
        where={where}
        title="这一组还出不了选词填空"
        message="选词填空要用单词的例句来出题,这里的单词还没有能挖空的例句。先去练听写或测试吧。"
      />
    );
  }

  const total = data.items.length;
  const checked = phase === 'checked';
  const left = total - filledCount;
  const wrongItems = data.items.map((it, i) => ({ it, i })).filter(({ i }) => !isItemCorrect(i));

  const stepStates: StepState[] = data.items.map((_, i) => {
    if (checked) return isItemCorrect(i) ? 'done' : 'miss';
    if (fills[i] !== undefined) return 'fill';
    return i === activeIndex ? 'now' : 'todo';
  });
  const mapCells: MapCell[] = data.items.map((_, i) => {
    if (checked) return isItemCorrect(i) ? 'ok' : 'no';
    if (i === activeIndex) return 'cur';
    return fills[i] !== undefined ? 'a' : '';
  });

  const undoBar = (className = '') => undo && !checked ? (
    <div className={`eh-pr-undo eh-fade ${className}`} role="status">
      <span className="eh-grow">把 <span className="eh-word">{wordOf(undo.wordId)}</span> 从第 {undo.index + 1} 句拿回词库了</span>
      <button type="button" onClick={handleUndo}>撤销</button>
    </div>
  ) : null;

  const dock = checked ? (
    <>
      <div className="eh-fb eh-ok eh-pr-sum" role="status" aria-live="polite">
        <span className="eh-pr-big eh-num">{correctCount}/{total}</span>
        <div className="eh-grow">
          <div className="eh-title" style={{ fontSize: 16 }}>{correctCount === total ? '全对,太棒了!' : `答对 ${correctCount} 个`}</div>
          <div className="eh-t-sm eh-muted">
            {correctCount === total
              ? '每一句都填对了,去结算页看看成绩'
              : `错的 ${wrongItems.map(({ it }) => it.answer).join('、')} 进了错题本,上面写着正确答案`}
          </div>
        </div>
      </div>
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={goResult}>
        看结算 <span className="eh-kbd">↵</span>
      </button>
    </>
  ) : (
    <>
      {undoBar('eh-pr-dockbank')}
      <ClozeBank
        bank={data.bank}
        usedIds={usedIds}
        onPick={handlePick}
        disabled={phase !== 'filling'}
        head={[
          allFilled ? '词库 · 全部填好了' : `词库 · 现在填第 ${activeIndex + 1} 句`,
          allFilled ? '点句子里的词能换' : `还剩 ${data.bank.length - usedIds.size} 个词`,
        ]}
      />
      <button
        type="button"
        className="eh-btn eh-btn-primary eh-block eh-lg"
        onClick={handleCheck}
        disabled={!allFilled}
        data-key={allFilled ? 'enter' : undefined}
      >
        {allFilled ? <>提交答案 <span className="eh-kbd">↵</span></> : `还差 ${left} 个空`}
      </button>
    </>
  );

  const side = checked ? (
    <>
      <SideMapCard title={`${total} 个空`} small={`对 ${correctCount} · 错 ${total - correctCount}`} cells={mapCells} />
      <SideWordsCard
        title="填错的"
        items={wrongItems.map(({ it, i }) => ({
          key: it.word_id,
          word: it.answer,
          line: `${isInflected(it) ? `原形 ${it.base} · ` : ''}${it.meaning ? `${it.meaning} · ` : ''}第 ${i + 1} 句该填它`,
          // 变了形的读句子里这个样子(按 word_id 读的是原形)
          onSpeak: () => (isInflected(it) ? playAudio(it.answer) : playAudio(it.answer, 1, it.word_id)),
        }))}
      />
    </>
  ) : (
    <>
      <div className="eh-side-card">
        <h3>词库 <small>{allFilled ? '全部填好了' : `现在填第 ${activeIndex + 1} 句 · 还剩 ${data.bank.length - usedIds.size} 个`}</small></h3>
        <ClozeBank bank={data.bank} usedIds={usedIds} onPick={handlePick} disabled={phase !== 'filling'} variant="side" />
        {undoBar()}
      </div>
      <SideMapCard
        title={`${total} 个空`}
        small={`填了 ${filledCount} 个`}
        cells={mapCells}
        legend={[
          { swatch: 'var(--orange-soft)', text: '填了' },
          { swatch: 'var(--paper-2)', text: '空着' },
          { swatch: 'cur', text: '正在填' },
        ]}
      />
      <SideKeysCard
        title="怎么填"
        rows={[
          '先点一个空,再点上面词库里的词',
          '点填好的词,它回到词库(能撤销)',
          <>每个词只能用一次,填满了按 <Kbd>↵</Kbd> 交</>,
        ]}
      />
    </>
  );

  return (
    <PracticeStage
      where={where}
      count={checked
        ? <span className="eh-c-green">{correctCount}/{total} 对</span>
        : `${filledCount}/${total}`}
      steps={(
        <ProgressDots
          total={total}
          currentIndex={activeIndex}
          states={stepStates}
          label={checked ? `${total} 个空,对了 ${correctCount} 个` : `${total} 个空,填了 ${filledCount} 个`}
        />
      )}
      dock={dock}
      side={side}
      exitText={checked ? undefined : filledCount > 0
        ? `已经填了 ${filledCount} 个空,还没交卷。退出后这一页不保留,下次重新出 ${total} 句。`
        : `退出后下次重新出 ${total} 句。`}
    >
      {!checked && <p className="eh-pr-lead">先点一个空,再点词库里的词填进去。每个词只能用一次。</p>}
      <article className="eh-qcard eh-pr-list eh-fade" aria-label={`${total} 个句子`}>
        {data.items.map((item, i) => (
          <SentenceCard
            key={i}
            index={i}
            item={item}
            fillWord={wordOf(fills[i])}
            isActive={activeIndex === i && phase === 'filling'}
            phase={phase}
            correct={isItemCorrect(i)}
            onClick={() => handleBlankClick(i)}
          />
        ))}
      </article>
    </PracticeStage>
  );
};

export default FillBlankPractice;
