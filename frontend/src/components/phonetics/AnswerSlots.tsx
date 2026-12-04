/**
 * 答案格 [ _ _ _ ]
 *
 * 格子数 = 答案音素个数,等于告诉学生这词几个音 —— 这是刻意保留的脚手架,
 * 省掉「长度也要猜」的额外难度(全书答案 2~8 个音素,平均 3.8)。
 * 第二遍只挖元音格,辅音已填好并置灰,聚焦这一节真正的教学点。
 */
interface Props {
  /** 每格当前内容,null = 空 */
  slots: (string | null)[];
  /** 可编辑的格下标(第一遍=全部,第二遍=仅元音格) */
  editable: number[];
  /** 当前光标所在格;传 -1 表示本行不是作答行 */
  cursor: number;
  /** 判过之后每格对错;未判时传 undefined */
  correct?: (boolean | null)[];
  onSlotClick?: (i: number) => void;
  /** 整页布局用的紧凑尺寸:一页 20 行要放得下 */
  compact?: boolean;
  /**
   * 显式指定尺寸(卡片模式用)。不传则按 compact 回落到原来两档,老调用点零改动。
   * 卡片上要按音素个数选档 —— 8 个音素用 lg 会在手机上撑出横向滚动。
   * xs / xxs: 一屏 6 张卡(手机两列)用,一张卡只有约 160px 宽,不印方括号;电脑上三列放大一档
   */
  size?: Size;
  /**
   * 学生端新设计(折纸课桌)的样子: 元音橙字、辅音天蓝字、对的绿格、错的红格、第二遍回填的辅音虚线灰格,不印方括号。
   * 不传 = 原来的样子(音标听力照旧)。格子的可点、禁用、读屏文字都和原来一样
   */
  skin?: 'eh';
}

type Size = 'xxs' | 'xs' | 'compact' | 'md' | 'lg';

const BOX: Record<Size, { box: string; wrap: string; gap: string; bracket: boolean }> = {
  // 三列 9 张卡时手机上一张卡约 115px: 8 个音 × 13px + 间距要塞得下,所以格子按字宽来、边框细一档
  xxs: { box: 'h-7 min-w-[0.8rem] px-0 text-[13px] border md:h-10 md:min-w-[1.7rem] md:border-2 md:text-lg', wrap: 'text-[13px] md:text-lg', gap: 'gap-px md:gap-0.5', bracket: false },
  xs: { box: 'h-8 min-w-[1.5rem] px-0.5 text-base md:h-10 md:min-w-[2rem] md:text-xl', wrap: 'text-base md:text-xl', gap: 'gap-0.5 md:gap-1', bracket: false },
  compact: { box: 'h-9 min-w-[2.1rem] px-1 text-lg', wrap: 'text-lg', gap: 'gap-1', bracket: true },
  md: { box: 'h-12 min-w-[2.5rem] px-1 text-2xl', wrap: 'text-2xl', gap: 'gap-1', bracket: true },
  lg: { box: 'h-14 min-w-[3rem] px-1 text-3xl', wrap: 'text-3xl', gap: 'gap-1', bracket: true },
};

import { isVowel, STRESS_MARK } from '../../utils/ipaPhonemes';
import '../../styles/pages/phonetic-practice.css';

export default function AnswerSlots({
  slots, editable, cursor, correct, onSlotClick, compact = false, size, skin,
}: Props) {
  const canEdit = new Set(editable);

  if (skin === 'eh') {
    const sz = size ?? (compact ? 'compact' : 'lg');
    return (
      <div className="eh-pp-slots" data-size={sz}>
        {slots.map((v, i) => {
          const editing = canEdit.has(i);
          const judged = correct?.[i];
          const isCursor = i === cursor && editing && judged == null;
          // 重音符题目里印好了、不用填(判分也不算):不画格子,只印一个记号(见下面原来的样子那段说明)
          if (v === STRESS_MARK && !editing) {
            return (
              <span key={i} role="img" aria-label="重音记号,已印好不用填" title="重音记号:已经印好,不用填" className="eh-pp-stress">
                {STRESS_MARK}
              </span>
            );
          }
          const tone = judged === true ? 'is-ok'
            : judged === false ? 'is-bad'
              : !editing ? 'is-pre'
                : isCursor ? 'is-cur' : '';
          const kind = v == null ? '' : isVowel(v) ? 'is-v' : 'is-c';
          return (
            <button
              key={i}
              type="button"
              onClick={e => { e.stopPropagation(); if (editing) onSlotClick?.(i); }}
              disabled={!editing || judged != null}
              aria-label={`第 ${i + 1} 格${v ? `:${v}` : ':空'}`}
              className={`eh-pp-slot ${kind} ${tone}`}
            >
              {v ?? ''}
            </button>
          );
        })}
      </div>
    );
  }
  const { box, wrap, gap, bracket } = BOX[size ?? (compact ? 'compact' : 'lg')];

  return (
    <div className={`flex items-center font-mono ${gap} ${wrap}`}>
      {bracket && <span className="text-slate-300">[</span>}
      {slots.map((v, i) => {
        const editing = canEdit.has(i);
        const judged = correct?.[i];
        const isCursor = i === cursor && editing && judged == null;

        // 重音符是题目印好的(不是一个音、不用填、判分也不算):不画格子,只印一个记号,
        // 否则孩子会把第一个音填进这格,后面整排错一格(生产 177 道带重音的题都在第 0 格)
        if (v === STRESS_MARK && !editing) {
          return (
            <span
              key={i}
              role="img"
              aria-label="重音记号,已印好不用填"
              title="重音记号:已经印好,不用填"
              className="-mx-0.5 self-start font-bold leading-none text-slate-500"
            >
              {STRESS_MARK}
            </span>
          );
        }

        // 元音格标出来:与 ColoredPhonetic「元音深、辅音浅」同一套口径。
        // 第二遍只挖元音,颜色让"要填的就是元音"这件事在第一遍就看得见
        const vowel = v != null && isVowel(v);

        let tone = vowel
          ? 'border-orange-200 text-orange-600 font-bold'
          : 'border-slate-200 text-slate-800';
        if (judged === true) {
          tone = vowel
            ? 'border-emerald-400 bg-emerald-50 text-emerald-700 font-bold'
            : 'border-emerald-300 bg-emerald-50 text-emerald-600';
        } else if (judged === false) {
          tone = 'border-rose-300 bg-rose-50 text-rose-600 font-bold';
        } else if (!editing) {
          // 第二遍回填的辅音:置灰不抢注意力,该被看见的是待填的元音格
          tone = 'border-transparent bg-slate-50 text-slate-400';
        } else if (isCursor) {
          tone = 'border-orange-400 bg-orange-50 text-slate-800';
        }

        return (
          <button
            key={i}
            type="button"
            onClick={e => { e.stopPropagation(); if (editing) onSlotClick?.(i); }}
            disabled={!editing || judged != null}
            aria-label={`第 ${i + 1} 格${v ? `:${v}` : ':空'}`}
            className={[
              'flex shrink-0 items-center justify-center',
              size === 'xxs' ? 'rounded-md' : 'rounded-lg border-2',
              'transition disabled:cursor-default',
              box, tone,
              isCursor ? 'animate-pulse' : '',
            ].join(' ')}
          >
            {v ?? <span className="text-slate-300">_</span>}
          </button>
        );
      })}
      {bracket && <span className="text-slate-300">]</span>}
    </div>
  );
}
