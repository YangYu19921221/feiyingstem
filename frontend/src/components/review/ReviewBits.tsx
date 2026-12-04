/**
 * 复习页、错题本、错题闯关、错题练习共用的几个小件(2026-12 学生端新设计「折纸课桌」)。
 * 只被这几页用到;别的页面要用,先挪到 components/eh/。
 */
import { memo } from 'react';
import { segmentIpa } from '../../utils/ipaPhonemes';
import '../../styles/pages/review-bits.css';

/** 音标按「元音橙、辅音天蓝」上色(全站一致的规矩);认不出的字符原样灰着,不吞掉 */
export const EhIpaText = memo(function EhIpaText({ ipa, className = '' }: { ipa: string | null | undefined; className?: string }) {
  const raw = (ipa || '').trim();
  if (!raw) return null;
  const segs = segmentIpa(raw);
  return (
    <span className={`eh-ipa eh-rvb-ipa ${className}`} aria-label={raw}>
      <span aria-hidden>/</span>
      {segs.map((s, i) => (
        <span key={i} aria-hidden className={s.kind === 'vowel' ? 'eh-rvb-v' : s.kind === 'consonant' ? 'eh-rvb-c' : undefined}>{s.text}</span>
      ))}
      <span aria-hidden>/</span>
    </span>
  );
});

function readMe(): { full_name?: string; username?: string } {
  try { return JSON.parse(localStorage.getItem('user') || '{}') || {}; } catch { return {}; }
}

/** 今天几月几日(北京时间,和后端的「今天」同口径) */
function todayLabel(): string {
  const parts = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' })
    .formatToParts(new Date());
  const m = parts.find((p) => p.type === 'month')?.value || '';
  const d = parts.find((p) => p.type === 'day')?.value || '';
  return `${m} 月 ${d} 日`;
}

/**
 * 学生身份(家长拍照时一眼知道是谁): 姓名首字 + 姓名 + 账号 + 今天的日期。
 * 和原来的 StudentIdentityBadge 同一个来源(localStorage 登录用户)。
 */
export const StudentWho = memo(function StudentWho({ size = 'md', showDate = true }: { size?: 'sm' | 'md'; showDate?: boolean }) {
  const me = readMe();
  const name = me.full_name || me.username || '同学';
  const account = me.username || '';
  return (
    <div className={`eh-rvb-who eh-rvb-who-${size}`}>
      <span className="eh-rvb-who-av" aria-hidden>{name.slice(0, 1)}</span>
      <div className="eh-grow">
        <div className="eh-sb eh-trunc">{name}</div>
        <div className="eh-t-xs eh-muted eh-trunc">
          {account ? `账号 @${account}` : ''}{account && showDate ? ' · ' : ''}{showDate ? todayLabel() : ''}
        </div>
      </div>
    </div>
  );
});
