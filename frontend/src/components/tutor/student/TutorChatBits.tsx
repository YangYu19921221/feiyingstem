/**
 * 学生端「问小鹰老师」聊天页的小件(2026-12 新设计「折纸课桌」)。
 * 教师端 TeacherTutor 仍用 components/tutor/TutorWaiting、FileChip 的旧样子,所以学生端另画一份,逻辑照抄:
 *
 * - TutorFace: 小鹰老师头像;还没出字时轻轻上下 + 右上角小红点(深度思考是天蓝点)
 * - TutorWait: 还没出字时的等待。三个跳点「在想」/ 调工具时文字呼吸「在查课本…」/ 深度思考天蓝 + 走秒;
 *   等满 8 秒、20 秒换一句安抚话(20 秒那句写明能停下、还没出字不算次数)—— 文案和 TutorWaiting.hintFor 一字不差
 * - FileTag: 发的文件(PDF / Word / txt)只显示文件名、类型、页数;内容服务器不存
 *
 * 读屏: 走秒的数字 aria-hidden,只念稳定的那句,不然每秒念一遍。减少动态效果时动画全停(tutor.css)。
 */
import { memo } from 'react';
import EhIcon from '../../eh/EhIcon';
import type { WaitKind } from '../TutorWaiting';

function hintFor(kind: WaitKind, waited: number): string {
  if (kind === 'stopping') return '';
  if (kind === 'deep') return waited >= 25 ? '难题想得久一点,快好了' : '';
  if (waited >= 20) return '比平时慢一点。等不及可以点右下角停下,还没出字就停不算次数';
  if (waited >= 8) return '还在想,马上就好';
  return '';
}

export const TutorFace = memo(function TutorFace({ busy = false, deep = false, big = false }: {
  busy?: boolean; deep?: boolean; big?: boolean;
}) {
  return (
    <span className={`eh-tu-av ${big ? 'eh-tu-av-big' : ''} ${busy ? 'tutor-bob' : ''} ${deep ? 'eh-tu-av-deep' : ''}`} aria-hidden="true">
      <img src="/tutor-avatar.jpg" alt="" />
      {busy && <span className="eh-tu-av-dot" />}
    </span>
  );
});

function Dots() {
  return <span className="eh-tu-dots" aria-hidden="true"><i /><i /><i /></span>;
}

/** compact: 已经出了一些字、中途去查东西时,挂在字下面的小一行(不给安抚话) */
export const TutorWait = memo(function TutorWait({ kind, label, secs = 0, waited = 0, compact = false }: {
  kind: WaitKind; label: string; secs?: number; waited?: number; compact?: boolean;
}) {
  const hint = compact ? '' : hintFor(kind, waited);
  return (
    <div className={`eh-tu-wait ${compact ? 'eh-tu-wait-compact' : ''}`} role="status" aria-live="polite">
      {kind === 'deep' && !compact && <span className="eh-tu-deep">深度思考</span>}
      <div className="eh-tu-wait-line">
        {kind === 'deep' ? (
          <span className="eh-tu-wait-deep">
            {label}
            {secs > 0 && <span className="eh-num" aria-hidden="true"> {secs} 秒</span>}
          </span>
        ) : kind === 'tool' ? (
          <span className="eh-tu-scan">{label}</span>
        ) : (
          <span className={kind === 'stopping' ? 'eh-faint' : 'eh-tu-wait-think'}>{label}</span>
        )}
        {kind !== 'tool' && <Dots />}
      </div>
      {kind === 'deep' && !compact && !hint && <div className="eh-t-xs eh-faint">更强的模型先想再答,慢几秒</div>}
      {hint && <div className="eh-t-xs eh-faint">{hint}</div>}
    </div>
  );
});

const KIND_LABEL: Record<string, string> = { pdf: 'PDF', docx: 'Word', doc: 'Word', txt: '文本' };

function sizeText(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

/** 文件小卡: 输入框上面(还没发,右上角叉能去掉)/ 孩子自己的橙色气泡里(onWarm) */
export const FileTag = memo(function FileTag({ name, kind, pages, size, onRemove, onWarm = false }: {
  name: string; kind: string; pages?: number | null; size?: number; onRemove?: () => void; onWarm?: boolean;
}) {
  const meta = [KIND_LABEL[kind] || '文件', pages ? `${pages} 页` : '', sizeText(size)].filter(Boolean).join(' · ');
  return (
    <span className={`eh-tu-file ${onWarm ? 'eh-tu-file-warm' : ''} ${onRemove ? 'eh-tu-file-rm' : ''}`}>
      <span className="eh-tu-file-ico"><EhIcon name="clip" size={18} /></span>
      <span className="eh-tu-file-txt">
        <span className="eh-tu-file-name" title={name}>{name}</span>
        <span className="eh-tu-file-meta">{meta}</span>
      </span>
      {onRemove && (
        <button type="button" onClick={onRemove} className="eh-tu-x" aria-label={`不发 ${name}`}>
          <EhIcon name="close" size={14} />
        </button>
      )}
    </span>
  );
});
