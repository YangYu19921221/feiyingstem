/**
 * 音标学习 — 学生端
 *
 * 音标是英语的基础(拼读、听写、背单词全建立在它上面),所以这个页面的定位是
 * 「先把音标看明白」:顶部一句话说清为什么重要,下面按 入门→元音→辅音 分组列视频。
 *
 * 播放走鉴权串流端点:<video> 带不了请求头,凭证只能放 URL 上 —— 但放的是
 * 只能播这一个视频的两小时票据(api/phonetics.fetchVideoTicket),不是整站会话 token。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  phoneticsApi, CATEGORY_LABELS, listVideoMaterials, NO_LECTURER,
  type PhoneticVideo, type PhoneticCategory, type StudentMaterial,
  type MyWatchSummary,
} from '../api/phonetics';
import { getErrorMessage } from '../utils/errorMessage';
import { segmentIpa } from '../utils/ipaPhonemes';
import LessonStage from '../components/phonetics/LessonStage';
import { releaseAllPrefetch } from '../components/phonetics/nextPrefetch';
import VideoQuestionPanel from '../components/phonetics/VideoQuestionPanel';
import EhIcon from '../components/eh/EhIcon';
import EhSheet from '../components/eh/EhSheet';
import EhState from '../components/eh/EhState';
import '../styles/pages/phonetics.css';

const GROUP_ORDER: PhoneticCategory[] = ['basic', 'vowel', 'consonant', 'other'];
const GROUP_ICON: Record<PhoneticCategory, string> = {
  basic: '🌱', vowel: '🅰️', consonant: '🔤', other: '📦',
};
/** 分组小图标的底色(新设计): 入门绿、元音橙、辅音蓝、其他黄 —— 元音橙辅音蓝与全站音标配色同一口径 */
const GROUP_TONE: Record<PhoneticCategory, string> = {
  basic: 'eh-green', vowel: 'eh-orange', consonant: 'eh-sky', other: 'eh-yellow',
};
/**
 * 分类默认封面(老师没单独设封面时用)。四张主体/形状/色温都不同:
 * 元音=暖橙圆形太阳、辅音=冷蓝尖角鼓,缩略图尺寸下也能一眼区分。
 *
 * ?v= 版本号是必须的:这些图**文件名固定**(不像 js 有 Vite 内容哈希),
 * 而 nginx 给静态图发的是 `max-age=2592000, immutable` —— 换了图不带版本号,
 * 老用户一个月内看到的还是旧图,硬刷新都不一定管用。换图时把 v 加 1。
 */
const COVER_V = 2;
const CATEGORY_COVER: Record<PhoneticCategory, string> = {
  basic: `/phonics-basic.jpeg?v=${COVER_V}`,
  vowel: `/phonics-vowel.jpeg?v=${COVER_V}`,
  consonant: `/phonics-consonant.jpeg?v=${COVER_V}`,
  other: `/phonics-other.jpeg?v=${COVER_V}`,
};

