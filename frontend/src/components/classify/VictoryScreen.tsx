/**
 * 分类学习 过关页(全屏)—— 孩子拍照 / 截图发给家长的那一张
 *
 * 舞台 = AI 生成的空舞台背景(不含任何角色)+ 学生自己宠物的立绘站在台上 + 压在舞台下沿的一条成绩条
 * (机构、班级、名字、哪本书第几组、分数、盖章「满分 / 过关」、答对几个、用时、连着学几天、日期)。
 * 没过不出成绩条(只鼓励、写清差几分),舞台换蓝色,不用红。
 *
 * 保留的规矩:
 *   - 宠物展示**最终进化形态**(getPetFinalStage):哪怕现在还是幼体,这一刻也让他看见最帅的样子
 *   - 背景每档 3 套场景 × 竖版(-m) / 横版(-w),按视口方向实时切(横图铺手机会裁掉大半构图),背景底边对齐
 *     (舞台圆盘画在背景下缘,宠物的脚按每张图量好的圆盘高度踩在台上)
 *   - 每档 3 套场景按 dayOfYear 轮换;标题入场 4 种风格随机;称号按 localStorage 累计本档次数升档
 *   - 「保存成绩图」网页现画(drawVictoryCert,canvasKit 同一套,iOS 大图自动降倍率)
 *   - 「全屏拍照」: 按钮和关闭键全藏、舞台铺满屏幕,提示 3 秒后淡掉,点一下屏幕 / Esc 回来
 *   - 防误触: 出现后 700ms 内、视口跳动后 350ms 内的点击和回车不算(交卷那一下会点穿到「继续」上);按住回车不连发
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ColoredWord from '../ColoredWord';
import EhIcon from '../eh/EhIcon';
import ShareImageDialog from '../report/ShareImageDialog';
import { resolveImage } from '../../utils/webp';
import { getMyPet } from '../../api/pet';
import { getPetDefinition, getPetFinalStage } from '../../config/petSpecies';
import { useAudio } from '../../hooks/useAudio';
import useAccidentalTapGuard from '../../hooks/useAccidentalTapGuard';
import { useVictoryCert, type VictoryCert } from './victory/useVictoryCert';
import { EhIpaLine } from './DictationPhase';
import { drawVictoryCert, type VictoryCertImage } from './victory/drawVictoryCert';
import '../../styles/pages/result.css';

export type { VictoryCert } from './victory/useVictoryCert';

export interface WrongAnswer {
  id: number;
  word: string;
  syllables?: string | null;
  correctAnswer: string;
  userAnswer: string;
  /** 这个词的词性(可能空;释义里本来带词性的就空着) */
  pos?: string | null;
  /** 这个词的中文(不带词性) */
  meaning?: string | null;
  /** 音标 */
  phonetic?: string | null;
  /** 这道题考的是什么: 看英文选中文 / 看中文选英文 / 听音写词 / 看中文拼写 */
  qtype?: 'en_to_cn' | 'cn_to_en' | 'listening' | 'spelling';
  /** 单词 id(读音按 id 取,一词多音时读对) */
  wordId?: number;
}

interface Props {
  score: number;
  correctCount: number;
  totalQuestions: number;
  elapsedSeconds: number;
  wrongAnswers: WrongAnswer[];
  onPass: () => void;
  onRetry: () => void;
  onRelearn: () => void;
  /** 过关要多少分(小鹰老师按能力定 80/85/90/95,服务器给的;没给就是 80) */
  passLine?: number;
  /** 成绩条上的书、单元、第几组、机构、班级(调用方有就传;没传的这里自己去取,见 useVictoryCert) */
  cert?: VictoryCert;
}

type TierKey = 'perfect' | 'great' | 'retry';

const SCENES: Record<TierKey, string[]> = {
  perfect: ['perfect-1', 'perfect-2', 'perfect-3'],
  great: ['great-1', 'great-2', 'great-3'],
  retry: ['retry-1', 'retry-2', 'retry-3'],
};

