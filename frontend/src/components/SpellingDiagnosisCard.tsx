/** 拼写错误模式诊断卡 — 聚类学生真实错误输入,指出系统性混淆(如 ei/ie 不分)
 *  数据积累自 2026-07 起(答错时记录实际输入),不足 5 条错误样本时不展示。
 *  只有「学习数据」页用它;样子是 2026-12 新设计「折纸课桌」(类名 eh-an-diag-,写在 styles/pages/analytics.css)。 */
import { useEffect, useState } from 'react';
import client from '../api/client';

interface Pattern {
  expected: string;
  got: string;
  count: number;
  examples: string[];
  tip: string;
}
interface Diagnosis {
  analyzed_mistakes: number;
  patterns: Pattern[];
  enough_data: boolean;
}

/** 后端差异块为空时填的占位(utils/spelling_diff.first_diff_chunk):
 *  expected 是「(漏写)」= 该写的地方什么都不用写、孩子多写了 got;got 是「(多写)」= 孩子把 expected 漏掉了。
 *  两个占位字和意思是反着的,这里按实际意思说。 */
const isGap = (s: string) => s.startsWith('(');

function PatternLine({ p }: { p: Pattern }) {
  const times = <span className="eh-muted"> · {p.count} 次</span>;
  if (isGap(p.expected)) {
    return <div>常多写了 <span className="eh-an-pair eh-c-coral">{p.got}</span>{times}</div>;
  }
  if (isGap(p.got)) {
    return <div>该写 <span className="eh-an-pair eh-c-green">{p.expected}</span> 的地方常漏掉{times}</div>;
  }
  return (
    <div>
      该写 <span className="eh-an-pair eh-c-green">{p.expected}</span> 的地方常写成 <span className="eh-an-pair eh-c-coral">{p.got}</span>{times}
    </div>
  );
}

export default function SpellingDiagnosisCard() {
  const [diag, setDiag] = useState<Diagnosis | null>(null);

  useEffect(() => {
    client.get<Diagnosis>('/student/spelling-diagnosis').then(setDiag).catch(() => {});
  }, []);

  // 数据不足或无模式时静默不占版面
  if (!diag || !diag.enough_data || diag.patterns.length === 0) return null;

  return (
    <section className="eh-card eh-pad eh-an-blk" aria-labelledby="an-diag">
      <h2 id="an-diag" className="eh-h2">拼写上的老习惯</h2>
      <p className="eh-t-xs eh-muted eh-an-p">从你最近 {diag.analyzed_mistakes} 次拼错里找出来的</p>
      <div className="eh-mt-4">
        {diag.patterns.map(p => (
          <div key={`${p.expected}-${p.got}`} className="eh-an-diag">
            <span className="eh-tile-ico eh-coral eh-an-mico" aria-hidden>✏️</span>
            <div className="eh-t-sm eh-grow">
              <PatternLine p={p} />
              {p.examples.length > 0 && (
                <div className="eh-t-xs eh-muted eh-mt-4">出错的词:<span className="eh-an-ex">{p.examples.join('、')}</span></div>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
