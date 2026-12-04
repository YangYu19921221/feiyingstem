/**
 * 看单词写音标 — 整页版
 *
 * 版面照纸质教材:一页 20 个词并排,学生看着一整页填,填完一次交卷。
 * 同韵的词(bad/babe/bade)排在一起,拼读规律自己就浮出来 —— 这正是拼读节教的东西。
 *
 * 两遍机制:第一遍全空;交卷后错的词第二遍只挖元音格(辅音由服务端回填),
 * 因为元音是拼读的教学点,辅音是送分的。
 *
 * 2026-12 换成学生端新设计(折纸课桌)的样子: 学习舞台外壳 + 一页 20 行 + 新样子键盘(手机在下面,电脑在右边一栏),
 * 电脑上另有这一页 20 个的对错格子和快捷键;✕ / Esc 先问一句再退。交卷、两遍、幂等键全部原样。
 * 物理键盘(新加,只调原来的函数): 回车 = 交卷(格子填满才交)、退格 = 删一个音、Esc = 先问一句再退;按住不连发、输入法组字时不算。
 * 样式在 styles/pages/phonetic-practice.css(eh-pp-),原型 .impeccable/mocks/student-redesign/screens/modules/phonetic-page.html。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import useStudyTimeReporter from '../hooks/useStudyTimeReporter';
import IpaKeyboard from '../components/phonetics/IpaKeyboard';
import WordRow from '../components/phonetics/WordRow';
import {
  PpStageTop, PpExitSheet, PpLoading, PpError, type PpStep,
} from '../components/phonetics/ppParts';
import {
  fetchPhoneticLesson, checkPhoneticPage, initialSlots,
  type PhoneticLesson, type PageItemResult,
} from '../api/phoneticPractice';
import '../styles/pages/phonetic-practice.css';

type Phase = 'loading' | 'error' | 'filling' | 'checked' | 'done';

/** 每行的作答状态 */
interface RowState {
  slots: (string | null)[];
  editable: number[];
  result?: PageItemResult;
}