/** 每张背景里舞台圆盘上沿离底多高(占背景铺开后高度的比例),[竖版, 横版]。逐张量的,换图要重量 */
const PLATFORM: Record<string, [number, number]> = {
  'perfect-1': [0.21, 0.13], 'perfect-2': [0.22, 0.15], 'perfect-3': [0.2, 0.13],
  'great-1': [0.19, 0.13], 'great-2': [0.2, 0.12], 'great-3': [0.2, 0.12],
  'retry-1': [0.19, 0.12], 'retry-2': [0.2, 0.1], 'retry-3': [0.19, 0.1],
};
/** 背景图 高/宽: 竖版 941×1672,横版 1600×900 */
const ASPECT = { m: 1672 / 941, w: 900 / 1600 };

function pickTier(score: number, passLine: number): TierKey {
  if (score === 100) return 'perfect';
  if (score >= passLine) return 'great';
  return 'retry';
}

/** 今天该用本档的哪套场景(按 dayOfYear 轮换,各档错开,一周内同档不重复) */
function pickScene(tier: TierKey): string {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const dayOfYear = Math.floor((now.getTime() - start.getTime()) / 86400000);
  const tierHash = tier === 'perfect' ? 0 : tier === 'great' ? 1 : 2;
  const list = SCENES[tier];
  return list[(dayOfYear + tierHash * 2) % list.length];
}

/** 竖屏(手机)用 -m,横屏(PC/平板横放)用 -w */
function isLandscape(): boolean {
  if (typeof window === 'undefined') return true;
  return window.innerWidth >= window.innerHeight;
}

function sceneUrl(scene: string, landscape: boolean): string {
  return resolveImage(`/victory/${scene}-${landscape ? 'w' : 'm'}.webp`);
}

