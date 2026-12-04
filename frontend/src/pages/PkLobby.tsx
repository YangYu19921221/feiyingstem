import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, Brain, ChevronDown, CircleAlert, DoorOpen, Eye, Flag, Gauge, House, Swords, Trophy, Users } from 'lucide-react';
import axios from 'axios';
import { pkApi, type MyRoomItem, type PkBookOption, type PkUnitOption } from '../api/pk';
import PkInviteModal from '../components/pk/PkInviteModal';
import { tournamentApi, type MyMatch } from '../api/tournament';
import { toast } from '../components/Toast';
import { useClampedNumber } from '../hooks/useClampedNumber';
import EhTopbar from '../components/eh/EhTopbar';
import EhSheet from '../components/eh/EhSheet';
import '../styles/pages/pk.css';

const QUICK_COUNTS = [2, 10, 30, 50, 100];
const WORD_COUNTS = [5, 10, 20, 50];
// 分组赛的组由教师建房时自己建并命名(学生进房后自选);与后端 manager.MAX_TEAMS 一致
const MIN_TEAMS = 2, MAX_TEAMS = 8;
// 词数上限与后端 CreateRoomRequest.word_count (ge=4, le=2000) 一致。
// 词池(共同背过的词/各自背过的词)不够设定词数时,后端随机重复池内词补足,
// 不再压缩题量;同题赛全员共用同一份含重复的卷面,公平不破。
const MIN_WORDS = 4, MAX_WORDS = 2000;
const MIN_PLAYERS = 2;
// 与后端 CreateRoomRequest.max_players (le=200) 及库里 CHECK 一致。
// 实时榜已改为合并推送 + 按人裁剪,带宽不再随人数²暴涨,大房间可放心开
const MAX_PLAYERS = 200;

/**
 * 加入不了时分开写原因 + 下一步能做什么(原型 pk-lobby.html「加入不了」)。
 * 只按 handleJoin / handleSpectate 里 errorMap 已经翻好的那句中文来查,接口和判断一行没动;
 * 查不到的(服务器给的别的话)原样当说明,标题写「没进去」。
 */
const JOIN_ERROR_HINT: Record<string, { title: string; hint: string }> = {
  '请输入完整的 6 位邀请码': { title: '邀请码还没输完', hint: '邀请码是 6 位,对照老师给的码补齐再点。' },
  '邀请码无效': { title: '这个邀请码不对', hint: '再看一下老师给的码(注意数字 0 和字母 O、数字 1 和字母 I)。' },
  '该房间的 PK 已结束': { title: '这场 PK 已经结束了', hint: '等老师开下一场再来。' },
  '房间已满，可以点“观战”进入比赛': { title: '房间已经满了', hint: '可以点「观战」进去看大家比。' },
  '房间已开始，可以点“观战”进入比赛': { title: '这场已经开始了', hint: '中途不能加入,可以点「观战」;下一场让老师再发码。' },
  '你已在另一个 PK 房间中': { title: '你已经在另一个 PK 房间里', hint: '先回那个房间,或者在那里点「退出房间」。' },
  '观众席满啦(30 人)': { title: '观众席满了(最多 30 人)', hint: '等比完了问同学结果吧。' },
};

/** 学生版详细规则(学生大厅「详细规则」弹层;内容和原来摊开在页面上的那段一字不差,只是分成编号的几条) */
function StudentRules() {
  return (
    <div className="eh-pk-rules">
      <div className="eh-pk-rule">
        <span className="eh-pk-n eh-num">1</span>
        <div>
          <b>加入老师的房间</b>
          <p>输入老师发你的 6 位邀请码,点「加入对战」。房满或已开局也能点「观战」看比赛。分组赛进去后<b>先点一个组名加入</b>,不选组老师开不了赛;想换组再点别的组名。</p>
        </div>
      </div>
      <div className="eh-pk-rule">
        <span className="eh-pk-n eh-num">2</span>
        <div>
          <b>大家做的是同一张卷子</b>
          <p>一般比赛(同题模式)里,题目从<b>你们所有人都背过的单词</b>里出(老师可能划定了范围,比如只考某几个单元),而且每个人拿到的<b>词、顺序、题型、选项都一模一样</b>——就像考试发同一张试卷。你多想了几轮、多抄了几遍,后面的题也不会变。<b>不会考你没学过的词</b>;词不够多时同一个词可能考不止一次,认真答就好。</p>
          <p><b>满分人人一样:词数 × 100</b>(考 10 个词满分就是 1000)。所以比的只有一件事:<b>谁掌握得好、谁完成得快</b>。</p>
          <p className="eh-faint">老师也可能设成「各考各的」:每人考自己背过的词,题量和满分还是一样。如果你背过的词不到 4 个,老师开不了局——先去学习模式多背一些。</p>
        </div>
      </div>
      <div className="eh-pk-rule">
        <span className="eh-pk-n eh-num">3</span>
        <div>
          <b>单词 10 个一组,每组闯 3 关</b>
          <ul>
            <li>🗂️ <b>分类</b>(每题 20 秒):给每个词标「熟悉 / 夹生 / 陌生」。标夹生或陌生的词<b>会再出现,直到你把它们都标成熟悉</b>。到时间没标算陌生。</li>
            <li>✍️ <b>听写</b>(每题 60 秒):听发音拼出来。拼错了要<b>照着连续抄对 3 遍</b>(抄错重来),第一次拼错的词最后还会再考你一遍。</li>
            <li>🏁 <b>过关检测</b>(每题 30 秒):这组词换个顺序再考一遍,四种题型轮着来:英译中、中译英、听音拼写、看义拼写。<b>答对 60% 以上过关</b>,进下一组;不够就整组重考。</li>
          </ul>
          <p>每道题超时都算答错,比赛不会停下来等你。你答完一题立刻进下一题,<b>不用等别人</b>。全部组过关就是完成!</p>
        </div>
      </div>
      <div className="eh-pk-rule eh-pk-rule-key">
        <span className="eh-pk-n eh-num">4</span>
        <div>
          <b>🏁 怎么赢(重点)</b>
          <ul>
            <li><b>分数最高的人赢</b>,榜上柱子最高的就是第一名。分数 = 掌握分 + 速度分。</li>
            <li><b>掌握分</b>:背到哪儿分到哪儿,每过一关分数就涨;全部背完拿满分(词数 × 100)。</li>
            <li><b>速度分</b>:全部做完才有的奖励,最多再加满分的 30%。<b>做完越早加得越多</b>,拖到最后一秒完成也有分,但只有一点点。</li>
            <li>所以:<b>先做完的人分数一定比后做完的高</b>——第一个背完的就是第一名,没有例外。</li>
            <li><b>答错不扣分</b>,但错词要抄 3 遍、过关不到 60% 要重考,时间就没了。<b>认真答对一遍过,就是最快的打法。</b></li>
            <li>大家都完成了就马上出成绩;时间到了还没做完,按当时的分数排名。万一分数一样,谁先完成谁在前。</li>
          </ul>
        </div>
      </div>
      <div className="eh-pk-rule">
        <span className="eh-pk-n eh-num">5</span>
        <div>
          <b>这些小聪明都没用</b>
          <ul>
            <li>乱按瞎选?错的词会<b>一直回来找你</b>,还要抄 3 遍,比认真答慢得多。</li>
            <li>反复刷题攒分?分数<b>封顶就是满分</b>,刷不出来。</li>
            <li>偷看同学的?同题比赛里他的题和你的<b>一模一样</b>,但你们进度不同步,他答他的、你答你的,看他的屏幕只会浪费你的时间。</li>
          </ul>
        </div>
      </div>
      <div className="eh-pk-rule">
        <span className="eh-pk-n eh-num">6</span>
        <div>
          <b>掉线了怎么办</b>
          <p>别慌,<b>90 秒内回到页面就能接着答</b>刚才那道题,已经答的分都在。但比赛时间照走,断线越久越吃亏——网不稳就别中途刷新页面。</p>
        </div>
      </div>
      <div className="eh-pk-rule">
        <span className="eh-pk-n eh-num">7</span>
        <div>
          <b>分组赛:和组员一起冲</b>
          <p>比赛时看「队伍榜」哪个组领先——按<b>组内人均得分</b>算,组里人多不占便宜。你的每一分都直接抬高全组的平均分,别摸鱼。</p>
        </div>
      </div>
    </div>
  );
}

