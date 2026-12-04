/**
 * 打印默写纸(四线三格)
 *
 * 两种模板:
 * - 听写版:只有序号 + 四线三格,配合「纸笔听写」的 App 报词使用
 * - 自默版:序号 + 中文释义 + 四线三格,看中文默写英文(家长报词也适用)
 *
 * 纯前端 window.print(),不产生任何服务端文件。
 * 词序与「纸笔听写」页同源(startLearning 按 order_index),写完拍照即可回 App 批改。
 *
 * 2026-12 新设计「折纸课桌」(原型 screens/learn/handwriting-sheet.html)只改纸外面的工具栏:
 * 原来顶上一行五个按钮,手机上挤成好几行。现在分三层 —— 版本切换、组(横着滑)、下载和打印放底部两个大按钮;电脑上合成一行。
 * **纸面本身一点没动**(四线三格是 2026-08-07 用户定稿的样式,打印出来要和原来一样),
 * 所以纸放在 .eh-root 外面,不吃新设计的字体和颜色。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { downloadElementAsPdf } from '../utils/downloadPdf';
import useGoBack from '../hooks/useGoBack';
import { startLearning } from '../api/progress';
import type { StartLearningResponse } from '../api/progress';
import { getMyPet } from '../api/pet';
import type { Pet } from '../api/pet';
import { getPetImage } from '../config/petSpecies';
import { getErrorMessage } from '../utils/errorMessage';
import { getGroupSize, splitIntoGroups } from '../utils/groupSize';
import EhTopbar from '../components/eh/EhTopbar';
import PracticeStatus from '../components/practice/PracticeStatus';
import PracticeLoadError from '../components/practice/PracticeLoadError';
import '../styles/pages/handwriting.css';

type Template = 'blank' | 'cn';

const EMPTY_UNIT = '该单元暂时没有单词';

/** 英语四线三格:上下实线、中间两线虚线(2026-08-07 用户定稿样式) */
const FourLineGrid = () => (
  <div className="relative h-12 flex-1 min-w-0">
    <div className="absolute inset-x-0 top-0 border-t border-slate-400" />
    <div className="absolute inset-x-0 top-1/3 border-t border-dashed border-slate-400" />
    <div className="absolute inset-x-0 top-2/3 border-t border-dashed border-slate-400" />
    <div className="absolute inset-x-0 bottom-0 border-t border-slate-400" />
  </div>
);

