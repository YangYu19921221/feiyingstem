/**
 * 练习做完交作业(拼写 / 选择 / 选词填空 / 填句共用)。
 *
 * 交给哪一份: 从「老师布置的任务 / 我的作业」进来时导航带的 assignmentId 优先;
 * 没带(孩子自己从书本点进同一单元同一种练法)就找这个单元这种练法还没做完、已经开放的作业,
 * 做完一样算 —— 不然作业管理页永远没数据。
 *
 * 12-05 之前选词填空、填句两页根本不交作业: 作业一直挂着,孩子做完回首页又点进同一个单元,
 * 看着像「在第一个单元无限循环」。
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getMyHomework, submitHomeworkAttempt } from '../api/homework';
import { toast } from '../components/Toast';

export interface HomeworkSubmitInput {
  /** 百分制 */
  score: number;
  timeSpent: number;
  correct: number;
  total: number;
}

export function useHomeworkSubmit(unitId: string | undefined, mode: string) {
  const location = useLocation();
  const state = location.state as { fromHomework?: boolean; assignmentId?: unknown } | null;
  const navId = state?.fromHomework && typeof state.assignmentId === 'number' ? state.assignmentId : null;

  const [unitTaskId, setUnitTaskId] = useState<number | null>(null);
  useEffect(() => {
    if (navId || !unitId) return;
    const uid = parseInt(unitId, 10);
    getMyHomework()
      .then(all => {
        const t = all.find(h =>
          h.unit_id === uid &&
          h.learning_mode === mode &&
          !h.is_locked &&  // 明天才开放的那份不能今天交
          (h.status === 'pending' || h.status === 'in_progress'));
        setUnitTaskId(t?.id ?? null);
      })
      .catch(() => {});
  }, [unitId, mode, navId]);

  const submitId = navId ?? unitTaskId;

  /** 交一次;没有要交的作业返回 null。成绩和金币的提示在这里弹 */
  const submit = useCallback(async (r: HomeworkSubmitInput) => {
    if (!submitId) return null;
    try {
      const res = await submitHomeworkAttempt(submitId, {
        score: Math.max(0, Math.min(100, Math.round(r.score))),
        time_spent: Math.max(1, Math.round(r.timeSpent)),
        correct_count: r.correct,
        wrong_count: Math.max(0, r.total - r.correct),
        total_words: r.total,
      });
      toast.success(res.is_passed
        ? `🎉 作业达标!得分 ${res.score}`
        : `作业已提交,得分 ${res.score}(目标未达,还可再试 ${res.remaining_attempts} 次)`);
      if (res.coin_awarded) {
        setTimeout(() => toast.success('🪙 今天的任务全部完成,金币 +1!'), 900);
      } else if (res.is_passed && res.coin_hint?.message) {
        // 达标但没发币: 说清为什么(补做 / 已发过 / 还差几份 / 手动模式),免得又去问老师
        const msg = res.coin_hint.message;
        setTimeout(() => toast(`🪙 ${msg}`, 'info'), 900);
      }
      return res;
    } catch (err: unknown) {
      console.error('提交作业成绩失败:', err);
      const status = (err as { response?: { status?: number } })?.response?.status;
      // 网络 / 服务器故障: 成绩已进本地补交队列,联网后自动送达
      if (!status || status >= 500) toast.success('📡 网络不稳,成绩已保存,恢复后会自动提交');
      return null;
    }
  }, [submitId]);

  return { submitId, submit };
}

export default useHomeworkSubmit;
