/**
 * 过关页成绩条上的「谁、哪个机构哪个班、哪本书第几组、连着学几天」
 *
 * 调用方(分类学习页)手里有书名、单元名、第几组,能传就传(VictoryScreen 的 cert);
 * 没传的项这里自己补,都是只读的 GET,失败了那一项就不写(成绩条照样出,不挡孩子往下走):
 *   - 名字: 本机登录信息,规则与学习报告同一个 reportChildName(带数字的用户名不写 —— 图要发到家长群)
 *   - 机构: /student/today-report 的 org_name(学习报告落款也是它)
 *   - 班级: /student/class/my 的第一个班
 *   - 连着学几天: /student/stats 的 streak_days(首页「连着学了 N 天」同一个数)
 *   - 书和单元: 本单元的作业(book_name / unit_name),不是作业就只取单元名
 *   - 第几组: 分类学习的组内存档 classify_progress_{uid}_{unit}(按组作业取作业的组号)
 * 不调 /units/{id}/start: 它会扣次卡、发比赛提示,不是只读的。
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useParams } from 'react-router-dom';
import api from '../../../api/client';
import { getTodayReport } from '../../../api/todayReport';
import { getMyHomework } from '../../../api/homework';
import { getUnitProgress } from '../../../api/progress';
import { reportChildName } from '../../../utils/learningReport';
import { homeworkGroupIndex } from '../../../utils/homeworkGroup';

export interface VictoryCert {
  orgName?: string | null;
  className?: string | null;
  childName?: string | null;
  bookName?: string | null;
  unitName?: string | null;
  /** 第几组(0 基) */
  groupIndex?: number | null;
  totalGroups?: number | null;
  /** 成绩条上写的练法,默认「分类记忆」 */
  modeLabel?: string | null;
  streakDays?: number | null;
  /** 复习 / 错题练习(没有书和单元) */
  isReview?: boolean;
}

export interface ResolvedCert {
  orgName: string;
  className: string;
  childName: string;
  bookName: string;
  unitName: string;
  /** 第几组(1 基);不知道为 null */
  groupNo: number | null;
  totalGroups: number | null;
  /** 是不是这个单元(或这份按组作业)的最后一组;不知道为 null */
  isLast: boolean | null;
  modeLabel: string;
  streakDays: number | null;
  isReview: boolean;
  /** 成绩条那一行「哪本书第几组 · 练法」 */
  what: string;
  /** 「12 月 3 日 21:40」 */
  dateText: string;
}

const LONG = 30 * 60_000;

function readUser(): { id?: number; full_name?: string | null; username?: string | null } | null {
  try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
}

/** 分类学习组内存档里记着的当前组(0 基),读不到为 null */
function savedGroupIndex(unitId: string | undefined, hwGroup: number | null): number | null {
  if (!unitId) return null;
  try {
    const u = readUser();
    const uid = typeof u?.id === 'number' ? String(u.id) : 'anon';
    const key = `classify_progress_${uid}_${unitId}${hwGroup ? `_hwg${hwGroup}` : ''}`;
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    const g = saved?.groupIndex;
    return typeof g === 'number' && Number.isInteger(g) && g >= 0 ? g : null;
  } catch { return null; }
}

/** 书名去掉括号里的版次说明(「(2024 新版)」),成绩条上一行放得下 */
function cleanBook(name: string | null | undefined): string {
  return (name || '').replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, ' ').trim();
}

