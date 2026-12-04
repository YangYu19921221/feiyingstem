import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import { getMistakeBookStats } from '../api/mistakeBook';
import { getMyAchievements } from '../api/achievements';
import { generateParentBindCode } from '../api/parent';
import { pendingCount, flushQueue } from '../api/submitQueue';
import { getErrorMessage } from '../utils/errorMessage';
import { toast } from '../components/Toast';
import ChangePasswordModal from '../components/ChangePasswordModal';
import ChangeUsernameModal from '../components/ChangeUsernameModal';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import '../styles/pages/hubs.css';

/**
 * 我的 tab(2026-12 新设计): 资料 + 几个数 → 我的学习(学习数据 / 复习 / 成就 / 错题)→ 班级和书(加入班级 / 兑换码 / 家长绑定)→ 账号。
 * 原来首页顶栏的改用户名、改密码、退出登录,和首页下半截的学习数据、成就,都挪到这里。
 */
interface Stats { total_words_studied: number; mastered_words: number; streak_days: number; total_minutes: number }
interface UserData { id: number; username: string; full_name?: string | null }

const fmtExpire = (iso: string) => {
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const t = new Date(); t.setDate(t.getDate() + 1);
  return d.toDateString() === t.toDateString() ? `明天 ${hm}` : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
};

