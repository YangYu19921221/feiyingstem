/**
 * 挑战同学的影子(2026-11-12)
 *
 * 真人对战要两个人同时在线,近 30 天只打了 8 场。影子 = 同学的宠物 + 他平时答题的水平,电脑替他打,
 * 不用他在线;他回来能看到「你的影子守住了 / 被打败了」。想让自己的影子厉害,就得平时答得又准又快。
 * 规则在后端 services/pet_shadow(只能挑战同班的、一个同学一天一次、吃一场对战场数、等级最多比我高 3 级)。
 *
 * 这里只列正向的东西: 同学的宠物、他的正确率、我的影子守住几次。不排名次。
 * 2026-12 换成新设计「折纸课桌」(原型 battle-hall.html 的「挑战同学的影子」;以前的紫色按钮新设计不用)。
 */
import { useState } from 'react';
import type { ShadowLog, ShadowOverview } from '../../api/petBattle';
import { getPetImage } from '../../config/petSpecies';
import { parseServerTime } from '../../utils/phoneticWatch';

interface Props {
  data: ShadowOverview | undefined;
  /** 正在开哪一场(那个同学的 id) */
  starting: number | null;
  /** 今天没场数了 / 宠物受伤了: 按钮上不能点的原因 */
  blockReason: string | null;
  error?: string;
  onStart: (userId: number) => void;
  /** 点开「影子战报」: 取最近的战报(取的时候顺手标成看过) */
  loadLogs: () => Promise<ShadowLog[]>;
}

function when(iso: string): string {
  const t = parseServerTime(iso);
  if (!t) return '';
  const hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(t)) / 86400000);
  if (diff <= 0) return `今天 ${hm}`;
  if (diff === 1) return `昨天 ${hm}`;
  return `${t.getMonth() + 1} 月 ${t.getDate()} 日`;
}

export default function ShadowChallenge({ data, starting, blockReason, error, onStart, loadLogs }: Props) {
  const [logs, setLogs] = useState<ShadowLog[] | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);
  const [logsBusy, setLogsBusy] = useState(false);
  const [logsErr, setLogsErr] = useState(false);
  const [seen, setSeen] = useState(false);
  const [showAll, setShowAll] = useState(false);

  if (!data?.enabled) return null;
  const items = data.items ?? [];
  const unseen = seen ? 0 : data.unseen ?? 0;
  const record = data.my_record;
  const shown = showAll ? items : items.slice(0, 6);
  const busy = starting !== null;

  const fetchLogs = async () => {
    setLogsBusy(true);
    setLogsErr(false);
    try {
      setLogs(await loadLogs());
      setSeen(true);
    } catch {
      setLogsErr(true);
    } finally {
      setLogsBusy(false);
    }
  };
  const toggleLogs = () => {
    if (logsOpen) { setLogsOpen(false); return; }
    setLogsOpen(true);
    if (!logs && !logsBusy) void fetchLogs();
  };

  return (
    <section aria-labelledby="shadow-title">
      <div className="eh-section-head">
        <h2 id="shadow-title" className="eh-h2">挑战同学的影子</h2>
        <button type="button" className="eh-link eh-pt-logbtn" onClick={toggleLogs} aria-expanded={logsOpen}>
          我的影子战报
          {unseen > 0 && <span className="eh-badge-dot" aria-label={`${unseen} 条没看过`}>{unseen}</span>}
        </button>
      </div>
      <p className="eh-t-sm eh-muted eh-pt-p eh-pt-shadow-sub">用同学的宠物和他平时答题的水平来打,不用他在线。一个同学一天一次。</p>

      {logsOpen && (
        <div className="eh-inset eh-t-sm eh-mt-8">
          {record && (
            <p className="eh-pt-p">
              你的影子一共<b>守住了 {record.defended} 次</b>{record.lost ? `,被打败 ${record.lost} 次` : ''}。
              <span className="eh-muted"> 平时对战答得越准越快,影子越难打。</span>
            </p>
          )}
          {logsBusy && <p className="eh-pt-p eh-muted eh-mt-4">正在取战报…</p>}
          {logsErr && (
            <p className="eh-pt-p eh-mt-4">
              战报没取到,网络好像不太顺。
              <button type="button" className="eh-link eh-pt-inline" onClick={() => void fetchLogs()}>再试一次</button>
            </p>
          )}
          {logs && !logs.length && <p className="eh-pt-p eh-muted eh-mt-4">还没有同学来挑战你的影子。</p>}
          {logs && logs.length > 0 && (
            <ul className="eh-pt-logs">
              {logs.map((l, i) => (
                // 战报没有 id,同一个人同一时刻不会有两条
                <li key={`${l.at}-${l.challenger_name}-${i}`}>
                  <span className="eh-grow">
                    <b>{l.challenger_name}</b> 来挑战,
                    {l.owner_won ? <b className="eh-c-green">你的影子守住了</b> : <b className="eh-c-orange">影子被打败了</b>}
                  </span>
                  <span className="eh-muted eh-t-xs">{when(l.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && <p role="alert" className="eh-pt-err eh-mt-8">{error}</p>}
      {blockReason && items.length > 0 && <div className="eh-inset eh-t-sm eh-mt-8">{blockReason}</div>}

      {items.length === 0 ? (
        <div className="eh-card eh-pad eh-t-sm eh-muted eh-center eh-mt-8">
          <img className="eh-pt-shadowart" src="/eh/art/pl-shadow.webp" alt="" />
          {data.reason || '班里还没有别的同学养宠物,等他们领了伙伴就能挑战了。'}
        </div>
      ) : (
        <div className="eh-card eh-mt-8 eh-pt-shadowlist">
          {shown.map((s) => {
            const off = s.challenged_today || busy || !!blockReason;
            return (
              <div key={s.user_id} className="eh-pt-shadow">
                <img
                  src={getPetImage(s.species, s.evolution_stage)}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  className={s.challenged_today ? 'eh-pt-done' : undefined}
                />
                <div className="eh-grow">
                  <div className="eh-h3">{s.name}的影子</div>
                  <div className="eh-t-sm eh-muted">
                    {s.pet_name} Lv.{s.level} · {s.challenged_today ? '今天打过了' : `平时答对 ${s.accuracy}%`}
                  </div>
                </div>
                <button
                  type="button"
                  className={`eh-btn eh-sm ${s.challenged_today ? 'eh-btn-ghost' : 'eh-btn-primary'}`}
                  disabled={off}
                  onClick={() => onStart(s.user_id)}
                  aria-label={s.challenged_today ? `今天已经挑战过${s.name}的影子` : `挑战${s.name}的影子`}
                >
                  {starting === s.user_id ? '进场…' : s.challenged_today ? '明天再来' : '挑战'}
                </button>
              </div>
            );
          })}
          {items.length > 6 && (
            <button type="button" className="eh-btn eh-btn-text eh-block eh-pt-more-all" onClick={() => setShowAll((v) => !v)}>
              {showAll ? '收起' : `看全部 ${items.length} 位同学`}
            </button>
          )}
        </div>
      )}
      {record && !logsOpen && (record.defended > 0 || record.lost > 0) && (
        <div className="eh-inset eh-t-sm eh-mt-8">
          你的影子一共<b>守住了 {record.defended} 次</b>{record.lost ? `,被打败 ${record.lost} 次` : ''}。影子用的是你最近答题的样子,背得越熟越难打。
        </div>
      )}
    </section>
  );
}
