/**
 * 填句学情 —— 老师版(学生详情页一整块,2026-11-29)
 *
 * 用户「增加个填句的完成度数据分析之类的 我们教师端需要看到孩子薄弱」。从上往下按老师要做的事排:
 *   ① 一排数: 第一次写对、完成度、还没写对的词、提示后改对 / 看答案、练了多久
 *   ② 下一步做什么(规则写的建议)
 *   ③ 错在哪: 五种写错各几次 + 怎么纠;词形没变对再细分(复数 / 三单 / ing / 过去式);拼写老毛病
 *   ④ 写错的词: 句子、该填什么、他写了什么、后来写对没有
 *   ⑤ 每个单元做没做、每天做了多少
 * 口径真源 backend/app/services/sentencefill_report.py,这里不另算
 */
import { useEffect, useState } from 'react';
import { AlertTriangle, BookOpenCheck, CalendarDays, FilePenLine, Layers, Lightbulb, ListChecks, LoaderCircle, SpellCheck } from 'lucide-react';
import {
  DAYS_OPTIONS, ERROR_TONE, UNIT_STATUS, fmtTime, pct, studentFillReport, type FillReport, type FillWord, type ReportDays,
} from '../../api/sentenceFillReport';
import { getErrorMessage } from '../../utils/errorMessage';
import FilledSentence from './FilledSentence';

const ACCENT = 'text-[#c2410c]';

