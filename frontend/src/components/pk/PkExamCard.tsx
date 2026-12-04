import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { imeSafeInputProps } from '../../utils/noSuggestInput';
import { useAudio } from '../../hooks/useAudio';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import EhIcon from '../eh/EhIcon';

/** 过关题型(与后端 adapters.EXAM_TYPES 对齐) */
export type PkExamType = 'en_to_cn' | 'cn_to_en' | 'listening' | 'spelling';

interface PkExamCardProps {
  word: { id: number; word: string; translation: string };
  examType: PkExamType;
  /** 选择题(en_to_cn/cn_to_en)的选项;听写/拼写为空 */
  options?: string[];
  /** 选择题回传 {selected};听写/拼写回传 {text}。ms=作答耗时 */
  onSelect: (selected: string, ms: number) => void;
  onText: (text: string, ms: number) => void;
  disabled?: boolean;
  /** 实时连接断开时锁定作答，但保留当前输入，恢复后可继续。 */
  offline?: boolean;
  /** 服务端超时(ms),仅用于本地倒计时显示,判分以服务端为准 */
  timeoutMs?: number;
}

const TYPE_CONFIG: Record<PkExamType, { label: string; instruction: string }> = {
  en_to_cn: { label: '英译中', instruction: '选择正确的中文意思' },
  cn_to_en: { label: '中译英', instruction: '选择对应的英文单词' },
  listening: { label: '听音拼写', instruction: '听清发音，拼出完整单词' },
  spelling: { label: '看义拼写', instruction: '根据中文意思拼出英文单词' },
};

/**
 * PK 过关检测的一道题(学习舞台 eh-qcard 样子)。
 * 判分在服务器: 选了 / 交了之后选项不变红变绿,下一题来了才换(原型「打进去的字母不变色」)。
 * 电脑上选择题可以按 1–4 或 A–D 直接选;换题后 350ms 内的点击 / 按键不算(上一题最后那一下会点穿到这一题)。
 */
