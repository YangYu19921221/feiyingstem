/**
 * 学生端 - 课件阅览器(能看不能下)
 *
 * ## 防护分层(先说实话:截屏和手机拍照防不住,任何方案都防不住)
 * 1. 服务端保证原文件没有任何可访问 URL,拿到的每张图都烧了本人姓名+ID+时间;
 * 2. 图走 blob 加载 —— **不给 <img src> 直链**,否则复制链接就能分享给校外;
 * 3. 禁右键/禁拖拽/禁选中/禁长按菜单,`@media print` 整页遮黑;
 * 4. 离开页面立刻 revokeObjectURL,不在设备上留缓存。
 *
 * 真正的抓手是第 1 条:传出去一眼看得出是谁传的。
 *
 * 2026-12 新设计(原型 screens/modules/live-watch.html 的「课件」): 深色看片台,一页一页看;
 * 手机上讲义小字看不清,加了放大(放大后能拖着看,Esc 先缩回再返回;键盘 + / - 放大缩小,左右键翻页)。
 * 放大只是把同一张图在页面里放大显示,不多取图、不改水印。
 * 打印遮黑那段 <style> 必须留在组件里: 写进页面 css 文件的话,样式表会一直挂着,别的页面也打印不了。
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { studentLiveApi, fetchMaterialPage, type StudentMaterial } from '../api/live';
import EhIcon from '../components/eh/EhIcon';
import '../styles/pages/live.css';

export default function StudentMaterialViewer() {
  const { materialId } = useParams<{ materialId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const mid = Number(materialId);

  const [material, setMaterial] = useState<StudentMaterial | null>(null);
  const [page, setPage] = useState(1);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 放大看(只改显示大小)
  const [zoomed, setZoomed] = useState(false);
  const [zoomW, setZoomW] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  // 放大 = 按现在看到的宽度放大一倍(竖版讲义和横版幻灯片都一样好用)
  const zoomIn = useCallback(() => {
    const w = imgRef.current?.getBoundingClientRect().width || stageRef.current?.clientWidth || 600;
    setZoomW(Math.round(w * 2));
    setZoomed(true);
  }, []);

  // 已创建的 objectURL 全部记下来,卸载时统一释放。
  // 不释放的话翻几十页能吃掉几百 MB —— 每页都是解码后的位图
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    const sessionId = searchParams.get('session');
    studentLiveApi
      .listMaterials(sessionId ? Number(sessionId) : undefined)
      .then((list) => {
        const found = list.find((m) => m.id === mid);
        if (!found) {
          setError('课件不存在或还没开放');
          return;
        }
        setMaterial(found);
      })
      .catch(() => setError('加载课件信息失败'));
  }, [mid, searchParams]);

  const loadPage = useCallback(async (n: number) => {
    setLoading(true);
    setError(null);
    try {
      const url = await fetchMaterialPage(mid, n);
      urlsRef.current.push(url);
      setImgUrl(url);
    } catch {
      setError('这一页加载失败,请重试');
    } finally {
      setLoading(false);
    }
  }, [mid]);

  useEffect(() => {
    if (material) loadPage(page);
  }, [material, page, loadPage]);

  // 卸载时释放全部 blob
  useEffect(() => {
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];
    };
  }, []);

  // 翻页后放大着的话回到这一页的左上角
  useEffect(() => {
    if (zoomed && stageRef.current) stageRef.current.scrollTo({ left: 0, top: 0 });
  }, [page, zoomed]);

  // 键盘翻页(PC 大屏)。输入框内不劫持
  // + / - 放大缩小;Esc 放大时先缩回,没放大时返回
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const total = material?.page_count || 1;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        setPage((p) => Math.min(total, p + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        setPage((p) => Math.max(1, p - 1));
      } else if (e.key === '+' || e.key === '=') {
        if (!zoomed) zoomIn();
      } else if (e.key === '-') {
        setZoomed(false);
      } else if (e.key === 'Escape' && !e.repeat) {
        if (zoomed) setZoomed(false);
        else navigate(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [material?.page_count, zoomed, navigate, zoomIn]);

  // 放大后用鼠标按住拖着看(手指本来就能直接滑)
  const drag = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!zoomed || e.pointerType !== 'mouse' || !stageRef.current) return;
    drag.current = { x: e.clientX, y: e.clientY, l: stageRef.current.scrollLeft, t: stageRef.current.scrollTop };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !stageRef.current) return;
    stageRef.current.scrollLeft = d.l - (e.clientX - d.x);
    stageRef.current.scrollTop = d.t - (e.clientY - d.y);
  };
  const endDrag = () => { drag.current = null; };

  const total = material?.page_count || 1;
  const block = (e: React.SyntheticEvent) => e.preventDefault();
  // 课件本身没取到(不存在 / 没开放 / 网断了)时 loading 还停在 true,也要把原因摆出来,别一直转圈
  const showError = !!error && (!loading || !material);

  return (
    <div className="eh-root eh-lv-mv">
      {/* 打印时整页遮黑 —— Ctrl+P 存 PDF 这条路堵掉 */}
      <style>{`
        @media print {
          body { display: none !important; }
        }
        .no-copy {
          -webkit-user-select: none; user-select: none;
          -webkit-touch-callout: none;
        }
      `}</style>

      {/* 顶栏 */}
      <header className="eh-lv-top">
        <div className="eh-lv-top-in">
          {zoomed ? (
            <button type="button" onClick={() => setZoomed(false)} className="eh-icon-btn eh-lv-on-dark" aria-label="缩回适合屏幕">
              <EhIcon name="back" />
            </button>
          ) : (
            <button type="button" onClick={() => navigate(-1)} className="eh-icon-btn eh-lv-on-dark" aria-label="返回">
              <EhIcon name="back" />
            </button>
          )}
          <div className="eh-grow">
            <h1 className="eh-lv-top-t eh-trunc">{material?.title || '课件'}</h1>
            <p className="eh-lv-top-sub">
              {material || !showError ? (
                <>第 <span className="eh-num">{page}</span> / <span className="eh-num">{total}</span> 页 · 仅供本人在线查看</>
              ) : '这份课件现在打不开'}
            </p>
          </div>
        </div>
      </header>

      {/* 画面 */}
      <div
        ref={stageRef}
        className={`eh-lv-mv-stage ${zoomed ? 'eh-zoomed' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          className="no-copy eh-lv-sheet"
          style={zoomed && zoomW ? { width: zoomW } : undefined}
          onContextMenu={block}
          onDragStart={block}
        >
          {loading && !showError && (
            <div className="eh-lv-sheet-ph" aria-busy="true">
              <div className="eh-skel eh-lv-sheet-skel" />
              <p>正在取第 {page} 页…</p>
            </div>
          )}

          {showError && (
            <div className="eh-lv-sheet-ph" role="alert">
              <img src="/eh/art/error.webp" alt="" className="eh-lv-sheet-art" />
              <div className="eh-h2">{error}</div>
              <p>{material ? '多半是网络慢了一下,再试一次就好。' : '回线上课堂看看老师开放的课件。'}</p>
              {material ? (
                <button type="button" onClick={() => loadPage(page)} className="eh-btn eh-btn-primary">
                  再试一次
                </button>
              ) : (
                <button type="button" onClick={() => navigate(-1)} className="eh-btn eh-btn-primary">
                  返回
                </button>
              )}
            </div>
          )}

          {!loading && !error && imgUrl && (
            <img
              key={`${mid}-${page}`}
              ref={imgRef}
              src={imgUrl}
              alt={`${material?.title || '课件'} 第 ${page} 页`}
              className="eh-lv-sheet-img eh-fade"
              draggable={false}
              onContextMenu={block}
            />
          )}
        </div>
      </div>

      <p className="eh-lv-mv-tip">页面已标记你的身份信息,请勿外传</p>

      {/* 底部翻页条(课件打不开时没有可翻的页,整条不显示) */}
      {(material || !showError) && (
        <div className="eh-lv-mvbar">
          <div className="eh-lv-mvbar-in">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="eh-btn eh-btn-white eh-lv-flip"
            >
              上一页
            </button>
            <span className="eh-num eh-lv-mv-no" aria-live="polite">{page} / {total}</span>
            <button
              type="button"
              disabled={page >= total}
              onClick={() => setPage((p) => Math.min(total, p + 1))}
              className="eh-btn eh-btn-white eh-lv-flip"
            >
              下一页
            </button>
            <div className="eh-lv-zoom">
              <button
                type="button"
                className="eh-icon-btn eh-lv-zoom-btn"
                onClick={() => setZoomed(false)}
                disabled={!zoomed}
                aria-label="缩小(-)"
              >−</button>
              <button
                type="button"
                className="eh-icon-btn eh-lv-zoom-btn"
                onClick={zoomIn}
                disabled={zoomed || !imgUrl}
                aria-label="放大(+)"
              >+</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