/** 监听视口方向: 手机横竖屏翻转 / PC 拖窗口都要换图,否则构图被裁 */
function useLandscape(): boolean {
  const [landscape, setLandscape] = useState(isLandscape);
  useEffect(() => {
    const onResize = () => setLandscape(isLandscape());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return landscape;
}

type Intro = 'up' | 'shutter' | 'type' | 'stamp';
const INTROS: Intro[] = ['up', 'shutter', 'type', 'stamp'];
function randomIntro(): Intro {
  return INTROS[Math.floor(Math.random() * INTROS.length)];
}

const TIER_TITLES: Record<TierKey, string[]> = {
  perfect: ['初露锋芒', '渐入佳境', '驾轻就熟', '所向披靡', '无人能挡'],
  great: ['不错', '稳步前进', '越战越勇', '日臻成熟', '深得要领'],
  retry: ['继续努力', '别灰心', '再来一遍', '坚持就赢', '收拾再战'],
};
// 累计次数 → 称号档位的阈值(升档点)
const TITLE_THRESHOLDS = [3, 6, 11, 21];

function readVictoryCount(tier: TierKey): number {
  try {
    return parseInt(localStorage.getItem(`victory_count_${tier}`) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

function writeVictoryCount(tier: TierKey, n: number): void {
  try {
    localStorage.setItem(`victory_count_${tier}`, String(n));
  } catch {
    // ignore
  }
}

function pickTitle(count: number, tier: TierKey): string {
  const list = TIER_TITLES[tier];
  const idx = TITLE_THRESHOLDS.filter(t => count >= t).length;
  return list[Math.min(idx, list.length - 1)];
}

function prefersReducedMotion(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** 标题: 4 种入场随机一种;逐字的两种把每个字包一层 span(读屏只念整句) */
function IntroTitle({ text, intro }: { text: string; intro: Intro }) {
  if (intro === 'stamp' || intro === 'shutter') {
    return <h1 className={`eh-rs-in-${intro}`}>{text}</h1>;
  }
  const chars = Array.from(text);
  return (
    <h1 className={`eh-rs-in-${intro}`} aria-label={text}>
      {chars.map((ch, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="eh-rs-ch"
          style={{ animationDelay: `${intro === 'type' ? 0.25 + i * 0.07 : 0.12 + i * 0.05}s` }}
        >
          {ch}
        </span>
      ))}
    </h1>
  );
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const MOUNT_GUARD_MS = 700;
const WRONG_PREVIEW = 6;

export default function VictoryScreen({
  score, correctCount, totalQuestions, elapsedSeconds, wrongAnswers,
  onPass, onRetry, onRelearn, passLine = 80, cert,
}: Props) {
  const tier = pickTier(score, passLine);
  const passed = score >= passLine;

  // 场景在组件生命周期内不变(score 是一次性传入的)
  const [scene] = useState(() => pickScene(tier));
  const landscape = useLandscape();
  const bgUrl = sceneUrl(scene, landscape);
  const [platM, platW] = PLATFORM[scene] ?? [0.2, 0.125];

  // 学生自己的宠物: 拿不到(没养宠物 / 请求失败)就只显示舞台,不阻塞结算页
  const { data: pet } = useQuery({
    queryKey: ['myPet'],
    queryFn: getMyPet,
    staleTime: 60_000,
    retry: 0,
  });
  const petFinal = pet ? getPetFinalStage(pet.species, pet.evolution_stage) : null;
  const petImage = petFinal?.image || null;
  const petLabel = pet ? `${pet.name} · ${petFinal?.name || getPetDefinition(pet.species).label}` : '';

  const info = useVictoryCert(cert, passed);

  // 入场风格: 挂载时一次性随机;用 useState 初始化避免 StrictMode 双调
  const [intro] = useState<Intro>(randomIntro);

  // 称号: 本次 = 历史 +1;写 storage 放 useEffect 里,避免 StrictMode 下初始化器双调导致计数翻倍
  const [victoryCount] = useState<number>(() => readVictoryCount(tier) + 1);
  const learnerTitle = pickTitle(victoryCount, tier);
  useEffect(() => {
    writeVictoryCount(tier, victoryCount);
  }, [tier, victoryCount]);

  // 分数从 0 数上来(减少动态效果时直接给最终分)
  const [animatedScore, setAnimatedScore] = useState(() => (prefersReducedMotion() ? score : 0));
  useEffect(() => {
    // 减少动态效果: 初始值就是最终分,不用数
    if (prefersReducedMotion()) return;
    const duration = 1200;
    const delay = 550;
    const start = performance.now() + delay;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - start) / duration));
      const eased = 1 - Math.pow(1 - p, 3);
      setAnimatedScore(Math.round(score * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const safety = setTimeout(() => setAnimatedScore(score), delay + duration + 400);
    return () => { cancelAnimationFrame(raf); clearTimeout(safety); };
  }, [score]);

  // ---- 防误触 ----
  const { markShown, isAccidentalTap } = useAccidentalTapGuard(350);
  const mountedAt = useRef(0);
  useEffect(() => { mountedAt.current = Date.now(); markShown(); }, [markShown]);
  const tooEarly = useCallback(
    () => Date.now() - mountedAt.current < MOUNT_GUARD_MS || isAccidentalTap(),
    [isAccidentalTap],
  );

  // ---- 成绩条有多高: 宠物站在它上面(圆盘比它低的时候) ----
  const stageRef = useRef<HTMLElement>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [certH, setCertH] = useState(0);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setCertH(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [passed]);

  // ---- 全屏拍照 ----
  const [photo, setPhoto] = useState(false);
  const photoRef = useRef(false);
  useEffect(() => { photoRef.current = photo; }, [photo]);
  const photoAt = useRef(0);
  const enteredFullscreen = useRef(false);
  const tapLayerRef = useRef<HTMLButtonElement>(null);
  const photoBtnRef = useRef<HTMLButtonElement>(null);

  const exitPhoto = useCallback(() => {
    if (!photoRef.current) return;
    if (Date.now() - photoAt.current < 450) return; // 进拍照那一下别直接把自己点回去
    setPhoto(false);
    if (enteredFullscreen.current && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    enteredFullscreen.current = false;
    requestAnimationFrame(() => photoBtnRef.current?.focus());
  }, []);

  const enterPhoto = useCallback(() => {
    if (tooEarly()) return;
    photoAt.current = Date.now();
    setPhoto(true);
    // 能真全屏就把地址栏也藏掉(iPhone 不支持网页全屏,舞台铺满窗口也够拍)
    const root = document.documentElement;
    if (!document.fullscreenElement && typeof root.requestFullscreen === 'function') {
      root.requestFullscreen().then(() => { enteredFullscreen.current = true; }).catch(() => {});
    }
  }, [tooEarly]);

  useEffect(() => {
    if (photo) requestAnimationFrame(() => tapLayerRef.current?.focus({ preventScroll: true }));
  }, [photo]);

  // 用浏览器自己的方式退出全屏(Esc / F11)时也回到成绩页
  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement && enteredFullscreen.current && photoRef.current) {
        enteredFullscreen.current = false;
        photoAt.current = 0;
        exitPhoto();
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, [exitPhoto]);

  // 离开这一页时还在全屏就退出来(不然下一页也是全屏)
  useEffect(() => () => {
    if (enteredFullscreen.current && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, []);

  // ---- 保存成绩图 ----
  const [sharing, setSharing] = useState(false);
  const sharingRef = useRef(false);
  useEffect(() => { sharingRef.current = sharing; }, [sharing]);
  const openShare = useCallback(() => {
    if (tooEarly()) return;
    setSharing(true);
  }, [tooEarly]);
  const closeShare = useCallback(() => setSharing(false), []);

  // ---- 文案 ----
  const wrongCount = wrongAnswers.length;
  const groupNo = info.groupNo;
  const clearLine = info.isReview
    ? '◆ 复习 · 过关检测 ◆'
    : `◆ ${groupNo ? `第 ${groupNo} 组 · ` : ''}过关检测 ◆`;
  const title = tier === 'perfect' ? '满分通关!' : tier === 'great' ? '过关了!' : '再来一次';
  const sub = tier === 'perfect'
    ? `${totalQuestions} 个词一个没错`
    : tier === 'great'
      ? (score > passLine ? `比过关线多了 ${score - passLine} 分` : '正好踩在过关线上')
      : (pet ? `${pet.name}陪你把这 ${wrongCount} 个词弄会` : `把这 ${wrongCount} 个词弄会就过了`);
  const rankText = tier === 'perfect'
    ? `⊹ ${learnerTitle} · 第 ${victoryCount} 次满分`
    : tier === 'great' ? `⊹ ${learnerTitle} · 第 ${victoryCount} 次过关` : `⊹ ${learnerTitle}`;
  const chipText = `飞鹰AI英语${info.orgName ? ` · ${info.orgName}` : ''}`;
  // 成绩条: 机构在第一行;班级跟在名字后面(第一行是窄的一栏,机构 + 班级挤在一起会被截掉)。没有名字时班级也放第一行
  const brandLine = (info.childName ? info.orgName : [info.orgName, info.className].filter(Boolean).join(' · ')) || '飞鹰AI英语';
  const imageBrandLine = [info.orgName, info.className].filter(Boolean).join(' · ') || '飞鹰AI英语';
  const stamp = tier === 'perfect' ? '满分' : '过关';
  const stampSmall = tier === 'perfect' ? '一个没错' : `过关线 ${passLine}`;
  const timeText = fmtTime(elapsedSeconds);
  const streak = info.streakDays && info.streakDays >= 2 ? info.streakDays : null;

  const passLabel = info.isLast === true
    ? '去快速复习一遍'
    : info.isLast === false && groupNo ? `接着学第 ${groupNo + 1} 组` : '继续下一组';

  const certAria = [
    '成绩条',
    info.childName,
    [info.orgName, info.className].filter(Boolean).join(' '),
    info.what,
    `${score} 分${tier === 'perfect' ? '满分' : '过关'}`,
    `答对 ${correctCount}/${totalQuestions}`,
    `用时 ${timeText}`,
    streak ? `连着学 ${streak} 天` : '',
    info.dateText,
  ].filter(Boolean).join(',');

  const draw = useCallback((canvas: HTMLCanvasElement) => {
    const facts = [
      { v: `${correctCount}/${totalQuestions}`, k: '答对' },
      { v: timeText, k: '用时' },
      ...(streak ? [{ v: String(streak), k: '天连着学' }] : []),
    ];
    const data: VictoryCertImage = {
      tone: tier === 'perfect' ? 'great' : 'good',
      scene: sceneUrl(scene, false),
      pet: petImage,
      petLabel,
      chip: chipText,
      clearLine,
      title,
      sub,
      brandLine: imageBrandLine,
      name: info.childName,
      what: info.what,
      score,
      stamp,
      stampSmall,
      facts,
      date: info.dateText,
    };
    return drawVictoryCert(canvas, data);
  }, [tier, scene, petImage, petLabel, chipText, clearLine, title, sub, imageBrandLine, info.childName, info.what, info.dateText,
    score, stamp, stampSmall, correctCount, totalQuestions, timeText, streak]);

  const shareText = [
    `${info.childName ? `${info.childName} ` : ''}${info.what} 过关检测`,
    `${score} 分(${tier === 'perfect' ? '满分' : `过关线 ${passLine}`}),答对 ${correctCount}/${totalQuestions},用时 ${timeText}`
      + (streak ? `,已经连着学了 ${streak} 天` : ''),
    `${info.dateText}${info.orgName ? ` · ${info.orgName}` : ''}`,
  ].join('\n');
  const fileName = `${[info.childName, info.unitName || '分类记忆', groupNo ? `第${groupNo}组` : '', `${score}分`].filter(Boolean).join('-')}.jpg`;
  const altText = `成绩图: ${info.childName || ''}${info.what},${score} 分,答对 ${correctCount}/${totalQuestions}。长按可保存`;

  // ---- 按钮 ----
  const doPass = useCallback(() => { if (!tooEarly()) onPass(); }, [tooEarly, onPass]);
  const doRetry = useCallback(() => { if (!tooEarly()) onRetry(); }, [tooEarly, onRetry]);
  const doRelearn = useCallback(() => { if (!tooEarly()) onRelearn(); }, [tooEarly, onRelearn]);
  const doClose = passed ? doPass : doRelearn;

  // 物理键盘: 回车 = 主按钮(过了继续 / 没过再测一次),S = 保存成绩图,拍照时 Esc / 回车 / 空格回来
  const keyRef = useRef({ passed, doPass, doRetry, openShare, exitPhoto });
  useEffect(() => { keyRef.current = { passed, doPass, doRetry, openShare, exitPhoto }; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (sharingRef.current) return; // 弹层自己管 Esc
      const k = keyRef.current;
      if (photoRef.current) {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          k.exitPhoto();
        }
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'Enter') {
        if (t?.closest?.('button, a')) return; // 焦点在按钮上时让按钮自己响应,不重复触发
        e.preventDefault();
        if (k.passed) k.doPass(); else k.doRetry();
      } else if ((e.key === 's' || e.key === 'S') && k.passed) {
        e.preventDefault();
        k.openShare();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- 错词回顾 ----
  const { playAudio } = useAudio();
  const [showAllWrong, setShowAllWrong] = useState(false);
  const shownWrong = showAllWrong ? wrongAnswers : wrongAnswers.slice(0, WRONG_PREVIEW);

  const stageStyle = useMemo(() => ({
    '--p': String(landscape ? platW : platM),
    '--ar': String(landscape ? ASPECT.w : ASPECT.m),
    '--certh': `${certH ? certH + 12 + 10 : 0}px`,
  }) as React.CSSProperties, [landscape, platM, platW, certH]);

  return (
    <div className={`eh-root eh-rs ${photo ? 'eh-rs-photo' : ''}`}>
      <div className="eh-rs-wrap">
        <section
          ref={stageRef}
          className={`eh-rs-stage eh-rs-${tier}`}
          style={stageStyle}
          aria-label={passed ? '过关成绩' : '这次没过关'}
        >
          <div className="eh-rs-bg" style={{ backgroundImage: `url(${bgUrl})` }} aria-hidden="true" />

          <div className="eh-rs-top">
            <span className="eh-rs-brandchip">
              <span className="eh-brand-mark" aria-hidden="true" />
              <span>{chipText}</span>
            </span>
            <button type="button" className="eh-icon-btn eh-rs-close" onClick={doClose} aria-label="关闭">
              <EhIcon name="close" />
            </button>
          </div>

          <div className="eh-rs-title">
            <p className="eh-rs-clear">{clearLine}</p>
            <IntroTitle text={title} intro={intro} />
            <p className="eh-rs-sub">{sub}</p>
            <span className="eh-rs-rank">{rankText}</span>
          </div>

          {/* 舞台上的主角: 学生自己的宠物(最终进化形态)。没养宠物时这块不画,舞台照样成立 */}
          {petImage && (
            <div className="eh-rs-pet">
              <span className="eh-rs-glow" aria-hidden="true" />
              <span className="eh-rs-shadow" aria-hidden="true" />
              <img
                src={petImage}
                alt={`${info.childName ? `${info.childName}的` : ''}宠物${pet?.name || ''}`}
                decoding="async"
                draggable={false}
                className={petFinal?.isGem ? 'eh-rs-gem' : undefined}
              />
              <span className="eh-rs-plate">{petLabel}</span>
            </div>
          )}

          {passed ? (
            <div ref={boxRef} className={`eh-cert eh-rs-cert ${tier === 'perfect' ? 'eh-great' : 'eh-good'}`} role="img" aria-label={certAria}>
              <div className="eh-rs-certmain" aria-hidden="true">
                <div className="eh-brandrow">
                  <span className="eh-brand-mark" />
                  <span>{brandLine}</span>
                </div>
                {info.childName && (
                  <div className="eh-who"><b>{info.childName}</b>{info.className && <span>{info.className}</span>}</div>
                )}
                <div className="eh-what">{info.what}</div>
              </div>
              <div className="eh-scorebox" aria-hidden="true">
                <div className="eh-score">{animatedScore}<small>分</small></div>
                <div className="eh-stamp">{stamp}<small>{stampSmall}</small></div>
              </div>
              <div className="eh-rs-line" aria-hidden="true">
                <span><b>{correctCount}/{totalQuestions}</b>答对</span>
                <span><b>{timeText}</b>用时</span>
                {streak && <span><b>{streak}</b>天连着学</span>}
                <span className="eh-rs-date">{info.dateText}</span>
              </div>
            </div>
          ) : (
            <div ref={boxRef} className="eh-rs-retrybox">
              <div className="eh-rs-big">{animatedScore}<small>分</small></div>
              <p>
                过关线 {passLine} 分,还差 {passLine - score} 分
                {wrongCount > 0 && ` · 错的 ${wrongCount} 个词先看一眼`}
              </p>
            </div>
          )}

          {photo && (
            <>
              <button
                ref={tapLayerRef}
                type="button"
                className="eh-rs-phototap"
                onClick={exitPhoto}
                aria-label="拍好了,回到成绩页"
              />
              <p className="eh-rs-photohint" aria-live="polite"><span>拍好了点一下屏幕回去</span></p>
            </>
          )}
        </section>

        <div className="eh-rs-body">
          {passed && (
            <div className="eh-rs-share">
              <button type="button" className="eh-btn eh-btn-primary eh-lg" onClick={openShare}>
                保存成绩图,发给家长
                <span className="eh-kbd eh-hide-m" aria-hidden="true">S</span>
              </button>
              <button
                ref={photoBtnRef}
                type="button"
                className="eh-btn eh-btn-ghost eh-lg"
                onClick={enterPhoto}
                aria-label="全屏显示成绩,方便拍照"
              >
                全屏拍照
              </button>
            </div>
          )}

          {passed && (
            <p className="eh-rs-sharetip eh-hide-m">截个屏就能发;「全屏拍照」会把按钮都藏起来,方便用另一台手机拍</p>
          )}

          {passed ? (
            <button type="button" className="eh-btn eh-btn-green eh-lg eh-block" onClick={doPass}>
              {passLabel}
              <span className="eh-kbd eh-hide-m" aria-hidden="true">↵</span>
            </button>
          ) : (
            <div className="eh-rs-retrygrid">
              <button type="button" className="eh-btn eh-btn-ghost eh-lg" onClick={doRelearn}>重学本组</button>
              <button type="button" className="eh-btn eh-btn-sky eh-lg" onClick={doRetry}>
                再测一次
                <span className="eh-kbd eh-hide-m" aria-hidden="true">↵</span>
              </button>
            </div>
          )}

          {wrongCount > 0 && (
            <section className="eh-card eh-rs-wrongs" aria-labelledby="eh-rs-wrong-title">
              <div className="eh-row eh-between" style={{ padding: '12px 14px 4px' }}>
                <h2 id="eh-rs-wrong-title" className="eh-h2">这几个再看一眼</h2>
                <span className="eh-chip">{wrongCount} 个</span>
              </div>
              {shownWrong.map(w => {
                // 每个错词都把英文和中文摆在一起: 英文(彩色音节)+ 音标,下面一行「词性 中文」,再下面是他这次答的
                const hasMeaning = !!(w.meaning || w.pos);
                const sameAsWord = w.correctAnswer.trim().toLowerCase() === w.word.trim().toLowerCase();
                const verb = w.qtype === 'en_to_cn' || w.qtype === 'cn_to_en' ? '你选了 ' : w.qtype ? '你写的 ' : sameAsWord ? '你写的 ' : '你答 ';
                return (
                  <div key={w.id} className="eh-rs-wl">
                    <button
                      type="button"
                      className="eh-speak eh-sm"
                      aria-label={`听 ${w.word}`}
                      onClick={() => { void playAudio(w.word, undefined, w.wordId); }}
                    >
                      <EhIcon name="speaker" />
                    </button>
                    <div className="eh-grow">
                      <div className="eh-rs-wtop">
                        <span className="eh-word eh-rs-wword">
                          <ColoredWord word={w.word} syllables={w.syllables} />
                        </span>
                        <EhIpaLine phonetic={w.phonetic} className="eh-rs-wipa" />
                      </div>
                      {hasMeaning ? (
                        <div className="eh-rs-wmean">
                          {w.pos && <span className="eh-rs-wpos">{w.pos}</span>}
                          {w.meaning}
                        </div>
                      ) : !sameAsWord && (
                        <div className="eh-rs-wmean">{w.correctAnswer}</div>
                      )}
                      <div className="eh-rs-yours">
                        {w.userAnswer
                          ? <>{verb}<span className="eh-strike">{w.userAnswer}</span></>
                          : '这题没答'}
                      </div>
                    </div>
                  </div>
                );
              })}
              {wrongCount > WRONG_PREVIEW && (
                <div className="eh-rs-more">
                  <button
                    type="button"
                    className="eh-btn eh-btn-text eh-sm"
                    aria-expanded={showAllWrong}
                    onClick={() => setShowAllWrong(v => !v)}
                  >
                    {showAllWrong ? '收起' : `看全部 ${wrongCount} 个`}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {photo && (
        <button type="button" className="eh-btn eh-btn-white eh-sm eh-rs-photoback" onClick={exitPhoto}>
          回去
        </button>
      )}

      {sharing && (
        <ShareImageDialog
          title="成绩图"
          draw={draw}
          text={shareText}
          fileName={fileName}
          altText={altText}
          onClose={closeShare}
        />
      )}
    </div>
  );
}
