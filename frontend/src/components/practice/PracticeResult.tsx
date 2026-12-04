/**
 * 练习页自己的结算(听写练习、句子填空用;拼写 / 选择 / 选词填空去 /student/completion)。
 * 样子照统一结算页(原型 learn/result.html、ds/BRIEF.md「结算」): 上面按结果换颜色的一块
 * (满分绿 great / 过关橙 good / 没过蓝 retry,没过不用红)+ 小鹰老师 + 分数从 0 数上来;
 * 下面几个数 → 要多练的词(带喇叭)→ 下一步按钮。电脑上左右两栏(eh.css 的 .eh-result)。
 *
 * 防误跳: 最后一题的「下一个」和这里的主按钮在同一片位置,结算页出来 350ms 内的点击和回车不算;按住回车不连发。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import EhIcon from '../eh/EhIcon';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { resultArt, type ArtFamily } from '../../utils/ehArt';
import { isControlTarget, isFieldTarget, keyName, modalOpen } from './stageKeys';
import '../../styles/pages/practice.css';

export interface ResultFact {
  v: ReactNode;
  k: ReactNode;
  /** 数字的颜色 */
  tone?: 'green' | 'orange' | 'sky';
}

export interface ResultWord {
  key: string | number;
  /** 第一行(单词,或整句里把正确的词标出来) */
  head: ReactNode;
  /** 第二行小字(你写的 / 看了答案) */
  line?: ReactNode;
  /** 第一行是句子(字小一点、可以折行) */
  sentence?: boolean;
  onSpeak?: () => void;
  speakLabel?: string;
}

export interface ResultAction {
  label: ReactNode;
  onClick: () => void;
  kind?: 'primary' | 'ghost' | 'text';
  /** 回车 = 这个按钮(只给一个) */
  enter?: boolean;
}

interface PracticeResultProps {
  /** 左上角一行(「七上 Unit 3 · 听写练习」) */
  where: ReactNode;
  /** 0–100;按它挑颜色和小鹰 */
  score: number;
  title: ReactNode;
  sub?: ReactNode;
  facts: ResultFact[];
  words?: ResultWord[];
  wordsTitle?: ReactNode;
  actions: ResultAction[];
  onClose: () => void;
  /** 要多练的词下面再放的几块(/student/completion 的宠物粮、学习建议);不传就没有 */
  extra?: ReactNode;
  /** 哪一套小鹰(拼写 / 选择 / 音标 / 句子 / 复习 / PK);不传用通用那 3 张 */
  art?: ArtFamily;
}

function tierOf(score: number): 'great' | 'good' | 'retry' {
  if (score >= 100) return 'great';
  if (score >= 60) return 'good';
  return 'retry';
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function PracticeResult({
  where, score, title, sub, facts, words = [], wordsTitle, actions, onClose, extra, art,
}: PracticeResultProps) {
  const tier = tierOf(score);
  const rootRef = useRef<HTMLDivElement>(null);
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();
  const [shown, setShown] = useState(() => (reducedMotion() ? score : 0));

  useEffect(() => { markShown(); }, [markShown]);

  // 分数从 0 数上来(约 0.9 秒);系统开了「减少动态效果」直接给最后的数
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 900);
      setShown(Math.round(score * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [score]);

  const guarded = (fn: () => void) => () => {
    if (isAccidentalTap()) return;
    fn();
  };

  // 回车 = 主按钮,Esc = 关掉;按住不连发、输入法组字不算、弹层开着不算
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || modalOpen()) return;
      if (isFieldTarget(e.target)) return;
      const k = keyName(e);
      if (k === 'escape') { e.preventDefault(); onClose(); return; }
      if (k !== 'enter' || isControlTarget(e.target)) return;
      const hit = rootRef.current?.querySelector<HTMLElement>('[data-key="enter"]');
      if (!hit) return;
      e.preventDefault();
      hit.classList.add('eh-pressed');
      window.setTimeout(() => hit.classList.remove('eh-pressed'), 140);
      hit.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const btnClass = (kind: ResultAction['kind']) => (
    kind === 'text' ? 'eh-btn eh-btn-text eh-block'
      : kind === 'ghost' ? 'eh-btn eh-btn-ghost eh-block'
        : 'eh-btn eh-btn-primary eh-block eh-lg'
  );

  return (
    <div ref={rootRef} className="eh-root eh-result eh-pr-result no-select">
      <section className={`eh-result-hero eh-${tier}`} aria-live="polite">
        {tier !== 'retry' && <div className="eh-confetti" aria-hidden="true" />}
        <div className="eh-pr-topline">
          <button type="button" className="eh-icon-btn" aria-label="关闭" onClick={onClose}>
            <EhIcon name="close" />
          </button>
          <span className="eh-trunc">{where}</span>
        </div>
        <div className="eh-art eh-fade">
          <img src={resultArt(tier, art)} alt="" />
        </div>
        <div className="eh-score eh-num" aria-label={`得分 ${score}`}>
          {shown}<small>分</small>
        </div>
        <h1 className="eh-h1">{title}</h1>
        {sub && <p className="eh-pr-sub">{sub}</p>}
      </section>

      <div className="eh-body">
        <div className="eh-stat3">
          {facts.map((f, i) => (
            <div className="eh-stat" key={i}>
              <div className={`eh-v${f.tone ? ` eh-c-${f.tone}` : ''}`}>{f.v}</div>
              <div className="eh-k">{f.k}</div>
            </div>
          ))}
        </div>

        {words.length > 0 && (
          <section className="eh-card eh-pad eh-pr-wrongs" aria-label="要多练的">
            <h2 className="eh-h3">
              {wordsTitle ?? `要多练的 ${words.length} 个`}
              <small>点喇叭听一遍</small>
            </h2>
            <div className="eh-pr-scroll">
              {words.map((w) => (
                <div className="eh-pr-wl" key={w.key}>
                  {w.onSpeak && (
                    <button type="button" className="eh-speak eh-sm" onClick={w.onSpeak} aria-label={w.speakLabel ?? '听一遍'}>
                      <EhIcon name="speaker" />
                    </button>
                  )}
                  <div className="eh-grow">
                    <div className={w.sentence ? 'eh-pr-sentline' : 'eh-word'}>{w.head}</div>
                    {w.line && <div className="eh-pr-yourline">{w.line}</div>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {extra}
      </div>

      <div className="eh-stage-dock">
        {actions.map((a, i) => (
          <button
            key={i}
            type="button"
            className={btnClass(a.kind)}
            onClick={guarded(a.onClick)}
            data-key={a.enter ? 'enter' : undefined}
          >
            {a.label}
            {a.enter && <span className="eh-kbd">↵</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
