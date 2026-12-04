/**
 * PK 掌握赛三关进度(学习舞台顶上那一条): 分类 → 听写 → 过关检测。
 * 做完的一格绿、正在的一格橙、没到的灰;第几组 / 掌握百分比写在顶栏中间(PkArena 的 eh-where)。
 * 2026-12 新设计: 不再写「小学词 / 初中词」—— 公平计分后每题都是 100 分(满分 = 词数 × 100),按分值猜学段已经不对了。
 */

interface Props {
  /** 当前组内阶段:classify / dictation / exam / done */
  stage: string;
  /** 第几组(0 基) */
  groupIdx: number;
  /** 总组数 */
  groupTotal: number;
  /** 掌握进度 0..1(整局) */
  progress: number;
  /** 本题分值(公平计分后恒为 100;保留这个参数只为调用方不用改) */
  currentPoints?: number;
}

const STAGES = [
  { key: 'classify', label: '分类' },
  { key: 'dictation', label: '听写' },
  { key: 'exam', label: '过关检测' },
] as const;

export default function PkPhaseStepper({ stage, groupIdx, groupTotal, progress }: Props) {
  const totalGroups = Math.max(1, groupTotal || 1);
  const currentGroup = Math.min(totalGroups, Math.max(1, groupIdx + 1));
  const resolvedStageIndex = STAGES.findIndex((item) => item.key === stage);
  const stageIndex = stage === 'done' ? STAGES.length : Math.max(0, resolvedStageIndex);
  const rounded = Math.round(Math.min(100, Math.max(0, progress * 100)));

  return (
    <ol
      className="eh-steps eh-pk-steps"
      aria-label={stage === 'done' ? `${totalGroups} 组都做完了` : `第 ${currentGroup}/${totalGroups} 组的三关,本局掌握 ${rounded}%`}
    >
      {STAGES.map((item, index) => {
        const complete = index < stageIndex;
        const active = index === stageIndex;
        return (
          <li
            key={item.key}
            className={`eh-s ${complete ? 'eh-done' : ''} ${active ? 'eh-now' : ''}`}
            aria-current={active ? 'step' : undefined}
          >
            <i><b /></i>
            <span>
              {item.label}
              <span className="eh-pk-sr">{complete ? ',已完成' : active ? ',正在做' : ',还没到'}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
