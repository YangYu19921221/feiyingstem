/** 句子里的 ____ 换成该填的词(绿色)。填句学情的学生版和全班版共用 */
export default function FilledSentence({ sentence, expected }: { sentence: string | null; expected: string }) {
  if (!sentence) return <span className="font-mono font-semibold text-emerald-700">{expected}</span>;
  const i = sentence.indexOf('____');
  if (i < 0) return <span>{sentence}</span>;
  return (
    <span>
      {sentence.slice(0, i)}
      <span className="rounded bg-emerald-50 px-1 font-semibold text-emerald-700">{expected}</span>
      {sentence.slice(i + 4)}
    </span>
  );
}