export default function HandwritingSheet() {
  const { unitId } = useParams<{ unitId: string }>();
  const goBack = useGoBack('/student/handwriting');
  const [searchParams, setSearchParams] = useSearchParams();
  const template: Template = searchParams.get('t') === 'cn' ? 'cn' : 'blank';
  // 打印哪一组(?g=1 起);与听写页的分组、题号完全同源
  const groupParam = Math.max(1, parseInt(searchParams.get('g') || '1') || 1);

  const [learningData, setLearningData] = useState<StartLearningResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  // 学生自己的宠物印在页眉右上角(像作业本上的奖励贴纸)。
  // 拉取失败(未领养/401/网络)一律静默不渲染——宠物是点缀,绝不能挡打印
  const [pet, setPet] = useState<Pet | null>(null);
  // 导出 PDF:手机浏览器普遍没有"打印→另存为PDF",存下来才能发给家长打印
  const sheetRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const groupsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getMyPet().then(setPet).catch(() => {});
  }, []);

  useEffect(() => {
    if (!unitId) return;
    let alive = true;
    setLoading(true);
    setError('');
    (async () => {
      try {
        const data = await startLearning({ unit_id: parseInt(unitId), learning_mode: 'handwriting' });
        if (!alive) return;
        if (!data.words.length) setError(data.message || EMPTY_UNIT);
        else setLearningData(data);
      } catch (e: unknown) {
        if (alive) setError(getErrorMessage(e, '加载失败'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [unitId, reloadKey]);

  // 选中的组滑进视野(组多时横着滑,第 5 组以后一打开看不到)
  const groupIdx = learningData ? Math.max(0, groupParam - 1) : 0;
  useEffect(() => {
    const el = groupsRef.current?.querySelector<HTMLElement>('.eh-on');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [groupIdx, learningData]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const where = learningData?.unit_info.name ? `${learningData.unit_info.name} · 默写纸` : '默写纸';

  if (loading) {
    return <PracticeStatus kind="loading" where={where} loadingText="正在排默写纸…" />;
  }

  if (error || !learningData) {
    if (error === EMPTY_UNIT) {
      return <PracticeStatus kind="empty" where={where} title="这个单元还没有词" message="老师往单元里加了词以后,这里就能打印默写纸了。" />;
    }
    return <PracticeLoadError where={where} title="默写纸没排出来" message={error || '加载失败'} onRetry={reload} />;
  }

  // 与听写页同源分组:生产单元最大 147 词,整单元打一张纸没人写得完,
  // 且题号必须与报词页一致(第 2 组从 21 起,不是又从 1 起)
  const size = getGroupSize(learningData.unit_info.grade_level, learningData.unit_info.group_size);
  const groups = splitIntoGroups(learningData.words, size);
  const groupIndex = Math.min(groupParam - 1, groups.length - 1);
  const words = groups[groupIndex] ?? [];
  const startNo = groups.slice(0, groupIndex).reduce((n, g) => n + g.length, 0);

  const handleDownload = async () => {
    if (!sheetRef.current || downloading) return;
    setDownloading(true);
    try {
      const groupTag = groups.length > 1 ? `-第${groupIndex + 1}组` : '';
      await downloadElementAsPdf(sheetRef.current, {
        filename: `默写纸-${learningData.unit_info.name}${groupTag}`,
      });
    } catch {
      // downloadElementAsPdf 已 toast 提示
    } finally {
      setDownloading(false);
    }
  };

  // 切模板时必须带上 g,否则会跳回第 1 组
  const setTemplate = (t: Template) => setSearchParams({ t, g: String(groupIndex + 1) }, { replace: true });
  const setGroup = (i: number) => setSearchParams({ t: template, g: String(i + 1) }, { replace: true });

  const actions = (
    <>
      {/* 下载 PDF 和打印一样大:手机上没有「打印 → 另存为 PDF」,存成文件才能发给家长 */}
      <button type="button" className="eh-btn eh-btn-ghost" onClick={handleDownload} disabled={downloading} aria-busy={downloading}>
        {downloading ? '正在生成 PDF…' : '下载 PDF'}
      </button>
      <button type="button" className="eh-btn eh-btn-primary" onClick={() => window.print()}>打印</button>
    </>
  );

  return (
    <div className="eh-hw-sheetpage print:bg-white">
      <div className="eh-root print:hidden">
        <EhTopbar
          title="默写纸"
          sub={<>{learningData.unit_info.name}{groups.length > 1 ? ` · 第 ${groupIndex + 1}/${groups.length} 组` : ''} · {words.length} 个词</>}
          back={() => goBack()}
          lined
        />
        <div className="eh-hw-sheettools">
          <div className="eh-pill-tabs eh-hw-sheettabs" role="tablist" aria-label="选版本">
            <button type="button" role="tab" aria-selected={template === 'blank'} className={template === 'blank' ? 'eh-on' : ''} onClick={() => setTemplate('blank')}>听写版</button>
            <button type="button" role="tab" aria-selected={template === 'cn'} className={template === 'cn' ? 'eh-on' : ''} onClick={() => setTemplate('cn')}>自默版</button>
          </div>
          {/* 组切换:单元词多时分组打印,题号与听写页一一对应 */}
          {groups.length > 1 && (
            <div className="eh-hw-sheetgrps" ref={groupsRef} role="group" aria-label={`选要打印的组(共 ${groups.length} 组)`}>
              {groups.map((g, i) => {
                const from = groups.slice(0, i).reduce((n, x) => n + x.length, 0) + 1;
                const to = from + g.length - 1;
                return (
                  <button
                    key={i}
                    type="button"
                    className={`eh-chip ${i === groupIndex ? 'eh-on' : ''}`}
                    aria-pressed={i === groupIndex}
                    onClick={() => setGroup(i)}
                  >
                    第 {i + 1} 组 <span className="eh-num">{from === to ? from : `${from}–${to}`}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="eh-hw-sheetacts eh-hide-m">{actions}</div>
        </div>
        <p className="eh-hw-sheetinfo">
          {template === 'blank'
            ? '听写版只印题号:打印好以后打开「纸笔听写」,App 按同样的顺序报词,写完拍照批改。'
            : '自默版印着中文:看中文写英文,写完在「纸笔听写」里拍照批改(顺序和这张纸一样)。'}
          <span className="eh-hide-d"> 手机上点「下载 PDF」,发给家长或去打印店打。</span>
        </p>
      </div>

      {/* 打印区。屏上 max-w-4xl≈A4 宽,PC 预览所见即打印所得 */}
      <div className="max-w-4xl mx-auto px-4 pb-10 print:max-w-none print:px-0 print:pb-0">
        <div ref={sheetRef} className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-10 print:border-0 print:rounded-none print:p-0">
          {/* 页眉 */}
          <div className="relative mb-6">
            {/* 宠物 = 学生的身份贴纸,放页眉右上角:与姓名/日期同属"这张纸是谁的"区,
                不占书写区。样式只靠 border 和图片本身——打印机默认不打背景色,
                依赖 bg-* 的设计在纸上会消失 */}
            {pet && (
              <div className="absolute right-0 top-0 w-20 text-center">
                <div className="mx-auto h-16 w-16 overflow-hidden rounded-full border border-slate-300 bg-white p-1">
                  <img
                    src={getPetImage(pet.species, pet.evolution_stage)}
                    alt=""
                    className="h-full w-full object-contain"
                  />
                </div>
                <p className="mt-1 text-[10px] leading-tight text-gray-500">
                  {pet.name} 陪你听写
                </p>
              </div>
            )}
            {/* 两侧留出宠物宽度,标题保持视觉居中不被压到 */}
            <h2 className="px-20 text-center text-xl font-bold text-gray-900 mb-1">英语听写默写纸</h2>
            <p className="px-20 text-center text-sm text-gray-500 mb-4">
              {learningData.unit_info.name}
              {groups.length > 1 && ` · 第 ${groupIndex + 1} 组(第 ${startNo + 1}~${startNo + words.length} 题)`}
            </p>
            {/* whitespace-nowrap + gap:390px 屏上「姓名:____」曾被折成两行("姓/名:____")。
                有宠物时右侧让位,避免"得分"钻到宠物名字底下 */}
            <div className={`flex flex-wrap justify-between gap-x-6 gap-y-1 border-b-2 border-gray-800 pb-2 text-sm text-gray-600 ${pet ? 'pr-24' : ''}`}>
              <span className="whitespace-nowrap">姓名:____________</span>
              <span className="whitespace-nowrap">日期:____________</span>
              <span className="whitespace-nowrap">得分:__________</span>
            </div>
          </div>

          {/* 题目行。听写版两列:PC/打印上单列一条线拉满全宽既不像默写本、20 词
              还要打两页;两列按行流动(1,2 换行 3,4),与报词顺序、拍照的自然阅读
              顺序一致 —— 即使视觉模型无视序号按阅读顺序转写,题号映射也不会错
              (竖排分列就没这个保险)。自默版有中文释义列,保持单列留足书写长度。

              两列刻意用「每行一个 flex 容器装两题」而不是 CSS grid:
              导出 PDF 时 html2pdf 会往内容里插入分页占位元素,grid 会把它当成
              一个格子吃掉,后面的题号错行(实测第 13 题起左右串位)。
              一行一个 flex 行,分页只会落在行与行之间,版式不会乱。 */}
          {template === 'blank' ? (
            <div className="space-y-5">
              {Array.from({ length: Math.ceil(words.length / 2) }, (_, row) => {
                const pair = words.slice(row * 2, row * 2 + 2);
                return (
                  <div key={pair[0].id} className="flex items-end gap-6 sm:gap-10" style={{ breakInside: 'avoid' }}>
                    {pair.map((w, col) => (
                      <div key={w.id} className="flex flex-1 min-w-0 items-end gap-3">
                        <span className="w-8 shrink-0 text-right font-mono text-sm text-gray-500 pb-3">
                          {startNo + row * 2 + col + 1}.
                        </span>
                        <FourLineGrid />
                      </div>
                    ))}
                    {/* 词数为奇数时补一个空位,末行左半边不会被拉成整行宽 */}
                    {pair.length === 1 && <div className="flex-1" aria-hidden="true" />}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-5">
              {words.map((w, i) => (
                <div key={w.id} className="flex items-end gap-3" style={{ breakInside: 'avoid' }}>
                  <span className="w-8 shrink-0 text-right font-mono text-sm text-gray-500 pb-3">{startNo + i + 1}.</span>
                  <span className="w-36 shrink-0 text-sm text-gray-700 pb-3 leading-tight">
                    {w.part_of_speech && <span className="text-gray-400 mr-1">{w.part_of_speech}</span>}
                    {w.meaning || ''}
                  </span>
                  <FourLineGrid />
                </div>
              ))}
            </div>
          )}

          {/* 页脚提示 */}
          <p className="mt-8 text-center text-xs text-gray-400">
            写完后用「纸笔听写」拍照,AI 自动批改 · 共 {words.length} 题
          </p>
        </div>
      </div>

      <div className="eh-root eh-hw-sheetdock print:hidden">{actions}</div>
    </div>
  );
}
