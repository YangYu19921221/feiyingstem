/**
 * 看单词写音标 —— 卡片版(一屏 6 张卡,一张一张判)
 *
 * 与整页版(PhoneticFillBlank)是两种练法,不是替换:
 *   整页版 = 纸书那一页,20 个词铺开,同韵词排在一起让规律浮出来,填完一次交卷
 *   卡片版 = 填完一张当场判一张、当场揭示答案 + 发音,错了立刻重来
 *
 * 11-03 用户要求「一个页面放够 6 个单词」,并选了「6 个都显示,但一个一个判」;同日又改成 9 个
 * (「9 个我看排的下」): 一组 9 张卡,手机和电脑都是三列三行,点哪张往哪张里填;
 * 填满点「看看对不对」只判这一张,判完这张翻过来露出答案、读一遍,光标自动跳到下一张没做的;
 * 9 张都做完点「下一组」。一节 20 个词分 3 组(9 + 9 + 2)。
 * 以前一屏只有一张卡,一节 20 个词要翻 20 次,也看不到旁边同韵的词。
 *
 * 两遍机制沿用整页版的教学口径(服务端 _grade_one 同一份判分):
 * 第一遍全空;错了第二遍只挖元音格,辅音由服务端回填 —— 元音是拼读教学点,辅音送分。
 *
 * ⚠️ 答案不在前端。判分走 POST /check(一次一张),完整答案只在「这张卡已结束」时由服务端下发:
 * 做对了(哪遍都算)或第二遍判完才给;第一遍做错不给 —— 否则随手填几格就白拿答案。
 *
 * 2026-12 换成学生端新设计(折纸课桌)的样子: 学习舞台外壳 + 9 张卡 + 新样子键盘,电脑上右边一栏放键盘、这一节对错格子、快捷键;
 * ✕ / Esc 先问一句再退。判分、两遍、防误跳、回车 e.repeat、监听走 ref 全部原样。
 * 样式在 styles/pages/phonetic-practice.css(eh-pp-),原型 .impeccable/mocks/student-redesign/screens/modules/phonetic-cards.html。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import useGoBack from '../hooks/useGoBack';
import useStudyTimeReporter from '../hooks/useStudyTimeReporter';
import { useAudio } from '../hooks/useAudio';
import IpaKeyboard from '../components/phonetics/IpaKeyboard';
import AnswerSlots from '../components/phonetics/AnswerSlots';
import EhIcon from '../components/eh/EhIcon';
import {
  PpIpa, PpStageTop, PpExitSheet, PpLoading, PpError, type PpStep,
} from '../components/phonetics/ppParts';
import {
  fetchPhoneticLesson, checkPhoneticItem, initialSlots,
  type PhoneticLesson, type PhoneticItem, type CheckResult,
} from '../api/phoneticPractice';
import '../styles/pages/phonetic-practice.css';

/** 一组几张卡。改了要重新量: 三列三行,手机 390×844 上卡片区 + 键盘 + 交卷键要在一屏里 */
const PAGE_SIZE = 9;

type Phase = 'loading' | 'error' | 'play' | 'summary';

/** 一张卡的状态。todo = 在填(第一遍或第二遍),judged = 第一遍错了等「只填元音再来」,done = 结束 */
interface CardState {
  item: PhoneticItem;
  pass: number;
  slots: (string | null)[];
  editable: number[];
  cursor: number;
  result: CheckResult | null;
  status: 'todo' | 'judged' | 'done';
  startTs: number;
}

/** 一张卡的最终结果。firstTry 用来算"一遍就对"的比例,是这页真正的学习指标 */
interface CardOutcome {
  item: PhoneticItem;
  firstTry: boolean;
  correct: boolean;
  /** 小结页「还要再写」那几个词旁边印答案、能点着听。都是这张卡结束时服务端已经给过的,不是另外下发 */
  answer?: string[] | null;
  display?: string | null;
  tts?: string | null;
}

function newCard(it: PhoneticItem): CardState {
  // 重音格印好、不可编辑(见 initialSlots),光标从第一个要填的格开始
  const init = initialSlots(it);
  return {
    item: it, pass: 1, slots: init.slots, editable: init.editable,
    cursor: init.editable[0] ?? -1, result: null, status: 'todo', startTs: Date.now(),
  };
}

/** 答案格档位: 三列时一张卡手机上约 115px 宽,4 个音以上要小一档才不出横向滚动 */
const slotSize = (n: number) => (n <= 3 ? 'xs' as const : 'xxs' as const);