export default function StudentMe() {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserData | null>(() => {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
  });
  const [stats, setStats] = useState<Stats | null>(null);
  const [mistakes, setMistakes] = useState<number | null>(null);
  const [ach, setAch] = useState<{ got: number; all: number } | null>(null);
  const [pending, setPending] = useState(0);
  const [bind, setBind] = useState<{ code: string; expiresAt: string } | null>(null);
  const [bindOpen, setBindOpen] = useState(false);
  const [binding, setBinding] = useState(false);
  const [copied, setCopied] = useState<'' | 'code' | 'text'>('');
  const [showPwd, setShowPwd] = useState(false);
  const [showName, setShowName] = useState(false);

  useEffect(() => {
    api.get<Stats>('/student/stats').then(setStats).catch(() => setStats(null));
    getMistakeBookStats().then((s) => setMistakes(s.unresolved_mistakes)).catch(() => setMistakes(null));
    getMyAchievements().then((r) => setAch({ got: (r.achievements || []).filter((a) => a.unlocked).length, all: (r.achievements || []).length }))
      .catch(() => setAch(null));
    const refresh = () => { void flushQueue().finally(() => setPending(pendingCount())); };
    refresh();
    const t = window.setInterval(refresh, 10000);
    return () => window.clearInterval(t);
  }, []);

  const openBind = async () => {
    setBindOpen(true);
    if (bind) return;
    setBinding(true);
    try {
      const r = await generateParentBindCode();
      setBind({ code: r.code, expiresAt: r.expires_at });
    } catch (e) {
      toast.error(getErrorMessage(e, '绑定码没生成出来,稍后再试'));
      setBindOpen(false);
    } finally {
      setBinding(false);
    }
  };
  const copy = async (text: string, kind: 'code' | 'text') => {
    try { await navigator.clipboard.writeText(text); setCopied(kind); window.setTimeout(() => setCopied(''), 1500); }
    catch { toast.info('复制不了,长按上面的数字自己复制'); }
  };
  const logout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('user');
    navigate('/login');
  };

  const name = user?.full_name || user?.username || '同学';
  const parentUrl = bind ? `${window.location.origin}/parent/register?code=${bind.code}` : '';
  const shareText = bind
    ? `我在「飞鹰AI英语」学习呢，邀请你查看我的学习数据：\n\n1. 打开链接：${parentUrl}\n2. 输入手机号 + 设置密码（绑定码已自动填好：${bind.code}；手机号可以和我的账号一样）\n3. 注册后就能看到我的学习情况啦\n\n（绑定码 ${fmtExpire(bind.expiresAt)} 前有效，过期我会再发一个）`
    : '';
  // 不到 1 小时写分钟(「0h」看着像没学过)
  const studied = !stats ? null
    : stats.total_minutes < 60 ? { v: stats.total_minutes, u: '分' }
    : { v: Math.round((stats.total_minutes / 60) * 10) / 10, u: '小时' };

  return (
    <div className="eh-root eh-app">
      <main className="eh-page" style={{ maxWidth: 980 }}>
        <h1 className="eh-h1" style={{ padding: '6px 0 12px' }}>我的</h1>

        {pending > 0 && (
          <div className="eh-card eh-pad eh-row" style={{ background: 'var(--yellow-soft)', borderColor: '#F2DC8C', marginBottom: 12 }}>
            <div className="eh-tile-ico eh-yellow"><img src="/eh/ico/cloud.webp" alt="" /></div>
            <div className="eh-grow">
              <div className="eh-h3">有 {pending} 条学习记录还没传上去</div>
              <div className="eh-t-sm" style={{ color: 'var(--yellow-deep)' }}>网不好时先存在这台设备上,别换设备、别关页面,连上网会自动传</div>
            </div>
            <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => { void flushQueue().finally(() => setPending(pendingCount())); }}>现在传</button>
          </div>
        )}

        <section className="eh-card">
          <div className="eh-me-profile">
            <div className="eh-avatar"><img src="/eh/art/me.webp" alt="" /></div>
            <div className="eh-grow">
              <div className="eh-h2">{name}</div>
              <div className="eh-t-sm eh-muted">用户名 {user?.username}</div>
            </div>
          </div>
          <button type="button" className="eh-me-nums" onClick={() => navigate('/student/analytics')} aria-label="看学习数据">
            <div><div className="eh-v">{stats?.total_words_studied ?? '—'}</div><div className="eh-k">学过的词</div></div>
            <div><div className="eh-v eh-c-green">{stats?.mastered_words ?? '—'}</div><div className="eh-k">记住了</div></div>
            <div><div className="eh-v eh-c-orange">{stats?.streak_days ?? '—'}</div><div className="eh-k">连续天数</div></div>
            <div><div className="eh-v">{studied ? studied.v : '—'}{studied && <span className="eh-t-sm" style={{ marginLeft: 2 }}>{studied.u}</span>}</div><div className="eh-k">一共学了</div></div>
          </button>
        </section>

        <div className="eh-me-grid">
          <section className="eh-section">
            <div className="eh-section-head"><h2 className="eh-h2">我的学习</h2></div>
            <div className="eh-card eh-list">
              <button type="button" className="eh-li" onClick={() => navigate('/student/analytics')}>
                <div className="eh-tile-ico eh-orange"><img src="/eh/ico/chart.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">学习数据</div><div className="eh-meta">每天学了多少、哪种练习对得多</div></div><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
              <button type="button" className="eh-li" onClick={() => navigate('/student/memory-curve')}>
                <div className="eh-tile-ico eh-green"><img src="/eh/ico/calendar.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">复习计划</div><div className="eh-meta">今天一份,还有哪些词快忘了</div></div><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
              <button type="button" className="eh-li" onClick={() => navigate('/student/achievements')}>
                <div className="eh-tile-ico eh-yellow"><img src="/eh/ico/medal.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">成就徽章</div><div className="eh-meta">{ach ? `已经拿到 ${ach.got} 个,一共 ${ach.all} 个` : '看看拿到了哪些'}</div></div><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
              <button type="button" className="eh-li" onClick={() => navigate('/student/mistake-book')}>
                <div className="eh-tile-ico eh-coral"><img src="/eh/ico/magnifier.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">错题本</div><div className="eh-meta">{mistakes ? `${mistakes} 个待攻克` : '没有要攻克的'}</div></div><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
            </div>
          </section>

          <section className="eh-section">
            <div className="eh-section-head"><h2 className="eh-h2">班级和书</h2></div>
            <div className="eh-card eh-list">
              <button type="button" className="eh-li" onClick={() => navigate('/student/join-class')}>
                <div className="eh-tile-ico eh-sky"><img src="/eh/ico/school.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">加入班级</div><div className="eh-meta">输入老师给的邀请码</div></div><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
              <button type="button" className="eh-li" onClick={() => navigate('/subscription/redeem')}>
                <div className="eh-tile-ico eh-amber"><img src="/eh/ico/key.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">输入兑换码</div><div className="eh-meta">开通新书或音标视频</div></div><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
              <button type="button" className="eh-li" onClick={openBind}>
                <div className="eh-tile-ico eh-rose"><img src="/eh/ico/family.webp" alt="" /></div><div className="eh-grow"><div className="eh-h3">让爸爸妈妈也能看</div><div className="eh-meta">生成家长绑定码,24 小时有效</div></div><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
            </div>

            <div className="eh-section-head eh-mt-24"><h2 className="eh-h2">账号</h2></div>
            <div className="eh-card eh-list">
              <button type="button" className="eh-li" onClick={() => setShowName(true)}>
                <div className="eh-tile-ico eh-sky"><img src="/eh/ico/nametag.webp" alt="" /></div>
                <div className="eh-grow"><div className="eh-h3">改用户名</div></div><span className="eh-t-sm eh-muted">{user?.username}</span><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
              <button type="button" className="eh-li" onClick={() => setShowPwd(true)}>
                <div className="eh-tile-ico eh-amber"><img src="/eh/ico/lock.webp" alt="" /></div>
                <div className="eh-grow"><div className="eh-h3">改密码</div></div><EhIcon name="chevron" className="eh-faint" size={18} />
              </button>
              <button type="button" className="eh-li eh-danger" onClick={logout}>
                <div className="eh-tile-ico eh-coral"><img src="/eh/ico/door.webp" alt="" /></div>
                <div className="eh-grow"><div className="eh-h3">退出登录</div></div>
              </button>
            </div>
          </section>
        </div>
      </main>

      <EhSheet open={bindOpen} onClose={() => setBindOpen(false)} title="把这个码给爸爸妈妈">
        <p className="eh-t-sm eh-muted" style={{ margin: '4px 0 0' }}>家长打开下面的链接注册,就能看到你每天学了什么。只发给自己的爸爸妈妈。</p>
        {binding || !bind ? (
          <div className="eh-skel eh-mt-16" style={{ height: 96 }} />
        ) : (
          <>
            <div className="eh-inset eh-mt-16 eh-center">
              <div className="eh-num eh-me-code">{bind.code}</div>
              <div className="eh-t-xs eh-muted">{fmtExpire(bind.expiresAt)} 前有效,只能绑定一次</div>
            </div>
            <div className="eh-grid-2 eh-mt-16">
              <button type="button" className="eh-btn eh-btn-ghost" onClick={() => copy(bind.code, 'code')}>{copied === 'code' ? '复制好了' : '复制绑定码'}</button>
              <button type="button" className="eh-btn eh-btn-primary" onClick={() => copy(shareText, 'text')}>{copied === 'text' ? '复制好了' : '复制邀请文字'}</button>
            </div>
          </>
        )}
      </EhSheet>
      {showPwd && <ChangePasswordModal isOpen={showPwd} onClose={() => setShowPwd(false)} />}
      {showName && (
        <ChangeUsernameModal isOpen={showName} onClose={() => setShowName(false)} currentUsername={user?.username}
          onSuccess={(n) => setUser((u) => (u ? { ...u, username: n } : u))} />
      )}
    </div>
  );
}
