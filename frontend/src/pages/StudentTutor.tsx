/**
 * AI 学习助手「小鹰老师」(2026-10-26)。规则见后端 services/tutor.py
 *
 * - 两种回答方式: 快速(几秒出字,算 1 次)/ 深度思考(更强的模型先想再答,算 deep_cost 次)。
 *   选择按账号记在本地;深度思考的思考内容不下发(里面常直接写着答案),这里只显示「在深度思考… N 秒」
 * - 回答流式显示;出字过程中发送键变成「停止」,一个字没出就停下的不算次数
 * - 次数是每个学生**一共**几次(不按天清零),用完了点「请老师加次数」,老师在「学习助手次数」页加
 * - 回答里的英文点一下就能听(同一个 Edge TTS 声音)
 * - 可以拍一道题问思路: 照片压缩后只发给模型看,不存;作业/考试题先提示,试过两次还不会再讲答案和理由
 * - 说一句(10-27 晚,components/tutor/VoiceInputButton): 服务器转成字填进输入框,孩子改好再发;回答下面「听全部英文」连着读
 * - 次数用完了也能「说说心里话」(care=1,不扣次数,services/tutor_safety)
 * - 可以发一份文件(10-27,PDF / Word .docx / txt,20MB 内;.doc 选到了当场提示另存,不上传;后端 services/tutor_files 取文字,扫描版 PDF 取前几页图):
 *   和照片一次只能发一样;内容不存,气泡里只留文件名卡片(FileChip);带文件的那问不算免费追问
 * - 从错题本等地方点「问小鹰老师」进来会把问题填好(location.state.q),孩子自己点发送 —— 不自动发,省次数
 * - 记忆图(10-27): 助手调 draw_word_picture 后回答下面出一张图片卡(PictureCard 自己轮询到画好)
 * - 同一道题的追问不另算(10-26 晚,用户「不给答案孩子一直答不上来怎么办」): 付过次数的那问之后 15 分钟内、
 *   快速回答、不带新照片,最多 3 次不扣(后端 services/tutor.followup_state,回答完的 done 事件带 followup)。
 *   回答下面给三个快捷回复「给我一点提示 / 还是不会,讲给我听 / 再出一道类似的」—— 孩子卡住时不用自己组织语言,
 *   助手按规则先提示、试过两次还不会就讲答案和理由并出同类题。次数用完了也能接着追问这道题
 * - 首页「考考你」(10-29,后端 services/tutor_notes): 首页卡片点了带 location.state.review 进来,这里自动发
 *   (孩子自己点的,而且一天第一次不扣次数);考哪个点由服务器从笔记里拼,前端只传 note_id
 *
 * 2026-12「折纸课桌」改版(样式 styles/pages/tutor.css,类名 eh-tu-;原型 .impeccable/mocks/student-redesign/screens/ai/tutor.html):
 *   上面这些逻辑一行没动,只换样子。有意改的交互:
 *   - 欢迎页的四个建议问题点了**只填进输入框**,孩子看一眼再自己发(原来点了直接发、直接扣次数);「考考你」照旧直接发(不算次数)
 *   - 电脑宽度(≥1100)「以前的对话」常驻左栏(TutorHistoryEh panel),手机上照旧从右上角抽屉打开
 *   - 没开放 / 用不了 / 打不开分开写原因和「再试一次」,这时输入框整块收起(打了字也发不出去)
 *   - 交了聊天里的练习、自动请点评的那句显示成中间一行小字;回答写着的时候在输入框里按 Esc = 停下
 *   - 气泡里的浮层(看大图)照旧 portal 到 body
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { useAudio } from '../hooks/useAudio';
import {
  askTutor, getConversation, getTutorStatus, requestMoreTutor, stopTutor, TutorAskError,
  TUTOR_FILE_ACCEPT, TUTOR_FILE_MAX_MB,
  type TutorCard, type TutorFollowup, type TutorMode, type TutorStatus,
} from '../api/tutor';
import PictureCard from '../components/tutor/PictureCard';
import PracticeCard, { type QuizSubmitted } from '../components/tutor/PracticeCard';
import QuizCard from '../components/tutor/QuizCard';
import SpeakableText from '../components/tutor/SpeakableText';
import type { WaitKind } from '../components/tutor/TutorWaiting';
import { FileTag, TutorFace, TutorWait } from '../components/tutor/student/TutorChatBits';
import TutorHistoryEh from '../components/tutor/student/TutorHistoryEh';
import EhIcon from '../components/eh/EhIcon';
import EhTopbar from '../components/eh/EhTopbar';
import { DOC_HINT, fileKindOf } from '../utils/tutorFile';
import { englishToRead } from '../utils/speakable';
import VoiceInputButton from '../components/tutor/VoiceInputButton';
import { compressImage } from '../utils/compressImage';
import { getErrorMessage } from '../utils/errorMessage';
import { toast } from '../components/Toast';
import '../styles/pages/tutor.css';

type Img = { blob: Blob; url: string };

interface ChatMsg {
  key: string;
  role: 'user' | 'assistant';
  text: string;
  mode: TutorMode;
  hasImage?: boolean;
  imageUrl?: string | null;
  /** 孩子这条发了文件(刚发的从本地拿,翻出来的历史从 cards 里的 file 卡拿) */
  file?: { name: string; kind: string; size?: number; pages?: number | null } | null;
  cards: TutorCard[];
  failed?: boolean;
  stopped?: boolean;
  /** 这次刚发 / 刚收到的(从下面浮上来);翻出来的历史记录不做动画,不然一屏一起动 */
  fresh?: boolean;
  /** 没调通时「再问一次」要用的原话 */
  retry?: { text: string; image: Img | null; file?: File | null; mode: TutorMode; userKey: string; quizId?: number; care?: boolean; reviewNoteId?: number };
}

/** 回答下面的快捷回复: 孩子卡住时点一下就行,不用自己想怎么说(追问不另算) */
const QUICK_REPLIES = ['给我一点提示', '还是不会,讲给我听', '讲简单一点', '再出一道类似的题'];

