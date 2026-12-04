/** 进度条每一段 / 侧栏题号格的状态(ProgressDots、SideCards 共用) */
export type StepState = 'done' | 'miss' | 'now' | 'fill' | 'skip' | 'todo';

/** 侧栏 .eh-wordmap 一格的样子: ok 绿 / no 红 / cur 橙框 / a 橙底(填了、读过)/ 空 = 还没做 */
export type MapCell = 'ok' | 'no' | 'cur' | 'a' | 'mid' | '';

/** 按「对 / 错 / 没做」+ 现在第几题,画题号格 */
export function cellsFromResults(results: (boolean | null)[], currentIndex: number, total?: number): MapCell[] {
  const n = total ?? results.length;
  return Array.from({ length: n }, (_, i) => {
    const r = results[i];
    if (r === true) return 'ok';
    if (r === false) return 'no';
    return i === currentIndex ? 'cur' : '';
  });
}
