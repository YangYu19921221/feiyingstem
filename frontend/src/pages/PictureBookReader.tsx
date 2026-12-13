/**
 * 绘本阅读页(2026-12-10)。一页 = 一张图(服务器用 image2.6 按这一页的文字画,图里没有字)+ 老师写的一句或几句英文。
 * 规则真源 backend/app/services/picture_book.py。
 * - **读到哪里哪里亮**(像点读绘本): 一句一句读,正在读的那句整块亮、句子里读到的词再亮一层;读过的词变绿。
 *   声音和每个词的时间来自 /pronunciation/read-along(useReadAlong);拿不到时间就照常读、不亮
 * - 点任何一句就从那句读;「听这一页」从头读这一页;「自动翻页」开着时一页读完自己翻下一页(按账号记在本机)
 * - 还没画好的页写「小鹰正在画这一页」,每 6 秒问一次;画不出来 / 不配图的页只有字
 * - 翻页: 按钮、← →、手机左右滑;空格 = 听这一页;Esc 退出。读到哪一页按账号记在本机
 * - 学生 /student/picture-books/:bookId;老师预览 /teacher/picture-books/:bookId/read(同一个页面)
 * - 不写学习记录、不算分。录音跟读打分以后再做
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { pictureBookApi, type PictureBook, type PictureBookPage } from '../api/pictureBook';
import { useAudio } from '../hooks/useAudio';
import EhIcon from '../components/eh/EhIcon';
import PracticeStage from '../components/practice/PracticeStage';
import PracticeStatus from '../components/practice/PracticeStatus';
import { getErrorMessage } from '../utils/errorMessage';
import { markRanges, useReadAlong, type ReadMark } from '../components/picturebook/useReadAlong';
import '../styles/pages/picture-book.css';

const POLL_MS = 6000;
const SWIPE_PX = 50;
const NEXT_PAGE_MS = 900;

function userId(): string {
  try {
    return String(JSON.parse(localStorage.getItem('user') || '{}')?.id ?? '0');
  } catch {
    return '0';
  }
}

/** 一句英文: 正在读的词亮、读过的词变绿 */
function LitSentence({ text, marks, at }: { text: string; marks: ReadMark[]; at: number }) {
  if (!marks.length) return <>{text}</>;
  const ranges = markRanges(text, marks);
  const pieces = [];
  let pos = 0;
  for (const r of ranges) {
    if (r.start > pos) pieces.push(text.slice(pos, r.start));
    const cls = r.i < at ? 'eh-pb-said' : r.i === at ? 'eh-pb-now' : undefined;
    pieces.push(<span key={r.start} className={cls}>{text.slice(r.start, r.end)}</span>);
    pos = r.end;
  }
  if (pos < text.length) pieces.push(text.slice(pos));
  return <>{pieces}</>;
}

function PageArt({ page }: { page: PictureBookPage }) {
  const [broken, setBroken] = useState(false);
  if (page.art_state === 'ok' && page.image_url && !broken) {
    return (
      <div className="eh-pb-art">
        <img src={page.image_url} alt="这一页的插图" draggable={false} onError={() => setBroken(true)} />
      </div>
    );
  }
  if (page.art_state === 'drawing') {
    return (
      <div className="eh-pb-art eh-pb-art-wait" role="status">
        <span className="eh-pb-brush" aria-hidden>🖌️</span>
        <p className="eh-pb-wait-t">小鹰正在画这一页</p>
        <p className="eh-t-xs eh-muted">一般一两分钟,画好了自己出来。先读下面的句子吧</p>
      </div>
    );
  }
  return null;     // 画不出来 / 不配图 / 关着: 这一页只有字
}

