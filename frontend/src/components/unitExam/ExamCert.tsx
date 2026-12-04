/**
 * 单元考试成绩卡(eh.css 的 .eh-cert: 纸、虚线框、大分数、旋转的双线印章、三格数字)。
 * 成绩页上面一张、「全屏拍照」里一张,长得一样;「保存成绩卡」存的图(drawExamCert.ts)照着它画。
 * 只在 A / B / C 级出;D 级不出成绩卡,和没过关一样只鼓励。
 */
export interface ExamCertFact { v: string; k: string }

export interface ExamCertProps {
  tone: 'great' | 'good';
  name: string;
  what: string;
  /** 正在数上来的分数(动画用);不传就直接显示 score */
  shownScore?: number;
  score: number;
  grade: string;
  gradeText: string;
  facts: ExamCertFact[];
  foot: string;
  date: string;
  mascot: string;
  label: string;
}

export default function ExamCert({ tone, name, what, shownScore, score, grade, gradeText, facts, foot, date, mascot, label }: ExamCertProps) {
  return (
    <article className={`eh-cert eh-${tone} eh-ex-cert`} aria-label={label}>
      <div className="eh-brandrow">
        <span className="eh-brand-mark" style={{ background: 'var(--orange)' }} aria-hidden="true" />
        飞鹰AI英语 · 单元考试
        <span className="eh-date">{date}</span>
      </div>
      {name && <div className="eh-who"><b>{name}</b></div>}
      <div className="eh-what">{what}</div>
      <div className="eh-scorebox">
        <div className="eh-score"><span aria-hidden="true">{shownScore ?? score}</span><small>分</small></div>
        <div className="eh-stamp" aria-hidden="true">{grade} 级<small>{gradeText}</small></div>
      </div>
      <div className="eh-facts">
        {facts.map((f) => <div key={f.k}><b>{f.v}</b><span>{f.k}</span></div>)}
      </div>
      <div className="eh-foot"><span>{foot}</span></div>
      <img className="eh-mascot" src={mascot} alt="" />
    </article>
  );
}