/** 从 localStorage 读当前角色(教师=组织者建房;学生=凭码加入)。 */
function getRole(): string {
  try {
    return JSON.parse(localStorage.getItem('user') || '{}').role || 'student';
  } catch {
    return 'student';
  }
}

export default function PkLobby() {
  const navigate = useNavigate();
  const role = getRole();
  const isTeacher = role === 'teacher' || role === 'admin';
  // 人数/词数都是「输入中不 clamp、失焦才收敛」,统一走 useClampedNumber
  const players = useClampedNumber(MIN_PLAYERS, MAX_PLAYERS, 4);
  const words = useClampedNumber(MIN_WORDS, MAX_WORDS, 10);
  const maxPlayers = players.value;
  const wordCount = words.value;
  const [mode, setMode] = useState<'individual' | 'team'>('individual');
  // 分组赛的组名(教师自己填);默认给两组占位,想多分就点「添加一组」
  const [teamNames, setTeamNames] = useState<string[]>(['', '']);
  const [countdownMin, setCountdownMin] = useState(5);  // 全场倒计时(分钟)
  // 同题公平赛(默认开):全员考「所有人都背过」的同一批词,先背完者分数必然最高。
  // 关掉则各考各背过的词(共同背过的词太少开不了同题局时的退路)
  const [sameWords, setSameWords] = useState(true);
  // 考试范围(可选):指定这局考哪些书(整本)/哪些单元;不开 = 不限范围(全部背过的词)
  const [scopeOn, setScopeOn] = useState(false);
  const [books, setBooks] = useState<PkBookOption[]>([]);
  const [selBook, setSelBook] = useState<number | null>(null);   // 当前浏览的书
  const [bookUnits, setBookUnits] = useState<PkUnitOption[]>([]);
  const [scopeBookIds, setScopeBookIds] = useState<number[]>([]); // 整本加入范围的书
  const [scopeUnitIds, setScopeUnitIds] = useState<number[]>([]); // 单独加入范围的单元
  // 单元 id → 「书名·单元名」:汇总 chips 要能标注别的书下的单元
  const [unitLabels, setUnitLabels] = useState<Record<number, string>>({});
  const [inviteCode, setInviteCode] = useState('');
  const [showInvite, setShowInvite] = useState<string | null>(null);
  const [createError, setCreateError] = useState('');
  const [joinError, setJoinError] = useState('');
  const [creating, setCreating] = useState(false);
  const [roomAction, setRoomAction] = useState<'join' | 'spectate' | null>(null);
  const [myMatches, setMyMatches] = useState<MyMatch[]>([]);
  const [entering, setEntering] = useState<number | null>(null);
  const [myRooms, setMyRooms] = useState<MyRoomItem[]>([]);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [showRules, setShowRules] = useState(false);
  const navTimer = useRef<number | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => () => {
    if (navTimer.current !== null) window.clearTimeout(navTimer.current);
  }, []);

  // 教师大厅:我还开着的房间(切网页不再自动回收)。进大厅拉一次 + 每 15 秒刷在线数
  const loadMyRooms = () => pkApi.myRooms().then(setMyRooms).catch(() => {});
  useEffect(() => {
    if (!isTeacher) return;
    loadMyRooms();
    const t = setInterval(() => { if (!document.hidden) loadMyRooms(); }, 15000);
    return () => clearInterval(t);
  }, [isTeacher]);

  const handleDeleteRoom = async (roomId: number) => {
    if (!window.confirm('确定删除这个房间?房间里的学生会被请出。')) return;
    setDeleting(roomId);
    try {
      await pkApi.deleteRoom(roomId);
      setMyRooms((rs) => rs.filter((r) => r.room_id !== roomId));
    } catch (e: unknown) {
      const detail = axios.isAxiosError(e) ? e.response?.data?.detail : undefined;
      toast.error(detail || '删除失败');
    } finally {
      setDeleting(null);
    }
  };

  // 晋级赛待打对局:仅学生需要(进大厅拉一次 + 每 20 秒刷,对手先开好房后能拿到 invite_code)
  useEffect(() => {
    if (isTeacher) return;
    const load = () => tournamentApi.myMatches().then(setMyMatches).catch(() => {});
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 20000);
    return () => clearInterval(t);
  }, [isTeacher]);

  // 首次打开「指定范围」才拉书目;切书时拉该书单元
  useEffect(() => {
    if (!isTeacher || !scopeOn || books.length > 0) return;
    pkApi.listBooks().then(setBooks).catch(() => {});
  }, [isTeacher, scopeOn, books.length]);
  useEffect(() => {
    if (!selBook) { setBookUnits([]); return; }
    pkApi.listBookUnits(selBook).then(setBookUnits).catch(() => setBookUnits([]));
  }, [selBook]);

  /** 整本加入/移出范围;加入整本时该书已单独选中的单元一并收编(避免重复计) */
  const toggleWholeBook = (bookId: number) => {
    if (scopeBookIds.includes(bookId)) {
      setScopeBookIds(scopeBookIds.filter((id) => id !== bookId));
    } else {
      setScopeBookIds([...scopeBookIds, bookId]);
      const unitIdsOfBook = new Set(bookUnits.map((u) => u.id));
      setScopeUnitIds(scopeUnitIds.filter((id) => !unitIdsOfBook.has(id)));
    }
  };

  const toggleUnit = (u: PkUnitOption) => {
    if (scopeUnitIds.includes(u.id)) {
      setScopeUnitIds(scopeUnitIds.filter((id) => id !== u.id));
    } else {
      setScopeUnitIds([...scopeUnitIds, u.id]);
      const bookName = books.find((b) => b.id === selBook)?.name ?? '';
      setUnitLabels((m) => ({ ...m, [u.id]: bookName ? `${bookName}·${u.name}` : u.name }));
    }
  };

  const scopeCount = scopeBookIds.length + scopeUnitIds.length;

  const enterMatch = async (m: MyMatch) => {
    setEntering(m.match_id);
    try {
      const r = await tournamentApi.enterMatch(m.match_id);
      navigate(`/pk/arena/${r.room_id}`);
    } catch (e: unknown) {
      const detail = axios.isAxiosError(e) ? e.response?.data?.detail : undefined;
      toast.error(detail === 'MATCH_ALREADY_FINISHED' ? '这场对局已结束' : detail || '进入对局失败');
      setEntering(null);
      tournamentApi.myMatches().then(setMyMatches).catch(() => {});
    }
  };

  const handleCreate = async () => {
    setCreateError('');
    // 开了「指定范围」却什么都没选:大概率是忘了,拦下来让老师明确二选一
    if (scopeOn && scopeCount === 0) {
      setCreateError('你选了「指定书/单元」但还没勾选任何范围;选好范围,或切回「不限范围」');
      return;
    }
    setCreating(true);
    try {
      // 取输入框当前文本再 clamp:打完数字直接点"创建"不会触发 onBlur,
      // 只读 state 会漏掉最后一次输入
      // commit():以输入框当前文本为准取最终值 —— 打完数字直接点创建不会触发 onBlur
      const finalWords = words.commit();
      const finalPlayers = players.commit();
      const data = await pkApi.createRoom(
        finalPlayers, finalWords, mode, countdownMin * 60,
        mode === 'team' ? teamNames : [],
        sameWords,
        scopeOn ? scopeBookIds : [],
        scopeOn ? scopeUnitIds : [],
      );
      setShowInvite(data.invite_code);
      loadMyRooms();
      navTimer.current = window.setTimeout(() => navigate(`/pk/arena/${data.room_id}`), 1500);
    } catch (e: unknown) {
      const detail = axios.isAxiosError(e) ? e.response?.data?.detail : undefined;
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      const fallbackMessage = e instanceof Error ? e.message : '创建失败';
      const msg = detail === 'USER_ALREADY_IN_ROOM'
        ? '你有一场对战正在进行中,请先进去点「结束本场对战」再创建新房'
        : status === 403
          ? '只有教师可以创建 PK 房间'
          : detail || fallbackMessage;
      setCreateError(msg);
      setCreating(false);
    }
  };

  const handleJoin = async () => {
    if (roomAction) return;
    setJoinError('');
    const code = inviteCode.trim().toUpperCase();
    if (code.length !== 6) {
      setJoinError('请输入完整的 6 位邀请码');
      return;
    }
    setRoomAction('join');
    try {
      const data = await pkApi.joinRoomByCode(code);
      navigate(`/pk/arena/${data.room_id}`);
    } catch (e: unknown) {
      const detail = axios.isAxiosError(e) ? e.response?.data?.detail : undefined;
      const fallbackMessage = e instanceof Error ? e.message : '加入失败';
      const errorMap: Record<string, string> = {
        ROOM_NOT_FOUND: '邀请码无效',
        ROOM_FINISHED: '该房间的 PK 已结束',
        ROOM_FULL: '房间已满，可以点“观战”进入比赛',
        ROOM_ALREADY_STARTED: '房间已开始，可以点“观战”进入比赛',
        USER_ALREADY_IN_ROOM: '你已在另一个 PK 房间中',
      };
      setJoinError(errorMap[detail] || detail || fallbackMessage);
      setRoomAction(null);
    }
  };

  const handleSpectate = async () => {
    if (roomAction) return;
    setJoinError('');
    const code = inviteCode.trim().toUpperCase();
    if (code.length !== 6) {
      setJoinError('请输入完整的 6 位邀请码');
      return;
    }
    setRoomAction('spectate');
    try {
      const data = await pkApi.spectateByCode(code);
      // 带上邀请码: 竞技场第一条连接没连稳就断了时要用它重新登记观战
      navigate(`/pk/arena/${data.room_id}`, { state: { spectateCode: code } });
    } catch (e: unknown) {
      const detail = axios.isAxiosError(e) ? e.response?.data?.detail : undefined;
      const fallbackMessage = e instanceof Error ? e.message : '观战失败';
      const errorMap: Record<string, string> = {
        ROOM_NOT_FOUND: '邀请码无效',
        ROOM_FINISHED: '该房间的 PK 已结束',
        SPECTATORS_FULL: '观众席满啦(30 人)',
      };
      setJoinError(errorMap[detail] || detail || fallbackMessage);
      setRoomAction(null);
    }
  };

  const highlights = isTeacher
    ? [
        { label: '老师组织，不下场答题', icon: Gauge },
        { label: '每人练自己学过的词', icon: Brain },
        { label: '全场题量统一', icon: Users },
        { label: '总分高者获胜', icon: Trophy },
      ]
    : [
        { label: '只考自己学过的词', icon: Brain },
        { label: '不会的词继续巩固', icon: Gauge },
        { label: '掌握更多，得分更高', icon: Flag },
      ];

  const steps = isTeacher
    ? [
        ['1', '创建房间', '设置人数、题量和时间'],
        ['2', '发送邀请码', '学生进入后准备或选组'],
        ['3', '开始比赛', '查看实时进度，结束后出榜'],
      ]
    : [
        ['1', '输入邀请码', '加入老师创建的房间'],
        ['2', '完成三关', '分类、听写、过关检测'],
        ['3', '争取高分', '掌握更多，完成更快'],
      ];

  // ===== 学生大厅(2026-12 新设计,原型 screens/play/pk-lobby.html)=====
  // 只换样子和交互: 加入 / 观战 / 晋级赛进场都还是上面那几个函数,错误判断也是同一份 errorMap。
  // 老师看到的仍是下面原来那套(建房、我的房间、发码)。
  if (!isTeacher) {
    const codeLeft = Math.max(0, 6 - inviteCode.length);
    const errInfo = joinError ? (JOIN_ERROR_HINT[joinError] ?? { title: '没进去', hint: joinError }) : null;
    return (
      <div className="eh-root eh-app">
        <EhTopbar title="PK 竞技场" back={() => navigate('/student/dashboard')} lined />
        <main className="eh-page">
          <div className="eh-pk-lp">
            <div className="eh-pk-lp-main">
              <section className="eh-slab eh-sky eh-pk-hero eh-fade" aria-labelledby="pk-hero-title">
                <img className="eh-mascot" src="/eh/art/pk.webp" alt="" />
                <h1 id="pk-hero-title" className="eh-h1">和同学同场背单词比快</h1>
                <p className="eh-muted-on eh-t-sm">掌握得越多、完成得越快,分数越高。答错不扣分。</p>
                <div className="eh-pk-hero-tags">
                  {highlights.map(({ label }) => <span key={label} className="eh-chip eh-white">{label}</span>)}
                </div>
              </section>

              <section className="eh-card eh-pad-lg eh-pk-join eh-fade" aria-labelledby="pk-code-label">
                <label id="pk-code-label" className="eh-h3" htmlFor="pk-code">输入老师给的 6 位邀请码</label>
                <input
                  id="pk-code"
                  value={inviteCode}
                  onChange={(e) => {
                    setInviteCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase());
                    if (joinError) setJoinError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.repeat || e.nativeEvent.isComposing) return;
                    void handleJoin();
                  }}
                  aria-invalid={!!joinError}
                  aria-describedby={joinError ? 'pk-join-error' : 'pk-join-count pk-join-help'}
                  autoCapitalize="characters"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  className={`eh-field eh-pk-codein ${joinError ? 'eh-bad' : ''}`}
                  maxLength={6}
                  placeholder="ABC123"
                />
                {errInfo ? (
                  <div id="pk-join-error" className="eh-fb eh-no" role="alert">
                    <div className="eh-title">{errInfo.title}</div>
                    <div className="eh-t-sm">{errInfo.hint}</div>
                  </div>
                ) : (
                  <div id="pk-join-count" className="eh-t-xs eh-muted eh-center">
                    {codeLeft > 0 ? `还差 ${codeLeft} 位 · 字母不分大小写` : '6 位齐了,点「加入对战」'}
                  </div>
                )}
                <div className="eh-grid-2">
                  <button type="button" className="eh-btn eh-btn-ghost" onClick={handleSpectate} disabled={roomAction !== null}>
                    {roomAction === 'spectate' ? '正在进入…' : '观战'}
                  </button>
                  <button type="button" className="eh-btn eh-btn-primary" onClick={handleJoin} disabled={roomAction !== null}>
                    {roomAction === 'join' ? '正在加入…' : <>加入对战 <span className="eh-kbd eh-hide-m">↵</span></>}
                  </button>
                </div>
                <p id="pk-join-help" className="eh-t-xs eh-faint eh-pk-help">
                  满员了或已经开始了,也能点「观战」进去看 · 没有邀请码?等老师建好房间发给你
                </p>
              </section>
            </div>

            <div className="eh-pk-lp-side">
              {/* 晋级赛待打对局:老师办的正式赛事,手机上排在邀请码上面(置顶醒目) */}
              {myMatches.length > 0 && (
                <section className="eh-card eh-pad eh-pk-match eh-fade" aria-labelledby="pk-match-title">
                  <h2 id="pk-match-title" className="eh-h3">晋级赛 · 你有 {myMatches.length} 场要打</h2>
                  <div className="eh-pk-mlist">
                    {myMatches.map((m) => (
                      <div key={m.match_id} className="eh-pk-mrow">
                        <div className="eh-row eh-between eh-gap-8">
                          <div className="eh-grow">
                            <div className="eh-b eh-trunc">{m.tournament_name}</div>
                            <div className="eh-t-sm eh-muted">
                              {m.stage === 'group' ? '小组赛' : m.stage === 'ko' ? '淘汰赛' : '黑马组'}
                              {' · 对阵 '}<b className="eh-pk-ink">{m.opponent_name}</b>
                            </div>
                          </div>
                          {m.invite_code && <span className="eh-chip eh-orange">对手在等你</span>}
                        </div>
                        <button
                          type="button"
                          className="eh-btn eh-btn-primary eh-block eh-mt-8"
                          onClick={() => enterMatch(m)}
                          disabled={entering === m.match_id}
                        >
                          {entering === m.match_id ? '进入中…' : '开始对局'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="eh-card eh-pad eh-pk-howto eh-fade" aria-labelledby="pk-howto-title">
                <div className="eh-row eh-between">
                  <h2 id="pk-howto-title" className="eh-h3">怎么玩</h2>
                  <button type="button" className="eh-btn eh-btn-text eh-pk-textbtn" onClick={() => setShowRules(true)} aria-haspopup="dialog">
                    详细规则
                  </button>
                </div>
                <ol className="eh-pk-steps3">
                  {steps.map(([step, title, description]) => (
                    <li key={step}>
                      <span className="eh-pk-n eh-num">{step}</span>
                      <div><b>{title}</b><div className="eh-t-sm eh-muted">{description}</div></div>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </div>
        </main>

        <EhSheet open={showRules} onClose={() => setShowRules(false)} title="详细规则" label="PK 详细规则">
          <StudentRules />
          <div className="eh-pk-sheet-foot">
            <button type="button" className="eh-btn eh-btn-primary eh-block" data-autofocus onClick={() => setShowRules(false)}>
              知道了 <span className="eh-kbd eh-hide-m">↵</span>
            </button>
          </div>
        </EhSheet>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper">
      <div className="mx-auto max-w-4xl px-4 py-5 sm:px-5 sm:py-8">
        <button
          type="button"
          onClick={() => navigate(isTeacher ? '/teacher/dashboard' : '/student/dashboard')}
          className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-medium text-ink-mute transition hover:bg-orange-50 hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          返回主页
        </button>

        {/* 竞技场简介 */}
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="student-colorful-surface relative mb-5 overflow-hidden rounded-2xl border border-orange-200 p-5 sm:p-8"
        >
          <span className="absolute right-5 top-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-accent-warm sm:right-7 sm:top-7 sm:h-14 sm:w-14" aria-hidden="true">
            <Swords className="h-6 w-6 sm:h-7 sm:w-7" />
          </span>
          <h1 className="font-display pr-16 text-2xl font-semibold text-ink sm:text-4xl">PK 竞技场</h1>
          <p className="mt-2 max-w-xl pr-8 text-sm leading-6 text-ink-soft sm:pr-16 sm:text-base">
            {isTeacher
              ? '你来组织,学生用分类记忆法同场竞速——掌握得最多、完成得最快的学生得分最高'
              : '用分类记忆法和同学同场竞速——掌握得越多、完成得越快,分数越高'}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {highlights.map(({ label, icon: Icon }) => (
              <span key={label} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-white px-2.5 text-xs font-medium text-ink-soft sm:text-sm">
                <Icon className="h-3.5 w-3.5 text-accent-warm" aria-hidden="true" />
                {label}
              </span>
            ))}
          </div>
        </motion.div>

        {/* 晋级赛待打对局:老师办的正式赛事,置顶醒目 */}
        {myMatches.length > 0 && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.36, ease: [0.16, 1, 0.3, 1] }}
            className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4"
          >
            <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
              <Trophy className="h-5 w-5 text-amber-700" aria-hidden="true" />
              <h2 className="font-bold text-amber-900">晋级赛 · 你有 {myMatches.length} 场对局要打</h2>
            </div>
            <div className="space-y-2">
              {myMatches.map((m) => (
                <div key={m.match_id} className="flex items-center gap-3 bg-white rounded-xl px-3 py-2.5 shadow-sm">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{m.tournament_name}</p>
                    <p className="text-xs text-ink-mute">
                      {m.stage === 'group' ? `小组赛` : m.stage === 'ko' ? '淘汰赛' : '黑马组'}
                      {' · 对阵 '}<span className="font-medium text-ink">{m.opponent_name}</span>
                    </p>
                  </div>
                  <button
                    onClick={() => enterMatch(m)}
                    disabled={entering === m.match_id}
                    className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-accent-warm px-4 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                  >
                    <Swords className="h-4 w-4" aria-hidden="true" />
                    {entering === m.match_id ? '进入中…' : m.invite_code ? '对手在等你' : '开始对局'}
                  </button>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {/* 我的房间(教师):切网页/关标签页后房间保留,回来在这里重进或删除 */}
        {isTeacher && myRooms.length > 0 && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.36, ease: [0.16, 1, 0.3, 1] }}
            className="mb-5 rounded-2xl border border-orange-200 bg-orange-50/60 p-4"
          >
            <div className="flex items-center gap-2 mb-3">
              <House className="h-5 w-5 text-accent-warm" aria-hidden="true" />
              <h2 className="font-bold text-ink">我的房间 · {myRooms.length} 个进行中</h2>
              <span className="text-[11px] text-ink-mute">切网页也不会消失,用完记得删除</span>
            </div>
            <div className="space-y-2">
              {myRooms.map((r) => (
                <div key={r.room_id} className="flex flex-col gap-3 rounded-xl bg-white px-3 py-3 sm:flex-row sm:items-center">
                  <span className="font-numeric shrink-0 text-lg font-semibold tracking-[0.18em] text-accent-warm">{r.invite_code}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-ink-soft">
                      {r.status === 'waiting' ? '等待中' : '对战中'}
                      {' · '}{r.mode === 'team' ? '分组赛' : '个人赛'}
                      {' · '}{r.word_count} 词
                      {r.scope_desc && ` · 范围:${r.scope_desc}`}
                    </p>
                    <p className="text-[11px] text-ink-mute">
                      {r.online_count}/{r.player_count} 人在线
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                    <button
                      onClick={() => navigate(`/pk/arena/${r.room_id}`)}
                      className="min-h-11 rounded-lg bg-accent-warm px-3.5 text-sm font-semibold text-white transition hover:opacity-90"
                    >
                      进入
                    </button>
                    <button
                      onClick={() => handleDeleteRoom(r.room_id)}
                      disabled={deleting === r.room_id}
                      className="min-h-11 rounded-lg bg-gray-100 px-3 text-sm font-medium text-ink-soft transition hover:bg-red-50 hover:text-red-500 disabled:opacity-50"
                    >
                      {deleting === r.room_id ? '删除中…' : '删除'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {/* 创建(教师) / 加入(学生) */}
        <div className={`grid grid-cols-1 gap-5 ${isTeacher ? 'md:grid-cols-2' : 'mx-auto max-w-2xl'}`}>
          {/* 创建房间:仅教师(组织者)可见 */}
          {isTeacher && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduceMotion ? 0 : 0.08, duration: reduceMotion ? 0 : 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="card-soft rounded-2xl p-5 sm:p-6"
          >
            <h2 className="font-display text-xl font-bold text-ink flex items-center gap-2 mb-1">
              <House className="h-5 w-5 text-accent-warm" aria-hidden="true" />
              创建房间
            </h2>
            <p className="text-xs text-ink-mute mb-4">你作为组织者建房、发码给学生,开局后监控战况(不下场答题)</p>

            {/* 模式切换:个人赛 / 分组赛 */}
            <label className="block text-sm font-medium text-ink-soft mb-2">对战模式</label>
            <div className="flex gap-2 mb-4">
              {([
                { k: 'individual', label: '个人赛', desc: '各自排名' },
                { k: 'team', label: '分组赛', desc: '按小组比拼' },
              ] as const).map((m) => (
                <button
                  key={m.k}
                  onClick={() => setMode(m.k)}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition ${
                    mode === m.k
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-gray-100 text-ink-soft hover:bg-orange-100'
                  }`}
                >
                  {m.label}
                  <span className={`block text-[10px] font-normal ${mode === m.k ? 'text-white/80' : 'text-ink-mute'}`}>{m.desc}</span>
                </button>
              ))}
            </div>

            {/* 分组赛:教师自己建组命名,学生进房后自己选组 */}
            {mode === 'team' && (
              <div className="mb-4">
                <label className="block text-sm font-medium text-ink-soft mb-2">
                  分组设置 <span className="text-ink-mute font-normal">(2~{MAX_TEAMS} 组,学生进房后自己选组)</span>
                </label>
                <div className="space-y-2">
                  {teamNames.map((name, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="w-6 text-center text-xs font-bold text-ink-mute">{i + 1}</span>
                      <input
                        type="text"
                        value={name}
                        maxLength={12}
                        placeholder={`第 ${i + 1} 组`}
                        aria-label={`第 ${i + 1} 组组名`}
                        onChange={(e) => setTeamNames(teamNames.map((n, j) => (j === i ? e.target.value : n)))}
                        className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm focus:border-primary focus:outline-none"
                      />
                      <button
                        onClick={() => setTeamNames(teamNames.filter((_, j) => j !== i))}
                        disabled={teamNames.length <= MIN_TEAMS}
                        aria-label={`删除第 ${i + 1} 组`}
                        className="h-11 w-11 rounded-xl bg-gray-100 text-lg text-ink-mute transition hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                {teamNames.length < MAX_TEAMS && (
                  <button
                    onClick={() => setTeamNames([...teamNames, ''])}
                    className="mt-2 min-h-11 w-full rounded-xl border border-dashed border-orange-200 text-sm font-medium text-primary transition hover:bg-orange-50"
                  >
                    ＋ 添加一组
                  </button>
                )}
                <p className="text-[11px] text-ink-mute mt-2">
                  组名留空会自动叫「第N组」。学生在等待室点组名加入,你也能在那里帮他们改。
                </p>
              </div>
            )}

            {/* 人数步进器 */}
            <label className="block text-sm font-medium text-ink-soft mb-2">
              房间人数 <span className="text-ink-mute font-normal">({MIN_PLAYERS}~{MAX_PLAYERS} 人,可自定义)</span>
            </label>
            <div className="flex items-center gap-4 mb-2">
              <button
                onClick={() => players.set(maxPlayers - 1)}
                disabled={maxPlayers <= MIN_PLAYERS}
                className="w-12 h-12 rounded-2xl bg-orange-100 text-primary text-2xl font-bold disabled:opacity-40 active:scale-95 transition"
              >
                −
              </button>
              <div className="flex-1 text-center">
                <input
                  type="text"
                  inputMode="numeric"
                  value={players.raw}
                  onChange={(e) => players.onChangeText(e.target.value)}
                  onBlur={players.onBlur}
                  className="w-24 text-center text-4xl font-bold text-primary font-numeric bg-transparent focus:outline-none"
                />
                <span className="text-base text-ink-mute">人</span>
              </div>
              <button
                onClick={() => players.set(maxPlayers + 1)}
                disabled={maxPlayers >= MAX_PLAYERS}
                className="w-12 h-12 rounded-2xl bg-orange-100 text-primary text-2xl font-bold disabled:opacity-40 active:scale-95 transition"
              >
                +
              </button>
            </div>
            <div className="flex gap-2 mb-5">
              {QUICK_COUNTS.map((n) => (
                <button
                  key={n}
                  onClick={() => players.set(n)}
                  className={`min-h-11 flex-1 rounded-xl text-sm font-medium transition ${
                    maxPlayers === n
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-gray-100 text-ink-soft hover:bg-orange-100'
                  }`}
                >
                  {n}人
                </button>
              ))}
            </div>

            {/* 题量(快捷档 + 自定义) */}
            <label className="block text-sm font-medium text-ink-soft mb-2">
              单词数量 <span className="text-ink-mute font-normal">({MIN_WORDS}~{MAX_WORDS} 词 · 背过的词不够时随机重复补足)</span>
            </label>
            <div className="flex gap-2 mb-2">
              {WORD_COUNTS.map((n) => (
                <button
                  key={n}
                  onClick={() => words.set(n)}
                  className={`min-h-11 flex-1 rounded-xl text-sm font-semibold transition ${
                    wordCount === n
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-gray-100 text-ink-soft hover:bg-orange-100'
                  }`}
                >
                  {n} 词
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 mb-6">
              <span className="text-xs text-ink-mute">自定义</span>
              {/* 失焦才 clamp:原来每敲一键就 clamp,想输 100 时打到 "1" 会被顶成 4,
                  三位数根本打不进去(上限从 30 放开到 200 后这个坑才显形) */}
              <input
                type="text"
                inputMode="numeric"
                value={words.raw}
                aria-label="自定义单词数量上限"
                onChange={(e) => words.onChangeText(e.target.value)}
                onBlur={words.onBlur}
                className="h-11 w-20 rounded-lg border border-gray-200 px-2 text-center text-sm"
              />
              <span className="text-xs text-ink-mute">词({MIN_WORDS}–{MAX_WORDS})</span>
            </div>

            {/* 全场倒计时 */}
            <label className="block text-sm font-medium text-ink-soft mb-2">
              全场倒计时 <span className="text-ink-mute font-normal">(时间到比谁得分高)</span>
            </label>
            <div className="flex gap-2 mb-2">
              {[1, 3, 5, 8, 10].map((n) => (
                <button
                  key={n}
                  onClick={() => setCountdownMin(n)}
                  className={`min-h-11 flex-1 rounded-xl text-sm font-semibold transition ${
                    countdownMin === n
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-gray-100 text-ink-soft hover:bg-orange-100'
                  }`}
                >
                  {n} 分
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 mb-6">
              <span className="text-xs text-ink-mute">自定义</span>
              <input
                type="number" min={1} max={30} value={countdownMin}
                onChange={(e) => setCountdownMin(Math.min(30, Math.max(1, Number(e.target.value) || 1)))}
                className="h-11 w-20 rounded-lg border border-gray-200 px-2 text-center text-sm"
              />
              <span className="text-xs text-ink-mute">分钟(1–30)</span>
            </div>

            {/* 选词方式:同题公平赛(默认) / 各考各的 */}
            <label className="block text-sm font-medium text-ink-soft mb-2">选词方式</label>
            <div className="flex gap-2 mb-2">
              {([
                { k: true, label: '同题公平赛', desc: '全员同一批词' },
                { k: false, label: '各考各的', desc: '各抽自己背过的词' },
              ] as const).map((m) => (
                <button
                  key={String(m.k)}
                  onClick={() => setSameWords(m.k)}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition ${
                    sameWords === m.k
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-gray-100 text-ink-soft hover:bg-orange-100'
                  }`}
                >
                  {m.label}
                  <span className={`block text-[10px] font-normal ${sameWords === m.k ? 'text-white/80' : 'text-ink-mute'}`}>{m.desc}</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-ink-mute mb-6">
              {sameWords
                ? '从所有人共同背过的词里出同一张卷子:词、顺序、题型、选项逐字相同,先背完的分数一定最高 —— 发奖品选这个。共同的词不够设定词数时随机重复补足(卷面仍全员相同);不足 4 个会开不了局'
                : '每人从自己背过的词里抽(词汇量差异大凑不出共同词时用),题量与满分仍全场统一;背的词不够的学生用自己的词随机重复补足'}
            </p>

            {/* 考试范围:默认不限;指定后只考所选书/单元里「背过的词」 */}
            <label className="block text-sm font-medium text-ink-soft mb-2">考试范围</label>
            <div className="flex gap-2 mb-2">
              {([
                { k: false, label: '不限范围', desc: '全部背过的词' },
                { k: true, label: '指定书/单元', desc: '只考所选范围' },
              ] as const).map((m) => (
                <button
                  key={String(m.k)}
                  onClick={() => setScopeOn(m.k)}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition ${
                    scopeOn === m.k
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-gray-100 text-ink-soft hover:bg-orange-100'
                  }`}
                >
                  {m.label}
                  <span className={`block text-[10px] font-normal ${scopeOn === m.k ? 'text-white/80' : 'text-ink-mute'}`}>{m.desc}</span>
                </button>
              ))}
            </div>
            {scopeOn && (
              <div className="mb-2 rounded-xl border border-orange-100 bg-orange-50/40 p-3">
                <select
                  value={selBook ?? ''}
                  onChange={(e) => setSelBook(Number(e.target.value) || null)}
                  aria-label="选择要浏览的单词本"
                  className="w-full h-11 rounded-lg border border-gray-200 bg-white px-2 text-sm focus:border-primary focus:outline-none"
                >
                  <option value="">📚 选一本书,再挑整本或单元…</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                {selBook != null && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      onClick={() => toggleWholeBook(selBook)}
                      className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition ${
                        scopeBookIds.includes(selBook)
                          ? 'bg-primary text-white'
                          : 'bg-white border border-orange-200 text-accent-warm hover:bg-orange-50'
                      }`}
                    >
                      {scopeBookIds.includes(selBook) ? '✓ 整本已选' : '＋ 整本'}
                    </button>
                    {/* 整本已选就不再列单元(词已全包含) */}
                    {!scopeBookIds.includes(selBook) && bookUnits.map((u) => (
                      <button
                        key={u.id}
                        onClick={() => toggleUnit(u)}
                        className={`min-h-9 rounded-lg px-2.5 text-xs font-medium transition ${
                          scopeUnitIds.includes(u.id)
                            ? 'bg-primary text-white'
                            : 'bg-white border border-gray-200 text-ink-soft hover:bg-orange-50'
                        }`}
                      >
                        {scopeUnitIds.includes(u.id) && '✓ '}
                        {u.name}
                        {u.word_count != null && <span className="opacity-70">·{u.word_count}词</span>}
                      </button>
                    ))}
                  </div>
                )}
                {/* 已选范围汇总(可跨多本书累加),点 × 移除 */}
                {scopeCount > 0 ? (
                  <div className="mt-2.5 border-t border-orange-100 pt-2">
                    <p className="mb-1.5 text-[11px] font-medium text-ink-soft">已选范围({scopeCount} 项):</p>
                    <div className="flex flex-wrap gap-1.5">
                      {scopeBookIds.map((id) => (
                        <span key={`b${id}`} className="inline-flex items-center gap-1 rounded-lg bg-orange-100 px-2 py-1 text-[11px] font-medium text-accent-warm">
                          {books.find((b) => b.id === id)?.name ?? `书 #${id}`}·整本
                          <button onClick={() => setScopeBookIds(scopeBookIds.filter((x) => x !== id))} aria-label="移除这本书" className="px-0.5 text-sm leading-none hover:text-red-500">×</button>
                        </span>
                      ))}
                      {scopeUnitIds.map((id) => (
                        <span key={`u${id}`} className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-2 py-1 text-[11px] font-medium text-sky-700">
                          {unitLabels[id] ?? `单元 #${id}`}
                          <button onClick={() => setScopeUnitIds(scopeUnitIds.filter((x) => x !== id))} aria-label="移除这个单元" className="px-0.5 text-sm leading-none hover:text-red-500">×</button>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-ink-mute">还没选:上面挑一本书,点「整本」或勾单元;可以跨书多选</p>
                )}
              </div>
            )}
            <p className="text-[11px] text-ink-mute mb-6">
              {scopeOn
                ? '只从所选书/单元里出「学生背过的词」,超出范围的词一律不考'
                : '不指定范围:从学生背过的全部单词里出题'}
            </p>

            <button
              onClick={handleCreate}
              disabled={creating}
              className="btn-glow min-h-12 w-full rounded-xl text-base font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {creating ? '创建中…' : '创建并获取邀请码'}
            </button>
            {createError && (
              <p className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-error" role="alert">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{createError}</span>
              </p>
            )}
            <p className="text-[11px] text-ink-mute mt-3 text-center">
              {sameWords
                ? `全员考同一批共同背过的词(${wordCount} 词,不够随机重复补足),`
                : `每个学生各考「自己背过的词」(${wordCount} 词,不够用自己的词重复补足),`}
              走完分类→听写→过关全流程;总分(掌握分+速度分)最高者赢,{countdownMin} 分钟到点按当时总分排名
            </p>
          </motion.div>
          )}

          {/* 加入房间:学生凭老师发的邀请码进场 */}
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduceMotion ? 0 : 0.1, duration: reduceMotion ? 0 : 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="card-soft flex flex-col rounded-2xl p-5 sm:p-6"
          >
            <h2 className="font-display text-xl font-bold text-ink flex items-center gap-2 mb-1">
              <DoorOpen className="h-5 w-5 text-accent-warm" aria-hidden="true" />
              加入房间
            </h2>
            <p className="text-xs text-ink-mute mb-5">
              {isTeacher ? '也可以用邀请码进入别的老师开的房观战' : '输入老师发你的 6 位邀请码'}
            </p>

            <div className="flex-1 flex flex-col justify-center">
              <input
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase());
                  if (joinError) setJoinError('');
                }}
                onKeyDown={(e) => e.key === 'Enter' && void handleJoin()}
                aria-label="6 位房间邀请码"
                aria-invalid={!!joinError}
                aria-describedby={joinError ? 'pk-join-error' : 'pk-join-help'}
                autoCapitalize="characters"
                autoComplete="one-time-code"
                className="w-full rounded-xl border border-orange-200 bg-white px-4 py-4 text-center font-numeric text-3xl font-semibold uppercase tracking-[0.32em] text-ink focus:border-primary focus:outline-none sm:text-4xl"
                maxLength={6}
                placeholder="ABC123"
              />
              {!isTeacher && (
                <button
                  onClick={handleJoin}
                  disabled={roomAction !== null}
                  className="btn-glow mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Swords className="h-5 w-5" aria-hidden="true" />
                  {roomAction === 'join' ? '正在加入…' : '加入对战'}
                </button>
              )}
              <button
                onClick={handleSpectate}
                disabled={roomAction !== null}
                className={`inline-flex min-h-12 w-full items-center justify-center gap-2 ${isTeacher ? 'mt-5' : 'mt-2.5'} rounded-xl bg-gray-100 text-base font-semibold text-ink-soft transition hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <Eye className="h-5 w-5" aria-hidden="true" />
                {roomAction === 'spectate' ? '正在进入观战…' : '观战（满员或已开局也能看）'}
              </button>
            </div>
            {joinError && (
              <p id="pk-join-error" className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-error" role="alert">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{joinError}</span>
              </p>
            )}
            <p id="pk-join-help" className="mt-3 text-center text-[11px] text-ink-mute">
              {isTeacher ? '学生在自己的 PK 大厅输入邀请码即可加入你的房间' : '没有邀请码?等老师创建房间后发给你'}
            </p>
          </motion.div>
        </div>

        {/* 玩法说明:教师看「怎么组织」,学生看「怎么打」 */}
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: reduceMotion ? 0 : 0.14, duration: reduceMotion ? 0 : 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="card-soft mt-5 rounded-2xl p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-ink">玩法说明</h2>
              <p className="mt-1 text-xs text-ink-mute">先记住 3 步，详细规则需要时再看。</p>
            </div>
            <button
              type="button"
              onClick={() => setShowRules((visible) => !visible)}
              aria-expanded={showRules}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-accent-warm transition hover:bg-orange-50"
            >
              {showRules ? '收起规则' : '查看详细规则'}
              <ChevronDown className={`h-4 w-4 transition-transform ${showRules ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          </div>

          <ol className="mt-5 grid border-y border-black/[0.06] sm:grid-cols-3 sm:divide-x sm:divide-black/[0.06]">
            {steps.map(([step, title, description]) => (
              <li key={step} className="flex gap-3 border-b border-black/[0.06] py-3.5 last:border-b-0 sm:border-b-0 sm:px-4 sm:first:pl-0 sm:last:pr-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-50 font-numeric text-xs font-bold text-accent-warm">{step}</span>
                <div>
                  <p className="font-semibold text-ink">{title}</p>
                  <p className="mt-1 text-xs leading-5 text-ink-mute">{description}</p>
                </div>
              </li>
            ))}
          </ol>

          {showRules && (isTeacher ? (
            <div className="space-y-4 text-sm text-ink-soft leading-relaxed">
              <div>
                <p className="font-semibold text-ink mb-1">① 建房(你是组织者,全程不答题)</p>
                <p>建房时定 6 件事:<span className="font-semibold text-ink">模式</span>(个人赛 / 分组赛)、<span className="font-semibold text-ink">人数</span>(2–200)、<span className="font-semibold text-ink">词数</span>(4–2000)、<span className="font-semibold text-ink">全场倒计时</span>(1–30 分钟)、<span className="font-semibold text-ink">选词方式</span>(同题公平赛 / 各考各的)、<span className="font-semibold text-ink">考试范围</span>(不限 / 指定哪些书哪些单元)。点创建拿到 6 位邀请码发给学生。</p>
                <p className="mt-1 text-ink-mute">倒计时怎么设:一个词走完全流程正常约 12–20 秒,10 个词建议 5 分钟左右。设长了不影响公平(速度分有自己的尺子),设太短会有很多人做不完。</p>
              </div>
              <div>
                <p className="font-semibold text-ink mb-1">② 选词方式(重点,发奖品先看这条)</p>
                <p><span className="font-semibold text-ink">同题公平赛(默认)</span>:系统从「所有参赛学生都背过的词」里抽题,全员拿到<span className="font-semibold text-ink">同一批词、同一顺序、同一题型、同一组选项</span>——相当于发同一张试卷,唯一的差别是每个人答得对不对、快不快。<span className="font-semibold text-ink">要发奖品就用这个。</span>共同的词不够设定词数时随机重复补足(卷面仍全员相同);不足 4 个会开不了局,先让学生把相同单元背齐。</p>
                <p className="mt-1"><span className="font-semibold text-ink">各考各的</span>:每人各抽他自己背过的词,适合小学初中混场、词汇量差异太大凑不出共同词的场次。题量全场统一取设定词数,背的词不够的学生用自己的词随机重复补足,工作量一样,但每人的词不同,不适合发奖品的正式比赛。</p>
                <p className="mt-1"><span className="font-semibold text-ink">考试范围</span>:默认不限(全部背过的词);也可以指定这局考哪些书(整本)、哪些单元,可跨书多选。指定后只考范围内背过的词,超纲的词一律不出。</p>
                <p className="mt-1 text-ink-mute">两种方式下满分都 = 词数 × 100,全场统一——分数天花板人人相同,不因抽到什么词而变。</p>
              </div>
              <div>
                <p className="font-semibold text-ink mb-1">③ 学生加入;分组赛先选组</p>
                <p>学生在自己的 PK 大厅输入邀请码进房。分组赛里<span className="font-semibold text-ink">组由你建房时创建并命名</span>(2–8 组),学生进等待室后<span className="font-semibold text-ink">自己点组名加入</span>;个别学生没选或选错,你可以在竞技场里帮他指定,也能把人移出房间。旁观的同学可以点「观战」(不答题、不占名额,最多 30 人)。</p>
              </div>
              <div>
                <p className="font-semibold text-ink mb-1">④ 你开局并监控</p>
                <p>至少 2 名学生<span className="font-semibold text-ink">真正进入房间</span>即可开局(只输了码没进等待室的不算)。分组赛还要求人人都选了组、且至少两组有人。开局后自动进<span className="font-semibold text-ink">全屏大屏监控台</span>:看每个学生实时的阶段、进度、得分柱。随时可「提前结束」按当前分数出正式榜。</p>
              </div>
              <div>
                <p className="font-semibold text-ink mb-1">⑤ 学生比什么:每组词闯 3 关</p>
                <p>词按 10 个一组,每组依次过:</p>
                <ul className="mt-1 space-y-1 list-disc pl-4">
                  <li>🗂️ <span className="font-medium text-ink">分类</span>(每题 20 秒):学生给每个词标「熟悉 / 夹生 / 陌生」。标夹生和陌生的词会反复出现,<span className="font-semibold text-ink">全部标成熟悉才能进听写</span>。超时按「陌生」处理。</li>
                  <li>✍️ <span className="font-medium text-ink">听写</span>(每题 60 秒):听发音拼单词。<span className="font-semibold text-ink">拼错要照着连续抄对 3 遍</span>(抄错重来),首次拼错的词最后还会再听写一遍确认。</li>
                  <li>🏁 <span className="font-medium text-ink">过关检测</span>(每题 30 秒):本组词换序重考,4 种题型按固定顺序轮流(英译中选择 → 中译英选择 → 听音拼写 → 看义拼写)。<span className="font-semibold text-ink">正确率 ≥60% 过关进下一组,不够就整组重考</span>,不限次数。</li>
                </ul>
                <p className="mt-1">每人各答各的、答完一题立刻下一题,不互相等。全部组过关 = 完成。所有单题超时都按答错处理,流程照常往下走,不会卡住。</p>
              </div>
              {/* 计分与名次 */}
              <div className="rounded-2xl bg-orange-50/70 border border-orange-100 p-3">
                <p className="font-semibold text-ink mb-1.5">🏁 计分与名次(可以照这个跟学生和家长解释)</p>
                <ul className="space-y-1 list-disc pl-4">
                  <li><span className="font-medium text-ink">满分 = 词数 × 100,人人相同</span>。10 个词就是 1000 分,和词的难易、年级无关。</li>
                  <li><span className="font-medium text-ink">掌握分 = 掌握进度 × 满分</span>:每过一关、每过一组,分数实时往上走;全部背完拿满 1000。进度封顶,<span className="font-medium text-ink">反复刷题刷不出分</span>。</li>
                  <li><span className="font-medium text-ink">速度分 = 只有全部完成才有的奖励</span>,最多再加满分的 30%(10 词即最多 +300)。完成越早加得越多,哪怕压着倒计时最后一秒完成也至少 +1 分,拖到倒计时结束才归零。</li>
                  <li><span className="font-medium text-ink">答错不扣分</span>——但错词要抄 3 遍、过关不到 60% 要重考,时间自然就慢了,这就是代价。</li>
                  <li>所以:<span className="font-medium text-ink">先背完的学生总分必然最高</span>,大屏上柱子最高的就是第一名,柱高和名次永远对得上。</li>
                  <li><span className="font-medium text-ink">全员完成即立刻结算</span>;倒计时到点还有人没完成,按当时总分排名。极少数同分(相差不到 1 分被取整抹平)按完成先后 → 总用时 → 答对数裁决。</li>
                  <li><span className="font-medium text-ink">分组赛按队内「人均得分」排名</span>——人多的组不占便宜,人少的组照样能赢。个人榜照常显示,做队内明细。</li>
                </ul>
              </div>
              {/* 公平保证 */}
              <div className="rounded-2xl bg-green-50/70 border border-green-100 p-3">
                <p className="font-semibold text-ink mb-1.5">✅ 公平保证(奖品赛可直接公示)</p>
                <ul className="space-y-1 list-disc pl-4">
                  <li>同题模式下,每个学生的<span className="font-medium text-ink">词、出题顺序、题型、选择题选项逐字相同</span>——分类多想几轮、听写多抄几遍,都不会改变过关的卷面。</li>
                  <li>判分、计时、题型全部由<span className="font-medium text-ink">服务器统一裁决</span>,客户端说了不算;拼写判定统一忽略大小写和首尾标点,对所有人一个标准。</li>
                  <li>掉线有 <span className="font-medium text-ink">90 秒重连窗口</span>,回来接着答当前那道题;但比赛时钟照走,掉线不占便宜也不吃额外亏。</li>
                  <li>乱按不行(错词循环到会为止)、拖时间不行(速度分变少)、刷题不行(分数封顶)——<span className="font-medium text-ink">认真一遍过就是最优打法</span>。</li>
                  <li>设备和网速的差异软件消不掉,正式奖品赛建议用同一批设备、同一个教室的网络。</li>
                </ul>
              </div>
            </div>
          ) : <StudentRules />)}
        </motion.div>

        {showInvite && (
          <PkInviteModal inviteCode={showInvite} onClose={() => setShowInvite(null)} />
        )}
      </div>
    </div>
  );
}