function dateTextOf(d: Date): string {
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${hm}`;
}

export function useVictoryCert(cert: VictoryCert | undefined, enabled: boolean): ResolvedCert {
  const { unitId } = useParams<{ unitId?: string }>();
  const location = useLocation();
  const hwGroup = homeworkGroupIndex(location.state);
  const isReview = cert?.isReview ?? (unitId === '0');
  const numericUnit = unitId && unitId !== '0' && /^\d+$/.test(unitId) ? Number(unitId) : null;

  const needOrg = enabled && cert?.orgName === undefined;
  const needStreak = enabled && cert?.streakDays === undefined;
  const needClass = enabled && cert?.className === undefined;
  const needUnit = enabled && !isReview && numericUnit != null
    && (cert?.bookName === undefined || cert?.unitName === undefined);

  const { data: org } = useQuery({
    queryKey: ['eh-rs', 'org-name'],
    queryFn: async () => (await getTodayReport()).org_name ?? '',
    enabled: needOrg, staleTime: LONG, retry: 0,
  });
  const { data: klass } = useQuery({
    queryKey: ['eh-rs', 'my-class'],
    queryFn: async () => {
      const r = await api.get<{ classes?: Array<{ class_name?: string }> }>('/student/class/my');
      return r?.classes?.[0]?.class_name ?? '';
    },
    enabled: needClass, staleTime: LONG, retry: 0,
  });
  const { data: streak } = useQuery({
    queryKey: ['eh-rs', 'streak'],
    queryFn: async () => {
      const r = await api.get<{ streak_days?: number }>('/student/stats');
      return typeof r?.streak_days === 'number' ? r.streak_days : null;
    },
    enabled: needStreak, staleTime: 10 * 60_000, retry: 0,
  });
  const { data: unit } = useQuery({
    queryKey: ['eh-rs', 'unit', numericUnit, hwGroup],
    queryFn: async () => {
      // 作业里写着书名;按组作业优先对上同一组那份
      try {
        const hw = await getMyHomework();
        const same = hw.filter(h => h.unit_id === numericUnit);
        const hit = same.find(h => (h.group_index ?? null) === hwGroup) ?? same[0];
        if (hit) return { bookName: hit.book_name || '', unitName: hit.unit_name || '' };
      } catch { /* 取不到作业就只要单元名 */ }
      const p = await getUnitProgress(numericUnit as number, 'classify');
      return { bookName: '', unitName: p?.unit_name || '' };
    },
    enabled: needUnit, staleTime: LONG, retry: 0,
  });

  // 日期按页面出现那一刻定,之后不跟着走(照片上是交卷那一刻)
  const dateText = useMemo(() => dateTextOf(new Date()), []);
  const fallbackGroup = useMemo(() => savedGroupIndex(unitId, hwGroup), [unitId, hwGroup]);
  const user = useMemo(() => readUser(), []);

  const childName = (cert?.childName ?? reportChildName(user)) || '';
  const bookName = cleanBook(cert?.bookName !== undefined ? cert.bookName : unit?.bookName);
  const unitName = ((cert?.unitName !== undefined ? cert.unitName : unit?.unitName) || '').trim();
  // 按组布置的作业:页面里只有这一组(第 0 组),组号要用作业上的
  let groupNo: number | null = null;
  let totalGroups: number | null = cert?.totalGroups ?? null;
  if (hwGroup) {
    groupNo = hwGroup;
    totalGroups = null;
  } else {
    const gi = cert?.groupIndex !== undefined ? cert.groupIndex : fallbackGroup;
    groupNo = typeof gi === 'number' && gi >= 0 ? gi + 1 : null;
  }
  // 整单元只有一组时「第 1 组」是多余的
  const showGroup = groupNo != null && !(totalGroups === 1 && !hwGroup);
  const modeLabel = cert?.modeLabel || '分类记忆';
  const where = isReview
    ? '复习练习'
    : [bookName, unitName].filter(Boolean).join(' ');
  const what = [
    [where, showGroup ? `第 ${groupNo} 组` : ''].filter(Boolean).join(' '),
    modeLabel,
  ].filter(Boolean).join(' · ');

  const streakRaw = cert?.streakDays !== undefined ? cert.streakDays : streak;
  return {
    orgName: ((cert?.orgName !== undefined ? cert.orgName : org) || '').trim(),
    className: ((cert?.className !== undefined ? cert.className : klass) || '').trim(),
    childName,
    bookName,
    unitName,
    groupNo,
    totalGroups,
    isLast: hwGroup ? true : (groupNo != null && totalGroups ? groupNo >= totalGroups : null),
    modeLabel,
    streakDays: typeof streakRaw === 'number' && streakRaw > 0 ? streakRaw : null,
    isReview,
    what,
    dateText,
  };
}
