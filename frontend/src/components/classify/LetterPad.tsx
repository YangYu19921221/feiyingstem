/**
 * 页面里的字母键盘(手机 / 平板,分类学习的听写、照着写、过关拼写题)
 *
 * 系统键盘每换一个词就收起再弹出,页面跟着上下跳。这个键盘钉在屏幕下面,换词不动。
 * 规矩:
 * - 键的排法固定,不按当前单词增减(多出一个「.」就是在提示答案)
 * - 大写: ⇧ 按一下 = 下一个字母大写,按两下 = 锁住,第三下 = 回小写
 * - 词库里少见的符号和数字在「符」那一页
 * - 主按钮(写好了 / 下一个 / 交卷)在右下角,交过卷以后字母键按不动,键盘还在原地
 */
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import '../../styles/pages/classify-pad.css';

export interface PadAction {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'green';
}

interface Props {
  onType: (ch: string) => void;
  onDelete: () => void;
  action: PadAction;
  /** false = 现在不能打字(交过卷了) */
  typing?: boolean;
  /** 换题时回到小写字母页 */
  resetKey?: string | number;
}

const LETTERS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map(r => r.split(''));
const SYMBOLS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['.', ',', '?', '!', ':', ';', '"', '(', ')'],
  ['/', '…', 'é', 'ç'],
];
const NAMES: Record<string, string> = { "'": '撇号', '-': '连字符', ' ': '空格', '.': '句号', ',': '逗号' };

type Shift = 'off' | 'once' | 'lock';

export default function LetterPad({ onType, onDelete, action, typing = true, resetKey }: Props) {
  const [shift, setShift] = useState<Shift>('off');
  const [symbols, setSymbols] = useState(false);
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) { setLastKey(resetKey); setShift('off'); setSymbols(false); }

  // 按住 ⌫ 连着删
  const repeatRef = useRef<number[]>([]);
  const deleteRef = useRef(onDelete);
  useEffect(() => { deleteRef.current = onDelete; });
  const stopRepeat = () => { repeatRef.current.forEach(t => clearTimeout(t)); repeatRef.current = []; };
  useEffect(() => stopRepeat, []);

  /**
   * 手指按下就算(和系统键盘一样跟手);preventDefault 不抢焦点。
   * 随后那个 click 要认出来丢掉;没有指针事件的老系统(iOS 12)和读屏只发 click,那就靠 click
   */
  const press = (fn: () => void) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => { e.preventDefault(); e.currentTarget.dataset.down = '1'; if (typing) fn(); },
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      if (e.currentTarget.dataset.down) { delete e.currentTarget.dataset.down; return; }
      if (typing) fn();
    },
  });

  const put = (ch: string) => {
    onType(shift === 'off' ? ch : ch.toUpperCase());
    if (shift === 'once') setShift('off');
  };

  const charKey = (ch: string, cls = '') => {
    const shown = shift === 'off' || symbols ? ch : ch.toUpperCase();
    return (
      <button key={ch} type="button" className={`eh-lp-key${cls}`} disabled={!typing} aria-label={NAMES[ch] ?? shown}
        {...press(() => (symbols ? onType(ch) : put(ch)))}>
        {shown}
      </button>
    );
  };

  const rows = symbols ? SYMBOLS : LETTERS;

  return (
    <div className="eh-lp" role="group" aria-label="字母键盘" onContextMenu={e => e.preventDefault()} onTouchStart={() => {}}>
      <div className="eh-lp-row">{rows[0].map(c => charKey(c))}</div>
      <div className="eh-lp-row is-mid">{rows[1].map(c => charKey(c))}</div>
      <div className="eh-lp-row">
        {!symbols && (
          <button type="button" className={`eh-lp-key is-fn is-wide${shift !== 'off' ? ' is-on' : ''}${shift === 'lock' ? ' is-lock' : ''}`}
            disabled={!typing} aria-label={shift === 'off' ? '大写' : shift === 'once' ? '下一个字母大写' : '大写已锁住'}
            aria-pressed={shift !== 'off'}
            {...press(() => setShift(s => (s === 'off' ? 'once' : s === 'once' ? 'lock' : 'off')))}>
            {shift === 'lock' ? '⇪' : '⇧'}
          </button>
        )}
        {rows[2].map(c => charKey(c))}
        <button type="button" className="eh-lp-key is-fn is-wide" disabled={!typing} aria-label="删除"
          onPointerDown={e => {
            e.preventDefault();
            e.currentTarget.dataset.down = '1';
            if (!typing) return;
            stopRepeat();
            onDelete();
            repeatRef.current.push(window.setTimeout(function again() {
              deleteRef.current();
              repeatRef.current.push(window.setTimeout(again, 90));
            }, 450));
          }}
          onPointerUp={stopRepeat}
          onPointerLeave={stopRepeat}
          onPointerCancel={stopRepeat}
          onClick={e => {
            if (e.currentTarget.dataset.down) { delete e.currentTarget.dataset.down; return; }
            if (typing) onDelete();
          }}>
          ⌫
        </button>
      </div>
      <div className="eh-lp-row">
        <button type="button" className="eh-lp-key is-fn is-toggle" disabled={!typing}
          aria-label={symbols ? '回到字母' : '数字和符号'} {...press(() => setSymbols(v => !v))}>
          {symbols ? 'abc' : '符'}
        </button>
        {["'", '-'].map(c => (
          <button key={c} type="button" className="eh-lp-key" disabled={!typing} aria-label={NAMES[c]} {...press(() => onType(c))}>{c}</button>
        ))}
        <button type="button" className="eh-lp-key is-space" disabled={!typing} {...press(() => onType(' '))}>空格</button>
        <button type="button" className={`eh-lp-key is-go is-${action.tone ?? 'primary'}`} disabled={action.disabled}
          onPointerDown={e => e.preventDefault()} onClick={action.onPress}>
          {action.label}
        </button>
      </div>
    </div>
  );
}
