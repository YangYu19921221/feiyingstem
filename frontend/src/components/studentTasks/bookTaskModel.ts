/**
 * 教材任务(老师 / 学校分配给孩子的书和单元): 「全部任务」页右边那一栏(BookTaskRow)和「教材任务」整页(BookTaskCard)共用的排法和文案。
 * 排法、哪几本先学、点了去哪,照原来的 StudentAssignments(2026-12-04 换成新设计时抽到这里,逻辑没动)。
 */
import type { StudentBookAssignmentResponse } from '../../api/assignments';
import { shortBook } from '../home/questModel';

export { shortBook };

export const getDaysUntilDeadline = (deadline?: string): number | null => {
  if (!deadline) return null;
  const diffTime = new Date(deadline).getTime() - Date.now();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
};

export const formatDate = (dateString: string): string => new Date(dateString).toLocaleDateString('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

/** 原页面的分组: 没学完的在前、学了一点的在前、截止早的在前;「先学」= 学过一点或 3 天内截止 */
export function groupAssignments(assignments: StudentBookAssignmentResponse[]) {
  const ordered = [...assignments].sort((a, b) => {
    if (a.is_completed !== b.is_completed) return a.is_completed ? 1 : -1;
    if ((a.progress_percentage > 0) !== (b.progress_percentage > 0)) {
      return a.progress_percentage > 0 ? -1 : 1;
    }
    const aDeadline = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
    const bDeadline = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
    return aDeadline - bDeadline;
  });

  const active = ordered.filter((assignment) => !assignment.is_completed);
  const priority = active.filter((assignment) => {
    const days = getDaysUntilDeadline(assignment.deadline);
    return assignment.progress_percentage > 0 || (days !== null && days <= 3);
  });
  const priorityIds = new Set(priority.map((assignment) => assignment.id));

  return {
    priority,
    other: active.filter((assignment) => !priorityIds.has(assignment.id)),
    completed: ordered.filter((assignment) => assignment.is_completed),
  };
}

/** 点「继续学」去哪(原页面): 分配到单元的直接定位到那个单元 */
export function assignmentPath(assignment: StudentBookAssignmentResponse): string {
  return assignment.unit_id
    ? `/student/books/${assignment.book_id}/units?focus=${assignment.unit_id}`
    : `/student/books/${assignment.book_id}/units`;
}

export function scopeText(a: StudentBookAssignmentResponse): string {
  return a.scope_type === 'unit' || a.scope_type === 'group'
    ? `Unit ${a.unit_number ?? '?'}${a.unit_name ? ` · ${a.unit_name}` : ''}${
      a.scope_type === 'group' && a.group_index ? ` · 第 ${a.group_index} 组` : ''
    }`
    : '整本教材';
}

export function scopeShort(a: StudentBookAssignmentResponse): string {
  if (a.scope_type === 'unit' || a.scope_type === 'group') {
    return `Unit ${a.unit_number ?? '?'}${a.scope_type === 'group' && a.group_index ? ` 第 ${a.group_index} 组` : ''}`;
  }
  return '整本';
}

/**
 * 谁给的: 管理员开的书 teacher_name 是管理员姓名,写成「X老师分配」孩子会以为是任课老师布置的
 * (原页面用盾牌 / 学位帽两个图标区分,这里直接写字)
 */
export function assignerText(a: StudentBookAssignmentResponse): string {
  if (a.assigner_role === 'admin') return '平台开通';
  if (a.assigner_role === 'org_admin') return '学校开通';
  return `${a.teacher_name || '老师'}分配`;
}

export type ChipTone = 'orange' | 'sky' | 'green' | 'coral' | 'navy' | '';

export function deadlineChip(a: StudentBookAssignmentResponse): { text: string; tone: ChipTone } | null {
  if (!a.deadline) return null;
  const days = getDaysUntilDeadline(a.deadline);
  const isOverdue = days !== null && days < 0;
  const isUrgent = days !== null && days >= 0 && days <= 3;
  if (isOverdue) return { text: '已到截止时间', tone: 'orange' };
  if (isUrgent) return { text: `还剩 ${days} 天`, tone: 'orange' };
  return { text: `截止 ${formatDate(a.deadline)}`, tone: '' };
}

/** 兑换卡状态: 包月卡剩几天、次卡还能学几天(学习当天才扣) */
export function grantChip(a: StudentBookAssignmentResponse): { text: string; tone: ChipTone } | null {
  if (a.grant_type === 'period' && a.days_left !== undefined && a.days_left !== null) {
    return { text: `📅 包月还剩 ${a.days_left} 天`, tone: a.days_left <= 3 ? 'coral' : 'sky' };
  }
  if (a.grant_type === 'times' && a.times_left !== undefined && a.times_left !== null) {
    return { text: `🎫 还能学 ${a.times_left} 天${a.used_today ? '(今天用过了)' : ''}`, tone: a.times_left <= 3 ? 'coral' : 'navy' };
  }
  return null;
}

export function pctOf(a: StudentBookAssignmentResponse): number {
  return Math.max(0, Math.min(100, Math.floor(a.progress_percentage || 0)));
}

export function jacketBook(a: StudentBookAssignmentResponse) {
  return { name: a.book_name, grade_level: a.book_grade_level, volume: a.book_volume, series: a.book_series };
}

export function buttonText(a: StudentBookAssignmentResponse, short = false): string {
  if (a.is_completed) return '学完了';
  if (a.progress_percentage > 0) return short ? '继续学' : '继续学习';
  return short ? '开始学' : '开始学习';
}

