/**
 * 填句学情 —— 全班(2026-11-29)
 *
 * 老师先看这一页找人、找该课上讲的东西:
 *   ① 一排数: 多少人做过、第一次写对、单元完成度、提示后改对
 *   ② 全班写错类型(词形没变对 / 拼错 / 填成别的词 / 差很远 / 没写出来)+ 词形具体缺哪种
 *   ③ 最多人写错的词(句子、该填什么、大家写成了什么)—— 课上统一讲
 *   ④ 每个学生一行: **要关注的排最前**,再是没做过的;点名字进学生详情页的「填句学情」
 *   ⑤ 各单元: 多少人学过、几人做完填句(学的人多、做完少的排前)
 * 搜索、班级、状态、翻页在后端做;②③⑤和人数按当前班级算,不跟着搜索 / 翻页变。
 * 口径真源 backend/app/services/sentencefill_report.py
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, FilePenLine, LoaderCircle, Search, Users } from 'lucide-react';
import StaffWorkspaceHeader from '../components/staff/StaffWorkspaceHeader';
import FilledSentence from '../components/teacher/FilledSentence';
import {
  classFillReport, DAYS_OPTIONS, ERROR_TONE, fmtTime, pct, type ClassFillReport, type ClassStatus, type ReportDays,
} from '../api/sentenceFillReport';
import { getErrorMessage } from '../utils/errorMessage';

const STATUS_LABEL: Record<ClassStatus, string> = {
  all: '全部', attention: '要关注', not_started: '没做过', ok: '做得还行',
};
const PAGE_SIZES = [20, 50, 100];

export default function TeacherSentenceFillReport() {
  const navigate = useNavigate();
  const [days, setDays] = useState<ReportDays>(30);
  const [classId, setClassId] = useState<number | null>(null);
  const [status, setStatus] = useState<ClassStatus>('all');
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [r, setR] = useState<ClassFillReport | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [allUnits, setAllUnits] = useState(false);
  const seq = useRef(0);

  // 搜索框停手 300ms 再搜
  useEffect(() => {
    const t = window.setTimeout(() => { setQ(qInput); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [qInput]);

  useEffect(() => {
    const my = ++seq.current;
    classFillReport({ days, class_id: classId, q, status, page, page_size: pageSize })
      .then(d => { if (my === seq.current) { setR(d); setErr(''); } })
      .catch(e => { if (my === seq.current) setErr(getErrorMessage(e, '加载失败')); })
      .finally(() => { if (my === seq.current) setLoading(false); });
  }, [days, classId, q, status, page, pageSize]);

  /** 改了筛选条件: 回第 1 页,并显示正在加载 */
  const change = (fn: () => void) => { setLoading(true); setPage(1); fn(); };
  const className = classId ? `${r?.classes.find(c => c.id === classId)?.name ?? ''} ` : '';

  return (
    <div className="min-h-screen bg-[#f6f7f9]">
      <StaffWorkspaceHeader role="teacher" title="填句学情" subtitle="谁做了没做、错在哪、哪几个词全班都不会" icon={FilePenLine} />
      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="时间范围" className="flex rounded-lg bg-white p-0.5 shadow-sm">
            {DAYS_OPTIONS.map(o => (
              <button key={o.v} type="button" onClick={() => { if (o.v !== days) change(() => setDays(o.v)); }} aria-pressed={days === o.v}
                className={`rounded-md px-3 py-1.5 text-sm font-semibold ${days === o.v ? 'bg-orange-600 text-white' : 'text-slate-600'}`}>
                {o.label}
              </button>
            ))}
          </div>
          {r && r.classes.length > 1 && (
            <select value={classId ?? ''} onChange={e => change(() => setClassId(e.target.value ? Number(e.target.value) : null))}
              aria-label="班级" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
              <option value="">全部班级</option>
              {r.classes.map(c => <option key={c.id} value={c.id}>{c.name}({c.students} 人)</option>)}
            </select>
          )}
          <label className="ml-auto flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
            <Search className="h-4 w-4 text-slate-400" aria-hidden />
            <input value={qInput} onChange={e => setQInput(e.target.value)} placeholder="搜学生名字" aria-label="搜学生名字"
              className="w-40 text-sm outline-none" />
          </label>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-500">
          正确率只算每个词第一次写的。完成度 = 这段时间在学的单元(词学过八成、单元里有例句)里,填句做完了几个。
          第一次写对不到 70%(答满 10 题)或常常没写就看答案,算「要关注」。
        </p>

        {loading && !r ? (
          <div className="flex justify-center py-20"><LoaderCircle className="h-7 w-7 animate-spin text-orange-600" /></div>
        ) : err ? (
          <p className="mt-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{err}</p>
        ) : r && (
          <div className={loading ? 'opacity-60' : ''}>
            <Summary r={r} />

            <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.4fr]">
              <section className="rounded-2xl bg-white p-5 shadow-sm">
                <h2 className="text-lg font-bold text-[#173047]">{className}全班错在哪</h2>
                <p className="mt-0.5 text-xs text-slate-500">每个词第一次写错时属于哪一种</p>
                {r.error_types.length ? (
                  <>
                    <ErrorBar r={r} />
                    <ul className="mt-3 space-y-2">
                      {r.error_types.map(e => (
                        <li key={e.code} className={`rounded-lg p-2.5 text-sm ring-1 ${ERROR_TONE[e.code]}`}>
                          <p className="font-semibold">{e.label} · {e.times} 次</p>
                          <p className="mt-0.5 text-xs text-slate-700">{e.how}</p>
                        </li>
                      ))}
                    </ul>
                    {r.form_kinds.length > 0 && (
                      <div className="mt-3 rounded-lg bg-violet-50/60 p-3">
                        <p className="text-xs font-semibold text-violet-900">词形没变对,缺的是</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {r.form_kinds.map(k => (
                            <span key={k.kind} className="rounded-lg bg-white px-2 py-0.5 text-xs ring-1 ring-violet-200">
                              {k.label} <b className="text-violet-800">×{k.times}</b>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">这段时间没有写错的(或者还没人做过填句)。</p>
                )}
              </section>

              <section className="rounded-2xl bg-white p-5 shadow-sm">
                <h2 className="text-lg font-bold text-[#173047]">{className}最多人写错的词</h2>
                <p className="mt-0.5 text-xs text-slate-500">人多的适合课上统一讲;绿色是空里该填的</p>
                {r.hard_words.length ? (
                  <ul className="mt-3 divide-y divide-slate-100">
                    {r.hard_words.map(h => (
                      <li key={h.word_id} className="py-2">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-mono text-base font-bold text-slate-800">{h.word}</span>
                          <span className="text-sm font-semibold text-rose-700">{h.students_wrong} 人错</span>
                          <span className="text-xs text-slate-500">/ {h.students_tried} 人做过{h.fixed_later ? ` · ${h.fixed_later} 人后来写对了` : ''}</span>
                          <span className={`ml-auto rounded px-1.5 py-0.5 text-xs ring-1 ${ERROR_TONE[h.error_code]}`}>{h.error_label}</span>
                        </div>
                        <p className="mt-0.5 text-sm leading-6 text-slate-700"><FilledSentence sentence={h.sentence} expected={h.expected} /></p>
                        <p className="text-xs text-slate-500">
                          {h.wrote.length > 0 && <>写成: {h.wrote.map(w => <span key={w.wrote} className="mr-1.5 font-mono text-rose-600">{w.wrote}<span className="text-slate-400">×{w.times}</span></span>)}</>}
                          <span className="ml-1">{h.names.join('、')}{h.students_wrong > h.names.length ? ' 等' : ''}</span>
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">还没有写错的词。</p>
                )}
              </section>
            </div>

            <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold text-[#173047]">
                  <Users className="h-5 w-5 text-orange-600" aria-hidden /> 每个学生
                </h2>
                <div role="group" aria-label="按状态筛" className="ml-auto flex flex-wrap gap-1">
                  {(Object.keys(STATUS_LABEL) as ClassStatus[]).map(k => (
                    <button key={k} type="button" onClick={() => { if (k !== status) change(() => setStatus(k)); }} aria-pressed={status === k}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${status === k
                        ? (k === 'attention' ? 'bg-rose-600 text-white ring-rose-600' : 'bg-orange-600 text-white ring-orange-600')
                        : 'bg-white text-slate-600 ring-slate-300'}`}>
                      {STATUS_LABEL[k]} {r.counts[k]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[56rem] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-slate-500">
                      <th className="py-2 pr-3">学生</th><th className="pr-3">第一次写对</th><th className="pr-3">单元完成度</th>
                      <th className="pr-3">最多的错</th><th className="pr-3">还没写对</th><th className="pr-3">提示后改对</th>
                      <th className="pr-3">没写就看答案</th><th>最后一次</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.students.map(s => (
                      <tr key={s.id} className={`border-b last:border-0 hover:bg-slate-50 ${s.attention ? 'bg-rose-50/40' : ''}`}>
                        <td className="py-2 pr-3">
                          <button type="button" onClick={() => navigate(`/teacher/students/${s.id}#sentencefill-report`)}
                            className="font-medium text-orange-700 underline-offset-2 hover:underline">{s.name}</button>
                          {s.reasons.length > 0 && <p className="text-[11px] text-rose-600">{s.reasons.join(' · ')}</p>}
                        </td>
                        <td className="pr-3">
                          {s.answers ? <><b className={s.enough && s.rate != null && s.rate < 0.7 ? 'text-rose-700' : ''}>{pct(s.first_right, s.answers)}</b> <span className="text-xs text-slate-500">{s.first_right}/{s.answers}</span></> : <span className="text-xs text-slate-400">没做过</span>}
                        </td>
                        <td className="pr-3">
                          {s.units_eligible ? (
                            <div className="flex items-center gap-1.5">
                              <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                                <div className="h-full bg-emerald-500" style={{ width: `${((s.units_done / s.units_eligible) * 100).toFixed(0)}%` }} />
                              </div>
                              <span className="text-xs text-slate-600">{s.units_done}/{s.units_eligible}</span>
                            </div>
                          ) : <span className="text-xs text-slate-400">—</span>}
                        </td>
                        <td className="pr-3">
                          {s.top_error ? <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ring-1 ${ERROR_TONE[s.top_error.code]}`}>{s.top_error.label} ×{s.top_error.times}</span> : <span className="text-xs text-slate-400">—</span>}
                        </td>
                        <td className="pr-3">{s.wrong_words ? <span className={s.still_wrong ? 'font-semibold text-rose-600' : 'text-slate-600'}>{s.still_wrong}<span className="text-xs font-normal text-slate-400"> / {s.wrong_words}</span></span> : <span className="text-xs text-slate-400">—</span>}</td>
                        <td className="pr-3 text-xs">{s.retry_fixed + s.retry_revealed ? `${s.retry_fixed} / ${s.retry_fixed + s.retry_revealed}` : <span className="text-slate-400">—</span>}</td>
                        <td className="pr-3 text-xs">{s.gave_up || <span className="text-slate-400">0</span>}</td>
                        <td className="text-xs text-slate-500">{fmtTime(s.last_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!r.students.length && (
                  <p className="py-6 text-center text-sm text-slate-500">
                    {q ? `搜不到「${q}」(只能搜你班上的学生)` : status !== 'all' ? `没有「${STATUS_LABEL[status]}」的学生` : '你还没有班级学生'}
                  </p>
                )}
              </div>

              {r.total > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <span>共 {r.total} 人{(q || status !== 'all') && r.total !== r.class_total ? `(全部 ${r.class_total} 人)` : ''}</span>
                  <select value={pageSize} onChange={e => change(() => setPageSize(Number(e.target.value)))} aria-label="每页人数"
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs">
                    {PAGE_SIZES.map(n => <option key={n} value={n}>每页 {n} 人</option>)}
                  </select>
                  {r.pages > 1 && (
                    <div className="ml-auto flex items-center gap-1">
                      <button type="button" disabled={r.page <= 1} onClick={() => { setLoading(true); setPage(r.page - 1); }}
                        aria-label="上一页" className="rounded-lg p-1.5 ring-1 ring-slate-300 disabled:opacity-40">
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="px-2">第 {r.page} / {r.pages} 页</span>
                      <button type="button" disabled={r.page >= r.pages} onClick={() => { setLoading(true); setPage(r.page + 1); }}
                        aria-label="下一页" className="rounded-lg p-1.5 ring-1 ring-slate-300 disabled:opacity-40">
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {r.units.length > 0 && (
              <section className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
                <h2 className="text-lg font-bold text-[#173047]">{className}各单元做完了几人</h2>
                <p className="mt-0.5 text-xs text-slate-500">「学过」= 这个单元的词学过八成;学的人多、做完填句的少的排前面</p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead><tr className="border-b text-left text-xs text-slate-500">
                      <th className="py-1.5 pr-2">单元</th><th className="pr-2">书</th><th className="pr-2">学过</th>
                      <th className="pr-2">做完填句</th><th className="pr-2">做了没做完</th><th>第一次写对</th>
                    </tr></thead>
                    <tbody>
                      {(allUnits ? r.units : r.units.slice(0, 10)).map(u => (
                        <tr key={u.unit_id} className="border-b last:border-0">
                          <td className="py-1.5 pr-2 font-medium">{u.unit}</td>
                          <td className="pr-2 text-xs text-slate-500">{u.book}</td>
                          <td className="pr-2">{u.studied} 人</td>
                          <td className="pr-2">
                            <span className={u.done ? 'text-emerald-700' : 'text-rose-600'}>{u.done} 人</span>
                            <span className="ml-1 text-xs text-slate-400">{pct(u.done, u.studied)}</span>
                          </td>
                          <td className="pr-2 text-xs">{u.doing || '—'}</td>
                          <td className="text-xs">{u.answers ? `${pct(u.first_right, u.answers)}(${u.answers} 题)` : <span className="text-slate-400">—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {r.units.length > 10 && (
                  <button type="button" onClick={() => setAllUnits(v => !v)} className="mt-1.5 text-xs text-orange-700 underline">
                    {allUnits ? '只看前 10 个' : `展开全部 ${r.units.length} 个单元`}
                  </button>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Summary({ r }: { r: ClassFillReport }) {
  const s = r.summary;
  const tracked = s.retry_fixed + s.retry_revealed;
  const tiles = [
    { label: '做过填句', value: `${s.tried} / ${s.students}`, sub: `人 · ${s.attention} 人要关注` },
    { label: '第一次写对', value: s.answers ? pct(s.first_right, s.answers) : '—', sub: `一共 ${s.answers} 题` },
    { label: '单元完成度', value: s.units_eligible ? pct(s.units_done, s.units_eligible) : '—',
      sub: `学过的 ${s.units_eligible} 个单元(人次)里做完 ${s.units_done} 个` },
    { label: '提示后自己改对', value: tracked ? pct(s.retry_fixed, tracked) : '—',
      sub: tracked ? `${s.retry_fixed} / ${tracked} 次` : '11 月 29 日起才有这项' },
    { label: '没写就看答案', value: `${s.gave_up}`, sub: '次(含只敲一两个字母)' },
  ];
  return (
    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
      {tiles.map(t => (
        <div key={t.label} className="rounded-2xl bg-white p-3 shadow-sm">
          <p className="text-xs text-slate-500">{t.label}</p>
          <p className="mt-0.5 text-2xl font-bold text-slate-800">{t.value}</p>
          <p className="text-[11px] leading-tight text-slate-500">{t.sub}</p>
        </div>
      ))}
    </div>
  );
}

/** 五种写错一条横条,比例一眼看出 */
function ErrorBar({ r }: { r: ClassFillReport }) {
  const total = r.error_types.reduce((a, e) => a + e.times, 0) || 1;
  const fill: Record<string, string> = {
    form: 'bg-violet-400', spelling: 'bg-amber-400', other_word: 'bg-sky-400', far: 'bg-rose-400', blank: 'bg-slate-400',
  };
  return (
    <div className="mt-3">
      <div className="flex h-3 overflow-hidden rounded-full" role="img"
        aria-label={r.error_types.map(e => `${e.label} ${Math.round((e.times / total) * 100)}%`).join(',')}>
        {r.error_types.map(e => (
          <div key={e.code} className={fill[e.code]} style={{ width: `${(e.times / total) * 100}%` }} title={`${e.label} ${e.times} 次`} />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
        {r.error_types.map(e => (
          <span key={e.code} className="flex items-center gap-1">
            <span className={`h-2 w-2 rounded-full ${fill[e.code]}`} aria-hidden />{e.label} {Math.round((e.times / total) * 100)}%
          </span>
        ))}
      </div>
    </div>
  );
}
