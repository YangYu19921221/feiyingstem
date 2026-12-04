/**
 * 学生端 - 线上课堂首页
 *
 * 一页两块:正在/即将上的直播课 + 可看的课件资料。
 * 这是学生进入直播和课件的**唯一入口**,首页 quickTools 第一张卡指到这里。
 *
 * 直播中的课要一眼看出来(红框 + 排最前),否则孩子进来不知道现在能不能看。
 *
 * 2026-12 新设计「折纸课桌」(原型 screens/modules/live.html): 场景页头 + 电脑上右边一栏放课件。
 * 两个请求各自失败要分开说: 课和课件都没取到 = 出错页(写原因 + 再试一次),不能显示成「还没有线上课」;
 * 只有一个没取到,另一块照常显示,没取到的那块写明没取到。
 * 下课的课: 有回放的能点进去(和原来一样);没回放的也列出来,写清「这节课没有回放」,孩子不会以为课没了。
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  studentLiveApi,
  type StudentLiveSession,
  type StudentMaterial,
} from '../api/live';
import EhIcon from '../components/eh/EhIcon';
import EhState from '../components/eh/EhState';
import '../styles/pages/live.css';

/** 已经下课、没回放的课先放这么多条,多了点「看全部」 */
const ENDED_PREVIEW = 3;

