/**
 * 学生端「以前的对话」(2026-12 新设计「折纸课桌」)。
 * 教师端 TeacherTutor 还用 components/tutor/TutorHistoryDrawer 的旧样子,这里是学生端另画的一份,
 * **规则和接口和它一模一样**(真源是后端 services/tutor_history.py):
 *
 * - 分组: 收藏 / 今天 / 3 天内 / 7 天内 / 一个月内 / 更早(后端按北京日算好 group,这里照着分)
 * - 搜索: 标题和对话内容都搜,搜到内容的显示那一小段原话,命中的字标黄;输入停 0.3 秒才搜
 * - 每一行: 点标题打开;星星 = 收藏(收藏的不会自动清理);「⋯」展开改名 / 删掉,就地做不弹窗
 * - 底部写明多久自动清理、删掉后老师还能看几天(读接口的 keep_days / deleted_keep_days)
 * - 讲解方式(年级 + 讲简单一点 / 正常 / 讲深一点)放在最下面(TutorLevelEh)
 *
 * 两种摆法:
 * - drawer(手机,或学习助手用不了时): 右侧抽屉,portal 到 body,打开时取列表;Esc 先收改名 / 删除确认 / 菜单,都没有才关
 * - panel(电脑 ≥1100): 左边常驻一栏;reloadKey 变了(换了对话 / 问完一句)就在原地刷新列表,不闪骨架;不抢输入框的焦点
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  deleteConversation, getMyLevel, HISTORY_GROUP_LABEL, listHistory, PACE_OPTIONS, renameConversation, setMyLevel,
  starConversation, type HistoryGroup, type HistoryItem, type TutorLevel, type TutorLevelPatch, type TutorPace,
} from '../../../api/tutorHistory';
import { toast } from '../../Toast';
import { getErrorMessage } from '../../../utils/errorMessage';
import EhIcon from '../../eh/EhIcon';

const TITLE_MAX = 30;
const GROUP_ORDER: HistoryGroup[] = ['starred', 'today', '3d', '7d', '30d', 'older'];
const BJ = 'Asia/Shanghai';

const norm = (s: string) => s.trim().split(/\s+/).join(' ');

function whenLabel(iso: string | null, group: HistoryGroup): string {
  if (!iso) return '';
  const d = new Date(iso + 'Z');
  const time = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: BJ });
  if (group === 'today') return time;
  const day = d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', timeZone: BJ });
  return group === '3d' ? `${day} ${time}` : day;
}

/** 收藏的在前,其余按最后一次提问倒序(和后端同一个顺序;收藏 / 取消收藏后就地重排) */
const sortItems = (xs: HistoryItem[]) =>
  [...xs].sort((a, b) => Number(b.starred) - Number(a.starred)
    || (b.updated_at ?? '').localeCompare(a.updated_at ?? '') || b.id - a.id);