export default function PhoneticFlashCards() {
  const { lessonId } = useParams<{ lessonId: string }>();
  const goBack = useGoBack('/student/phonetics/textbook');
  const { playAudio } = useAudio();
  const reduce = useReducedMotion();

  const [lesson, setLesson] = useState<PhoneticLesson | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');

  /** 本轮要过的词(第二轮只放上一轮错的),不洗牌: 同韵词相邻本身就是教学设计 */
  const [deck, setDeck] = useState<PhoneticItem[]>([]);
  const [page, setPage] = useState(0);
  const [round, setRound] = useState(1);
  const [outcomes, setOutcomes] = useState<CardOutcome[]>([]);

  const [cards, setCards] = useState<CardState[]>([]);
  const [active, setActive] = useState(0);
  const [checking, setChecking] = useState(false);

  useStudyTimeReporter(phase === 'summary');

  // ✕ / Esc 先问一句再退(学习舞台统一的规矩)。弹层开着时页面不接键盘(回车留给弹层里的按钮)
  const [asking, setAsking] = useState(false);
  const askingRef = useRef(false);
  askingRef.current = asking;
  const stay = useCallback(() => setAsking(false), []);

  // ---- 防误跳(口径与 classify/GroupExamPhase 的 isAccidentalTap 一致)----
  // 「看看对不对」「只填元音再来一遍」「下一组」是同一个按钮位置: 判完那一下的余点
  // 会直接落在下一个动作上(第二遍拿着空元音格交上去、答案没看清就翻组)
  const stageShownAt = useRef(Date.now());
  const lastViewportShiftAt = useRef(0);

  useEffect(() => {
    const onShift = () => { lastViewportShiftAt.current = Date.now(); };
    const vv = window.visualViewport;
    vv?.addEventListener('resize', onShift);
    window.addEventListener('resize', onShift);
    return () => {
      vv?.removeEventListener('resize', onShift);
      window.removeEventListener('resize', onShift);
    };
  }, []);

  const isAccidentalTap = () =>
    Date.now() - stageShownAt.current < 350 ||
    Date.now() - lastViewportShiftAt.current < 350;
  const markStage = () => { stageShownAt.current = Date.now(); };

  const pages = Math.max(1, Math.ceil(deck.length / PAGE_SIZE));

  const mountPage = useCallback((items: PhoneticItem[], p: number) => {
    setPage(p);
    setCards(items.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE).map(newCard));
    setActive(0);
    stageShownAt.current = Date.now();
    setPhase('play');
  }, []);

  useEffect(() => {
    if (!lessonId) {
      setError('没有找到这一节,请返回重新进入。');
      setPhase('error');
      return;
    }
    let alive = true;
    fetchPhoneticLesson(lessonId)
      .then(d => {
        if (!alive) return;
        if (!d.items?.length) {
          setError('这一节还没有题目。');
          setPhase('error');
          return;
        }
        setLesson(d);
        setDeck(d.items);
        mountPage(d.items, 0);
      })
      .catch(() => {
        if (!alive) return;
        setError('题目加载失败,请检查网络后重试。');
        setPhase('error');
      });
    return () => { alive = false; };
  }, [lessonId, mountPage]);

  const card = cards[active] ?? null;
  const updateCard = (i: number, patch: Partial<CardState>) =>
    setCards(prev => prev.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  // 手机矮屏(iPhone SE)上卡片区要滚动: 换到哪张就把哪张滚进来
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    cardRefs.current[active]?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [active, page, reduce]);

  // ---- 键盘输入(都打进当前这张卡)----

  const handleKey = (p: string) => {
    if (!card || card.status !== 'todo' || card.cursor < 0) return;
    const next = card.slots.map((v, i) => (i === card.cursor ? p : v));
    // 下一个空格: 往后找,没有就从头找,都满了光标收起(-1)
    const nx = card.editable.find(i => i > card.cursor && next[i] == null)
      ?? card.editable.find(i => next[i] == null) ?? -1;
    updateCard(active, { slots: next, cursor: nx });
  };

  const handleBackspace = () => {
    if (!card || card.status !== 'todo') return;
    // 光标停在已填的格上就删它,否则删前一个已填的格(填满后退格的常见预期)
    const target = card.cursor >= 0 && card.slots[card.cursor] != null
      ? card.cursor
      : [...card.editable].reverse().find(i => card.slots[i] != null);
    if (target == null) return;
    updateCard(active, {
      slots: card.slots.map((v, i) => (i === target ? null : v)),
      cursor: target,
    });
  };

  const remaining = card ? card.editable.filter(i => card.slots[i] == null).length : 0;

  // ---- 判分 / 揭示 / 换卡 ----

  // 老师给这个词指定了发音(cede 读 seed)就逐字读它,否则按单词读。
  // 发音只在卡片结束后随判分结果下发(提前给等于提示答案)
  const say = useCallback((w: string, tts?: string | null) => {
    (tts ? playAudio(tts, 1, undefined, true) : playAudio(w)).catch(() => {});
  }, [playAudio]);

  /** 下一张还没做完的卡(从 from 往后找,找不到从头找);都做完了返回 -1 */
  const nextOpen = (list: CardState[], from: number) => {
    for (let k = 1; k <= list.length; k++) {
      const j = (from + k) % list.length;
      if (list[j].status !== 'done') return j;
    }
    return -1;
  };

  const submit = async (giveUp = false) => {
    if (!card || checking || card.status !== 'todo') return;
    if (!giveUp && remaining > 0) return;
    if (isAccidentalTap()) return;
    const idx = active;
    const c = card;
    setChecking(true);
    try {
      // 「看答案」= 直接按第二遍交(服务端在 pass>=2 时下发完整答案),
      // 记一次做错的作答 —— 放弃就是放弃,不该在学情里显示成没做过
      const asPass = giveUp ? 2 : c.pass;
      const res = await checkPhoneticItem({
        item_id: c.item.id,
        pass_number: asPass,
        submitted: c.slots,
        duration_ms: Date.now() - c.startTs,
      });
      markStage();
      if (giveUp || res.all_correct || asPass >= 2) {
        const correct = giveUp ? false : res.all_correct;
        const finished: CardState = {
          ...c, status: 'done', cursor: -1, result: giveUp ? { ...res, all_correct: false } : res,
        };
        const list = cards.map((x, j) => (j === idx ? finished : x));
        setCards(list);
        setOutcomes(prev => [...prev, {
          item: c.item, firstTry: asPass === 1 && correct, correct,
          answer: res.answer_tokens, display: res.answer_display, tts: res.tts_text,
        }]);
        say(c.item.word, res.tts_text);
        // 这张翻过来答案留在原地看得见,光标跳到下一张没做的
        const nx = nextOpen(list, idx);
        if (nx >= 0) setActive(nx);
      } else {
        // 第一遍错: 先把红格给学生看,按钮变成「只填元音再来一遍」
        updateCard(idx, { status: 'judged', result: res, cursor: -1 });
      }
    } catch {
      setError('判分失败,请检查网络后重试。');
      setPhase('error');
    } finally {
      setChecking(false);
    }
  };

  /** 第二遍: 辅音已由服务端回填,只补元音格 */
  const retry = () => {
    if (!card || card.status !== 'judged' || !card.result?.prefill || isAccidentalTap()) return;
    const blanks = card.result.next_blanks;
    updateCard(active, {
      slots: [...card.result.prefill], editable: blanks, cursor: blanks[0] ?? -1,
      result: null, pass: 2, status: 'todo', startTs: Date.now(),
    });
    markStage();
  };

  const allDone = cards.length > 0 && cards.every(c => c.status === 'done');

  const nextPage = () => {
    if (isAccidentalTap()) return;
    if (page + 1 < pages) mountPage(deck, page + 1);
    else { markStage(); setPhase('summary'); }
  };

  /** 当前卡已做完、本组还有没做的: 跳过去 */
  const goNextOpen = () => {
    if (isAccidentalTap()) return;
    const nx = nextOpen(cards, active);
    if (nx >= 0) { setActive(nx); markStage(); }
  };

  /** 开新一轮: 传 items 就只练这些词(错词重练) */
  const startRound = (items: PhoneticItem[]) => {
    // 小结页的按钮落在「看结果」原处,余点会直接把孩子甩进新一轮
    if (isAccidentalTap()) return;
    setDeck(items);
    setOutcomes([]);
    setRound(r => r + 1);
    mountPage(items, 0);
  };

  const selectCard = (i: number) => {
    if (i === active) return;
    setActive(i);
  };

  const wrongItems = useMemo(
    () => outcomes.filter(o => !o.correct).map(o => o.item),
    [outcomes],
  );
  const firstTryCount = outcomes.filter(o => o.firstTry).length;

  /** 底部主按钮这一下该做什么(回车同一个动作) */
  const advance = () => {
    if (allDone) nextPage();
    else if (card?.status === 'judged') retry();
    else if (card?.status === 'done') goNextOpen();
    else if (card?.status === 'todo' && remaining === 0) submit();
  };

  // 物理键盘: 回车 = 主按钮,退格删格,左右键换卡。走 ref 拿最新闭包(与 classify 的 handleSelectRef 同套路)
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  const backspaceRef = useRef(handleBackspace);
  backspaceRef.current = handleBackspace;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const moveRef = useRef((d: number) => { void d; });
  moveRef.current = (d: number) => {
    if (cards.length) setActive(a => (a + d + cards.length) % cards.length);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // e.repeat: 按住回车不放会一路 交卷→下一张→…… 连判好几张,答案一闪而过
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (askingRef.current) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Escape') { if (phaseRef.current === 'play') { e.preventDefault(); setAsking(true); } return; }
      if (e.key === 'Backspace') { e.preventDefault(); backspaceRef.current(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); moveRef.current(1); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); moveRef.current(-1); return; }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      advanceRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // ---- 渲染 ----

  const where = lesson?.title ?? '音标';

  if (phase === 'loading') {
    return <PpLoading onClose={goBack} where={`${where} · 卡片写音标`} kind="cards" />;
  }

  if (phase === 'error') {
    return <PpError onClose={goBack} where={`${where} · 卡片写音标`} error={error} />;
  }

  if (phase === 'summary') {
    const total = outcomes.length;
    const right = outcomes.filter(o => o.correct).length;
    const wrongOutcomes = outcomes.filter(o => !o.correct);
    // 结算统一样子(learn/result.html): 全对绿、过了六成橙、再少蓝。没过不用红
    const tone = wrongItems.length === 0 ? 'great' : right >= total * 0.6 ? 'good' : 'retry';
    return (
      <div className="eh-root eh-result eh-pp-sum">
        <section className={`eh-result-hero eh-${tone}`}>
          {tone !== 'retry' && <div className="eh-confetti" />}
          <div className="eh-art"><img src={`/eh/art/result-phonetic-${tone}.webp`} alt="" /></div>
          <div className="eh-score" aria-label={`写对 ${right} 个,共 ${total} 个`}>{right}<small> / {total}</small></div>
          <h1 className="eh-h2 eh-mt-8">{wrongItems.length === 0 ? '这一节全写对了' : `还有 ${wrongItems.length} 个要再写`}</h1>
          <p className="eh-t-sm eh-mt-4" style={{ margin: '4px 0 0', opacity: 0.92 }}>
            一遍就写对 {firstTryCount} 个{round > 1 ? ` · 第 ${round} 轮` : ''}
          </p>
        </section>

        <div className="eh-body eh-pp-sumbody">
          {wrongOutcomes.length > 0 ? (
            <section className="eh-card eh-pad">
              <h2 className="eh-h3">这 {wrongOutcomes.length} 个还要再写</h2>
              <div className="eh-pp-redo">
                {wrongOutcomes.map(o => (
                  <span key={o.item.id} className="eh-pp-redo-i">
                    <b className="eh-word">{o.item.word}</b>
                    {(o.answer || o.display) && <PpIpa tokens={o.answer} text={o.display} />}
                    <button
                      type="button"
                      className="eh-icon-btn"
                      aria-label={`听 ${o.item.word}`}
                      onClick={() => say(o.item.word, o.tts)}
                    >
                      <EhIcon name="speaker" />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          ) : (
            <p className="eh-t-md eh-muted eh-center" style={{ margin: 0 }}>
              每个词都写对了。想更熟就整节再写一遍,不然回目录练下一节。
            </p>
          )}
        </div>

        <div className="eh-stage-dock">
          {wrongItems.length > 0 && (
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => startRound(wrongItems)}>
              只练错的 {wrongItems.length} 个
            </button>
          )}
          {wrongItems.length > 0 ? (
            <div className="eh-grid-2">
              <button type="button" className="eh-btn eh-btn-ghost" onClick={() => lesson && startRound(lesson.items)}>整节再来一遍</button>
              <button type="button" className="eh-btn eh-btn-ghost" onClick={goBack}>完成</button>
            </div>
          ) : (
            <>
              <button type="button" className="eh-btn eh-btn-green eh-block eh-lg" onClick={goBack}>完成</button>
              <button type="button" className="eh-btn eh-btn-ghost eh-block" onClick={() => lesson && startRound(lesson.items)}>整节再来一遍</button>
            </>
          )}
        </div>
      </div>
    );
  }

  const doneHere = cards.filter(c => c.status === 'done').length;

  // 主按钮放在键盘最后一行(省出一整条底栏的高度给卡片)。换字不换位置,350ms 防误跳在 submit / retry / nextPage 里
  const primary = allDone ? (
    <button type="button" onClick={nextPage} className="eh-btn eh-btn-green eh-block">
      <span className="eh-trunc">{page + 1 < pages ? '下一组' : '看结果'}</span>
      <EhIcon name="chevron" />
    </button>
  ) : card?.status === 'judged' ? (
    <button type="button" onClick={retry} className="eh-btn eh-btn-primary eh-block">
      <span className="eh-trunc">只填元音再来一遍</span>
      <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
    </button>
  ) : card?.status === 'done' ? (
    <button type="button" onClick={goNextOpen} className="eh-btn eh-btn-primary eh-block">
      <span className="eh-trunc">下一个</span>
      <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={() => submit()}
      disabled={remaining > 0 || checking}
      className="eh-btn eh-btn-primary eh-block"
    >
      {checking && <span className="eh-pp-spin" aria-hidden />}
      <span className="eh-trunc">{checking ? '在看…' : remaining > 0 ? `还有 ${remaining} 格` : '看看对不对'}</span>
      {!checking && remaining === 0 && <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>}
    </button>
  );

  const steps: PpStep[] = Array.from({ length: pages }, (_, i) => ({
    label: `第 ${i + 1} 组`,
    state: i < page ? 'done' : i === page ? 'now' : 'todo',
    pct: i === page ? doneHere / Math.max(1, cards.length) : undefined,
  }));

  // 右边「这一节 N 张」: 前几组看结果、这一组看卡片现在的样子
  const outcomeById = new Map(outcomes.map(o => [o.item.id, o]));
  const mapTone = (k: number) => {
    const onPage = Math.floor(k / PAGE_SIZE) === page;
    const local = k - page * PAGE_SIZE;
    if (onPage && local === active) return 'eh-cur';
    if (onPage && cards[local]?.status === 'judged') return 'eh-no';
    const o = outcomeById.get(deck[k].id);
    if (!o) return '';
    return o.firstTry ? 'eh-ok' : o.correct ? 'eh-mid' : 'eh-no';
  };

  return (
    <div className="eh-root eh-stage eh-pp eh-pp-fixed eh-pp-wide">
      <PpStageTop
        onClose={() => setAsking(true)}
        where={`${where} · 卡片写音标 · 第 ${page + 1} 组${round > 1 ? ` · 第 ${round} 轮` : ''}`}
        count={`${outcomes.length}/${deck.length}`}
        steps={steps}
      />

      <div className="eh-pp-wrap">
        {/* 9 张卡: 三列三行。手机矮屏放不下时只有这块滚,键盘和主按钮一直在 */}
        <main className="eh-pp-main">
          <div className="eh-pp-cards">
            {cards.map((c, i) => (
              <div key={`${page}-${c.item.id}`} ref={el => { cardRefs.current[i] = el; }}>
                <FlashCard
                  c={c}
                  no={page * PAGE_SIZE + i + 1}
                  active={i === active}
                  reduce={!!reduce}
                  onSelect={() => selectCard(i)}
                  onSlotClick={s => {
                    selectCard(i);
                    if (c.status === 'todo') updateCard(i, { cursor: s });
                  }}
                  onReplay={() => say(c.item.word, c.result?.tts_text)}
                />
              </div>
            ))}
          </div>
          {/* 「看答案」和主按钮隔开: 以前挨着主按钮,手一快就点错 */}
          <div className="eh-pp-giveup">
            <button
              type="button"
              onClick={() => submit(true)}
              disabled={!card || card.status !== 'todo' || checking}
              className="eh-btn eh-btn-text"
            >
              这张不会?看答案(算没写对)
            </button>
          </div>
        </main>

        <div className="eh-pp-rcol">
          <div className="eh-pp-dock">
            <IpaKeyboard
              skin="eh"
              onKey={handleKey}
              onBackspace={handleBackspace}
              onClear={() => {}}
              full={!card || card.cursor < 0}
              disabled={!card || card.status !== 'todo'}
              highlight={lesson?.highlight}
              dense
              action={primary}
            />
          </div>

          <section className="eh-side-card eh-hide-m" aria-label="这一节的进度">
            <h3>
              {round > 1 ? `这一轮 ${deck.length} 张` : `这一节 ${deck.length} 张`}
              <small>这一组第 {page * PAGE_SIZE + 1}—{page * PAGE_SIZE + cards.length} 张</small>
            </h3>
            <div className="eh-wordmap">
              {deck.map((it, k) => <span key={it.id} className={mapTone(k)}>{k + 1}</span>)}
            </div>
            <div className="eh-legend">
              <span><i style={{ background: 'var(--green-soft)' }} />一遍对</span>
              <span><i style={{ background: 'var(--yellow-soft)' }} />第二遍对</span>
              <span><i style={{ background: 'var(--coral-soft)' }} />看了答案 / 还不对</span>
              <span><i style={{ boxShadow: 'inset 0 0 0 2px var(--orange)' }} />现在</span>
            </div>
          </section>
          <section className="eh-side-card eh-hide-m">
            <h3>键盘就能写</h3>
            <div className="eh-keys">
              <div><span className="eh-kbd">↵</span> 看看对不对 / 下一个</div>
              <div><span className="eh-kbd">←</span><span className="eh-kbd">→</span> 换一张卡</div>
              <div><span className="eh-kbd">⌫</span> 删一个音</div>
              <div><span className="eh-kbd">Esc</span> 先不写了(会先问一句)</div>
            </div>
          </section>
        </div>
      </div>

      <PpExitSheet
        open={asking}
        onStay={stay}
        onLeave={goBack}
        stayLabel="接着写"
        text="判过的卡都记下了。退出以后再进来,要从第 1 组重新写。"
      />
    </div>
  );
}

/** 一张卡: 在填 / 第一遍错了 / 结束(翻过来露出答案) */
function FlashCard({ c, no, active, reduce, onSelect, onSlotClick, onReplay }: {
  c: CardState;
  no: number;
  active: boolean;
  reduce: boolean;
  onSelect: () => void;
  onSlotClick: (i: number) => void;
  onReplay: () => void;
}) {
  if (c.status === 'done') {
    const right = !!c.result?.all_correct;
    return (
      // 翻面: 只在结束那一下转一次,减少动态效果时不转。
      // 答案只在这张卡结束后才渲染(没结束时 DOM 里根本没有答案,读屏也念不出来)
      <motion.div
        initial={reduce ? false : { rotateY: 90, opacity: 0.6 }}
        animate={{ rotateY: 0, opacity: 1 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        onClick={onSelect}
        className={`eh-pp-card ${right ? 'is-ok' : 'is-ans'} ${active ? 'is-cur' : ''}`}
      >
        <span className="eh-pp-no eh-num">{no}</span>
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onReplay(); }}
          aria-label={`再听一遍 ${c.item.word}`}
          className="eh-pp-replay"
        >
          <EhIcon name="speaker" />
        </button>
        <div className="eh-pp-w eh-word">{c.item.word}</div>
        <span className="eh-pp-lab">{right ? (c.pass === 1 ? '一遍对' : '第二遍对') : '答案'}</span>
        <span className="eh-pp-plate">
          <PpIpa tokens={c.result?.answer_tokens} text={c.result?.answer_display} />
        </span>
      </motion.div>
    );
  }

  const judged = c.status === 'judged';
  return (
    <div
      onClick={onSelect}
      className={`eh-pp-card ${judged ? 'is-bad' : ''} ${judged || c.pass === 2 ? 'has-corner' : ''} ${active ? 'is-cur' : ''}`}
    >
      <span className="eh-pp-no eh-num">{no}</span>
      {/* 「错几个音」「只填元音」挂在右上角: 不占一行,判完这一排卡片不会忽高忽低 */}
      {judged ? (
        <span className="eh-pp-corner eh-pp-lab">
          错 {c.result?.wrong_indexes.length} 个音<span className="eh-hide-m"> · 再来一遍只填元音</span>
        </span>
      ) : c.pass === 2 ? (
        <span className="eh-pp-corner eh-pp-p2">只填元音</span>
      ) : null}
      <div className="eh-pp-w eh-word">{c.item.word}</div>
      {c.item.meaning && <div className="eh-pp-m" title={c.item.meaning}>{c.item.meaning}</div>}
      <div className="eh-pp-cslots">
        <AnswerSlots
          skin="eh"
          slots={c.slots}
          editable={c.editable}
          cursor={active && c.status === 'todo' ? c.cursor : -1}
          correct={c.result?.per_slot}
          size={slotSize(c.slots.length)}
          onSlotClick={onSlotClick}
        />
      </div>
    </div>
  );
}