export default function PkExamCard({
  word,
  examType,
  options = [],
  onSelect,
  onText,
  disabled = false,
  offline = false,
  timeoutMs = 30_000,
}: PkExamCardProps) {
  const [text, setText] = useState('');
  const [remaining, setRemaining] = useState(timeoutMs);
  const [playCount, setPlayCount] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [hasSubmittedText, setHasSubmittedText] = useState(false);
  const startRef = useRef<number>(Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion();
  const { playAudio } = useAudio();
  const { markShown, isAccidentalTap } = useAccidentalTapGuard(350);

  const isChoice = examType === 'en_to_cn' || examType === 'cn_to_en';
  const isInput = examType === 'listening' || examType === 'spelling';
  const config = TYPE_CONFIG[examType];

  // 切题重置(word.id 或题型变化都重置);听写题自动播一次发音。
  useEffect(() => {
    let cancelled = false;
    let actionTimer: number | undefined;

    setText('');
    setPlayCount(0);
    setIsPlaying(false);
    setSelectedOption(null);
    setHasSubmittedText(false);
    startRef.current = Date.now();
    setRemaining(timeoutMs);
    markShown();

    const tick = () => {
      const next = Math.max(0, timeoutMs - (Date.now() - startRef.current));
      setRemaining(next);
      if (next === 0) window.clearInterval(timer);
    };
    const timer = window.setInterval(tick, 1000);

    if (examType === 'listening') {
      actionTimer = window.setTimeout(async () => {
        if (cancelled) return;
        setIsPlaying(true);
        try {
          await playAudio(word.word, 1, word.id);
          if (!cancelled) setPlayCount(1);
        } finally {
          if (!cancelled) {
            setIsPlaying(false);
            inputRef.current?.focus();
          }
        }
      }, 300);
    } else if (isInput) {
      actionTimer = window.setTimeout(() => inputRef.current?.focus(), 100);
    }

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (actionTimer !== undefined) window.clearTimeout(actionTimer);
    };
  }, [examType, isInput, markShown, playAudio, timeoutMs, word.id, word.word]);

  const replay = async () => {
    if (playCount >= 3 || isPlaying || disabled || offline) return;
    setIsPlaying(true);
    try {
      await playAudio(word.word, 1, word.id);
      setPlayCount((count) => Math.min(3, count + 1));
    } finally {
      setIsPlaying(false);
    }
  };

  const submitText = () => {
    if (disabled || offline || hasSubmittedText || remaining <= 0 || !text.trim()) return;
    setHasSubmittedText(true);
    onText(text.trim(), Date.now() - startRef.current);
  };

  const pick = (option: string) => {
    if (disabled || offline || remaining <= 0 || selectedOption !== null) return;
    setSelectedOption(option);
    onSelect(option, Date.now() - startRef.current);
  };

  // 选择题键盘直选: 1–4 / A–D。输入法组字中、按住不放、焦点在输入框里都不算。
  const pickRef = useRef(pick);
  useEffect(() => { pickRef.current = pick; });
  useEffect(() => {
    if (!isChoice) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const k = e.key.toLowerCase();
      const idx = ['1', '2', '3', '4'].indexOf(k) >= 0 ? Number(k) - 1 : ['a', 'b', 'c', 'd'].indexOf(k);
      if (idx < 0 || idx >= options.length) return;
      e.preventDefault();
      if (isAccidentalTap()) return;
      pickRef.current(options[idx]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isChoice, isAccidentalTap, options]);

  const spellingHint = word.word
    ? `${word.word[0]}${' ·'.repeat(Math.max(0, word.word.length - 1))}`
    : '';
  const secondsLeft = Math.max(0, Math.ceil(remaining / 1000));
  const timeExpired = remaining <= 0;
  const timeIsUrgent = secondsLeft <= 5;
  const timeIsLow = secondsLeft <= 10;
  const timeProgress = timeoutMs > 0 ? Math.min(100, Math.max(0, (remaining / timeoutMs) * 100)) : 0;
  const inputLocked = disabled || offline || timeExpired || hasSubmittedText;
  const choiceLocked = disabled || offline || timeExpired || selectedOption !== null;
  const answerSubmitted = selectedOption !== null || hasSubmittedText;
  const tone = timeIsUrgent ? 'eh-urgent' : timeIsLow ? 'eh-low' : '';

  return (
    <section className="eh-qcard eh-pk-exam eh-fade" aria-busy={disabled} aria-labelledby="pk-exam-heading">
      <h2 id="pk-exam-heading" className="eh-pk-sr">{config.label}：{config.instruction}</h2>
      <div className="eh-row eh-between">
        <span className="eh-chip eh-sky">{config.label}</span>
        <span className={`eh-pk-qtime ${tone}`} role="timer" aria-label={timeExpired ? '本题时间到' : `剩余 ${secondsLeft} 秒`}>
          <span className="eh-num">{secondsLeft}</span> 秒
        </span>
      </div>
      <div className={`eh-timer eh-pk-timer ${tone}`} aria-hidden="true">
        <motion.i
          style={{ transformOrigin: 'left center', width: '100%' }}
          initial={false}
          animate={{ scaleX: timeProgress / 100 }}
          transition={{ duration: reduceMotion ? 0 : 0.25, ease: 'linear' }}
        />
      </div>

      <div className="eh-pk-prompt">
        <div className="eh-t-sm eh-b eh-muted">{config.instruction}</div>

        {examType === 'en_to_cn' && <div className="eh-bigword eh-pk-word">{word.word}</div>}
        {examType === 'cn_to_en' && <div className="eh-pk-mean">{word.translation}</div>}

        {examType === 'listening' && (
          <>
            <button
              type="button"
              className={`eh-speak eh-lg ${isPlaying ? 'eh-pk-playing' : ''}`}
              onClick={() => void replay()}
              disabled={playCount >= 3 || isPlaying || disabled || offline || timeExpired}
              aria-label={isPlaying ? '正在加载发音' : playCount >= 3 ? '播放次数已用完' : '播放发音'}
              aria-describedby="pk-listening-count"
            >
              <EhIcon name="speaker" size={34} />
            </button>
            <p id="pk-listening-count" className="eh-t-sm eh-muted eh-pk-tight">
              {isPlaying ? '正在加载发音…' : playCount >= 3 ? '播放次数已用完' : <>还可以播放 <b className="eh-num eh-pk-ink">{Math.max(0, 3 - playCount)}</b> 次</>}
            </p>
          </>
        )}

        {examType === 'spelling' && (
          <>
            <div className="eh-pk-mean">{word.translation}</div>
            <p className="eh-t-sm eh-muted eh-pk-tight">
              首字母提示：<span className="eh-pk-hint">{spellingHint}</span>
            </p>
          </>
        )}
      </div>

      {(offline || timeExpired) && !answerSubmitted && (
        <div className="eh-warnline" role="status">
          {offline ? '实时连接暂时中断，恢复后可以继续作答。' : '本题时间到，正在等待下一题。'}
        </div>
      )}

      {isChoice && (
        <fieldset disabled={choiceLocked} className="eh-pk-fieldset">
          <legend className="eh-pk-sr">{config.instruction}</legend>
          {options.length > 0 ? (
            <div className="eh-opts eh-two">
              {options.map((option, index) => {
                const selected = selectedOption === option;
                return (
                  <button
                    key={`${option}-${index}`}
                    type="button"
                    onClick={() => { if (isAccidentalTap()) return; pick(option); }}
                    disabled={choiceLocked}
                    aria-pressed={selected}
                    className={`eh-opt ${selected ? 'eh-pick' : ''} ${choiceLocked && !selected ? 'eh-dim' : ''} ${examType === 'cn_to_en' ? 'eh-pk-opt-word' : ''}`}
                  >
                    <span className="eh-letter">{String.fromCharCode(65 + index)}</span>
                    <span className="eh-grow eh-pk-opttext">{option}</span>
                    {index < 4 && <span className="eh-kbd eh-hide-m">{index + 1}</span>}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="eh-warnline" role="status">题目选项正在准备，请稍候。</div>
          )}
        </fieldset>
      )}

      {isInput && (
        <div className="eh-col eh-gap-8">
          <label htmlFor={`pk-exam-answer-${word.id}`} className="eh-pk-sr">输入英文答案</label>
          <input
            {...imeSafeInputProps()}
            id={`pk-exam-answer-${word.id}`}
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.repeat || event.nativeEvent.isComposing) return;
              submitText();
            }}
            disabled={inputLocked}
            aria-describedby="pk-exam-input-help"
            className="allow-select eh-field eh-pk-answer"
            placeholder="输入英文单词"
          />
          <button
            type="button"
            onClick={submitText}
            disabled={inputLocked || !text.trim()}
            className="eh-btn eh-btn-primary eh-block eh-lg"
          >
            {hasSubmittedText || disabled
              ? '提交中…'
              : timeExpired
                ? '本题时间到'
                : offline
                  ? '等待连接恢复'
                  : <>提交答案 <span className="eh-kbd eh-hide-m">↵</span></>}
          </button>
          <p id="pk-exam-input-help" className="eh-t-xs eh-faint eh-center eh-pk-tight">打完按回车或点「提交答案」· 答错不扣分</p>
        </div>
      )}

      {answerSubmitted && (
        <div className="eh-pk-sent" role="status" aria-live="polite">
          答案已提交，正在准备下一题…
        </div>
      )}
    </section>
  );
}