export default function StudentLiveHome() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<StudentLiveSession[]>([]);
  const [materials, setMaterials] = useState<StudentMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  // 两个请求各自有没有失败(都失败 = 出错页;只失败一个 = 那一块写明没取到)
  const [partFail, setPartFail] = useState({ sessions: false, materials: false });
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [showAllEnded, setShowAllEnded] = useState(false);

  // 进页面取一次;「刷新 / 再试一次」先把状态改回「正在取」再取
  const fetchAll = useCallback(() => {
    let sFail = false;
    let mFail = false;
    Promise.all([
      studentLiveApi.listSessions().catch(() => { sFail = true; return [] as StudentLiveSession[]; }),
      studentLiveApi.listMaterials().catch(() => { mFail = true; return [] as StudentMaterial[]; }),
    ])
      .then(([s, m]) => {
        setSessions(s);
        setMaterials(m);
        setPartFail({ sessions: sFail, materials: mFail });
        if (sFail && mFail) setErr('网络断了一下,课和课件都没取到。不是没有课。');
        setFetchedAt(new Date());
      })
      .catch(() => setErr('加载失败,请下拉刷新重试'))
      .finally(() => setLoading(false));
  }, []);
  const load = useCallback(() => {
    setLoading(true);
    setErr(null);
    fetchAll();
  }, [fetchAll]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const fmtTime = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const living = sessions.filter((s) => s.status === 'live');
  const upcoming = sessions.filter((s) => s.status === 'created');
  const replayable = sessions.filter((s) => s.status === 'ended' && s.replay_available);
  const endedNoReplay = sessions.filter((s) => s.status === 'ended' && !s.replay_available);
  const endedShown = showAllEnded ? endedNoReplay : endedNoReplay.slice(0, ENDED_PREVIEW);
  const nothing = sessions.length === 0 && materials.length === 0 && !partFail.sessions && !partFail.materials;
  // 上一次两边都没取到、现在正在重取: 先放骨架,别闪一下两张「没取到」
  const retrying = loading && partFail.sessions && partFail.materials;

  const refreshBtn = (
    <button type="button" className="eh-lv-fresh" onClick={load} disabled={loading} aria-label="刷新,看看老师开播没有">
      <EhIcon name="history" />
      {loading ? '正在看…' : fetchedAt ? `${hhmm(fetchedAt)} 看过 · 刷新` : '刷新'}
    </button>
  );

  return (
    <div className="eh-root eh-app">
      <main className="eh-page eh-lv-page">
        <section className="eh-scene eh-lv-scene" style={{ backgroundImage: 'url(/eh/art/hub-live.jpg)' }}>
          <button type="button" className="eh-icon-btn eh-lv-scene-back" onClick={() => navigate('/student/dashboard')} aria-label="返回">
            <EhIcon name="back" />
          </button>
          <div className="eh-tag">
            <h1 className="eh-h1">线上课堂</h1>
            <p>老师的直播课和课件都在这里。</p>
          </div>
        </section>

        {loading && (!fetchedAt || retrying) && (
          <div className="eh-lv-lay" aria-busy="true" aria-label="正在取线上课">
            <div>
              <div className="eh-section"><div className="eh-skel eh-lv-skel-live" /></div>
              <div className="eh-section"><div className="eh-skel eh-lv-skel-row" /><div className="eh-skel eh-lv-skel-row eh-mt-8" /></div>
            </div>
            <aside className="eh-lv-side">
              <div className="eh-section"><div className="eh-skel eh-lv-skel-row" /><div className="eh-skel eh-lv-skel-row eh-mt-8" /></div>
            </aside>
          </div>
        )}

        {!loading && err && (
          <div className="eh-card eh-mt-16">
            <EhState
              kind="error"
              title="线上课堂没打开"
              desc={`${err} 网好了点「再试一次」,正在上的课还能进。`}
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={load}>再试一次</button>}
            />
          </div>
        )}

        {fetchedAt && !err && !retrying && nothing && (
          <div className="eh-card eh-mt-16 eh-fade">
            <EhState
              kind="empty"
              art="/eh/art/em-live.webp"
              title="还没有线上课"
              desc="老师开课或上传课件以后,这里会出现。到上课时间点一下「刷新」就能看到。"
              action={<>
                <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={load} disabled={loading}>{loading ? '正在看…' : '刷新一下'}</button>
                <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => navigate('/student/learn')}>回到学习</button>
              </>}
            />
          </div>
        )}

        {fetchedAt && !err && !retrying && !nothing && (
          <div className="eh-lv-lay eh-fade">
            <div className="eh-lv-main">
              {/* 正在直播 —— 必须最显眼 */}
              <section className="eh-section">
                <div className="eh-section-head">
                  <h2 className="eh-h2">正在上课</h2>
                  {refreshBtn}
                </div>
                {partFail.sessions ? (
                  <div className="eh-card">
                    <EhState
                      kind="error"
                      title="直播课没取到"
                      desc="网络断了一下,不是没有课。再试一次就好。"
                      action={<button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={load}>再试一次</button>}
                    />
                  </div>
                ) : living.length > 0 ? (
                  <div className="eh-col eh-gap-12">
                    {living.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => navigate(`/student/live/${s.id}`)}
                        className="eh-card eh-tap eh-lv-livecard"
                      >
                        <div className="eh-row-top">
                          <div className="eh-grow">
                            <span className="eh-lv-onair"><i />直播中</span>
                            <div className="eh-lv-livecard-t">{s.title}</div>
                            {(s.teacher_name || s.description) && (
                              <div className="eh-t-sm eh-muted eh-mt-4">
                                {[s.teacher_name, s.description].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </div>
                          <img src="/eh/art/classroom.webp" alt="" className="eh-lv-livecard-art" />
                        </div>
                        <span className="eh-btn eh-btn-primary eh-block eh-lg eh-mt-12">进入课堂</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="eh-card eh-lv-idle">
                    <img src="/eh/art/classroom.webp" alt="" />
                    <div className="eh-grow">
                      <div className="eh-h3">现在没有正在上的课</div>
                      <div className="eh-t-sm eh-muted eh-mt-4">
                        {upcoming.length > 0 ? '到上课时间点「刷新」,老师开播了这里会变红。' : '老师开播了这里会变红。'}
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* 即将开课 */}
              {upcoming.length > 0 && (
                <section className="eh-section">
                  <div className="eh-section-head"><h2 className="eh-h2">还没开始</h2></div>
                  <div className="eh-card eh-list eh-lv-sess">
                    {upcoming.map((s) => {
                      const d = s.scheduled_at ? new Date(s.scheduled_at) : null;
                      return (
                        <div key={s.id} className="eh-li eh-lv-wait">
                          <span className="eh-lv-when">
                            {d ? `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')}` : '待定'}
                            <small>{d ? `${WEEK[d.getDay()]} ${hhmm(d)}` : '等老师开课'}</small>
                          </span>
                          <div className="eh-grow">
                            <div className="eh-h3">{s.title}</div>
                            <div className="eh-meta">
                              {[s.teacher_name, s.scheduled_at ? `预计 ${fmtTime(s.scheduled_at)} 开始` : '等老师开课'].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 已经下课: 有回放的能点进去,没回放的照实写 */}
              {(replayable.length > 0 || endedNoReplay.length > 0) && (
                <section className="eh-section">
                  <div className="eh-section-head"><h2 className="eh-h2">已经下课</h2></div>
                  <div className="eh-card eh-list eh-lv-sess">
                    {replayable.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => navigate(`/student/live/${s.id}`)}
                        className="eh-li eh-lv-li-tap"
                      >
                        <span className="eh-lv-when">
                          回放
                          <small>{s.replay_duration ? `${Math.round(s.replay_duration / 60)} 分钟` : '可以看'}</small>
                        </span>
                        <div className="eh-grow">
                          <div className="eh-h3">{s.title}</div>
                          <div className="eh-meta eh-c-green eh-b">可以看回放</div>
                        </div>
                        <span className="eh-btn eh-btn-ghost eh-sm">看回放</span>
                      </button>
                    ))}
                    {endedShown.map((s) => {
                      // 接口里有开课时间(类型里没写,有就用),没有退回预约时间;都没有只写「下课了」
                      const at = (s as StudentLiveSession & { started_at?: string | null }).started_at || s.scheduled_at;
                      const d = at ? new Date(at) : null;
                      return (
                        <div key={s.id} className="eh-li eh-lv-wait">
                          <span className="eh-lv-when">
                            {d ? `${d.getMonth() + 1}/${d.getDate()}` : '下课了'}
                            {d && <small>{WEEK[d.getDay()]}</small>}
                          </span>
                          <div className="eh-grow">
                            <div className="eh-h3">{s.title}</div>
                            <div className="eh-meta">{[s.teacher_name, '这节课暂时没有回放'].filter(Boolean).join(' · ')}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {endedNoReplay.length > ENDED_PREVIEW && (
                    <button type="button" className="eh-btn eh-btn-text eh-block eh-mt-4" onClick={() => setShowAllEnded((v) => !v)}>
                      {showAllEnded ? '收起' : `看全部 ${endedNoReplay.length} 节下课的课`}
                    </button>
                  )}
                </section>
              )}
            </div>

            {/* 课件 */}
            <aside className="eh-lv-side">
              <section className="eh-section">
                <div className="eh-section-head">
                  <h2 className="eh-h2">课件资料</h2>
                  <span className="eh-t-xs eh-muted">只能在线看</span>
                </div>
                {partFail.materials ? (
                  <div className="eh-card">
                    <EhState
                      kind="error"
                      title="课件没取到"
                      desc="网络断了一下,课件都还在。再试一次就好。"
                      action={<button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={load}>再试一次</button>}
                    />
                  </div>
                ) : materials.length === 0 ? (
                  <div className="eh-card eh-lv-nomat">
                    <img src="/eh/art/empty.webp" alt="" />
                    <div>
                      <div className="eh-h3">老师还没上传课件</div>
                      <div className="eh-t-sm eh-muted eh-mt-4">上课用的讲义传上来以后会在这里。</div>
                    </div>
                  </div>
                ) : (
                  <div className="eh-card eh-list eh-lv-mat">
                    {materials.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => navigate(`/student/materials/${m.id}`)}
                        className="eh-li eh-lv-li-tap"
                      >
                        <span className="eh-lv-pg" aria-hidden>{m.kind === 'pdf' ? 'PDF' : '图'}</span>
                        <div className="eh-grow">
                          <div className="eh-h3 eh-trunc">{m.title}</div>
                          <div className="eh-meta">{m.page_count} 页 · 只能在线看</div>
                        </div>
                        <EhIcon name="chevron" className="eh-faint" />
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