export default function PictureBookReader({ asTeacher = false }: { asTeacher?: boolean }) {
  const { bookId } = useParams<{ bookId: string }>();
  const id = Number(bookId);
  const navigate = useNavigate();
  const { stopAudio } = useAudio();
  const reader = useReadAlong(stopAudio);
  const { play: readLine, stop: stopReading, reset: resetReading } = reader;

  const uid = userId();
  const posKey = `eh_picbook_pos_${uid}_${id}`;
  const autoKey = `eh_picbook_auto_${uid}`;
  const [book, setBook] = useState<PictureBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [idx, setIdx] = useState(() => Math.max(0, Number(localStorage.getItem(posKey) || 0) || 0));
  const [done, setDone] = useState(false);
  const [showCn, setShowCn] = useState(() => localStorage.getItem('eh_picbook_cn') === '1');
  const [auto, setAuto] = useState(() => localStorage.getItem(autoKey) !== '0');
  const autoRef = useRef(auto);
  /** 正在读这一页第几句(-1 没在读) */
  const [lineAt, setLineAt] = useState(-1);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const loadSeq = useRef(0);
  const runSeq = useRef(0);

  const load = useCallback((quiet = false) => {
    const seq = ++loadSeq.current;
    (asTeacher ? pictureBookApi.teacher(id) : pictureBookApi.student(id))
      .then((b) => {
        if (seq !== loadSeq.current) return;
        setBook(b);
        setError(null);
        setIdx((i) => Math.min(i, Math.max(0, b.pages.length - 1)));
      })
      .catch((e) => {
        if (seq !== loadSeq.current || quiet) return;   // 轮询失败不打扰,下一轮再问
        setError(getErrorMessage(e, '绘本没取到'));
      });
  }, [asTeacher, id]);

  useEffect(() => { load(); }, [load]);

  const drawing = book?.drawing ?? 0;
  useEffect(() => {
    if (!drawing) return;
    const t = window.setInterval(() => { if (!document.hidden) load(true); }, POLL_MS);
    return () => window.clearInterval(t);
  }, [drawing, load]);

  const pages = useMemo(() => book?.pages ?? [], [book]);
  const page = pages[idx] as PictureBookPage | undefined;
  useEffect(() => { localStorage.setItem(posKey, String(idx)); }, [posKey, idx]);

  const stopAll = useCallback(() => {
    runSeq.current++;
    stopReading();
    stopAudio();
    setLineAt(-1);
  }, [stopReading, stopAudio]);

  const go = useCallback((d: number) => {
    if (!pages.length) return;
    stopAll();
    if (d > 0 && idx >= pages.length - 1) { setDone(true); return; }
    setIdx((i) => Math.min(pages.length - 1, Math.max(0, i + d)));
  }, [idx, pages.length, stopAll]);

  /** 从第 from 句读到这一页最后一句;读完且开着自动翻页就翻下一页 */
  const readFrom = useCallback(async (from: number, wholePage: boolean) => {
    if (!page) return;
    const run = ++runSeq.current;
    for (let i = from; i < page.lines.length; i++) {
      if (run !== runSeq.current) return;
      setLineAt(i);
      const text = page.lines[i].en;
      const r = await readLine(text, true);
      if (run !== runSeq.current || r === 'stale') return;
      if (r === 'blocked') { setLineAt(-1); return; }   // 浏览器拦了自动播放: 停在这,孩子点「听这一页」
    }
    if (run !== runSeq.current) return;
    setLineAt(-1);
    if (wholePage && autoRef.current) {
      await new Promise((r) => window.setTimeout(r, NEXT_PAGE_MS));
      if (run === runSeq.current && autoRef.current) go(1);
    }
  }, [page, readLine, go]);

  // 翻到新的一页自动从头读(浏览器拦了自动播放时,孩子点一下「听这一页」)
  const pageId = page?.id;
  useEffect(() => {
    if (pageId == null || done) return;
    resetReading();
    setLineAt(-1);
    // 进页后的延迟播放不能抢走学生已经点选的句子。
    const run = runSeq.current;
    const t = window.setTimeout(() => {
      if (run === runSeq.current) void readFrom(0, true);
    }, 400);
    return () => { window.clearTimeout(t); runSeq.current++; };
    // 只在换页时读,图片画好刷新数据不重读
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, done]);

  useEffect(() => () => { runSeq.current++; stopAudio(); }, [stopAudio]);

  // 下一页的图先取回来
  useEffect(() => {
    const next = pages[idx + 1];
    if (next?.image_url) {
      const img = new Image();
      img.src = next.image_url;
    }
  }, [pages, idx]);

  const restart = () => { setDone(false); setIdx(0); };
  const exit = () => {
    stopAll();
    if (window.history.length > 1) navigate(-1);
    else navigate(asTeacher ? '/teacher/picture-books' : '/student/picture-book');
  };
  const toggleCn = () => setShowCn((v) => { localStorage.setItem('eh_picbook_cn', v ? '0' : '1'); return !v; });
  const toggleAuto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const checked = event.currentTarget.checked;
    autoRef.current = checked;
    setAuto(checked);
    localStorage.setItem(autoKey, checked ? '1' : '0');
  };

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(t.clientY - s.y) * 1.5) go(dx < 0 ? 1 : -1);
  };

  const where = book ? `${book.title} · 绘本` : '绘本';

  if (error) {
    return (
      <PracticeStatus kind="error" where={where} title="绘本没打开" message={error}
        onRetry={() => { setError(null); load(); }} onBack={exit} backText="返回" />
    );
  }
  if (!book) return <PracticeStatus kind="loading" where={where} loadingText="正在打开绘本…" onBack={exit} />;
  if (!pages.length) {
    return <PracticeStatus kind="empty" where={where} title="这本绘本还没有页" message="老师写好了就能看。" onBack={exit} backText="返回" />;
  }

  if (done) {
    return (
      <PracticeStage where={where} onExit={exit}
        dock={(
          <>
            <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={restart}>从头再读一遍</button>
            <button type="button" className="eh-btn eh-btn-text eh-block" onClick={exit}>{asTeacher ? '回去改' : '回去'}</button>
          </>
        )}
      >
        <article className="eh-qcard eh-pb-done eh-fade" role="status">
          <img src="/eh/art/result-great.webp" alt="" />
          <h1 className="eh-h1">这本绘本读完了!</h1>
          <p className="eh-t-sm eh-muted">一共 {pages.length} 页。想再看哪一页,点下面的页码。</p>
          <div className="eh-pb-done-words">
            {pages.map((p, i) => (
              <button key={p.id} type="button" className="eh-chip eh-sky eh-pb-done-w" onClick={() => { setDone(false); setIdx(i); }}>
                第 {i + 1} 页
              </button>
            ))}
          </div>
        </article>
      </PracticeStage>
    );
  }

  if (!page) return null;
  const last = idx >= pages.length - 1;
  const rs = reader.state;
  const hasZh = page.lines.some((l) => l.zh);
  const reading = lineAt >= 0;

  return (
    <PracticeStage
      where={where}
      count={<span className="eh-num">{idx + 1}/{pages.length}</span>}
      right={hasZh ? (
        <button type="button" className={`eh-btn eh-btn-ghost eh-sm eh-pb-cn ${showCn ? 'eh-pb-cn-on' : ''}`} onClick={toggleCn} aria-pressed={showCn}>
          {showCn ? '藏起译文' : '显示译文'}
        </button>
      ) : undefined}
      taskStrip={asTeacher ? <span>老师预览: 学生看到的就是这样;图还没画好的页,打开后会先画</span> : undefined}
      onExit={exit}
      dock={(
        <>
          <div className="eh-pb-dock">
            <button type="button" className="eh-btn eh-btn-ghost eh-pb-nav" data-key="arrowleft" onClick={() => go(-1)} disabled={idx === 0} aria-label="上一页">
              <span className="eh-pb-arrow eh-pb-arrow-l" aria-hidden><EhIcon name="chevron" /></span>
              <span className="eh-hide-m">上一页</span>
            </button>
            <button type="button" className={`eh-btn eh-btn-sky eh-lg eh-pb-listen ${reading ? 'eh-pb-playing' : ''}`} data-key="space"
              onClick={() => (reading ? stopAll() : readFrom(0, true))}>
              <EhIcon name="speaker" /> {reading ? '停一下' : '听这一页'}
            </button>
            <button type="button" className="eh-btn eh-btn-primary eh-pb-nav" data-key="arrowright enter" onClick={() => go(1)} aria-label={last ? '读完了' : '下一页'}>
              <span className="eh-hide-m">{last ? '读完了' : '下一页'}</span>
              <span className="eh-pb-arrow" aria-hidden><EhIcon name="chevron" /></span>
            </button>
          </div>
          <label className="eh-pb-auto">
            <input type="checkbox" checked={auto} onChange={toggleAuto} /> 读完这一页自动翻下一页
          </label>
        </>
      )}
    >
      <article className={`eh-qcard eh-pb-page ${page.art_state === 'ok' || page.art_state === 'drawing' ? '' : 'eh-pb-textonly'}`}
        key={page.id} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <PageArt page={page} />
        <div className="eh-pb-lines" lang="en">
          {page.lines.map((ln, i) => {
            const lit = i === lineAt;
            const marks = lit && rs?.text === ln.en ? rs.marks : [];
            const at = lit && rs?.text === ln.en ? rs.at : -1;
            return (
              <button key={i} type="button" className={`eh-pb-line ${lit ? 'eh-pb-line-on' : ''}`}
                onClick={() => readFrom(i, false)} aria-label={`读这一句: ${ln.en}`}>
                <span className="eh-pb-en eh-word"><LitSentence text={ln.en} marks={marks} at={at} /></span>
                {showCn && ln.zh && <span className="eh-pb-zh" lang="zh">{ln.zh}</span>}
              </button>
            );
          })}
        </div>
      </article>
      <div className="eh-pb-dots" aria-hidden>
        {pages.length <= 24
          ? pages.map((p, i) => <i key={p.id} className={i === idx ? 'eh-on' : i < idx ? 'eh-seen' : undefined} />)
          : <span className="eh-t-xs eh-muted">← → 翻页,空格听这一页</span>}
      </div>
    </PracticeStage>
  );
}