export default function PhoneticFillBlank() {
  const { lessonId } = useParams<{ lessonId: string }>();
  const goBack = useGoBack('/student/phonetics/textbook');

  const [lesson, setLesson] = useState<PhoneticLesson | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [pass, setPass] = useState(1);
  const [rows, setRows] = useState<RowState[]>([]);
  const [activeRow, setActiveRow] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [checking, setChecking] = useState(false);
  const [rightCount, setRightCount] = useState(0);
  const startTsRef = useRef(0);
  // 幂等键:同一次交卷重复提交不重复记账;换遍才换 key
  const attemptIdRef = useRef('');
  // 音标闯关此前一秒都不进学习日历
  useStudyTimeReporter(phase === 'done');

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
        // 重音格印好、不可编辑(见 initialSlots)
        const init = d.items.map(initialSlots);
        setRows(init);
        setCursor(init[0]?.editable[0] ?? -1);
        setPhase('filling');
        startTsRef.current = Date.now();
        attemptIdRef.current = `${d.id}-p1-${Date.now()}`;
      })
      .catch(() => {
        if (!alive) return;
        setError('题目加载失败,请检查网络后重试。');
        setPhase('error');
      });
    return () => { alive = false; };
  }, [lessonId]);

  /** 下一个空格:先在本行找,本行满了就跳下一行的第一个空格 */
  const advance = useCallback((rs: RowState[], row: number, from: number) => {
    const inRow = rs[row]?.editable.find(i => i > from && rs[row].slots[i] == null);
    if (inRow != null) return { row, cur: inRow };
    for (let r = row + 1; r < rs.length; r++) {
      const c = rs[r].editable.find(i => rs[r].slots[i] == null);
      if (c != null) return { row: r, cur: c };
    }
    return { row, cur: -1 };
  }, []);

  const handleKey = (p: string) => {
    if (phase !== 'filling' || cursor < 0) return;
    setRows(prev => {
      const next = prev.map((r, i) =>
        i === activeRow ? { ...r, slots: r.slots.map((v, j) => (j === cursor ? p : v)) } : r);
      const { row, cur } = advance(next, activeRow, cursor);
      setActiveRow(row);
      setCursor(cur);
      return next;
    });
  };

  const handleBackspace = () => {
    if (phase !== 'filling') return;
    setRows(prev => {
      const r = prev[activeRow];
      if (!r) return prev;
      // 光标在空格上时,退格删本行前一个已填的格
      const target = cursor >= 0 && r.slots[cursor] != null
        ? cursor
        : [...r.editable].reverse().find(i => r.slots[i] != null);
      if (target == null) return prev;
      setCursor(target);
      return prev.map((x, i) =>
        i === activeRow ? { ...x, slots: x.slots.map((v, j) => (j === target ? null : v)) } : x);
    });
  };

  const handleClearRow = () => {
    if (phase !== 'filling') return;
    setRows(prev => prev.map((r, i) => {
      if (i !== activeRow) return r;
      const slots = [...r.slots];
      r.editable.forEach(j => { slots[j] = null; });
      return { ...r, slots };
    }));
    setCursor(rows[activeRow]?.editable[0] ?? 0);
  };

  const focusRow = (i: number) => {
    if (phase !== 'filling') return;
    setActiveRow(i);
    const r = rows[i];
    setCursor(r.editable.find(j => r.slots[j] == null) ?? r.editable[0] ?? -1);
  };

  /** 待填格数:0 才能交卷 */
  const remaining = useMemo(
    () => rows.reduce((n, r) => n + r.editable.filter(i => r.slots[i] == null).length, 0),
    [rows],
  );

  const handleSubmit = async () => {
    if (!lesson || checking || remaining > 0) return;
    setChecking(true);
    try {
      const res = await checkPhoneticPage({
        lesson_id: lesson.id,
        pass_number: pass,
        attempt_id: attemptIdRef.current,
        duration_ms: Date.now() - startTsRef.current,
        answers: lesson.items.map((it, i) => ({
          item_id: it.id, submitted: rows[i].slots,
        })),
      });
      const byId = new Map(res.results.map(r => [r.item_id, r]));
      setRows(prev => prev.map((r, i) => ({ ...r, result: byId.get(lesson.items[i].id) })));
      setRightCount(res.right_count);
      setPhase('checked');
    } catch {
      setError('交卷失败,请检查网络后重试。');
      setPhase('error');
    } finally {
      setChecking(false);
    }
  };

  /** 第二遍:只重做错的词,辅音已由服务端回填 */
  const handleSecondPass = () => {
    if (!lesson) return;
    const next: RowState[] = rows.map(r => {
      if (!r.result || r.result.all_correct) {
        return { ...r, editable: [] };      // 做对的行锁住,保留绿色
      }
      const slots = r.result.prefill ? [...r.result.prefill] : [...r.slots];
      return { slots, editable: r.result.next_blanks };
    });
    setRows(next);
    setPass(2);
    setPhase('filling');
    startTsRef.current = Date.now();
    attemptIdRef.current = `${lesson.id}-p2-${Date.now()}`;
    const first = next.findIndex(r => r.editable.length > 0);
    setActiveRow(first < 0 ? 0 : first);
    setCursor(first < 0 ? -1 : next[first].editable[0]);
  };

  // ✕ / Esc 先问一句再退(学习舞台统一的规矩)。弹层开着时页面不接键盘(回车留给弹层里的按钮)
  const [asking, setAsking] = useState(false);
  const askingRef = useRef(false);
  askingRef.current = asking;
  const stay = useCallback(() => setAsking(false), []);

  // 物理键盘: 回车 = 交卷(handleSubmit 自己判格子满没满)、退格删格、Esc 问一句。走 ref 拿最新闭包(与卡片版同套路)
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const submitRef = useRef(handleSubmit);
  submitRef.current = handleSubmit;
  const backspaceRef = useRef(handleBackspace);
  backspaceRef.current = handleBackspace;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // e.repeat: 按住回车不放不连交;输入法组字时的回车不算
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (askingRef.current) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Escape') {
        if (phaseRef.current === 'filling' || phaseRef.current === 'checked') { e.preventDefault(); setAsking(true); }
        return;
      }
      // 交完卷以后回车不接管: 焦点在「再填一遍 / 完成」上按回车就是点它
      if (phaseRef.current !== 'filling') return;
      if (e.key === 'Backspace') { e.preventDefault(); backspaceRef.current(); return; }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      submitRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const where = lesson?.title ?? '音标';

  if (phase === 'loading') {
    return <PpLoading onClose={goBack} where={`${where} · 看单词写音标`} kind="rows" />;
  }

  if (phase === 'error') {
    return <PpError onClose={goBack} where={`${where} · 看单词写音标`} error={error} />;
  }

  const total = lesson?.items.length ?? 0;
  const wrongLeft = rows.filter(r => r.result && !r.result.all_correct).length;

  // ---- 只管显示的几个数(不改作答状态) ----
  // 一行写满了没有: 第二遍里锁住的对的行 editable 是空的,也算写满
  const rowFilled = (r: RowState) => r.editable.every(j => r.slots[j] != null);
  const filledRows = rows.filter(rowFilled).length;
  const redoRows = rows.filter(r => r.editable.length > 0).length;
  const slotTotal = rows.reduce((n, r) => n + r.editable.length, 0);
  // 第二遍写对的行(第一遍错过): 黄底「第二遍对」,和一遍就对的绿底分开
  const secondRight = (r: RowState) => pass === 2 && r.editable.length > 0 && !!r.result?.all_correct;

  const steps: PpStep[] = [
    {
      label: '第一遍',
      state: pass === 1 && phase === 'filling' ? 'now' : 'done',
      pct: pass === 1 ? 1 - remaining / Math.max(1, slotTotal) : undefined,
    },
    {
      label: '第二遍 · 只填元音',
      state: pass === 2
        ? (phase === 'filling' ? 'now' : 'done')
        : phase === 'checked' && wrongLeft === 0 ? 'done' : 'todo',
      pct: pass === 2 ? 1 - remaining / Math.max(1, slotTotal) : undefined,
    },
  ];

  const mapTone = (i: number) => {
    const r = rows[i];
    if (!r) return '';
    if (phase === 'filling' && i === activeRow) return 'eh-cur';
    if (r.result) return r.result.all_correct ? (secondRight(r) ? 'eh-mid' : 'eh-ok') : 'eh-no';
    if (pass === 2) return 'eh-no';
    return rowFilled(r) ? 'eh-a' : '';
  };

  const submitBtn = (
    <button
      type="button"
      onClick={handleSubmit}
      disabled={remaining > 0 || checking}
      className="eh-btn eh-btn-primary eh-block"
    >
      {checking && <span className="eh-pp-spin" aria-hidden />}
      <span className="eh-trunc">
        {checking ? '在判…' : remaining > 0 ? `还有 ${remaining} 格没填` : pass === 2 ? '再交一次' : '交卷'}
      </span>
      {!checking && remaining === 0 && <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>}
    </button>
  );

  const doneText = wrongLeft === 0
    ? '这一页全对了'
    : pass === 1
      ? `${wrongLeft} 个词不对,再填一遍 —— 这次只填元音`
      : `${wrongLeft} 个词仍不对,正确答案已经标在那一行里`;

  return (
    <div className="eh-root eh-stage eh-pp eh-pp-fixed eh-pp-wide eh-pp-fill">
      <PpStageTop
        onClose={() => setAsking(true)}
        where={`${where} · 看单词写音标 · 整页版`}
        count={`${phase === 'checked' ? rightCount : filledRows}/${total}`}
        steps={steps}
      />

      {/* 词表独立滚动,键盘和交卷一直在(手机在下面,电脑在右边)—— 键盘压在词表上会吃掉半屏 */}
      <div className="eh-pp-wrap">
        <main className="eh-pp-main">
          {phase === 'filling' && pass === 2 && (
            <p className="eh-pp-sumline">
              {rightCount} 个对了 · {redoRows} 个再填一遍,这次只填元音(辅音已经帮你填好),还剩 {remaining} 格
            </p>
          )}
          <div className="eh-pp-rows">
            {lesson?.items.map((it, i) => (
              <WordRow
                key={it.id}
                index={i}
                word={it.word}
                meaning={it.meaning}
                slots={rows[i]?.slots ?? []}
                editable={rows[i]?.editable ?? []}
                active={phase === 'filling' && i === activeRow}
                cursor={cursor}
                correct={rows[i]?.result?.per_slot}
                answerDisplay={rows[i]?.result?.answer_display}
                onFocusRow={() => focusRow(i)}
                onSlotClick={c => { setActiveRow(i); setCursor(c); }}
                second={!!rows[i] && secondRight(rows[i])}
                tag={rows[i] && pass === 2 && rows[i].editable.length > 0 && !rows[i].result
                  ? <span className="eh-pp-tag">只填元音</span>
                  : rows[i] && secondRight(rows[i])
                    ? <span className="eh-pp-tag is-ok">第二遍对</span>
                    : null}
              />
            ))}
          </div>
        </main>

        <div className="eh-pp-rcol">
          {phase === 'filling' ? (
            <div className="eh-pp-dock">
              <IpaKeyboard
                skin="eh"
                onKey={handleKey}
                onBackspace={handleBackspace}
                onClear={handleClearRow}
                full={cursor < 0}
                highlight={lesson?.highlight}
                action={submitBtn}
              />
            </div>
          ) : (
            <div className="eh-pp-dock eh-pp-donebox eh-fade">
              <p role="status">{doneText}</p>
              {wrongLeft > 0 && pass === 1 ? (
                <>
                  <button type="button" onClick={handleSecondPass} className="eh-btn eh-btn-primary eh-block eh-lg">
                    再填一遍(只填元音)
                  </button>
                  <button type="button" onClick={goBack} className="eh-btn eh-btn-ghost eh-block">完成</button>
                </>
              ) : (
                <button type="button" onClick={goBack} className="eh-btn eh-btn-green eh-block eh-lg">完成</button>
              )}
            </div>
          )}

          <section className="eh-side-card eh-hide-m" aria-label="这一页的进度">
            <h3>
              这一页 {total} 个
              <small>
                {phase === 'checked'
                  ? `${rightCount} 个对了`
                  : pass === 2 ? `${redoRows} 个再填一遍` : `写了 ${filledRows} 个`}
              </small>
            </h3>
            <div className="eh-wordmap">
              {rows.map((_, i) => <span key={i} className={mapTone(i)}>{i + 1}</span>)}
            </div>
            {pass === 1 && phase === 'filling' ? (
              <div className="eh-legend">
                <span><i style={{ background: 'var(--orange-soft)' }} />写了</span>
                <span><i style={{ background: 'var(--paper-2)' }} />还空着</span>
                <span><i style={{ boxShadow: 'inset 0 0 0 2px var(--orange)' }} />现在</span>
              </div>
            ) : (
              <div className="eh-legend">
                <span><i style={{ background: 'var(--green-soft)' }} />对了</span>
                <span><i style={{ background: 'var(--yellow-soft)' }} />第二遍对</span>
                <span><i style={{ background: 'var(--coral-soft)' }} />还不对</span>
              </div>
            )}
          </section>
          {phase === 'filling' && (
            <section className="eh-side-card eh-hide-m">
              <h3>键盘就能写</h3>
              <div className="eh-keys">
                <div><span className="eh-kbd">↵</span> 交这一页(格子都填满以后)</div>
                <div><span className="eh-kbd">⌫</span> 删一个音</div>
                <div><span className="eh-kbd">Esc</span> 先不写了(会先问一句)</div>
              </div>
            </section>
          )}
        </div>
      </div>

      <PpExitSheet
        open={asking}
        onStay={stay}
        onLeave={goBack}
        stayLabel={phase === 'filling' ? '接着写' : '再看看'}
        text={phase !== 'filling'
          ? '这一遍已经交了,对错都记下了。'
          : pass === 2
            ? '第一遍的对错已经记下了;第二遍还没交,这次填的格子不会保存。'
            : '这一页还没交,写的格子不会保存。'}
      />
    </div>
  );
}