function Section({ icon: Icon, title, hint, children }: { icon: typeof Lightbulb; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="flex items-center gap-2 text-base font-bold text-slate-800">
        <Icon className={`h-4 w-4 ${ACCENT}`} aria-hidden /> {title}
      </h3>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

export default function SentenceFillReportPanel({ studentId }: { studentId: number }) {
  const [days, setDays] = useState<ReportDays>(30);
  const [r, setR] = useState<FillReport | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [allWords, setAllWords] = useState(false);
  const [allUnits, setAllUnits] = useState(false);

  useEffect(() => {
    let alive = true;
    studentFillReport(studentId, days)
      .then(d => { if (alive) { setR(d); setErr(''); } })
      .catch(e => { if (alive) setErr(getErrorMessage(e, '填句学情加载失败')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [studentId, days]);

  const range = days ? `近 ${days} 天` : '一直';

  return (
    <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-xl font-bold text-gray-800">
          <FilePenLine className={`h-5 w-5 ${ACCENT}`} aria-hidden /> 填句学情
        </h2>
        <div role="group" aria-label="时间范围" className="ml-auto flex rounded-lg bg-slate-100 p-0.5">
          {DAYS_OPTIONS.map(o => (
            <button key={o.v} type="button" onClick={() => { if (o.v !== days) { setLoading(true); setDays(o.v); } }} aria-pressed={days === o.v}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${days === o.v ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        正确率只算每个词<strong>第一次写的</strong>(看过提示或答案再写对不算会)。完成度 = 这段时间在学的单元(词学过八成、单元里有例句)里,填句做完了几个。
      </p>

      {loading && !r ? (
        <div className="flex justify-center py-10"><LoaderCircle className="h-6 w-6 animate-spin text-orange-600" /></div>
      ) : err ? (
        <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{err}</p>
      ) : r && !r.has_data ? (
        <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          {range}没有做过填句,也没有学完带例句的单元。孩子学完一个单元的分类后,在单元里点「基础巩固 → 填句」就能做。
        </p>
      ) : r ? (
        <div className={loading ? 'opacity-60' : ''}>
          <Overview r={r} />

          <Section icon={Lightbulb} title="下一步做什么">
            <ol className="space-y-1.5">
              {r.advice.map((a, i) => (
                <li key={i} className="flex gap-2 rounded-lg bg-orange-50/70 p-2.5 text-sm text-slate-800">
                  <span className={`font-bold ${ACCENT}`}>{i + 1}.</span>
                  <span className="min-w-0 flex-1">{a}</span>
                </li>
              ))}
            </ol>
          </Section>

          {r.error_types.length > 0 && (
            <Section icon={AlertTriangle} title="错在哪" hint="每个词第一次写错时属于哪一种;一个词错几次算几次">
              <div className="grid gap-2 sm:grid-cols-2">
                {r.error_types.map(e => (
                  <div key={e.code} className={`rounded-lg p-3 ring-1 ${ERROR_TONE[e.code]}`}>
                    <p className="flex items-baseline gap-2">
                      <span className="text-sm font-bold">{e.label}</span>
                      <span className="text-lg font-bold">{e.times}</span><span className="text-xs">次</span>
                    </p>
                    <p className="mt-0.5 text-xs opacity-90">{e.desc}</p>
                    {e.examples && e.examples.length > 0 && (
                      <p className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                        {e.examples.slice(0, 4).map(x => (
                          <span key={x.word} className="rounded bg-white/80 px-1.5 py-0.5 text-slate-700">
                            <span className="font-mono font-semibold text-emerald-700">{x.expected}</span>
                            {x.wrote ? <> ← <span className="font-mono text-rose-600 line-through">{x.wrote}</span></> : <span className="text-slate-500"> 没写</span>}
                          </span>
                        ))}
                      </p>
                    )}
                    <p className="mt-1.5 text-xs text-slate-700"><b>怎么纠:</b> {e.how}</p>
                  </div>
                ))}
              </div>

              {r.form_kinds.length > 0 && (
                <div className="mt-3 rounded-lg bg-violet-50/60 p-3">
                  <p className="text-xs font-semibold text-violet-900">
                    词形没变对,具体是哪一种{r.base_form ? `(其中 ${r.base_form} 次是直接写了原形)` : ''}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {r.form_kinds.map(k => (
                      <span key={k.kind} className="rounded-lg bg-white px-2.5 py-1 text-sm ring-1 ring-violet-200">
                        {k.label} <b className="text-violet-800">×{k.times}</b>
                        {k.words.length > 0 && <span className="ml-1 font-mono text-xs text-slate-500">{k.words.slice(0, 4).join('、')}</span>}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {r.spelling_patterns.length > 0 && (
                <div className="mt-3 rounded-lg bg-amber-50/60 p-3">
                  <p className="text-xs font-semibold text-amber-900">拼写老毛病(同一种错出现 2 次以上)</p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {r.spelling_patterns.map(p => (
                      <span key={p.expect + p.got} className="rounded-lg bg-white px-2.5 py-1 text-sm ring-1 ring-amber-200">
                        该写 <b className="font-mono text-emerald-700">{p.expect}</b> 写成 <b className="font-mono text-rose-600">{p.got}</b>
                        <span className="ml-1 text-xs text-amber-800">×{p.times}</span>
                        <span className="ml-1 font-mono text-xs text-slate-500">{p.words.join('、')}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </Section>
          )}

          {r.words.length > 0 && (
            <Section icon={SpellCheck} title={`写错的词(${r.words_total} 个)`}
              hint={`还没写对的排最前;绿色是空里该填的,划掉的是孩子第一次写的${r.words_total > r.words.length ? `;只列最该补的 ${r.words.length} 个` : ''}`}>
              <WordsTable words={allWords ? r.words : r.words.slice(0, 10)} />
              {r.words.length > 10 && (
                <button type="button" onClick={() => setAllWords(v => !v)} className="mt-1.5 text-xs text-orange-700 underline">
                  {allWords ? '只看前 10 个' : `展开全部 ${r.words.length} 个`}
                </button>
              )}
            </Section>
          )}

          {r.units.length > 0 && (
            <Section icon={Layers} title="每个单元做没做" hint="没做完、还没做的排前面">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] text-sm">
                  <thead><tr className="border-b text-left text-xs text-slate-500">
                    <th className="py-1.5 pr-2">单元</th><th className="pr-2">书</th><th className="pr-2">填句</th>
                    <th className="pr-2">第一次写对</th><th>最后一次</th>
                  </tr></thead>
                  <tbody>
                    {(allUnits ? r.units : r.units.slice(0, 8)).map(u => (
                      <tr key={u.unit_id} className="border-b last:border-0">
                        <td className="py-1.5 pr-2 font-medium">{u.unit}</td>
                        <td className="pr-2 text-xs text-slate-500">{u.book}</td>
                        <td className="pr-2"><span className={`rounded px-1.5 py-0.5 text-xs ${UNIT_STATUS[u.status].tone}`}>{UNIT_STATUS[u.status].text}</span></td>
                        <td className="pr-2 text-xs">{u.answers ? `${pct(u.first_right, u.answers)}(${u.first_right}/${u.answers})` : <span className="text-slate-400">—</span>}</td>
                        <td className="text-xs text-slate-500">{fmtTime(u.completed_at || u.last_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {r.units.length > 8 && (
                <button type="button" onClick={() => setAllUnits(v => !v)} className="mt-1.5 text-xs text-orange-700 underline">
                  {allUnits ? '只看前 8 个' : `展开全部 ${r.units.length} 个单元`}
                </button>
              )}
            </Section>
          )}

          {r.daily.length > 1 && (
            <Section icon={CalendarDays} title="每天做了多少" hint="整根 = 那天第一次作答几题,深色 = 第一次就写对的">
              <DailyBars daily={r.daily} />
            </Section>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Overview({ r }: { r: FillReport }) {
  const s = r.summary;
  const tracked = s.retry_fixed + s.retry_revealed;
  const tiles = [
    { icon: ListChecks, label: '第一次写对', value: s.answers ? pct(s.first_right, s.answers) : '—',
      sub: s.answers ? `${s.first_right} / ${s.answers} 题${s.enough ? '' : ' · 题太少,先别下结论'}` : '这段时间没做',
      warn: s.enough && s.rate != null && s.rate < 0.7 },
    { icon: BookOpenCheck, label: '完成度', value: s.units_eligible ? `${s.units_done} / ${s.units_eligible}` : '—',
      sub: s.units_eligible ? `个单元做完 · 没做完 ${s.units_doing} · 没做 ${s.units_todo}` : '没有在学的单元', warn: s.units_todo > 0 && !s.units_done },
    { icon: SpellCheck, label: '还没写对的词', value: `${s.still_wrong}`, sub: `写错过 ${s.wrong_words} 个词`, warn: s.still_wrong > 0 },
    { icon: Lightbulb, label: '提示后自己改对', value: tracked ? `${s.retry_fixed} / ${tracked}` : '—',
      sub: tracked ? `${s.retry_revealed} 次还是看了答案` : `${r.since_retry.slice(5).replace('-', '月')}日起才有这项`, warn: false },
    { icon: CalendarDays, label: '练了', value: `${s.active_days} 天`, sub: `约 ${s.minutes} 分钟 · 没写就看答案 ${s.gave_up} 次`, warn: false },
  ];
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
      {tiles.map(t => (
        <div key={t.label} className={`rounded-lg p-2.5 ${t.warn ? 'bg-rose-50' : 'bg-slate-50'}`}>
          <p className="flex items-center gap-1 text-xs text-slate-500"><t.icon className="h-3.5 w-3.5" aria-hidden />{t.label}</p>
          <p className={`mt-0.5 text-xl font-bold ${t.warn ? 'text-rose-700' : 'text-slate-800'}`}>{t.value}</p>
          <p className="text-[11px] leading-tight text-slate-500">{t.sub}</p>
        </div>
      ))}
    </div>
  );
}

function WordsTable({ words }: { words: FillWord[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] text-sm">
        <thead><tr className="border-b text-left text-xs text-slate-500">
          <th className="py-1.5 pr-2">句子(绿色是该填的)</th><th className="pr-2">写成</th><th className="pr-2">哪种错</th>
          <th className="pr-2">错 / 做</th><th>之后</th>
        </tr></thead>
        <tbody>
          {words.map(w => (
            <tr key={w.word_id} className="border-b align-top last:border-0">
              <td className="py-1.5 pr-2">
                <p className="leading-6 text-slate-800"><FilledSentence sentence={w.sentence} expected={w.expected} /></p>
                <p className="text-xs text-slate-500">
                  {w.word}{w.meaning ? ` · ${w.meaning}` : ''}{w.unit ? ` · ${w.unit}` : ''}
                  {w.expected.toLowerCase() !== w.word.toLowerCase() && <span className="ml-1 text-violet-700">(句子里要写 {w.expected})</span>}
                </p>
              </td>
              <td className="pr-2 font-mono">
                {w.wrote ? <span className="text-rose-600 line-through">{w.wrote}</span> : <span className="text-xs text-slate-500">没写</span>}
              </td>
              <td className="pr-2"><span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ring-1 ${ERROR_TONE[w.error_code]}`}>{w.error_label}</span></td>
              <td className="pr-2 text-xs">{w.wrong} / {w.tries}</td>
              <td className="text-xs">
                {w.later_right ? <span className="text-emerald-700">后来写对了</span> : <span className="font-semibold text-rose-600">还没写对</span>}
                {(w.retry_fixed > 0 || w.retry_revealed > 0) && (
                  <p className="text-slate-500">提示后{w.retry_fixed ? `改对 ${w.retry_fixed}` : ''}{w.retry_fixed && w.retry_revealed ? ' · ' : ''}{w.retry_revealed ? `看答案 ${w.retry_revealed}` : ''}</p>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DailyBars({ daily }: { daily: { day: string; n: number; right: number }[] }) {
  const max = Math.max(...daily.map(d => d.n), 1);
  return (
    <div className="flex h-24 items-end gap-1 overflow-x-auto">
      {daily.map(d => {
        const h = Math.max(4, (d.n / max) * 64);
        return (
          <div key={d.day} className="flex min-w-[1.25rem] max-w-[3rem] flex-1 flex-col items-center gap-0.5" title={`${d.day}: 做了 ${d.n} 题,第一次写对 ${d.right} 题`}>
            <div className="relative w-full overflow-hidden rounded-t bg-orange-200" style={{ height: `${h}px` }}>
              <div className="absolute inset-x-0 bottom-0 bg-orange-500" style={{ height: `${(d.right / Math.max(d.n, 1)) * 100}%` }} />
            </div>
            <span className="text-[10px] text-slate-400">{d.day.slice(5).replace('-', '/')}</span>
          </div>
        );
      })}
    </div>
  );
}