function formatDuration(sec?: number | null): string {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * 「我看到了几成」(0~1)。按**看到过的最远处**算,不是累计时长 ——
 * 孩子问的是"我看到哪儿了",而累计时长会让反复看开头的人显示 80%。
 *
 * 分母缺失(存量视频 duration 为 NULL)时返回 0 = 不显示角标:
 * 编个百分比比不显示更糟。心跳会把 duration 回填上,看一次就有了。
 */
function watchedFrac(v: PhoneticVideo): number {
  const dur = v.duration_seconds || 0;
  // **用 max_position 不用 position**: position 是"上次停在哪",
  // 孩子看到一半往回拖一下再退出,拿它算就会显示「看到 5%」
  const pos = v.my_max_position_seconds || 0;
  if (dur <= 0 || pos <= 0) return 0;
  return Math.min(1, pos / dur);
}

/**
 * 「我跟哪位老师上课」记在本地,**按用户 id 分键**。
 *
 * 不存服务端:这是个纯展示偏好,存后端要加表加端点,而它错了的代价只是
 * 顶部少点一下。按 id 分键是必须的 —— 机构里常见一台平板几个孩子轮着用,
 * 共用一个键会让后一个孩子进来看到前一个孩子的老师。
 */
function lecturerKey(): string {
  let uid = 'anon';
  try {
    const raw = JSON.parse(localStorage.getItem('user') || 'null');
    if (raw?.id) uid = String(raw.id);
  } catch { /* 读不出来就当匿名,不影响功能 */ }
  return `phonetics.lecturer.${uid}`;
}

function readSavedLecturer(): string | null {
  try { return localStorage.getItem(lecturerKey()); } catch { return null; }
}

function saveLecturer(v: string) {
  try { localStorage.setItem(lecturerKey(), v); } catch { /* 隐私模式下写不了,忽略 */ }
}

export default function PhoneticsHub() {
  const navigate = useNavigate();
  const location = useLocation();
  const [videos, setVideos] = useState<PhoneticVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [playing, setPlaying] = useState<PhoneticVideo | null>(null);
  /** 播放器里的「选集」列表开着没有 */
  const [episodesOpen, setEpisodesOpen] = useState(false);
  /** 打开视频的序号: 连点切换时只认最后一次,详情慢回来的旧请求不能把播放器切回去 */
  const openSeq = useRef(0);
  const [reloadKey, setReloadKey] = useState(0);
  /**
   * 当前选中的讲师。'' = 全部,NO_LECTURER = 全校通用,其它 = 讲师姓名。
   * 初值从 localStorage 读(上次选的那位),读不到就是 ''。
   */
  const [lecturer, setLecturer] = useState<string>(() => readSavedLecturer() || '');
  /** 第一次进来还没选过老师 → 弹一次「你是跟哪位老师上课?」 */
  const [askLecturer, setAskLecturer] = useState(false);
  /** 上次选的老师已经不在了(改名/视频删空),已自动落回「全部」,要告诉学生一句 */
  const [lecturerGone, setLecturerGone] = useState(false);
  /** 当前视频的配套讲义(老师上传的 PPT/PDF,渲染成图给学生看) */
  const [materials, setMaterials] = useState<StudentMaterial[]>([]);
  /** 正在看的那份讲义。null = 只看视频 */
  const [viewing, setViewing] = useState<StudentMaterial | null>(null);
  /**
   * 点了一节「要兑换码才能开」的视频 → 弹一句引导,**不进播放器**。值是被拦的那一节。
   * 锁按节判(2026-10-16 起):整库码开全部,单节码只开那一节(后端 locked 字段,老师/管理员恒 false)。
   * 这里只做拦截与引导;真正的判定在后端,前端 locked 只是省一次 403 往返。
   */
  const [lockNudge, setLockNudge] = useState<PhoneticVideo | null>(null);
  /** 点了一节但现在不在电教室(机构开了「只能在电教室看」)→ 弹一句说明,不进播放器 */
  const [placeNudge, setPlaceNudge] = useState(false);
  /** 播放面板 DOM:全屏时把它整个送进 requestFullscreen */
  const panelRef = useRef<HTMLDivElement>(null);
  /**
   * 播放面板是不是正处在浏览器全屏。全屏时只留视频:简介/提问区收起,讲义入口挪到顶栏,
   * 否则视频仍按弹窗口径卡在 70vh,屏幕下方三成是空着的黑底(2026-10-14 用户反馈)。
   * ⚠️ 监听挂在本页而不是 LessonStage:全屏中直接关播放器时面板先卸载、浏览器后退全屏,
   * 挂在面板里的监听那时已经没了,这个值会卡在 true,下一节课打开就是全屏布局
   */
  const [panelFs, setPanelFs] = useState(false);
  useEffect(() => {
    const on = () => setPanelFs(!!document.fullscreenElement
      && document.fullscreenElement === panelRef.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  /**
   * 我自己的学习汇总。**刻意没有「全站播放量」** —— 音标课是老师指定的教材,
   * 学生不需要在海量内容里挑看哪个,而几十人的分母让播放量变成噪音:
   * 一节课写着「3 人看过」,孩子的结论是"这课没人看,大概不重要"。
   * 可汗/Coursera 给学生看的也都是自己的完课进度。
   */
  const [summary, setSummary] = useState<MyWatchSummary | null>(null);
  /** 老师回了我几个问题(红点)。0 就整块不显示 */
  const [answered, setAnswered] = useState(0);
  /** 读「视频现在播到第几秒」—— 提问时带上位置,由 LessonStage 交上来 */
  const posGetter = useRef<(() => number) | null>(null);
  const takePositionGetter = useCallback((g: () => number) => { posGetter.current = g; }, []);
  /** 选老师弹层的面板 DOM:用来把键盘焦点圈在里面(它是刻意全封闭的) */
  const pickerRef = useRef<HTMLDivElement>(null);

  /**
   * 选老师弹层的 Esc = 「先都看看」(与屏幕上那个按钮同一个动作)。
   *
   * 弹层刻意不给关闭 X(叉掉了就再也不知道这里能选老师),但**键盘用户必须有退路** ——
   * aria-modal 之下没有 Esc 就是把键盘用户困住。走 pickLecturer('') 而不是单纯关闭:
   * 否则下次进来又弹,等于没退出。
   */
  useEffect(() => {
    if (!askLecturer) return;
    const onKey = (e: KeyboardEvent) => {
      // ⚠️ 播放器开着时**不接管 Esc**: 两个 Esc 监听都挂在 window 上,一次按键会
      // 同时关播放器 + 把弹层永久答掉(存空串),而学生根本没选过老师
      // (2026-09-17 实测复现)。播放器那层自己会处理,这里让开
      if (e.key === 'Escape' && !playing) pickLecturer('');
      if (e.key !== 'Tab' || !pickerRef.current) return;
      // 焦点圈在弹层内:弹层是刻意全封闭的(遮罩不可点、无关闭 X),若能 Tab 到
      // 背后那些**肉眼看不见**的视频卡,回车就打开了播放器 —— 学生会莫名其妙
      const items = pickerRef.current.querySelectorAll<HTMLElement>('button');
      if (items.length === 0) return;
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !pickerRef.current.contains(active))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (active === last || !pickerRef.current.contains(active))) {
        e.preventDefault(); first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [askLecturer, playing]);

  // 弹层出现时把焦点移进去(否则焦点还在背后,读屏用户不知道弹层存在)
  useEffect(() => {
    if (!askLecturer) return;
    const t = window.setTimeout(
      () => pickerRef.current?.querySelector<HTMLElement>('button')?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [askLecturer]);

  // Esc:先收讲义,再关播放器 —— 两层各退一步,不要一下全关。
  // 浏览器全屏中按 Esc 由 UA 先退全屏(不触发 keydown),不与这里打架
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (episodesOpen) setEpisodesOpen(false);
      else if (viewing) setViewing(null);
      else setPlaying(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing, viewing, episodesOpen]);

  // 关掉播放器: 停掉下一节的预加载(不在后台白下)
  const playingId = playing?.id ?? null;
  useEffect(() => {
    if (playingId === null) {
      openSeq.current += 1;      // 还没回来的详情请求作废,别把刚关掉的播放器又打开
      releaseAllPrefetch();
      setEpisodesOpen(false);
    }
  }, [playingId]);
  useEffect(() => () => releaseAllPrefetch(), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        setError('');
        // client.ts 的响应拦截器已把 response.data 拆出来,这里直接就是数组
        const data = await phoneticsApi.list();
        if (alive) setVideos(data);
      } catch (e) {
        if (alive) setError(getErrorMessage(e, '视频加载失败,请下拉刷新重试'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  /**
   * 我的学习汇总 + 「老师回了我几个问题」。
   * 两个都**失败即静默**:它们是锦上添花的数字,取不到不该在页面上摆红条,
   * 更不该挡着孩子看视频。
   */
  useEffect(() => {
    let alive = true;
    phoneticsApi.myWatchSummary()
      .then((s) => { if (alive) setSummary(s); })
      .catch(() => { /* 汇总拿不到就不显示那张卡 */ });
    phoneticsApi.myAnsweredCount()
      .then((r) => { if (alive) setAnswered(r.answered || 0); })
      .catch(() => { /* 同上 */ });
    return () => { alive = false; };
  }, [reloadKey]);

  /**
   * 讲师选项:从**全量视频**聚合,不受搜索影响 —— 边打字边让顶部的老师条
   * 重排或消失,手指会点错。
   * 「全校通用」(讲师为空)单独一个 chip 排在最后:那是所有人都该看的内容,
   * 不属于某一位老师。
   */
  const lecturerOptions = useMemo(() => {
    const counts = new Map<string, number>();
    let shared = 0;
    for (const v of videos) {
      const name = (v.lecturer || '').trim();
      if (!name) { shared += 1; continue; }
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    const named = [...counts.entries()]
      .map(([name, count]) => ({ value: name, label: name, count }))
      // 视频多的排前面(常讲课的那位),同数按姓名稳定排序
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh'));
    return shared > 0
      ? [...named, { value: NO_LECTURER, label: '全校通用', count: shared }]
      : named;
  }, [videos]);

  /**
   * 存下来的老师可能已经不在了(老师改了讲师名 / 他的视频被删光了)。
   * 这时**必须自动落回「全部」并说明原因** —— 否则学生进来看到一片空白,
   * 而空白是最没法自我解释的状态:他分不清是没网、老师没传、还是被筛掉了。
   */
  useEffect(() => {
    if (loading || videos.length === 0 || !lecturer) return;
    if (lecturerOptions.some((o) => o.value === lecturer)) return;
    setLecturer('');
    saveLecturer('');
    setLecturerGone(true);
  }, [loading, videos, lecturer, lecturerOptions]);

  /**
   * 第一次进来问一次「你是跟哪位老师上课?」,之后记住不再问。
   * 只有两位以上讲师才问 —— 没得选还要点一下是纯粹的打扰。
   *
   * 不必躲新功能公告(它是 z-[80] 会盖住这里):WhatsNewNudge 的 QUIET_PATTERNS
   * 已含 '/phonetics',公告在本页**根本不弹**,回首页才弹。改那个列表时要想到这里。
   */
  useEffect(() => {
    if (loading || videos.length === 0) return;
    // 注意用 !== null:选过「全部」存的是空串,那也是选过了,不能再问
    if (readSavedLecturer() !== null) return;
    if (lecturerOptions.filter((o) => o.value !== NO_LECTURER).length < 2) return;
    setAskLecturer(true);
  }, [loading, videos, lecturerOptions]);

  const pickLecturer = (v: string) => {
    setLecturer(v);
    saveLecturer(v);
    setLecturerGone(false);
    setAskLecturer(false);
  };

  // 搜索在前端做:音标视频量级是几十个,一次取回后本地过滤最快,不用每次敲字都打后端。
  // 讲师筛选与搜索**叠加**(选了王老师再搜「元音」= 王老师的元音课)
  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return videos.filter((v) => {
      if (lecturer) {
        const name = (v.lecturer || '').trim();
        const hit = lecturer === NO_LECTURER ? !name : name === lecturer;
        if (!hit) return false;
      }
      if (!kw) return true;
      return v.title.toLowerCase().includes(kw)
        || (v.phonetic_symbol || '').toLowerCase().includes(kw)
        // 讲师也要能搜:卡片上就印着「王老师」,搜它却搜不到会让孩子以为视频没了
        // (后端 phonetics.py 的搜索也加了 lecturer,两边口径必须一致 ——
        //  这里是前端本地过滤,后端那条对学生列表其实用不上,但两处口径漂移
        //  迟早会在别的调用方上咬人)
        || (v.lecturer || '').toLowerCase().includes(kw)
        || (v.description || '').toLowerCase().includes(kw);
    });
  }, [videos, keyword, lecturer]);

  const groups = useMemo(() => {
    return GROUP_ORDER
      .map((c) => ({ category: c, items: filtered.filter((v) => v.category === c) }))
      .filter((g) => g.items.length > 0);
  }, [filtered]);

  /**
   * 选集(2026-10-18): 播放器里的上一节/下一节/选集列表。
   * 只列**同一位老师**的课(学生选了老师就按选的;没选就按正在看的这一节的老师),
   * 顺序 = 分类顺序 → 老师在「调整顺序」里排好的顺序(后端列表已按这个排)。
   * 不跟着搜索走: 搜「元音」点开一节,下一节应该是这位老师的下一课,不是搜索结果里的下一个
   */
  const playlistLecturer = lecturer || ((playing?.lecturer || '').trim() || NO_LECTURER);
  const playlist = useMemo(() => {
    const order = new Map(GROUP_ORDER.map((c, i) => [c, i]));
    return videos
      .filter((v) => {
        const name = (v.lecturer || '').trim();
        return playlistLecturer === NO_LECTURER ? !name : name === playlistLecturer;
      })
      .map((v, i) => ({ v, i }))
      .sort((a, b) => (order.get(a.v.category) ?? 99) - (order.get(b.v.category) ?? 99) || a.i - b.i)
      .map((x) => x.v);
  }, [videos, playlistLecturer]);
  const playIndex = playing ? playlist.findIndex((v) => v.id === playing.id) : -1;
  const prevVideo = playIndex > 0 ? playlist[playIndex - 1] : null;
  const nextVideo = playIndex >= 0 && playIndex < playlist.length - 1 ? playlist[playIndex + 1] : null;

  const openVideo = async (v: PhoneticVideo) => {
    // 这一节没开通就不进播放器,弹一句引导去领码/用码。
    // 后端 ticket/stream 都会再判一次,这里只是省一次 403 往返、给个友好提示。
    if (v.locked) {
      setLockNudge(v);
      return;
    }
    if (v.place_locked) {
      setPlaceNudge(true);
      return;
    }
    // 选集里连点几下「下一节」时,只认最后一次: 慢回来的旧详情不能把播放器切回上一节;
    // 关播放器也会让序号作废(见 playingId 那个 effect),否则详情晚回来会把关掉的播放器又打开
    const my = ++openSeq.current;
    setPlaying(v);
    setMaterials([]);           // 先清空:否则会短暂显示上一个视频的讲义
    setViewing(null);
    // 记一次观看,并拿回我自己的进度(续播位置)。
    // **拿详情返回的那份去播** —— 列表里那份是进页面时取的,可能已经旧了
    // (在别的设备上看过一半);失败就用列表那份,不影响播放
    try {
      const fresh = await phoneticsApi.detail(v.id);
      if (my !== openSeq.current) return;
      if (fresh.locked) {
        // 列表是进页面时取的,可能已经旧了(页面开着期间机构被切成需码、或卡到期了)。
        // 只标**这一节**: 锁按节判,别的节可能有单节码开着,不能连坐。
        // 不拦的话播放器会因换票 403 只显示一句像网络故障的「视频地址获取失败」
        setVideos((prev) => prev.map((x) => (x.id === v.id ? { ...x, locked: true } : x)));
        setPlaying(null);
        setLockNudge(v);
        return;
      }
      if (fresh.place_locked) {
        // 列表取的时候还在电教室,现在出来了(手机从学校 Wi-Fi 切到流量)。地点按请求判,整个列表一起标
        setVideos((prev) => prev.map((x) => ({ ...x, place_locked: true })));
        setPlaying(null);
        setPlaceNudge(true);
        return;
      }
      setPlaying(fresh);
      setVideos((prev) => prev.map((x) => (x.id === fresh.id ? { ...x, ...fresh } : x)));
    } catch { /* 计数/进度取失败都不该挡着看视频 */ }
    // 配套讲义:取不到就当没有,**不能因此打断看视频**
    try {
      const ms = await listVideoMaterials(v.id);
      if (my === openSeq.current) setMaterials(ms);
    } catch {
      if (my === openSeq.current) setMaterials([]);
    }
  };

  /**
   * 播放器里切到另一节(上一节 / 下一节 / 选集 / 看完自动下一节)。
   * 锁着的那节不关播放器,只弹开通引导(孩子关掉引导还在原来那节)
   */
  const switchTo = (v: PhoneticVideo | null) => {
    if (!v) return;
    setEpisodesOpen(false);
    if (v.locked) { setLockNudge(v); return; }
    if (v.place_locked) { setPlaceNudge(true); return; }
    void openVideo(v);
  };
  // 给播放器的「下一节」: 倒计时到点要调它,引用不稳定会让倒计时 effect 每次渲染都重来
  const switchRef = useRef(switchTo);
  useEffect(() => { switchRef.current = switchTo; });
  const nextRef = useRef(nextVideo);
  useEffect(() => { nextRef.current = nextVideo; }, [nextVideo]);
  const playNext = useCallback(() => switchRef.current(nextRef.current), []);

  /**
   * 兑完单节码跳回来(兑换页 navigate state 带 openVideoId)→ 列表到了就直接打开那一节。
   * 否则学生回到一屏锁着的卡里,看不出刚开的是哪一节。
   * 用完立刻把 state 清掉(replace): 它存在 history 里,不清的话刷新页面会再自动打开一次
   */
  const openVideoId = (location.state as { openVideoId?: number } | null)?.openVideoId;
  useEffect(() => {
    if (!openVideoId || loading) return;
    navigate(location.pathname, { replace: true, state: null });
    const v = videos.find((x) => x.id === openVideoId);
    if (v) openVideo(v);
    // openVideo 每次渲染都是新函数,只在列表到位时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openVideoId, loading, videos]);

  /** 看完了:就地把卡片标成「已看完」,不重拉整页(重拉会让列表闪一下) */
  const markCompleted = useCallback((videoId: number) => {
    setVideos((prev) => prev.map((x) => (
      x.id === videoId ? { ...x, my_completed: true } : x
    )));
  }, []);

  /**
   * 每次上报进度时就地更新这张卡的位置(同样不重拉整页)。
   * 关掉再点开同一节时,续播用的就是刚才停的位置,不必赌详情接口先回来;
   * 卡片「看到 N%」也跟着走(用看到过的最远处,往回拖不让它变小)
   */
  const markProgress = useCallback((videoId: number, position: number) => {
    setVideos((prev) => prev.map((x) => (
      x.id === videoId
        ? {
          ...x,
          my_position_seconds: position,
          my_max_position_seconds: Math.max(x.my_max_position_seconds || 0, position),
        }
        : x
    )));
  }, []);

  // ---------------------------------------------------------------- 渲染
  // 2026-12 换成学生端新设计(折纸课桌,原型 screens/modules/phonetics.html、phonetics-player.html)。
  // 只换样子: 锁 / 电教室 / 选老师 / 续播 / 票据 / 水印 / 选集 / 讲义 / 提问,上面的逻辑一行没动。
  const allPlaceLocked = videos.length > 0 && videos.every((v) => v.place_locked);
  const showLecturerBar = lecturerOptions.length >= 2 || (lecturerGone && lecturerOptions.length >= 1);
  const lecturerLabel = (v: string) => (v === NO_LECTURER ? '全校通用' : v);
  const playingSub = playing
    ? `${(playing.lecturer || '').trim() || '全校通用'} · ${CATEGORY_LABELS[playing.category] ?? ''}`
    : '';
  /** 选集列表打开 / 换节时把正在看的那一节滚进来。引用稳定: 播放中每次上报进度都会重渲染,不稳定的话孩子往下翻会被拽回去 */
  const scrollCurrentEpisode = useCallback((el: HTMLButtonElement | null) => {
    el?.scrollIntoView({ block: 'nearest' });
  }, []);

  return (
    <div className="eh-root eh-app eh-pn">
      <main className="eh-page">
        {/* 页头场景图: 戴耳机的小鹰,左边白纸签写标题 */}
        <section className="eh-scene eh-pn-scene">
          <button
            type="button"
            className="eh-icon-btn eh-pn-back"
            onClick={() => navigate('/student/learn')}
            aria-label="返回学习"
          >
            <EhIcon name="back" />
          </button>
          <div className="eh-tag">
            <h1 className="eh-h1">音标学习</h1>
            <p>看懂音标,就能自己拼读。建议先从「入门」开始。</p>
          </div>
        </section>

        <div className="eh-pn-grid">
          {/* 右栏(手机上排在最前): 我的学习 + 教材练习入口 + 电教室说明 */}
          <aside className="eh-pn-side">
            {/* 我的学习汇总。**只给自己的数,没有全站播放量** —— 理由见 summary state 的注释。
                一节都没看过时整块不显示:全 0 的进度卡对刚进来的孩子是一句"你什么都没做" */}
            {summary && summary.total_videos > 0 && summary.videos_started > 0 && (
              <section className="eh-card eh-pad" aria-labelledby="pn-mine-h">
                <h2 id="pn-mine-h" className="eh-h2">我的音标学习</h2>
                <div className="eh-pn-nums">
                  <div>
                    <div className="eh-pn-big">{summary.videos_completed}<small> / {summary.total_videos}</small></div>
                    <div className="eh-pn-k">看完的课</div>
                  </div>
                  <div>
                    <div className="eh-pn-big">{summary.videos_started}</div>
                    <div className="eh-pn-k">看过的课</div>
                  </div>
                  <div>
                    {/* 累计时长按分钟给:秒数对"我学了多久"这个问题太碎 */}
                    <div className="eh-pn-big">{Math.round(summary.total_watch_seconds / 60)}<small> 分钟</small></div>
                    <div className="eh-pn-k">累计观看</div>
                  </div>
                </div>
                <div
                  className="eh-bar eh-thin eh-green eh-mt-12"
                  role="progressbar"
                  aria-label="看完的课"
                  aria-valuemin={0}
                  aria-valuemax={summary.total_videos}
                  aria-valuenow={summary.videos_completed}
                >
                  <i style={{ width: `${Math.min(100, (summary.videos_completed / summary.total_videos) * 100)}%` }} />
                </div>
                {/* 老师回了我的问题。0 时整块不出现 */}
                {answered > 0 && (
                  <p className="eh-pn-answered">
                    <span aria-hidden>💬</span>
                    <span>老师回了你 <b>{answered}</b> 个问题 · 点开对应的课就能看到</span>
                  </p>
                )}
              </section>
            )}

            {/* 教材练习入口:练习比看视频更该被看见。
                CLAUDE.md 硬性要求「至少一个一眼能看到的入口,不能只藏在二级页面」 */}
            <button
              type="button"
              onClick={() => navigate('/student/phonetics/textbook')}
              className="eh-card eh-tap eh-pn-entry"
            >
              <span className="eh-tile-ico eh-yellow" aria-hidden><img src="/eh/ico/book.webp" alt="" /></span>
              <span className="eh-grow">
                <span className="eh-h3 eh-pn-entry-t">音标练习 · 专用教材第1册</span>
                <span className="eh-t-sm eh-muted eh-pn-entry-d">48 节 · 读音标 · 写音标 · 听力</span>
              </span>
              <span className="eh-btn eh-btn-primary eh-sm" aria-hidden>去练</span>
            </button>

            {/* 不在电教室: 先说一句,别让孩子一张张点过去才发现全都看不了 */}
            {allPlaceLocked && (
              <div className="eh-pn-banner" role="note">
                <img src="/eh/art/classroom.webp" alt="" />
                <div className="eh-grow">
                  <p className="eh-h3" style={{ margin: 0 }}>音标视频要到电教室看</p>
                  <p className="eh-t-sm eh-muted">
                    你现在连的不是电教室的网络。到电教室连上那里的 Wi-Fi 就能看。上面的「音标练习」在哪都能做。
                  </p>
                </div>
              </div>
            )}
          </aside>

          {/* 左栏: 选老师 + 搜索 + 视频 */}
          <div className="eh-pn-main">
            {/* 老师筛选条:选自己的老师听他讲的课。只有一位讲师时整条不显示 —— 没得选的筛选器只是噪音。
                ⚠️ 但 lecturerGone 时只要还剩 1 位就得显示: 那句提示会让学生「在上面重新挑一位」,
                而按 >=2 判会恰好在这个场景把整条藏掉(2026-09-17 实测复现) */}
            {showLecturerBar && (
              <section aria-labelledby="pn-lec-h">
                <div className="eh-pn-lechead">
                  <h2 id="pn-lec-h" className="eh-h3">选老师</h2>
                  {lecturer && (
                    <span className="eh-pn-remember">已记住,下次进来还是{lecturerLabel(lecturer)}</span>
                  )}
                </div>
                <div className="eh-pn-lec">
                  <button
                    type="button"
                    onClick={() => pickLecturer('')}
                    aria-pressed={lecturer === ''}
                    className={`eh-pn-lecbtn ${lecturer === '' ? 'eh-on' : ''}`}
                  >
                    <span>全部</span>
                    <span className="eh-num">{videos.length}</span>
                  </button>
                  {lecturerOptions.map((o) => (
                    <button
                      type="button"
                      key={o.value}
                      /* 点已选中的那个不清空:老师是"我跟谁上课"的身份选择,
                         不是可有可无的筛选标签 —— 误触清空会让孩子莫名看到别人的课。
                         要看全部有专门的「全部」 */
                      onClick={() => pickLecturer(o.value)}
                      aria-pressed={lecturer === o.value}
                      className={`eh-pn-lecbtn ${lecturer === o.value ? 'eh-on' : ''}`}
                    >
                      <span>{o.label}</span>
                      <span className="eh-num">{o.count}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* 存的老师不在了 → 已自动落回全部。**故意放在筛选条外面**:老师被删光时筛选条整条不渲染,
                而恰恰那时候最需要这句解释 */}
            {lecturerGone && (
              <p className="eh-pn-tip" role="status">
                你之前选的老师现在没有视频了,已经先给你显示全部。
                {/* 一个老师都不剩时别说「在上面重新挑一位」——上面确实没有可挑的 */}
                {lecturerOptions.length > 0 && '可以在上面重新挑一位。'}
              </p>
            )}

            {videos.length > 0 && (
              <div className="eh-search eh-pn-search">
                <input
                  type="search"
                  className="eh-field"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="搜音标或标题,比如 /æ/、元音"
                  aria-label="搜索音标视频"
                />
              </div>
            )}

            {loading && (
              <div aria-busy="true" aria-live="polite">
                <div className="eh-pn-grp"><span className="eh-skel" style={{ width: 120, height: 26 }} /></div>
                <div className="eh-pn-vlist">
                  {[0, 1, 2, 3].map((i) => <div key={i} className="eh-skel eh-pn-skel-v" />)}
                </div>
                <p className="eh-t-sm eh-muted eh-center eh-mt-12">正在取音标视频…</p>
              </div>
            )}

            {!loading && error && (
              <section className="eh-card eh-mt-16">
                <EhState
                  kind="error"
                  title="音标视频暂时没打开"
                  desc={error}
                  action={(
                    <button type="button" className="eh-btn eh-btn-primary" onClick={() => setReloadKey((key) => key + 1)}>
                      再试一次
                    </button>
                  )}
                />
              </section>
            )}

            {!loading && !error && videos.length === 0 && (
              <section className="eh-card eh-mt-16">
                <EhState
                  kind="empty"
                  title="老师还没上传音标视频"
                  desc="新视频发布后会出现在这里。音标练习不用等视频,现在就能做。"
                  action={(
                    <>
                      <button type="button" className="eh-btn eh-btn-primary" onClick={() => navigate('/student/phonetics/textbook')}>
                        去做音标练习
                      </button>
                      <button type="button" className="eh-btn eh-btn-ghost" onClick={() => navigate('/student/learn')}>
                        回到学习
                      </button>
                    </>
                  )}
                />
              </section>
            )}

            {/* 空结果:必须说清是**哪个**条件筛空的,并给出对应的那一个出口 */}
            {!loading && !error && videos.length > 0 && filtered.length === 0 && (
              <section className="eh-card eh-mt-16">
                {keyword && lecturer ? (
                  <EhState
                    kind="empty"
                    title={`${lecturer === NO_LECTURER ? '「全校通用」' : `${lecturer}的课里`}没有「${keyword}」相关的视频`}
                    desc="可能是别的老师讲的,搜全部老师的课试试。"
                    action={(
                      <>
                        <button type="button" className="eh-btn eh-btn-ghost" onClick={() => setKeyword('')}>清空搜索</button>
                        <button type="button" className="eh-btn eh-btn-primary" onClick={() => pickLecturer('')}>搜全部老师的课</button>
                      </>
                    )}
                  />
                ) : keyword ? (
                  <EhState
                    kind="empty"
                    title={`没有找到「${keyword}」相关的视频`}
                    desc="换个词试试,比如 /æ/ 或「元音」。"
                    action={<button type="button" className="eh-btn eh-btn-ghost" onClick={() => setKeyword('')}>清空搜索</button>}
                  />
                ) : (
                  <EhState
                    kind="empty"
                    title={lecturer === NO_LECTURER ? '「全校通用」还没有视频' : `${lecturer}还没有上传视频`}
                    action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => pickLecturer('')}>先看看全部</button>}
                  />
                )}
              </section>
            )}

            {groups.map((g) => (
              <section key={g.category} aria-labelledby={`grp-${g.category}`}>
                <div className="eh-pn-grp">
                  <span className={`eh-tile-ico ${GROUP_TONE[g.category]}`} aria-hidden>{GROUP_ICON[g.category]}</span>
                  <h2 id={`grp-${g.category}`} className="eh-h2">{CATEGORY_LABELS[g.category]}</h2>
                  <span className="eh-t-xs eh-muted">{g.items.length} 个视频</span>
                </div>
                <div className="eh-pn-vlist">
                  {g.items.map((v) => {
                    const blocked = !!(v.locked || v.place_locked);
                    const frac = watchedFrac(v);
                    const dur = formatDuration(v.duration_seconds);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => openVideo(v)}
                        className="eh-card eh-tap eh-pn-vcard"
                      >
                        {/* 没有自定义封面时按**分类**取图(元音/辅音/入门/其他 各一张),
                            不用同一张图 —— 一屏十几张一样的图等于没有信息 */}
                        <span className={`eh-pn-cover ${blocked ? 'eh-pn-dim' : ''}`}>
                          <img
                            src={v.cover_image || CATEGORY_COVER[v.category] || CATEGORY_COVER.other}
                            alt=""
                            loading="lazy"
                          />
                          {/* 元音橙色、辅音蓝色 —— 与 ColoredPhonetic 和答题格同一套口径 */}
                          {v.phonetic_symbol && (
                            <span className="eh-pn-badge eh-pn-ipa">{ipaSpans(v.phonetic_symbol)}</span>
                          )}
                          {!blocked && <span className="eh-pn-playi" aria-hidden><EhIcon name="play" /></span>}
                          {dur && <span className="eh-pn-dur eh-num">{dur}</span>}
                        </span>
                        <span className="eh-pn-vbody">
                          <span className="eh-pn-vt" title={v.title}>{v.title}</span>
                          {/* 讲师:**只在没筛老师时显示** —— 选定了王老师之后,每张卡都写「王老师」是纯重复 */}
                          {!lecturer && v.lecturer && <span className="eh-pn-vlec">{v.lecturer}</span>}
                          {v.description && <span className="eh-pn-desc">{v.description}</span>}
                          {/* 「我看到哪了」。没开通时只说怎么开(进度无意义);**看完与没看完只显示一个**;
                              没看过的**不显示任何标记**: 一屏十几张卡全印着「未观看」是噪音 */}
                          {(blocked || v.my_completed || frac > 0) && (
                            <span className="eh-pn-vtags">
                              {v.locked ? (
                                <span className="eh-chip">🔒 需兑换码</span>
                              ) : v.place_locked ? (
                                <span className="eh-chip eh-sky">🏫 到电教室看</span>
                              ) : v.my_completed ? (
                                <span className="eh-chip eh-green">✓ 已看完</span>
                              ) : (
                                <span className="eh-chip eh-orange">看到 {Math.round(frac * 100)}%</span>
                              )}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      </main>

      {/* 第一次进来问一次「你是跟哪位老师上课?」,选完记住不再问。
          **不给关闭 X、点背景不关** —— 但给「先都看看」这个明确出口(它也算选过,存空串);
          Esc = 先都看看(上面那个 effect,播放器开着时不接管),焦点圈在弹层里(pickerRef)。
          ⚠️ 必须是「限高 + 内层滚动 + 页脚 shrink-0」的三段式: 讲师多时横屏手机放不下,
          「先都看看」被切到屏外就等于把学生锁在音标页外面 */}
      <EhSheet
        open={askLecturer}
        onClose={() => pickLecturer('')}
        dismissible={false}
        title="你是跟哪位老师上课?"
        label="选择老师"
      >
        <div ref={pickerRef} className="eh-pn-pick">
          <p className="eh-t-sm eh-muted">选一位,以后进来就直接看他的课。随时可以在上面换。</p>
          <div className="eh-pn-pick-list">
            {lecturerOptions.filter((o) => o.value !== NO_LECTURER).map((o) => (
              <button
                type="button"
                key={o.value}
                onClick={() => pickLecturer(o.value)}
                className="eh-pn-pick-row"
              >
                <span className="eh-pn-avatar" aria-hidden>{o.label.slice(0, 1)}</span>
                <span className="eh-grow">
                  <span className="eh-h3 eh-trunc" style={{ display: 'block' }}>{o.label}</span>
                  <span className="eh-t-xs eh-muted">{o.count} 个视频</span>
                </span>
                <EhIcon name="chevron" />
              </button>
            ))}
          </div>
          <div className="eh-pn-pick-foot">
            <button type="button" onClick={() => pickLecturer('')} className="eh-btn eh-btn-ghost eh-block">
              先都看看
            </button>
          </div>
        </div>
      </EhSheet>

      {/* 不在电教室(机构开了「只能在电教室看」)→ 点任意一节弹这个。只说清原因和怎么办,没有按钮能绕过去。
          弹层挂在 body 上,播放器里切节时也盖得住播放器 */}
      <EhSheet open={placeNudge} onClose={() => setPlaceNudge(false)} label="音标视频要到电教室看">
        <div className="eh-pn-dlg">
          <img className="eh-pn-dlg-art" src="/eh/art/classroom.webp" alt="" />
          <h2 className="eh-h2">音标视频要到电教室看</h2>
          <p className="eh-t-sm eh-muted">
            你现在连的不是电教室的网络。到电教室连上那里的 Wi-Fi(用手机流量也不行),回到这一页就能看了。
            在家需要看的话,请老师帮你开「允许在家看」。
          </p>
          <button
            type="button"
            onClick={() => { setPlaceNudge(false); setReloadKey((k) => k + 1); }}
            className="eh-btn eh-btn-primary eh-block"
          >
            我连好电教室的网络了,再试一次
          </button>
          <button type="button" onClick={() => setPlaceNudge(false)} className="eh-btn eh-btn-text eh-block">
            知道了
          </button>
        </div>
      </EhSheet>

      {/* 这一节没开通 → 引导去领码/用码(整库码或这一节的单节码都能开)。随手关掉没有副作用 */}
      <EhSheet open={!!lockNudge} onClose={() => setLockNudge(null)} label="音标视频需要兑换码">
        <div className="eh-pn-dlg">
          <img className="eh-pn-dlg-art" src="/eh/art/locked.webp" alt="" />
          <h2 className="eh-h2">这一节需要开通</h2>
          {lockNudge?.title && <p className="eh-t-sm eh-b">「{lockNudge.title}」</p>}
          <p className="eh-t-sm eh-muted">
            这一节音标视频要用兑换码开通。找老师领一张兑换码,手里已经有码的话,点下面的按钮输入就能开通。
          </p>
          <button
            type="button"
            onClick={() => navigate('/subscription/redeem?for=phonetic')}
            className="eh-btn eh-btn-primary eh-block"
          >
            去输入兑换码
          </button>
          <button type="button" onClick={() => setLockNudge(null)} className="eh-btn eh-btn-text eh-block">
            先不看
          </button>
        </div>
      </EhSheet>

      {/* 播放器。z-index 60: 盖过底部导航(40)和宠物浮标(50);上面几个弹层挂在 body 上、在它后面,所以还能盖住它。
          **点黑底不再关**(写了一半的问题会丢),只有 ✕ 和 Esc 关;Esc 一层层退: 选集 → 讲义 → 播放器。
          讲义打开时视频**不暂停、不被盖住** —— 两样是一起看的(LessonStage 自己排) */}
      {playing && (
        <div className="eh-pn-player" role="dialog" aria-modal="true" aria-label={`音标视频:${playing.title}`}>
          <div
            ref={panelRef}
            className={[
              'eh-pn-panel',
              viewing ? 'eh-pn-viewing' : '',
              panelFs ? 'eh-pn-fs' : '',
              !viewing && !panelFs ? 'eh-pn-wide' : '',
            ].filter(Boolean).join(' ')}
          >
            <header className="eh-pn-ptop">
              <div className="eh-pn-ttl">
                <b title={playing.title}>{playing.title}</b>
                {!panelFs && <small>{playingSub}</small>}
              </div>
              {/* 选集: 上一节 / 第几节共几节(点开列表)/ 下一节。只有一节时不显示 */}
              {playIndex >= 0 && playlist.length > 1 && (
                <div className="eh-pn-epi">
                  <button
                    type="button" onClick={() => switchTo(prevVideo)} disabled={!prevVideo}
                    aria-label="上一节" title={prevVideo ? `上一节:${prevVideo.title}` : '已经是第一节'}
                    className="eh-icon-btn"
                  >
                    <EhIcon name="back" />
                  </button>
                  <button
                    type="button" onClick={() => setEpisodesOpen((o) => !o)}
                    aria-expanded={episodesOpen}
                    aria-label={`选集,第 ${playIndex + 1} 节,共 ${playlist.length} 节`}
                    className="eh-pn-epi-mid"
                  >
                    <span>选集</span>
                    <span className="eh-num">{playIndex + 1}/{playlist.length}</span>
                  </button>
                  <button
                    type="button" onClick={() => switchTo(nextVideo)} disabled={!nextVideo}
                    aria-label="下一节" title={nextVideo ? `下一节:${nextVideo.title}` : '已经是最后一节'}
                    className="eh-icon-btn"
                  >
                    <EhIcon name="chevron" />
                  </button>
                </div>
              )}
              {/* 全屏时下方的讲义列表收起了,入口挪到顶栏 —— 不退出全屏也能点开讲义 */}
              {panelFs && !viewing && materials.length > 0 && (
                <div className="eh-pn-fsmats">
                  {materials.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setViewing(m)}
                      title={`打开讲义:${m.title}`}
                      className="eh-pn-fsmat"
                    >
                      <span aria-hidden>📄</span>
                      <span>{m.title}</span>
                    </button>
                  ))}
                </div>
              )}
              <button type="button" onClick={() => setPlaying(null)} aria-label="关闭视频" className="eh-pn-closebtn">
                <EhIcon name="close" />
                <span>关闭</span>
              </button>
            </header>

            {/* ⚠️ LessonStage 永远是 .eh-pn-pl-main 的第一个孩子,换布局(讲义 / 全屏 / 宽屏两栏)只改外层的类名,
                它不会被卸载重挂 —— 重挂就是视频从头放 */}
            <div className={`eh-pn-pl ${viewing || panelFs ? 'eh-pn-fill' : 'eh-pn-side-on'}`}>
              <div className="eh-pn-pl-main">
                <LessonStage
                  video={playing}
                  materials={materials}
                  viewing={viewing}
                  onViewing={setViewing}
                  panelRef={panelRef}
                  onCompleted={markCompleted}
                  onProgress={markProgress}
                  onPositionGetter={takePositionGetter}
                  nextVideo={nextVideo}
                  onPlayNext={playNext}
                />

                {/* 全屏时简介/讲义列表不渲染(讲义入口已在顶栏)。没有讲义时整块不出现 */}
                {!viewing && !panelFs && (playing.description || materials.length > 0) && (
                  <div className="eh-pn-below">
                    {playing.description && <p className="eh-pn-pdesc">{playing.description}</p>}
                    {materials.length > 0 && (
                      <div>
                        <p className="eh-pn-mats-h">老师的讲义 · 点开后讲义铺满、视频缩到角上,一起看</p>
                        {materials.map((m) => (
                          <button key={m.id} type="button" onClick={() => setViewing(m)} className="eh-pn-mat">
                            <span className="eh-tile-ico" aria-hidden>📄</span>
                            <span className="eh-grow">
                              <span className="eh-pn-mat-t">{m.title}</span>
                              <span className="eh-pn-mat-d">{m.page_count} 页</span>
                            </span>
                            <span className="eh-btn eh-btn-white eh-sm" aria-hidden>打开讲义</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 听不懂就问。**只在讲义没打开时出现**(讲义铺满舞台时面板是定高的);
                  全屏时只藏不卸载,孩子打了一半的问题退出全屏后还在 */}
              {!viewing && (
                <aside className={`eh-pn-pl-side ${panelFs ? 'eh-pn-hidden' : ''}`}>
                  <VideoQuestionPanel
                    videoId={playing.id}
                    getPosition={() => posGetter.current?.() ?? 0}
                  />
                </aside>
              )}
            </div>

            {/* 选集: 手机从底下弹出,电脑从右边滑出。position: fixed,全屏时在全屏的面板里照样铺满 */}
            {episodesOpen && (
              <div className="eh-pn-eps-scrim" onClick={() => setEpisodesOpen(false)}>
                <div className="eh-pn-eps" role="dialog" aria-label="选集" onClick={(e) => e.stopPropagation()}>
                  <div className="eh-pn-grab" aria-hidden />
                  <div className="eh-pn-eps-h">
                    <h2 className="eh-h2 eh-trunc">
                      {playlistLecturer === NO_LECTURER ? '全校通用' : playlistLecturer}的课
                      <span className="eh-t-sm eh-muted"> · 共 {playlist.length} 节</span>
                    </h2>
                    <button type="button" className="eh-icon-btn" onClick={() => setEpisodesOpen(false)} aria-label="关闭选集">
                      <EhIcon name="close" />
                    </button>
                  </div>
                  <div className="eh-pn-eps-list">
                    {GROUP_ORDER.map((c) => {
                      const items = playlist.filter((v) => v.category === c);
                      if (items.length === 0) return null;
                      return (
                        <div key={c}>
                          <p className="eh-pn-ep-g">{CATEGORY_LABELS[c]}</p>
                          {items.map((v) => {
                            const current = v.id === playing.id;
                            const frac = watchedFrac(v);
                            return (
                              <button
                                key={v.id} type="button" onClick={() => !current && switchTo(v)}
                                aria-current={current ? 'true' : undefined}
                                ref={current ? scrollCurrentEpisode : undefined}
                                className={`eh-pn-ep ${current ? 'eh-now' : ''}`}
                              >
                                <span className="eh-pn-no">{playlist.indexOf(v) + 1}</span>
                                <span className="eh-pn-ep-t">{v.title}</span>
                                <span className="eh-pn-ep-s">
                                  {current ? '▶ 正在看'
                                    : v.locked ? '🔒 需兑换码'
                                      : v.place_locked ? '🏫 到电教室看'
                                        : v.my_completed ? <span className="eh-c-green">✓ 看完</span>
                                          : frac > 0 ? <span className="eh-c-orange">看到 {Math.round(frac * 100)}%</span>
                                            : ''}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                  <p className="eh-pn-eps-foot">只列这位老师的课,顺序和老师排的一样。</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** 音标按音素上色: 元音橙、辅音蓝(与 ColoredPhonetic 和答题格同一套口径) */
function ipaSpans(raw: string) {
  return segmentIpa(raw).map((seg, i) => (
    <span
      key={i}
      className={seg.kind === 'vowel' ? 'eh-pn-v' : seg.kind === 'consonant' ? 'eh-pn-c' : 'eh-pn-o'}
    >
      {seg.text}
    </span>
  ));
}