const SUGGESTIONS = [
  '今天老师布置了什么,我做完了吗?',
  '我这周学得怎么样,进步了吗?',
  '用我常错的词考考我',
];
// 第四条: 能画记忆图时换成画图那条(画图没开就别让孩子点了落空)
const SUGGESTION_PICTURE = 'elephant 好难记,给我画张记忆图';
const SUGGESTION_GRAMMAR = '一般现在时什么时候加 s?';

/** 提示词要求不用 markdown,模型偶尔还是会带,显示前去掉(后端存库前做同样的事) */
const clean = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s*/gm, '').replace(/^\s*[-*]\s+/gm, '· ');

let seq = 0;
const nextKey = () => `m${Date.now()}_${seq++}`;

function currentUserId(): string {
  try {
    return String(JSON.parse(localStorage.getItem('user') || 'null')?.id ?? '');
  } catch {
    return '';
  }
}
const modeKey = () => `tutor_mode_${currentUserId()}`;

export default function StudentTutor() {
  const goBack = useGoBack('/student/dashboard');
  const navigate = useNavigate();
  const location = useLocation();
  const { playAudio, stopAudio } = useAudio();

  const [status, setStatus] = useState<TutorStatus | null>(null);
  const [statusError, setStatusError] = useState('');
  const [convId, setConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [image, setImage] = useState<Img | null>(null);
  // 要发的文件(PDF / Word / txt,后端 services/tutor_files):和照片一次只能发一样
  const [doc, setDoc] = useState<File | null>(null);
  const [mode, setMode] = useState<TutorMode>(() => {
    try { return localStorage.getItem(modeKey()) === 'deep' ? 'deep' : 'fast'; } catch { return 'fast'; }
  });
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [toolStatus, setToolStatus] = useState('');
  const [thinkStart, setThinkStart] = useState<number | null>(null);
  const [sendStart, setSendStart] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [levelOpen, setLevelOpen] = useState(false);
  // 「按你的年级讲」: 每点一次加一,列表(抽屉 / 左栏)看到变化就展开讲解方式
  const [levelSignal, setLevelSignal] = useState(0);
  // 电脑宽度: 「以前的对话」常驻左栏
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 1100px)').matches);
  const [asking, setAsking] = useState(false);
  // 次数用完了也能「说说心里话」(后端 services/tutor_safety,care=1,不扣次数、不讲题)
  const [careOpen, setCareOpen] = useState(false);
  const [careText, setCareText] = useState('');
  const [followup, setFollowup] = useState<TutorFollowup>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nearBottom = useRef(true);
  // 做完练习时小鹰老师还在说话: 先排着,说完再自动请它讲(onQuizSubmitted)
  const [pendingFeedback, setPendingFeedback] = useState<{ r: QuizSubmitted; conv: number | null } | null>(null);
  const sendingRef = useRef(false);
  // 往上翻着看的时候不跟着滚;这时有新字就在底部给个「看新回答」按钮
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  // 停止: 提问的 id 要等 meta 事件才知道,点得早就先记下来,拿到 id 再发
  const userMsgIdRef = useRef<number | null>(null);
  const stopWantedRef = useRef(false);
  const frozenRef = useRef(false);
  // 回答写到一半就开新对话 / 翻出旧对话时加一: 那次回答后面的事件不再往界面上写(见 detachAnswer)
  const sessionRef = useRef(0);

  const refreshStatus = useCallback(() => {
    getTutorStatus().then(setStatus).catch((e) => setStatusError(getErrorMessage(e, '学习助手打不开')));
  }, []);
  useEffect(() => { refreshStatus(); }, [refreshStatus]);

  // 首页「考考你」: 等状态到了再发(send 要看 status.enabled);state 用完马上清掉,刷新不会再发一遍
  const [pendingReview, setPendingReview] = useState<{ id: number; topic: string } | null>(null);
  useEffect(() => {
    const rv = (location.state as { review?: { id: number; topic: string } } | null)?.review;
    if (rv) {
      setPendingReview(rv);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  // 从别的页面带着问题进来: 只填好,不自动发
  useEffect(() => {
    const q = (location.state as { q?: string } | null)?.q;
    if (q) {
      setInput(q.slice(0, 500));
      navigate(location.pathname, { replace: true, state: null });
      setTimeout(() => textRef.current?.focus(), 50);
    }
  }, [location.state, location.pathname, navigate]);

  // 照片的 blob 地址: 发出去后气泡里的缩略图还要用,所以不在换图时回收,页面关掉时一起回收
  const blobUrls = useRef<string[]>([]);
  useEffect(() => () => {
    abortRef.current?.abort();
    blobUrls.current.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  // 「在深度思考… N 秒」每秒走一下
  useEffect(() => {
    if (!sending) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [sending]);

  // 免费追问有时间限制: 不在出字的时候也半分钟看一下,过了时间提示语自己消失(后端照样按时间判)
  useEffect(() => {
    if (!followup || sending) return;
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, [followup, sending]);

  // 输入框跟着字数长高(最多 4 行左右)
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [input]);

  const followLeft = followup && new Date(followup.until + 'Z').getTime() > now ? followup.left : 0;
  const deepCost = status?.deep_cost ?? 2;
  const deepUsable = !!status?.deep_enabled && (status?.left ?? 0) >= deepCost;
  const effMode: TutorMode = mode === 'deep' && deepUsable ? 'deep' : 'fast';
  // 下一问是不是免费追问(快速回答、没有新照片)
  const freeNext = followLeft > 0 && effMode === 'fast' && !image && !doc;

  const pickMode = (m: TutorMode) => {
    setMode(m);
    try { localStorage.setItem(modeKey(), m); } catch { /* 隐私模式 */ }
  };

  /** 只有孩子本来就在底部时才跟着滚,往上翻着看的时候不打断。smooth 只给「看新回答」按钮用 */
  const quietScrollUntil = useRef(0);
  const scrollToEnd = useCallback((force = false, smooth = false) => {
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (!el) return;
      if (force || nearBottom.current) {
        nearBottom.current = true;
        setAwayFromEnd(false);
        // 平滑滚动途中的 scroll 事件位置还没到底,别拿它判「孩子往上翻了」
        if (smooth) quietScrollUntil.current = Date.now() + 700;
        el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
      }
    });
  }, []);

  // 跟着内容长高滚: 字是一段段来的,练习卡、记忆图、照片的高度要等它们画出来才知道,
  // 只在收到字的那一下滚会停在卡片半截。看内容区高度变了就跟(孩子在底部时)
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = contentRef.current;
    const el = listRef.current;
    if (!box || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (nearBottom.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  const sendStop = (id: number) => {
    stopTutor(id).catch(() => {
      // 停不掉(网断了): 直接断开,服务端照样会把这次回答跑完、存下来
      abortRef.current?.abort();
    });
  };

  const onStop = () => {
    if (!sending || stopping) return;
    setStopping(true);
    frozenRef.current = true;
    if (userMsgIdRef.current) sendStop(userMsgIdRef.current);
    else stopWantedRef.current = true;
  };

  const send = async (opts?: { text?: string; image?: Img | null; file?: File | null; mode?: TutorMode; replace?: string[]; quizId?: number; care?: boolean; reviewNoteId?: number }) => {
    // 没传 opts = 从输入框发的;传了 = 点建议 / 再问一次(不动输入框里正在写的字)
    const fromInput = !opts;
    const text = (fromInput ? input : opts.text ?? '').trim();
    const img = fromInput ? image : opts.image ?? null;
    const fileToSend = fromInput ? doc : opts.file ?? null;
    const useMode = opts?.mode ?? effMode;
    // sending 是 state,同一帧里连按两下回车 / 发送键时它还没变,靠 ref 挡第二下
    if (sending || sendingRef.current || (!text && !img && !fileToSend) || !status?.enabled) return;
    sendingRef.current = true;
    const userMsg: ChatMsg = {
      key: nextKey(), role: 'user', text, mode: useMode, hasImage: !!img, imageUrl: img?.url ?? null,
      file: fileToSend ? { name: fileToSend.name, kind: fileKindOf(fileToSend.name), size: fileToSend.size } : null,
      cards: [], fresh: true,
    };
    const botKey = nextKey();
    setMessages((m) => [
      ...m.filter((x) => !opts?.replace?.includes(x.key)),
      userMsg,
      { key: botKey, role: 'assistant', text: '', mode: useMode, cards: [], fresh: true },
    ]);
    if (fromInput) {
      setInput('');
      setImage(null);
      setDoc(null);
    }
    setSending(true);
    setStopping(false);
    setFollowup(null);
    setToolStatus('');
    setThinkStart(null);
    setSendStart(Date.now());
    setNow(Date.now());
    userMsgIdRef.current = null;
    stopWantedRef.current = false;
    frozenRef.current = false;
    scrollToEnd(true);

    const patchBot = (fn: (m: ChatMsg) => ChatMsg) =>
      setMessages((all) => all.map((m) => (m.key === botKey ? fn(m) : m)));
    let cost = useMode === 'deep' ? deepCost : 1;

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const session = sessionRef.current;
    const live = () => sessionRef.current === session;
    try {
      await askTutor({ text, conversationId: convId, image: img?.blob, file: fileToSend, mode: useMode, quizId: opts?.quizId, care: opts?.care, reviewNoteId: opts?.reviewNoteId }, (ev) => {
        if (!live()) {
          // 已经开了新对话: 这次回答不要了,拿到提问 id 就让服务端停下(一个字没出的退回次数)
          if (ev.type === 'meta') stopTutor(ev.user_message_id).catch(() => ctrl.abort());
          // 旧回答结束了(可能退回了次数): 重新取一下剩余次数
          if (ev.type === 'done' || ev.type === 'error') refreshStatus();
          return;
        }
        if (ev.type === 'meta') {
          setConvId(ev.conversation_id);
          userMsgIdRef.current = ev.user_message_id;
          cost = ev.cost;
          setStatus((s) => (s ? { ...s, left: ev.left, used: s.total - ev.left } : s));
          if (stopWantedRef.current) sendStop(ev.user_message_id);
        } else if (ev.type === 'delta') {
          if (frozenRef.current) return;
          setToolStatus('');
          patchBot((m) => ({ ...m, text: m.text + ev.text }));
          scrollToEnd();
        } else if (ev.type === 'thinking') {
          setThinkStart((t) => t ?? Date.now());
        } else if (ev.type === 'status') {
          setToolStatus(ev.text);
        } else if (ev.type === 'card') {
          if (frozenRef.current) return;
          patchBot((m) => ({ ...m, cards: [...m.cards, ev.card] }));
          scrollToEnd();
        } else if (ev.type === 'done') {
          setFollowup(ev.followup ?? null);
          setNow(Date.now());
          if (ev.stopped) patchBot((m) => ({ ...m, stopped: true }));
          if (ev.refunded) setStatus((s) => (s ? { ...s, left: s.left + cost, used: Math.max(0, s.used - cost) } : s));
          if (opts?.reviewNoteId) refreshStatus();
        } else if (ev.type === 'error') {
          patchBot((m) => ({
            ...m, failed: !m.text, text: m.text || ev.message,
            retry: !m.text ? { text, image: img, file: fileToSend, mode: useMode, userKey: userMsg.key, quizId: opts?.quizId, care: opts?.care, reviewNoteId: opts?.reviewNoteId } : undefined,
          }));
          if (ev.refunded) setStatus((s) => (s ? { ...s, left: s.left + cost, used: Math.max(0, s.used - cost) } : s));
        }
      }, ctrl.signal);
    } catch (e) {
      // 已经换到别的对话: 旧提问出错不提示、也不把字塞回新对话的输入框
      if (!live()) return;
      if ((e as Error)?.name === 'AbortError') {
        patchBot((m) => ({ ...m, stopped: true }));
        return;
      }
      const msg = e instanceof TutorAskError ? e.message : '网络断了,这次没问出去,再发一次吧';
      // 请求被拒(次数用完/限速/没开放): 撤回刚才那两个气泡,把字放回输入框
      setMessages((all) => all.filter((m) => m.key !== botKey && m.key !== userMsg.key));
      if (fromInput) {
        setInput(text);
        if (img) setImage(img);
        if (fileToSend) setDoc(fileToSend);
      }
      toast.error(msg);
      if (e instanceof TutorAskError && e.status === 429) refreshStatus();
    } finally {
      // 换过对话的话这些已经在 detachAnswer 里清了,而且新对话可能正在发,别把它的状态清掉
      if (live()) {
        setSending(false);
        setStopping(false);
        setToolStatus('');
        setThinkStart(null);
        setSendStart(null);
        abortRef.current = null;
        sendingRef.current = false;
      }
    }
  };

  /** 孩子交了聊天里的练习: 服务器已经判完分,接着请小鹰老师点评。
   * 点评不扣次数(或还在免费追问时间里)才自动发;要扣次数的不替孩子花,他想听再自己问 */
  const onQuizSubmitted = (r: QuizSubmitted) => {
    if (!r.feedback) return;
    if (!r.free && followLeft <= 0) {
      toast.success(`对了 ${r.score} / ${r.total}。想听小鹰老师讲讲,就在下面问一句`);
      return;
    }
    if (sendingRef.current) {
      // 小鹰老师还在说上一段: 排着,说完自动讲(换了对话就不讲了,见下面的 effect)
      setPendingFeedback({ r, conv: convId });
      return;
    }
    void send({ text: `我做完了,对了 ${r.score}/${r.total}`, image: null, mode: 'fast', quizId: r.quizId });
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (!pendingReview || !status?.enabled || sending) return;
    const rv = pendingReview;
    setPendingReview(null);
    void sendRef.current({ text: `考考我: ${rv.topic}`, image: null, mode: 'fast', reviewNoteId: rv.id });
  }, [pendingReview, status, sending]);
  useEffect(() => {
    if (sending || !pendingFeedback) return;
    const { r, conv } = pendingFeedback;
    setPendingFeedback(null);
    if (conv !== convId) return;
    void sendRef.current({ text: `我做完了,对了 ${r.score}/${r.total}`, image: null, mode: 'fast', quizId: r.quizId });
  }, [sending, pendingFeedback, convId]);

  /** 选了文件: 图片走照片(压缩),PDF / Word / txt 走文件;两样一次只能发一样 */
  const onPickDoc = (file: File | undefined) => {
    if (!file) return;
    if (file.type.startsWith('image/')) { void onPickImage(file); return; }
    const kind = fileKindOf(file.name);
    if (!kind) {
      toast.error('只能发 PDF、Word(.docx)或 txt 文件');
      return;
    }
    if (kind === 'doc') {
      toast.error(DOC_HINT);
      return;
    }
    if (file.size > TUTOR_FILE_MAX_MB * 1024 * 1024) {
      toast.error(`文件太大了(最大 ${TUTOR_FILE_MAX_MB}MB),拆开发或者只发要问的那几页`);
      return;
    }
    setImage(null);
    setDoc(file);
    textRef.current?.focus();
  };

  const onPickImage = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onPickDoc(file);
      return;
    }
    setDoc(null);
    try {
      const blob = await compressImage(file, 1280, 0.85);
      const url = URL.createObjectURL(blob);
      blobUrls.current.push(url);
      setImage({ blob, url });
    } catch {
      toast.error('这张照片打不开,换一张试试');
    }
  };
  const docRef = useRef<HTMLInputElement>(null);

  const askTeacher = async () => {
    if (asking) return;
    setAsking(true);
    try {
      await requestMoreTutor();
      setStatus((s) => (s ? { ...s, requested: true } : s));
      toast.success('已经告诉老师了');
    } catch (e) {
      toast.error(getErrorMessage(e, '没发出去,再点一次'));
    } finally {
      setAsking(false);
    }
  };

  const openHistory = () => { setLevelOpen(false); setHistoryOpen(true); };
  // 欢迎卡「按你的年级讲」: 打开抽屉并直接展开讲解方式(services/tutor_level)
  const openLevel = () => { setLevelOpen(true); if (!wide) setHistoryOpen(true); setLevelSignal((n) => n + 1); };
  const closeHistory = useCallback(() => setHistoryOpen(false), []);

  /** 回答还在写就要换对话: 让这次回答停下,界面上的「正在回答」状态全部清掉。
   * 以前这两个按钮在回答时是灰的、点了没反应(用户 10-27「右上角的加号点击没有反应」) */
  const detachAnswer = () => {
    if (!sendingRef.current) return;
    const id = userMsgIdRef.current;
    const old = abortRef.current;
    // 还没拿到提问 id 的: send() 里收到 meta 时再发停止
    if (id) stopTutor(id).catch(() => old?.abort());
    sessionRef.current += 1;
    sendingRef.current = false;
    abortRef.current = null;
    userMsgIdRef.current = null;
    stopWantedRef.current = false;
    frozenRef.current = false;
    setSending(false);
    setStopping(false);
    setToolStatus('');
    setThinkStart(null);
    setSendStart(null);
  };

  const loadConversation = async (id: number) => {
    try {
      const c = await getConversation(id);
      detachAnswer();
      setConvId(c.id);
      setFollowup(c.followup);
      setNow(Date.now());
      setMessages(c.messages.map((m) => ({
        key: `s${m.id}`, role: m.role, mode: m.mode, text: m.failed ? '这次没有回答上来' : m.text,
        hasImage: m.has_image, cards: m.role === 'user' ? [] : (m.cards || []), failed: m.failed, stopped: m.stopped,
        file: (() => {
          const f = (m.cards || []).find((c) => c.type === 'file');
          return f && f.type === 'file' ? { name: f.name, kind: f.kind, pages: f.pages } : null;
        })(),
      })));
      setHistoryOpen(false);
      scrollToEnd(true);
    } catch (e) {
      toast.error(getErrorMessage(e, '加载失败'));
    }
  };

  const resetToEmpty = () => {
    detachAnswer();
    setConvId(null);
    setMessages([]);
    setFollowup(null);
    setAwayFromEnd(false);
    nearBottom.current = true;
  };

  const newConversation = () => {
    setHistoryOpen(false);
    if (!sendingRef.current && messages.length === 0 && convId === null) {
      // 本来就是一段空的新对话: 点了也要有反应,不然孩子以为按钮坏了
      toast.info('现在就是新对话,直接问吧');
      textRef.current?.focus();
      return;
    }
    detachAnswer();
    setConvId(null);
    setMessages([]);
    setFollowup(null);
    setAwayFromEnd(false);
    nearBottom.current = true;
    textRef.current?.focus();
  };

  // 次数用完了,但这道题还能免费追问: 输入框照常能用(只是不能换照片 / 深度思考)
  const outOfQuota = !!status?.enabled && status.left <= 0 && followLeft <= 0;
  const onlyFollowup = !!status?.enabled && status.left <= 0 && followLeft > 0;
  const disabled = !status?.enabled || outOfQuota;
  const lastBot = messages.length > 0 ? messages[messages.length - 1] : null;
  const showQuick = !sending && !disabled && followLeft > 0 && !!lastBot && lastBot.role === 'assistant'
    && !lastBot.failed && !!lastBot.text;
  const thinkSecs = thinkStart ? Math.max(1, Math.round((now - thinkStart) / 1000)) : 0;
  const waitSecs = sendStart ? Math.max(0, Math.round((now - sendStart) / 1000)) : 0;
  const liveKey = sending && lastBot?.role === 'assistant' ? lastBot.key : null;

  /** 还没出字(或出到一半去查东西)时显示什么 */
  const waitView = (m: ChatMsg): { kind: WaitKind; label: string } => {
    if (stopping) return { kind: 'stopping', label: '正在停下…' };
    if (toolStatus) return { kind: m.mode === 'deep' ? 'deep' : 'tool', label: toolStatus };
    if (m.mode === 'deep') return { kind: 'deep', label: '在深度思考' };
    return { kind: 'think', label: '小鹰老师在想' };
  };

  // 屏幕宽度跨过 1100 时换摆法(老 iOS Safari 只有 addListener)
  useEffect(() => {
    const mq = window.matchMedia?.('(min-width: 1100px)');
    if (!mq) return;
    const f = () => setWide(mq.matches);
    f();
    if (mq.addEventListener) mq.addEventListener('change', f);
    else mq.addListener(f);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', f);
      else mq.removeListener(f);
    };
  }, []);

  /** 欢迎页的建议问题: 只填进输入框,孩子看一眼再自己点发送(省次数) */
  const fillInput = (q: string) => {
    setInput(q.slice(0, status?.max_text ?? 500));
    window.setTimeout(() => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, 30);
  };

  const retryStatus = () => {
    setStatusError('');
    refreshStatus();
  };

  const tutorOn = !!status?.enabled;
  const showSide = tutorOn && wide;
  const closed = !!status && !status.enabled && /没开放/.test(status.reason || '');
  const low = tutorOn && status!.left > 0 && status!.left <= 3;
  const topSub = !status ? (statusError ? '打不开' : '')
    : !status.enabled ? (closed ? '你们学校还没开放' : '暂时用不了')
      : status.left <= 0 ? <span className="eh-tu-low">次数用完了</span>
        : low ? <span className="eh-tu-low">还能问 {status.left} 次</span>
          : `还能问 ${status.left} 次`;
  // 回答下面那行的提示: 次数快用完时换成橙色那句
  const modeHint = !deepUsable && status?.deep_enabled
    ? `深度思考一次要 ${deepCost} 次,剩的不够了`
    : effMode === 'deep'
      ? `更强的模型先想再答,慢几秒,一次算 ${deepCost} 次`
      : low && !freeNext ? `还剩 ${status!.left} 次,问完可以请老师加`
        : freeNext ? '几秒就回答' : '几秒就回答,一次算 1 次';
  // 列表常驻(电脑)时: 换了对话 / 开始问 / 问完一句,在原地刷新一次
  const histReloadKey = `${convId ?? 'new'}|${sending ? 'busy' : messages.length}`;
  const showComposer = !statusError && (!status || status.enabled);

  const history = (
    <TutorHistoryEh
      variant={showSide ? 'panel' : 'drawer'}
      open={showSide ? true : historyOpen}
      currentId={convId}
      onClose={closeHistory}
      onPick={(id) => { void loadConversation(id); }}
      onNew={newConversation}
      onDeletedCurrent={resetToEmpty}
      levelSignal={levelOpen ? levelSignal : 0}
      reloadKey={showSide ? histReloadKey : undefined}
    />
  );

  return (
    <div className={`eh-root eh-tu ${showSide ? 'eh-tu-has-side' : ''}`}>
      {showSide && <aside className="eh-tu-side" aria-label="以前的对话">{history}</aside>}

      <div className="eh-tu-col">
        <EhTopbar
          lined
          back={() => goBack()}
          title="小鹰老师"
          sub={topSub || undefined}
          right={status ? (
            <>
              {tutorOn && (
                <button type="button" onClick={newConversation} className="eh-icon-btn" aria-label="新对话" title="新对话">
                  <EhIcon name="plus" />
                </button>
              )}
              {!showSide && (
                <button type="button" onClick={openHistory} className="eh-icon-btn" aria-label="以前的对话" title="以前的对话">
                  <EhIcon name="history" />
                </button>
              )}
            </>
          ) : null}
        />

        <div className="eh-tu-threadwrap">
          <div
            ref={listRef}
            className="eh-tu-thread"
            onScroll={(e) => {
              if (Date.now() < quietScrollUntil.current) return;
              const el = e.currentTarget;
              const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              nearBottom.current = near;
              setAwayFromEnd((v) => (v === !near ? v : !near));
            }}
          >
            <div ref={contentRef} className="eh-tu-thread-in">
              {statusError && (
                <section className="eh-card eh-pad-lg eh-tu-blocked eh-fade" role="alert">
                  <img className="eh-tu-blocked-art" src="/eh/art/error.webp" alt="" />
                  <h1 className="eh-h1">小鹰老师这会儿打不开</h1>
                  <p className="eh-muted">{statusError.replace(/[。.!\uFF01]+$/, '')}。连上网再点一次「再试一次」。</p>
                  <div className="eh-inset eh-t-sm">次数一次都没扣,以前问过的对话也都还在。</div>
                  <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={retryStatus}>再试一次</button>
                  <button type="button" className="eh-btn eh-btn-text" onClick={() => goBack()}>先回去</button>
                </section>
              )}

              {!status && !statusError && (
                <div className="eh-tu-loading" aria-live="polite">
                  <TutorFace big busy />
                  <div className="eh-skel" style={{ width: '62%', height: 26 }} />
                  <div className="eh-skel" style={{ width: '80%', height: 16 }} />
                  <span className="eh-tu-sr">正在打开小鹰老师</span>
                </div>
              )}

              {status && !status.enabled && (closed ? (
                <section className="eh-card eh-pad-lg eh-tu-blocked eh-fade">
                  <img className="eh-tu-blocked-art" src="/eh/art/st-tutor-out.webp" alt="" />
                  <h1 className="eh-h1">你们学校还没开放小鹰老师</h1>
                  <p className="eh-muted">{status.reason}。不是你哪里做错了,等学校开了,这里就能用。</p>
                  <div className="eh-inset eh-t-sm">现在有不会的题,先问你的老师;作业照常交给老师批。</div>
                  <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={() => navigate('/student/dashboard')}>回今天</button>
                </section>
              ) : (
                <section className="eh-card eh-pad-lg eh-tu-blocked eh-fade" role="alert">
                  <img className="eh-tu-blocked-art" src="/eh/art/error.webp" alt="" />
                  <h1 className="eh-h1">学习助手暂时用不了</h1>
                  <p className="eh-muted">
                    {status.reason || '小鹰老师这边还没准备好'}。{/老师/.test(status.reason || '') ? '不是你弄错了什么。' : '不是你弄错了什么,跟你的老师说一声。'}
                  </p>
                  <div className="eh-inset eh-t-sm">你的次数一次都没扣,还是 <b className="eh-num">{status.left}</b> 次;以前问过的对话也都还在(右上角能翻)。</div>
                  <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" onClick={retryStatus}>再试一次</button>
                  <button type="button" className="eh-btn eh-btn-text" onClick={() => navigate('/student/dashboard')}>先回今天</button>
                </section>
              ))}

              {status?.enabled && messages.length === 0 && (
                <div className="eh-tu-welcome tutor-in">
                  <img className="eh-tu-welcome-art" src="/eh/art/tu-empty.webp" alt="" />
                  <h1 className="eh-h1">你好,我是小鹰老师</h1>
                  <p className="eh-muted eh-tu-welcome-p">英语学习上的事都可以问我,作业题我先给你提示,你自己做出来;试过两次还不会,我再讲给你听。</p>
                  {status.review && (
                    <button
                      type="button"
                      disabled={disabled || sending}
                      onClick={() => send({ text: `考考我: ${status.review!.topic}`, image: null, mode: 'fast', reviewNoteId: status.review!.note_id })}
                      className="eh-card eh-tap eh-tu-review"
                    >
                      <span className="eh-tile-ico eh-yellow" aria-hidden="true">🧠</span>
                      <span className="eh-grow">
                        <span className="eh-h3 eh-tu-review-t">{status.review.since}讲过的「{status.review.topic}」,10 秒考考你</span>
                        <span className="eh-t-sm eh-c-green eh-b">这一次不算次数</span>
                      </span>
                      <EhIcon name="chevron" />
                    </button>
                  )}
                  {/* 次数用完了(输入框换成「请老师加次数」)就不摆这几个: 点了也填不进去 */}
                  {!disabled && (
                    <>
                      <div className="eh-tu-sugs">
                        {[...SUGGESTIONS, status.picture_enabled ? SUGGESTION_PICTURE : SUGGESTION_GRAMMAR].map((q) => (
                          <button key={q} type="button" onClick={() => fillInput(q)}>{q}</button>
                        ))}
                      </div>
                      <p className="eh-t-xs eh-faint">点了只填进下面的输入框,看一眼再发</p>
                    </>
                  )}
                  <button type="button" onClick={openLevel} className="eh-btn eh-btn-text eh-t-sm eh-tu-levellink">
                    我会按你的年级讲,觉得太难或太简单都能改 →
                  </button>
                </div>
              )}

              {messages.map((m) => {
                if (m.role === 'user') {
                  // 交了聊天里的练习、自动请小鹰老师点评的那句: 中间一行小字(点评不算次数,见 onQuizSubmitted)
                  const fb = !m.imageUrl && !m.hasImage && !m.file && /^我做完了,对了 (\d+)\/(\d+)$/.exec(m.text);
                  if (fb) {
                    return (
                      <div key={m.key} className={`eh-tu-sys ${m.fresh ? 'tutor-in' : ''}`}>
                        交了练习,对了 <b className="eh-num">{fb[1]}/{fb[2]}</b> · 请小鹰老师看看(不算次数)
                      </div>
                    );
                  }
                  const onlyImage = !!m.imageUrl && !m.text && !m.file;
                  return (
                    <div key={m.key} className={`eh-tu-msg eh-tu-me ${m.fresh ? 'tutor-in tutor-in-right' : ''}`}>
                      {/* 气泡跟着字数走: 一两个字就是小气泡,长了最多占到 82%;只发照片不套橙色气泡 */}
                      <div className={`eh-tu-bub ${onlyImage ? 'eh-tu-bub-photo' : ''}`}>
                        {m.imageUrl && <img src={m.imageUrl} alt="我发的题目照片" className="eh-tu-photo" />}
                        {m.hasImage && !m.imageUrl && <p className="eh-tu-photo-note" style={{ margin: 0 }}>[发了一张题目照片]</p>}
                        {m.file && <FileTag name={m.file.name} kind={m.file.kind} pages={m.file.pages} size={m.file.size} onWarm />}
                        {m.text && <p className="eh-tu-text">{m.text}</p>}
                      </div>
                    </div>
                  );
                }
                const live = m.key === liveKey;
                const wideBub = m.cards.some((c) => c.type === 'practice' || c.type === 'quiz'); // 练习卡要地方放输入框,撑满
                const waiting = !m.text && !m.stopped && !m.failed;
                const w = waitView(m);
                const readAll = !live && !m.failed && m.key === lastBot?.key ? englishToRead(clean(m.text)) : [];
                return (
                  <div key={m.key} className={`eh-tu-msg eh-tu-ai ${m.fresh ? 'tutor-in' : ''}`}>
                    <TutorFace busy={live && waiting} deep={m.mode === 'deep'} />
                    <div className={`eh-tu-bub ${wideBub ? 'eh-tu-bub-wide' : ''} ${m.failed ? 'eh-tu-bub-failed' : ''}`}>
                      {m.mode === 'deep' && !m.failed && !waiting && <span className="eh-tu-deep">深度思考</span>}
                      {m.text ? (
                        <p className="eh-tu-text">
                          {m.failed ? m.text : <SpeakableText text={clean(m.text)} onSpeak={(t) => { void playAudio(t); }} hint={m.key === lastBot?.key && !live} />}
                          {live && !toolStatus && !stopping && <span className="eh-tu-caret" aria-hidden="true" />}
                        </p>
                      ) : m.stopped ? (
                        <p className="eh-tu-text eh-t-sm eh-faint">停下了,这次不算次数</p>
                      ) : live ? (
                        <TutorWait kind={w.kind} label={w.label} secs={thinkSecs} waited={waitSecs} />
                      ) : null}
                      {/* 说了半句又去查东西(比如「好,来给你画一张」→ 在准备画图): 字下面挂一小行 */}
                      {live && m.text && (toolStatus || stopping) && <TutorWait kind={w.kind} label={w.label} compact />}
                      {m.cards.map((c, i) => (
                        c.type === 'practice' ? (
                          <PracticeCard key={`q${c.quiz_id ?? i}`} mode={c.mode} items={c.items} quizId={c.quiz_id}
                            result={c.result} onSubmitted={onQuizSubmitted} />
                        ) : c.type === 'quiz' ? (
                          <QuizCard key={`q${c.quiz_id}`} quizId={c.quiz_id} topic={c.topic} items={c.items}
                            result={c.result} onSubmitted={onQuizSubmitted} />
                        ) : c.type === 'picture' ? (
                          <PictureCard key={`p${c.pic_id}`} picId={c.pic_id} word={c.word} wordId={c.word_id} status={c.status} url={c.url} />
                        ) : c.type === 'link' ? (
                          <div key={i} className="eh-tu-after">
                            <button type="button" onClick={() => navigate(c.route)} className="eh-btn eh-btn-primary eh-sm">
                              {c.label}<EhIcon name="chevron" size={18} />
                            </button>
                          </div>
                        ) : null
                      ))}
                      {m.stopped && m.text && <p className="eh-tu-stopnote">(停下了)</p>}
                      {(readAll.length >= 2 || (m.failed && m.retry && !sending && !disabled)) && (
                        <div className="eh-tu-after">
                          {/* 最新一条回答里英文有两段以上: 一键连着听(同一个 Edge TTS 声音) */}
                          {readAll.length >= 2 && (
                            <button type="button" onClick={() => { void playAudio(readAll.join('. ')); }}
                              className="eh-btn eh-btn-ghost eh-sm" aria-label="把这条回答里的英文连着读一遍">
                              <EhIcon name="speaker" size={18} /> 听全部英文
                            </button>
                          )}
                          {m.failed && m.retry && !sending && !disabled && (
                            <button
                              type="button"
                              onClick={() => {
                                const r = m.retry!;
                                void send({ text: r.text, image: r.image, file: r.file, mode: r.mode, replace: [m.key, r.userKey], quizId: r.quizId, care: r.care, reviewNoteId: r.reviewNoteId });
                              }}
                              className="eh-btn eh-btn-ghost eh-sm"
                            >
                              再问一次
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {showQuick && (
                <div className="eh-tu-quick tutor-in" aria-label="快捷回复">
                  {QUICK_REPLIES.map((q) => (
                    <button key={q} type="button" onClick={() => send({ text: q, image: null, mode: 'fast' })}>{q}</button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {awayFromEnd && messages.length > 0 && (
            <button type="button" onClick={() => scrollToEnd(true, true)} className="eh-tu-jump tutor-in">
              {sending ? '看新回答' : '回到最新'} <EhIcon name="chevron" />
            </button>
          )}
        </div>

        {showComposer && (
          <footer className="eh-tu-composer">
            <div className="eh-tu-composer-in">
              {outOfQuota ? (
                <div className="eh-tu-out eh-fade">
                  <img className="eh-tu-out-art" src="/eh/art/tu-quota.webp" alt="" />
                  <p className="eh-h3">你的 <span className="eh-num">{status!.total}</span> 次都用完了</p>
                  <p className="eh-t-sm eh-muted">请老师给你加次数,加好了就能接着问。</p>
                  <button
                    type="button"
                    onClick={askTeacher}
                    disabled={status!.requested || asking}
                    className="eh-btn eh-btn-primary eh-block"
                  >
                    {status!.requested ? '已经告诉老师了,等老师加' : asking ? '正在告诉老师…' : '请老师加次数'}
                  </button>
                  {!careOpen ? (
                    <button type="button" onClick={() => setCareOpen(true)} className="eh-btn eh-btn-text eh-t-sm eh-tu-carebtn" style={{ whiteSpace: 'normal' }}>
                      <img src="/eh/art/tu-care.webp" alt="" />
                      心里不开心、被人欺负了?想说说心里话,不用次数 →
                    </button>
                  ) : (
                    <div className="eh-tu-care eh-fade">
                      <textarea value={careText} onChange={(e) => setCareText(e.target.value.slice(0, 300))} rows={2} autoFocus
                        placeholder="想说什么就写下来,小鹰老师在听" aria-label="想说的话" className="eh-tu-care-in" />
                      <button type="button" disabled={!careText.trim() || sending}
                        onClick={() => { const t = careText; setCareText(''); void send({ text: t, mode: 'fast', care: true }); }}
                        className="eh-tu-send"
                        aria-label="发送">
                        <EhIcon name="send" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {image && (
                    <div className="eh-tu-pend tutor-in">
                      <span className="eh-tu-thumb">
                        <img src={image.url} alt="要发的题目照片" />
                        <button type="button" onClick={() => setImage(null)} className="eh-tu-x" aria-label="不发这张照片">
                          <EhIcon name="close" />
                        </button>
                      </span>
                      <span className="eh-tu-pend-t">写一句想问什么,或者直接发</span>
                    </div>
                  )}
                  {doc && (
                    <div className="eh-tu-pend tutor-in">
                      <FileTag name={doc.name} kind={fileKindOf(doc.name)} size={doc.size} onRemove={() => setDoc(null)} />
                      <span className="eh-tu-pend-t">写一句想问哪里,或者直接发</span>
                    </div>
                  )}
                  {freeNext && (
                    <div className="eh-tu-free">
                      接着问这道题不算次数(还能免费问 {followLeft} 次){onlyFollowup ? ',次数用完了也能问' : ''}
                    </div>
                  )}
                  {status?.enabled && status.deep_enabled && !onlyFollowup ? (
                    <div className="eh-tu-modes">
                      <div role="radiogroup" aria-label="回答方式" className="eh-tu-seg">
                        <button type="button" role="radio" aria-checked={effMode === 'fast'} disabled={sending} onClick={() => pickMode('fast')}>
                          快速
                        </button>
                        <button type="button" role="radio" aria-checked={effMode === 'deep'} disabled={sending || !deepUsable}
                          onClick={() => pickMode('deep')} className="eh-tu-seg-deep">
                          深度思考
                        </button>
                      </div>
                      <span className={`eh-tu-hint ${low && effMode === 'fast' && !freeNext && deepUsable ? 'eh-tu-low' : ''}`}>{modeHint}</span>
                    </div>
                  ) : low && !freeNext ? (
                    <span className="eh-tu-hint eh-tu-low">还剩 {status!.left} 次,问完可以请老师加</span>
                  ) : null}
                  {/* 输入条: 相机 / 文件 / 说一句 / 文字 / 发送 放在同一个圆角框里 */}
                  <div className={`eh-tu-box ${effMode === 'deep' ? 'eh-tu-box-deep' : ''} ${disabled ? 'eh-tu-box-off' : ''}`}>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => { void onPickImage(e.target.files?.[0]); e.target.value = ''; }}
                    />
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      disabled={disabled || sending || onlyFollowup}
                      className="eh-tu-tool"
                      aria-label="拍一道题"
                      title="拍一道题"
                    >
                      <EhIcon name="camera" />
                    </button>
                    <input
                      ref={docRef}
                      type="file"
                      accept={TUTOR_FILE_ACCEPT}
                      hidden
                      onChange={(e) => { onPickDoc(e.target.files?.[0]); e.target.value = ''; }}
                    />
                    <button
                      type="button"
                      onClick={() => docRef.current?.click()}
                      disabled={disabled || sending || onlyFollowup}
                      className="eh-tu-tool"
                      aria-label="发一份文件(PDF、Word、txt)"
                      title="发一份文件(PDF、Word、txt)"
                    >
                      <EhIcon name="clip" />
                    </button>
                    {status?.voice_enabled && (
                      <span className="eh-tu-voice">
                        <VoiceInputButton
                          disabled={disabled || sending}
                          beforeRecord={stopAudio}
                          onText={(t) => {
                            setInput((v) => (v.trim() ? `${v.trim()} ${t}` : t).slice(0, status?.max_text ?? 500));
                            textRef.current?.focus();
                          }}
                        />
                      </span>
                    )}
                    <textarea
                      ref={textRef}
                      value={input}
                      onChange={(e) => setInput(e.target.value.slice(0, status?.max_text ?? 500))}
                      onKeyDown={(e) => {
                        // 回答写着的时候按 Esc = 停下(和点「停下」键一样,还没出字不算次数)
                        if (e.key === 'Escape' && sending && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          onStop();
                          return;
                        }
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void send();
                        }
                      }}
                      rows={1}
                      disabled={disabled}
                      placeholder={disabled ? '' : '想问什么就写下来'}
                      aria-label="你的问题"
                      className="eh-tu-input"
                    />
                    {sending ? (
                      <button
                        type="button"
                        onClick={onStop}
                        disabled={stopping}
                        className="eh-tu-send eh-tu-stop"
                        aria-label="停下"
                        title="停下(还没出字就停,不算次数)"
                      >
                        {stopping ? <span className="eh-tu-spin" aria-hidden="true" /> : <b aria-hidden="true" />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { void send(); }}
                        disabled={disabled || (!input.trim() && !image && !doc)}
                        className={`eh-tu-send ${effMode === 'deep' ? 'eh-tu-send-deep' : ''}`}
                        aria-label={effMode === 'deep' ? '深度思考,发送' : '发送'}
                      >
                        <EhIcon name="send" />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </footer>
        )}
      </div>

      {!showSide && history}
    </div>
  );
}
