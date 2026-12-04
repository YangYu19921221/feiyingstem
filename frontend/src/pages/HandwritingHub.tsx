/**
 * 纸笔听写入口页: 选书 → 选单元 → 手写听写 / 打印默写纸
 * (2026-12 新设计「折纸课桌」,原型 screens/learn/handwriting.html)
 *
 * - 只列分到自己名下的书(owned),口径与首页书架一致;超过 6 本给搜索、先放 6 本
 * - 选了书: 电脑上左边一列书(换书不用退回去)、右边单元;手机上顶上一行「换一本」
 * - 单元超过 12 个给搜索、先放 12 个;没开的单元写原因(没分配 / 只能从作业进),不放按钮
 *   (与 UnitSelector 同口径: is_allowed === false 是锁着)
 * - 书本 / 单元没取到单独一屏写原因 + 再试一次,不显示成「还没有分配单词本」(原来出错只弹一下提示,孩子以为老师没给书)
 * - 选的哪本书记在这一页的 history state 里: 做完听写返回,还停在这本书的单元上
 * - 原型里每个单元的「上次 18/20」没有接口给,先不写
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { getStudentBooks, getBookProgress } from '../api/progress';
import type { StudentBook, BookProgress } from '../api/progress';
import EhTopbar from '../components/eh/EhTopbar';
import EhJacket from '../components/eh/EhJacket';
import EhState from '../components/eh/EhState';
import EhIcon from '../components/eh/EhIcon';
import { getErrorMessage } from '../utils/errorMessage';
import '../styles/pages/handwriting.css';

// 书 >6 折叠+搜索: 生产实测有学生被分配 40 本;单元 >12 折叠+搜索: 生产有 98 单元的书
const BOOK_COLLAPSE_LIMIT = 6;
const UNIT_COLLAPSE_LIMIT = 12;

function SearchField({ value, onChange, placeholder, label }: {
  value: string; onChange: (v: string) => void; placeholder: string; label: string;
}) {
  return (
    <div className="eh-search eh-hw-srch">
      <input
        type="text"
        inputMode="search"
        className="eh-field"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
      />
      {value && (
        <button type="button" className="eh-icon-btn eh-hw-clear" onClick={() => onChange('')} aria-label="清除搜索">
          <EhIcon name="close" />
        </button>
      )}
    </div>
  );
}

export default function HandwritingHub() {
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = useGoBack('/student/learn');

  const [books, setBooks] = useState<StudentBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [bookSearch, setBookSearch] = useState('');
  const [showAllBooks, setShowAllBooks] = useState(false);

  const [openBookId, setOpenBookId] = useState<number | null>(null);
  const [bookProgress, setBookProgress] = useState<BookProgress | null>(null);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState('');
  const [unitSearch, setUnitSearch] = useState('');
  const [showAllUnits, setShowAllUnits] = useState(false);
  const unitsSeq = useRef(0);
  // 返回这一页时要接着打开的那本书(只在第一次取到书时用一次)
  const restoreBookId = useRef<number | null>(
    (location.state as { hwBook?: number } | null)?.hwBook ?? null,
  );

  const loadBooks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setBooks(await getStudentBooks());
    } catch (err: unknown) {
      setError(getErrorMessage(err, '没连上服务器'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void loadBooks(); }, [loadBooks]);

  const loadUnits = useCallback(async (bookId: number) => {
    const seq = ++unitsSeq.current;
    setUnitsLoading(true);
    setUnitsError('');
    setBookProgress(null);
    try {
      const p = await getBookProgress(bookId);
      if (seq === unitsSeq.current) setBookProgress(p);
    } catch (err: unknown) {
      if (seq === unitsSeq.current) setUnitsError(getErrorMessage(err, '没连上服务器'));
    } finally {
      if (seq === unitsSeq.current) setUnitsLoading(false);
    }
  }, []);

  const rememberBook = useCallback((bookId: number | null) => {
    navigate(location.pathname, { replace: true, state: bookId == null ? null : { hwBook: bookId } });
  }, [navigate, location.pathname]);

  const openBook = useCallback((bookId: number) => {
    if (bookId === openBookId && !unitsError) return;
    setOpenBookId(bookId);
    // 换书时清掉上一本的搜索词和展开态,否则搜索残留会让新书「看起来没单元」
    setUnitSearch('');
    setShowAllUnits(false);
    rememberBook(bookId);
    void loadUnits(bookId);
    window.scrollTo({ top: 0 });
  }, [openBookId, unitsError, rememberBook, loadUnits]);

  const closeBook = useCallback(() => {
    unitsSeq.current += 1; // 还没回来的单元请求作废
    setOpenBookId(null);
    setBookProgress(null);
    setUnitsError('');
    setUnitsLoading(false);
    rememberBook(null);
    window.scrollTo({ top: 0 });
  }, [rememberBook]);

  // ⚠️ /student/books 返回的是全部单词本(owned 只是标记),这里只显示分配给我的 —— 没分配的书点进去单元全是锁
  const ownedBooks = useMemo(() => books.filter((b) => b.owned), [books]);

  // 返回这一页: 接着打开上次那本(书已经不在名下了就停在选书)
  useEffect(() => {
    const id = restoreBookId.current;
    if (id == null || loading) return;
    restoreBookId.current = null;
    if (ownedBooks.some((b) => b.id === id)) openBook(id);
  }, [loading, ownedBooks, openBook]);

  const bookTerm = bookSearch.trim().toLowerCase();
  const matchedBooks = useMemo(
    () => (bookTerm ? ownedBooks.filter((b) => b.name.toLowerCase().includes(bookTerm)) : ownedBooks),
    [ownedBooks, bookTerm],
  );
  const booksCollapsed = !bookTerm && !showAllBooks && matchedBooks.length > BOOK_COLLAPSE_LIMIT;
  const visibleBooks = booksCollapsed ? matchedBooks.slice(0, BOOK_COLLAPSE_LIMIT) : matchedBooks;

  const book = openBookId != null ? ownedBooks.find((b) => b.id === openBookId) ?? null : null;

  const units = useMemo(
    () => (bookProgress ? [...bookProgress.units].sort((a, b) => (a.unit_number || 0) - (b.unit_number || 0)) : []),
    [bookProgress],
  );
  const openCount = units.filter((u) => u.is_allowed !== false).length;
  const term = unitSearch.trim().toLowerCase();
  const matchedUnits = useMemo(
    () => (term ? units.filter((u) => u.unit_name.toLowerCase().includes(term)) : units),
    [units, term],
  );
  const unitsCollapsed = !term && !showAllUnits && matchedUnits.length > UNIT_COLLAPSE_LIMIT;
  const visibleUnits = unitsCollapsed ? matchedUnits.slice(0, UNIT_COLLAPSE_LIMIT) : matchedUnits;
  // 单元编号: 用在整本书里的顺序(搜索时也不变);starter 这类没编号的单元也有个号
  const unitNo = useMemo(() => new Map(units.map((u, i) => [u.unit_id, u.unit_number > 0 ? u.unit_number : i + 1])), [units]);

  const bookMeta = (b: StudentBook) => (
    <><span className="eh-num">{b.unit_count}</span> 单元 · <span className="eh-num">{b.word_count}</span> 词</>
  );

  let content: React.ReactNode;
  if (loading) {
    content = (
      <section className="eh-section" aria-busy="true" aria-label="正在取单词本">
        <div className="eh-section-head"><h2 className="eh-h2">选一本书</h2></div>
        <div className="eh-hw-books">
          {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="eh-skel eh-hw-skel-bk" />)}
        </div>
      </section>
    );
  } else if (error) {
    content = (
      <section className="eh-card eh-hw-state">
        <EhState
          kind="error"
          title="书本没加载出来"
          desc={<>{error}。你的书都还在,再试一次就好。</>}
          action={<>
            <button type="button" className="eh-btn eh-btn-ghost" onClick={() => goBack()}>返回</button>
            <button type="button" className="eh-btn eh-btn-primary" onClick={() => void loadBooks()}>再试一次</button>
          </>}
        />
      </section>
    );
  } else if (ownedBooks.length === 0) {
    content = (
      <section className="eh-card eh-hw-state">
        <EhState
          kind="empty"
          title="还没有可以听写的书"
          desc="老师给你分配单词本以后,这里就能选单元听写了。"
          action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => navigate('/student/dashboard')}>回首页</button>}
        />
      </section>
    );
  } else if (!book) {
    content = (
      <section className="eh-section eh-fade eh-col eh-gap-12">
        <div className="eh-section-head">
          <h2 className="eh-h2">选一本书</h2>
          <span className="eh-t-sm eh-muted"><span className="eh-num">{ownedBooks.length}</span> 本</span>
        </div>
        {ownedBooks.length > BOOK_COLLAPSE_LIMIT && (
          <SearchField value={bookSearch} onChange={setBookSearch} placeholder="找书名,比如 七上" label="搜索单词本" />
        )}
        {matchedBooks.length === 0 ? (
          <p className="eh-hw-nomatch">没有找到「{bookSearch.trim()}」,换个词试试</p>
        ) : (
          <div className="eh-hw-books">
            {visibleBooks.map((b) => (
              <button key={b.id} type="button" className="eh-hw-bk" onClick={() => openBook(b.id)}>
                <EhJacket book={b} progress={b.progress_percentage} />
                <span className="eh-hw-bk-t">{b.name}</span>
                <span className="eh-hw-bk-m">{bookMeta(b)}</span>
              </button>
            ))}
          </div>
        )}
        {booksCollapsed && (
          <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-hw-more-btn" onClick={() => setShowAllBooks(true)}>
            显示全部 {matchedBooks.length} 本
          </button>
        )}
      </section>
    );
  } else {
    let unitsBody: React.ReactNode;
    if (unitsLoading) {
      unitsBody = (
        <section className="eh-card eh-list eh-hw-ulist" aria-busy="true" aria-label="正在取单元">
          {[0, 1, 2, 3].map((i) => <div key={i} className="eh-li"><div className="eh-skel eh-hw-skel-li" /></div>)}
        </section>
      );
    } else if (unitsError) {
      unitsBody = (
        <section className="eh-card eh-hw-state">
          <EhState
            kind="error"
            title="单元没加载出来"
            desc={<>{unitsError}。书还在,再试一次就好。</>}
            action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => void loadUnits(book.id)}>再试一次</button>}
          />
        </section>
      );
    } else if (units.length === 0) {
      unitsBody = (
        <section className="eh-card eh-hw-state">
          <EhState kind="empty" title="这本书还没有单元" desc="老师往书里加了单元以后,这里就能听写了。先换一本试试。" />
        </section>
      );
    } else {
      unitsBody = (
        <>
          {units.length > UNIT_COLLAPSE_LIMIT && (
            <SearchField value={unitSearch} onChange={setUnitSearch} placeholder={`找单元(共 ${units.length} 个)`} label="搜索单元" />
          )}
          {matchedUnits.length === 0 ? (
            <p className="eh-hw-nomatch">没有找到「{unitSearch.trim()}」,换个词试试</p>
          ) : (
            <section className="eh-card eh-list eh-hw-ulist" aria-label="单元">
              {visibleUnits.map((u) => {
                const locked = u.is_allowed === false;
                return (
                  <div key={u.unit_id} className={`eh-li ${locked ? 'is-lock' : ''}`}>
                    <span className={`eh-hw-uno ${locked ? 'is-lock' : ''}`} aria-hidden>{locked ? '🔒' : unitNo.get(u.unit_id)}</span>
                    <div className="eh-grow">
                      <div className="eh-h3 eh-trunc">{u.unit_name}</div>
                      <div className="eh-meta">
                        {locked
                          ? (u.homework_only ? '这个单元要从老师布置的作业里进' : '老师还没给你开这个单元')
                          : <><span className="eh-num">{u.word_count}</span> 个词</>}
                      </div>
                    </div>
                    {!locked && (
                      <div className="eh-hw-acts">
                        <button type="button" className="eh-btn eh-btn-ghost" onClick={() => navigate(`/student/units/${u.unit_id}/handwriting-sheet`)}>
                          打印默写纸
                        </button>
                        <button type="button" className="eh-btn eh-btn-primary" onClick={() => navigate(`/student/units/${u.unit_id}/handwriting`)}>
                          <EhIcon name="camera" />手写听写
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )}
          {unitsCollapsed && (
            <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-hw-more-btn" onClick={() => setShowAllUnits(true)}>
              显示全部 {matchedUnits.length} 个单元
            </button>
          )}
        </>
      );
    }

    content = (
      <section className="eh-hw-two eh-fade">
        <aside className="eh-card eh-list eh-hw-sidebooks" aria-label="换一本书">
          {ownedBooks.map((b) => (
            <button
              key={b.id}
              type="button"
              className={`eh-li ${b.id === book.id ? 'eh-on' : ''}`}
              aria-current={b.id === book.id ? 'true' : undefined}
              onClick={() => openBook(b.id)}
            >
              <EhJacket book={b} />
              <div className="eh-grow">
                <div className="eh-h3 eh-trunc eh-hw-side-t">{b.name}</div>
                <div className="eh-meta">{bookMeta(b)}</div>
              </div>
            </button>
          ))}
        </aside>
        <div className="eh-col eh-gap-12">
          <div className="eh-card eh-hw-picked">
            <EhJacket book={book} progress={book.progress_percentage} />
            <div className="eh-grow">
              <div className="eh-h3 eh-trunc">{book.name}</div>
              <div className="eh-t-xs eh-muted">{bookMeta(book)}</div>
            </div>
            <button type="button" className="eh-btn eh-btn-ghost eh-sm" onClick={closeBook}>换一本</button>
          </div>
          <div className="eh-section-head eh-hw-uhead">
            <h2 className="eh-h2">选一个单元</h2>
            {!unitsLoading && !unitsError && units.length > 0 && (
              <span className="eh-t-sm eh-muted">
                {openCount === units.length ? <>共 <span className="eh-num">{units.length}</span> 个</> : <>开了 <span className="eh-num">{openCount}</span> 个</>}
              </span>
            )}
          </div>
          {unitsBody}
        </div>
      </section>
    );
  }

  return (
    <div className="eh-root eh-app">
      <EhTopbar
        title="纸笔听写"
        sub="在纸上写,拍照批改"
        // 选了书时先回到选书(手机上书和单元不在同一屏)
        back={book ? closeBook : () => goBack()}
        lined
      />
      <main className="eh-page eh-hw-hub eh-col eh-gap-16">
        <section className="eh-card eh-hw-hero">
          <img src="/eh/art/camera.webp" alt="" />
          <div className="eh-grow">
            <div className="eh-h3">听 App 报词,在纸上写,拍一张照片自动批改</div>
            <div className="eh-hw-steps3">
              <span className="eh-chip">① 听词写在纸上</span>
              <span className="eh-chip">② 拍照</span>
              <span className="eh-chip">③ 看批改再保存</span>
            </div>
          </div>
        </section>
        {content}
      </main>
    </div>
  );
}
