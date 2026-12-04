/**
 * 教材任务(老师 / 学校分配给孩子的书和单元): 「全部任务」页右边那一栏(BookTaskRow)和「教材任务」整页(BookTaskCard)共用。
 * 排法、哪几本先学、点了去哪,照原来的 StudentAssignments(2026-12-04 换成新设计时抽到这里,逻辑没动)。
 */
import type { StudentBookAssignmentResponse } from '../../api/assignments';
import EhJacket from '../eh/EhJacket';
import {
  assignerText, buttonText, deadlineChip, formatDate, grantChip, jacketBook, pctOf, scopeShort, scopeText, shortBook,
} from './bookTaskModel';

/** 「全部任务」页右边那一栏的一行 */
export function BookTaskRow({ a, onOpen }: { a: StudentBookAssignmentResponse; onOpen: (a: StudentBookAssignmentResponse) => void }) {
  const pct = pctOf(a);
  const dl = deadlineChip(a);
  const grant = grantChip(a);
  const meta = [assignerText(a), dl?.text, grant?.text].filter((t): t is string => Boolean(t));
  return (
    <div className="eh-li eh-hw-book">
      <div className="eh-hw-mini">
        <EhJacket book={jacketBook(a)} progress={pct} reading={pct > 0 && !a.is_completed} />
      </div>
      <div className="eh-grow">
        <div className="eh-h3 eh-trunc">{shortBook(a.book_name)} · {scopeShort(a)}</div>
        <div className={`eh-hw-meta eh-hw-hrtext ${dl?.tone === 'orange' || grant?.tone === 'coral' ? 'eh-hw-meta-hot' : ''}`}>
          {meta.map((t, i) => <span key={i}>{t}</span>)}
        </div>
        <div className="eh-bar eh-thin eh-mt-8" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`学了 ${pct}%`}>
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>
      <button
        type="button"
        className="eh-btn eh-btn-ghost eh-sm"
        onClick={() => onOpen(a)}
        disabled={a.is_completed}
        aria-label={`${buttonText(a)}「${a.book_name}」`}
      >
        {buttonText(a, true)}
      </button>
    </div>
  );
}

/** 「教材任务」整页的一张 */
export function BookTaskCard({ a, onOpen, index = 0, primary = false }: {
  a: StudentBookAssignmentResponse;
  onOpen: (a: StudentBookAssignmentResponse) => void;
  index?: number;
  /** 一屏只有一个橙色主按钮: 只给最该先学的那一本 */
  primary?: boolean;
}) {
  const pct = pctOf(a);
  const dl = deadlineChip(a);
  const grant = grantChip(a);
  const status = a.is_completed
    ? { label: '学完了', tone: 'green' }
    : a.progress_percentage > 0
      ? { label: '在学', tone: 'orange' }
      : { label: '还没开始', tone: '' };
  return (
    <article className="eh-card eh-hw-bookcard eh-fade" style={{ animationDelay: `${Math.min(index * 35, 200)}ms` }}>
      <div className="eh-hw-bookjacket">
        <EhJacket book={jacketBook(a)} progress={pct} reading={pct > 0 && !a.is_completed} />
      </div>
      <div className="eh-grow eh-hw-bookbody">
        <div className="eh-row-top eh-between">
          <h3 className="eh-h3 eh-hw-booktitle">{a.book_name}</h3>
          <span className={`eh-chip ${status.tone ? `eh-${status.tone}` : ''}`}>{status.label}</span>
        </div>
        <div className="eh-hw-meta">{scopeText(a)}</div>
        <div className="eh-hw-tags">
          <span className="eh-chip">{assignerText(a)}</span>
          {dl ? <span className={`eh-chip ${dl.tone ? `eh-${dl.tone}` : ''}`}>{dl.text}</span>
            : <span className="eh-chip">分配于 {formatDate(a.assigned_at)}</span>}
          {grant && <span className={`eh-chip eh-${grant.tone}`}>{grant.text}</span>}
        </div>
        {a.book_description && <p className="eh-hw-desc">{a.book_description}</p>}
        <div className="eh-hw-progress">
          <span>
            {a.scope_type === 'unit' || a.scope_type === 'group'
              ? `${a.word_count} 个单词`
              : `${a.unit_count} 个单元 · ${a.word_count} 个单词`}
          </span>
          <b className="eh-num">{pct}%</b>
        </div>
        <div className={`eh-bar eh-thin ${a.is_completed ? 'eh-green' : ''}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`学了 ${pct}%`}>
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="eh-hw-foot">
          <span />
          <button
            type="button"
            className={`eh-btn eh-sm ${a.is_completed ? '' : primary ? 'eh-btn-primary' : 'eh-btn-ghost'}`}
            onClick={() => onOpen(a)}
            disabled={a.is_completed}
          >
            {buttonText(a)}
          </button>
        </div>
      </div>
    </article>
  );
}
