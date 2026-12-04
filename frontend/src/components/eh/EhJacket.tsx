import { memo } from 'react';
import { fyCoverOf, pepCoverKey, type CoverBook } from '../../utils/ehCover';

/**
 * 学生端新书封: 人教版用真封面(只加书签带 / 进度 / 「短语」贴纸),别的书用飞鹰折纸封面。规则见 utils/ehCover。
 * 外层能点的元素由调用方给。
 */
function EhJacket({ book, progress, reading = false, locked = false, className = '' }: {
  book: CoverBook;
  progress?: number;
  reading?: boolean;
  locked?: boolean;
  className?: string;
}) {
  const pep = pepCoverKey(book);
  const phrase = /短语/.test(book.name);
  const done = (progress ?? 0) >= 100;
  const bar = progress !== undefined && progress > 0 && !locked
    ? <span className="eh-pbar"><i style={{ width: `${Math.min(100, progress)}%`, ...(done ? { background: 'var(--green-btn)' } : {}) }} /></span>
    : null;
  const label = `${book.name}${locked ? ',还没开通' : done ? ',学完了' : reading ? ',在学' : ''}`;
  if (pep) {
    return (
      <div className={`eh-jacket eh-real ${locked ? 'eh-locked' : ''} ${className}`} role="img" aria-label={label}
        style={{ backgroundImage: `url(/eh/covers/${pep}.jpg)` }}>
        {reading && !locked && <span className="eh-ribbon" />}
        {phrase && <span className="eh-sticker">短语</span>}
        {bar}
      </div>
    );
  }
  const fy = fyCoverOf(book);
  return (
    <div className={`eh-jacket eh-fy ${locked ? 'eh-locked' : ''} ${className}`} role="img" aria-label={label}
      style={{ ['--fc' as string]: fy.fc, backgroundImage: `url(${fy.img})` }}>
      <span className="eh-band" />
      <span className="eh-plate">
        <span className="eh-brandline"><i />飞鹰英语</span>
        <span className="eh-t">{fy.t}</span>
        <span className="eh-s">{fy.s}</span>
      </span>
      {reading && !locked && <span className="eh-ribbon" />}
      {phrase && <span className="eh-sticker">短语</span>}
      {bar}
    </div>
  );
}

export default memo(EhJacket);