function Highlight({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/* ---------------- 讲解方式(和 components/tutor/TutorLevelControl 的学生端同一套规则) ---------------- */

const SOURCE_TEXT: Record<TutorLevel['grade_source'], string> = {
  student: '你自己选的',
  teacher: '老师设的',
  book: '按你在学的书',
  none: '',
};

function TutorLevelEh({ openSignal }: { openSignal: number }) {
  const [level, setLevel] = useState<TutorLevel | null>(null);
  const [open, setOpen] = useState(openSignal > 0);
  const [saving, setSaving] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    getMyLevel().then((r) => alive && setLevel(r)).catch(() => { /* 取不到就不显示 */ });
    return () => { alive = false; };
  }, []);

  // 欢迎卡「按你的年级讲」: 展开并滚进视野
  useEffect(() => {
    if (openSignal <= 0) return;
    setOpen(true);
    const t = window.setTimeout(() => boxRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80);
    return () => window.clearTimeout(t);
  }, [openSignal]);

  if (!level) return null;

  const save = async (patch: TutorLevelPatch, key: string) => {
    setSaving(key);
    try {
      setLevel(await setMyLevel(patch));
      toast.success('改好了,下次提问就按这个讲');
    } catch (e) {
      toast.error(getErrorMessage(e, '没改成,再试一次'));
    } finally {
      setSaving(null);
    }
  };

  const auto = level.pace_mode === 'auto';
  const summary = `${level.grade ?? '没设'} · ${auto ? `自动(现在${level.auto_label === '正常' ? '正常讲' : level.auto_label})` : level.pace_label}`;
  const paceBtn = (value: TutorPace | 'auto', label: string, hint: string) => {
    const on = value === 'auto' ? auto : !auto && level.pace === value;
    return (
      <button key={value} type="button" role="radio" aria-checked={on} disabled={saving !== null}
        onClick={() => !on && void save({ pace: value }, `pace-${value}`)}
        className={`eh-tu-pace ${on ? 'eh-on' : ''}`}>
        <span className="eh-tu-pace-t">{label}{saving === `pace-${value}` ? ' …' : ''}</span>
        <span className="eh-tu-pace-h">{hint}</span>
      </button>
    );
  };

  return (
    <div ref={boxRef} className="eh-tu-level">
      <button type="button" className="eh-tu-level-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="eh-grow">
          <span className="eh-h3" style={{ display: 'block' }}>小鹰老师怎么给你讲</span>
          <span className="eh-t-xs eh-muted eh-trunc" style={{ display: 'block' }}>{summary}</span>
        </span>
        <EhIcon name="chevron" size={18} className={`eh-tu-level-chev ${open ? 'eh-on' : ''}`} />
      </button>
      {open && (
        <div className="eh-col eh-gap-8 eh-mt-8 eh-fade">
          <label className="eh-col eh-gap-4">
            <span className="eh-t-xs eh-b eh-muted">年级</span>
            <select
              className="eh-tu-select"
              value={level.grade_source === 'student' || level.grade_source === 'teacher' ? level.grade ?? '' : ''}
              disabled={saving !== null}
              onChange={(e) => void save({ grade: e.target.value || null }, 'grade')}
            >
              <option value="">{level.grade_source === 'book' && level.grade ? `按在学的书: ${level.grade}` : '让小鹰老师自己判断'}</option>
              {level.grade_options.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <span className="eh-t-xs eh-faint">
              {saving === 'grade' ? '正在改…'
                : level.grade && SOURCE_TEXT[level.grade_source]
                  ? `现在按${level.grade}讲(${SOURCE_TEXT[level.grade_source]}${level.grade_source === 'book' && level.book ? `《${level.book}》` : ''})`
                  : `现在按${level.band_label}的讲法`}
            </span>
          </label>
          <div>
            <span className="eh-t-xs eh-b eh-muted">讲法</span>
            <div role="radiogroup" aria-label="讲法" className="eh-tu-paces">
              {paceBtn('auto', '自动', '看反应自己调')}
              {PACE_OPTIONS.map((o) => paceBtn(o.value, o.label, o.hint))}
            </div>
            <p className="eh-t-xs eh-faint" style={{ margin: '6px 0 0' }}>聊的时候说一句「讲简单点」或「我会了」,小鹰老师也会马上换讲法</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- 列表 ---------------- */

interface Props {
  variant: 'drawer' | 'panel';
  /** drawer: 开没开;panel 恒为 true */
  open: boolean;
  currentId: number | null;
  onClose: () => void;
  onPick: (id: number) => void;
  onNew: () => void;
  /** 删掉的正好是现在打开的那段 */
  onDeletedCurrent: () => void;
  /** 欢迎卡「按年级讲」: 每点一次加一,展开讲解方式 */
  levelSignal: number;
  /** panel: 变了就在原地刷新列表(换了对话、问完一句) */
  reloadKey?: string;
}

export default function TutorHistoryEh({ variant, open, currentId, onClose, onPick, onNew, onDeletedCurrent, levelSignal, reloadKey }: Props) {
  const drawer = variant === 'drawer';
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [keep, setKeep] = useState<{ days: number; deleted: number } | null>(null);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<{ id: number; draft: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const seq = useRef(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // 输入停 0.3 秒再搜
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(norm(q)), 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const load = useCallback(async (offset: number, keepOld: boolean) => {
    const my = ++seq.current;
    if (!keepOld) setError('');
    try {
      const r = await listHistory(query, offset);
      if (my !== seq.current) return;   // 搜别的了,这次的结果不要了
      setItems((old) => (keepOld && old ? [...old, ...r.items.filter((x) => !old.some((o) => o.id === x.id))] : r.items));
      setHasMore(r.has_more);
      setKeep({ days: r.keep_days, deleted: r.deleted_keep_days });
    } catch (e) {
      if (my !== seq.current) return;
      if (keepOld) toast.error(getErrorMessage(e, '没加载出来,再点一次'));
      else setError(getErrorMessage(e, '记录没加载出来'));
    }
  }, [query]);

  // 抽屉: 每次打开从头取(清掉上次的菜单 / 改名 / 删除确认)
  useEffect(() => {
    if (!drawer || !open) return;
    setItems(null);
    setMenuFor(null);
    setRenaming(null);
    setConfirmDel(null);
    void load(0, false);
  }, [drawer, open, load]);

  // 常驻一栏: 一开始取一次;换了搜索词 / 换了对话 / 问完一句,就在原地刷新(不清空,不闪骨架)
  useEffect(() => {
    if (drawer) return;
    void load(0, false);
  }, [drawer, load, reloadKey]);

  // 抽屉关上再打开时从头来: 清掉上次的搜索
  useEffect(() => {
    if (!drawer || open) return;
    setQ('');
    setQuery('');
  }, [drawer, open]);

  // 抽屉打开时: 电脑上直接把光标放进搜索框;手机上不放(会弹出键盘挡住列表)。常驻一栏不抢输入框的焦点
  useEffect(() => {
    if (!drawer || !open) return;
    const t = window.setTimeout(() => {
      if (window.matchMedia?.('(pointer: fine)').matches) searchRef.current?.focus();
      else panelRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [drawer, open]);

  // Esc: 先收改名框 / 删除确认 / 操作菜单,都没有才关抽屉(常驻一栏没东西可关)
  useEffect(() => {
    if (!open) return;
    if (!drawer && !renaming && confirmDel === null && menuFor === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (renaming) setRenaming(null);
      else if (confirmDel !== null) setConfirmDel(null);
      else if (menuFor !== null) setMenuFor(null);
      else if (drawer) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, open, renaming, confirmDel, menuFor, onClose]);

  // 抽屉开着时背后的页面不跟着滚
  useEffect(() => {
    if (!drawer || !open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [drawer, open]);

  const replace = (it: HistoryItem) => setItems((xs) => (xs ? sortItems(xs.map((x) => (x.id === it.id ? it : x))) : xs));

  const toggleStar = async (it: HistoryItem) => {
    setBusyId(it.id);
    try {
      replace(await starConversation(it.id, !it.starred));
      if (!it.starred) toast.success('收藏好了,这段对话会一直留着');
    } catch (e) {
      toast.error(getErrorMessage(e, '没收藏上,再点一次'));
    } finally {
      setBusyId(null);
    }
  };

  const saveTitle = async () => {
    if (!renaming) return;
    const title = norm(renaming.draft).slice(0, TITLE_MAX);
    const it = items?.find((x) => x.id === renaming.id);
    // 删空了 / 没改: 当作取消
    if (!title || !it || title === it.title) {
      setRenaming(null);
      return;
    }
    setBusyId(renaming.id);
    try {
      replace(await renameConversation(renaming.id, title));
      setRenaming(null);
      setMenuFor(null);
    } catch (e) {
      toast.error(getErrorMessage(e, '没改成,再试一次'));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (id: number) => {
    setBusyId(id);
    try {
      await deleteConversation(id);
      setItems((xs) => (xs ? xs.filter((x) => x.id !== id) : xs));
      setConfirmDel(null);
      setMenuFor(null);
      if (id === currentId) onDeletedCurrent();
    } catch (e) {
      toast.error(getErrorMessage(e, '没删掉,再试一次'));
    } finally {
      setBusyId(null);
    }
  };

  const loadMore = async () => {
    if (!items || loadingMore) return;
    setLoadingMore(true);
    await load(items.length, true);
    setLoadingMore(false);
  };

  if (drawer && !open) return null;

  const searching = query.length > 0;
  const groups = GROUP_ORDER
    .map((group) => ({ group, rows: (items ?? []).filter((x) => x.group === group) }))
    .filter((g) => g.rows.length > 0);

  const body = (
    <div
      ref={panelRef}
      tabIndex={-1}
      className={`eh-tu-hist ${drawer ? 'eh-tu-hist-drawer' : 'eh-tu-hist-panel'}`}
      role={drawer ? 'dialog' : undefined}
      aria-modal={drawer ? true : undefined}
      aria-labelledby="eh-tu-hist-title"
      onClick={(e) => e.stopPropagation()}
    >
      {/* 顶部: 标题 + 关闭、新对话、搜索框(不跟着列表滚) */}
      <div className="eh-tu-hist-top">
        <div className="eh-row eh-between">
          <h2 id="eh-tu-hist-title" className="eh-h2">以前的对话</h2>
          {drawer && (
            <button type="button" className="eh-icon-btn" onClick={onClose} aria-label="关闭(Esc)"><EhIcon name="close" /></button>
          )}
        </div>
        <button type="button" className="eh-btn eh-btn-primary eh-block eh-sm" onClick={onNew}>
          <EhIcon name="plus" size={18} />新对话
        </button>
        <label className="eh-search eh-tu-hist-search">
          <span className="eh-tu-sr">搜索以前的对话</span>
          <input
            ref={searchRef}
            type="search"
            className="eh-field"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={40}
            placeholder="搜一搜问过的问题,比如 apple"
          />
          {q && (
            <button type="button" className="eh-tu-hist-clear" onClick={() => { setQ(''); searchRef.current?.focus(); }} aria-label="清空搜索">
              <EhIcon name="close" size={16} />
            </button>
          )}
        </label>
      </div>

      {/* 列表 */}
      <div className="eh-tu-hist-list">
        {error ? (
          <div className="eh-tu-hist-msg" role="alert">
            <p className="eh-t-sm eh-c-coral eh-b" style={{ margin: 0 }}>{error}</p>
            <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-mt-12" onClick={() => void load(0, false)}>再试一次</button>
          </div>
        ) : items === null ? (
          <div className="eh-col eh-gap-8" style={{ paddingTop: 12 }} aria-label="正在加载">
            {[0, 1, 2, 3].map((i) => <div key={i} className="eh-skel" style={{ height: 52 }} />)}
          </div>
        ) : items.length === 0 ? (
          <div className="eh-tu-hist-msg">
            {searching ? (
              <>
                <p className="eh-h3" style={{ margin: 0 }}>没找到「{query}」</p>
                <p className="eh-t-xs eh-faint" style={{ margin: '4px 0 0' }}>换个词试试,中文英文都能搜</p>
              </>
            ) : (
              <>
                <p className="eh-h3" style={{ margin: 0 }}>还没有问过问题</p>
                <p className="eh-t-xs eh-faint" style={{ margin: '4px 0 0' }}>问过的问题都会存在这里,随时能翻回来看</p>
              </>
            )}
          </div>
        ) : (
          groups.map(({ group, rows }) => (
            <section key={group} aria-label={HISTORY_GROUP_LABEL[group]}>
              <h3 className="eh-tu-hgroup">{group === 'starred' ? '★ ' : ''}{HISTORY_GROUP_LABEL[group]}</h3>
              <ul className="eh-tu-hrows">
                {rows.map((it) => {
                  const isCur = it.id === currentId;
                  const isMenu = menuFor === it.id;
                  const isRen = renaming?.id === it.id;
                  const isDel = confirmDel === it.id;
                  const busy = busyId === it.id;
                  return (
                    <li key={it.id} className={`eh-tu-hrow ${isCur ? 'eh-on' : ''} ${isMenu ? 'eh-open' : ''}`}>
                      {isRen ? (
                        <div className="eh-tu-rename">
                          <input
                            autoFocus
                            className="eh-field"
                            value={renaming.draft}
                            maxLength={TITLE_MAX}
                            onChange={(e) => setRenaming({ id: it.id, draft: e.target.value })}
                            onKeyDown={(e) => {
                              // 中文输入法组字时的回车是选字,不是保存
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void saveTitle(); }
                            }}
                            aria-label="新标题"
                          />
                          <div className="eh-row eh-gap-6">
                            <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={() => void saveTitle()} disabled={busy}>
                              {busy ? '在保存…' : '保存'}
                            </button>
                            <button type="button" className="eh-btn eh-btn-text eh-sm" onClick={() => setRenaming(null)}>取消</button>
                          </div>
                        </div>
                      ) : (
                        <div className="eh-tu-hrow-main">
                          <button type="button" className="eh-tu-hrow-open" onClick={() => onPick(it.id)} aria-current={isCur ? 'true' : undefined}>
                            <span className="eh-tu-hrow-t"><Highlight text={it.title} q={query} /></span>
                            {it.snippet && <span className="eh-tu-hrow-snip"><Highlight text={it.snippet} q={query} /></span>}
                            <span className="eh-tu-hrow-s">
                              {whenLabel(it.updated_at, it.group)}
                              {it.questions > 0 && ` · 问了 ${it.questions} 次`}
                              {isCur && <b className="eh-c-orange"> · 正在看</b>}
                            </span>
                          </button>
                          <button type="button" className={`eh-tu-mini eh-tu-star ${it.starred ? 'eh-on' : ''}`} onClick={() => void toggleStar(it)} disabled={busy}
                            aria-pressed={it.starred} aria-label={it.starred ? '取消收藏' : '收藏(不会被自动清理)'}>
                            {it.starred ? '★' : '☆'}
                          </button>
                          <button type="button" className="eh-tu-mini" onClick={() => { setMenuFor(isMenu ? null : it.id); setConfirmDel(null); }}
                            aria-expanded={isMenu} aria-label="改名或删掉">
                            <EhIcon name="more" size={18} />
                          </button>
                        </div>
                      )}
                      {isMenu && !isRen && (
                        isDel ? (
                          <div className="eh-tu-hmenu eh-tu-hdel" role="alert">
                            <p className="eh-t-xs eh-muted" style={{ margin: 0 }}>
                              删掉以后你这里就找不到了{keep ? `(老师 ${keep.deleted} 天内还能看到)` : ''}。
                            </p>
                            <div className="eh-row eh-gap-6">
                              <button type="button" className="eh-btn eh-sm eh-tu-btn-coral" onClick={() => void remove(it.id)} disabled={busy}>
                                {busy ? '在删…' : '删掉'}
                              </button>
                              <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={() => setConfirmDel(null)}>先不删</button>
                            </div>
                          </div>
                        ) : (
                          <div className="eh-tu-hmenu eh-row eh-gap-6">
                            <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-grow" onClick={() => setRenaming({ id: it.id, draft: it.title })}>改名</button>
                            <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-grow eh-c-coral" onClick={() => setConfirmDel(it.id)}>删掉</button>
                          </div>
                        )
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {items && hasMore && (
          <button type="button" className="eh-btn eh-btn-text eh-block eh-mt-8" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? '在取…' : '看更早的'}
          </button>
        )}
      </div>

      {/* 底部: 讲解方式 + 保存多久 */}
      <div className="eh-tu-hist-foot">
        <TutorLevelEh openSignal={levelSignal} />
        {keep && (
          <p className="eh-t-xs eh-faint" style={{ margin: 0 }}>
            没收藏的对话 {keep.days} 天没再问会自动清理,点星星收藏的会一直留着。
          </p>
        )}
      </div>
    </div>
  );

  if (!drawer) return body;
  return createPortal(
    <div className="eh-root eh-tu-hscrim" onClick={onClose}>
      {body}
    </div>,
    document.body,
  );
}
