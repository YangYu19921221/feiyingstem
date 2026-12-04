/**
 * 电脑(≥1100)学习舞台右边那一栏的几张卡(原型 .stage-side .side-card):
 * 这一轮的题号格、刚写错的词(带喇叭)、键盘就能做。手机上整栏不出现,内容在别处都有。
 */
import type { ReactNode } from 'react';
import EhIcon from '../eh/EhIcon';
import type { MapCell } from './stepStates';

export interface LegendItem {
  /** 小方块的颜色(写 CSS 变量名或颜色),'cur' = 橙框 */
  swatch: string;
  text: ReactNode;
}

const LEGEND_STYLE = (swatch: string) => (swatch === 'cur'
  ? { boxShadow: 'inset 0 0 0 2px var(--orange)' }
  : { background: swatch });

export function SideMapCard({ title, small, cells, legend, note }: {
  title: ReactNode;
  small?: ReactNode;
  cells: MapCell[];
  legend?: LegendItem[];
  note?: ReactNode;
}) {
  // 一整单元 59 个词时 5 列要排 12 行,把下面「键盘就能做」挤出屏幕;多于 30 格改 10 列小格
  return (
    <div className={`eh-side-card${cells.length > 30 ? ' eh-pr-densemap' : ''}`}>
      <h3>{title}{small != null && <small>{small}</small>}</h3>
      <div className="eh-wordmap" aria-hidden="true">
        {cells.map((c, i) => <span key={i} className={c ? `eh-${c}` : undefined}>{i + 1}</span>)}
      </div>
      {legend && legend.length > 0 && (
        <div className="eh-legend">
          {legend.map((l, i) => <span key={i}><i style={LEGEND_STYLE(l.swatch)} />{l.text}</span>)}
        </div>
      )}
      {note && <p className="eh-t-xs eh-muted" style={{ margin: '10px 0 0' }}>{note}</p>}
    </div>
  );
}

export interface SideWord {
  key: string | number;
  word: string;
  line: ReactNode;
  onSpeak?: () => void;
}

export function SideWordsCard({ title, small, items }: { title: ReactNode; small?: ReactNode; items: SideWord[] }) {
  if (items.length === 0) return null;
  return (
    <div className="eh-side-card">
      <h3>{title}{small != null && <small>{small}</small>}</h3>
      <div className="eh-side-words">
        {items.map((w) => (
          <div className="eh-sw" key={w.key}>
            {w.onSpeak && (
              <button type="button" className="eh-speak eh-sm" aria-label={`听 ${w.word}`} onClick={w.onSpeak}>
                <EhIcon name="speaker" />
              </button>
            )}
            <div className="eh-grow">
              <div className="eh-word">{w.word}</div>
              <div className="eh-m">{w.line}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SideKeysCard({ title = '键盘就能做', rows }: { title?: ReactNode; rows: ReactNode[] }) {
  return (
    <div className="eh-side-card">
      <h3>{title}</h3>
      <div className="eh-keys">
        {rows.map((r, i) => <div key={i}>{r}</div>)}
      </div>
    </div>
  );
}

/** 键帽 */
export function Kbd({ children }: { children: ReactNode }) {
  return <span className="eh-kbd">{children}</span>;
}
