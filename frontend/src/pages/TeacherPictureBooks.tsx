/**
 * 教师端「绘本」(2026-12-10): 老师写句子或小故事,系统每页画一张图(image2.6,图里不写字),学生看图听读,读到哪里哪里亮。
 * 规则真源 backend/app/services/picture_book.py。
 * - 写法: 英文一行一句;中文写在下一行,或同一行用 | 隔开;**空一行 = 下一页**(右边实时显示分成了几页)
 * - 「书里的角色」(可不填): 每页画图都带上,画出来的人和动物前后一样;改了它整本重画
 * - 保存后图在后台画(第 1 页先画,后面的页照第 1 页的样子画),改了字只重画改了的那页
 * - 草稿只有老师看得到,「发给学生」以后本机构学生在「学习 → 绘本」里看到;平台的绘本只能看不能改
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BookImage, Eye, LoaderCircle, Plus, RefreshCw, Send, Trash2, Undo2 } from 'lucide-react';
import StaffWorkspaceHeader from '../components/staff/StaffWorkspaceHeader';
import { toast } from '../components/Toast';
import { getErrorMessage } from '../utils/errorMessage';
import { pictureBookApi, type PictureBook, type PictureBookLine, type PictureBookSummary } from '../api/pictureBook';

const SAMPLE = `Polly likes the banana.
波莉喜欢香蕉。

Polly likes the carrot. | 波莉喜欢胡萝卜。

Polly likes the hat!
She puts it on her head.
她把帽子戴在头上。`;

/** 和后端 parse_text 同一个规则,只用来当场预览(保存时以后端为准) */
function previewPages(text: string): PictureBookLine[][] {
  const cjk = /[㐀-鿿]/;
  const latin = /[A-Za-z]/;
  const pages: PictureBookLine[][] = [];
  let cur: PictureBookLine[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      if (cur.length) { pages.push(cur); cur = []; }
      continue;
    }
    const parts = line.split(/\s*[|｜\t]\s*/).filter((p) => p.trim());
    if (parts.length >= 2 && latin.test(parts[0]) && cjk.test(parts.slice(1).join(' '))) {
      cur.push({ en: parts[0].trim(), zh: parts.slice(1).join(' ').trim() });
    } else if (cjk.test(line) && !latin.test(line.replace(/[A-Za-z]+\s*[㐀-鿿]/g, ''))) {
      if (cur.length) cur[cur.length - 1] = { ...cur[cur.length - 1], zh: `${cur[cur.length - 1].zh} ${line}`.trim() };
    } else {
      cur.push({ en: line, zh: '' });
    }
  }
  if (cur.length) pages.push(cur);
  return pages;
}

const ART_LABEL: Record<string, string> = { drawing: '正在画', failed: '没画出来', none: '不配图', off: '插图已暂停' };

function BookEditor({ bookId }: { bookId: number | null }) {
  const navigate = useNavigate();
  const [book, setBook] = useState<PictureBook | null>(null);
  const [title, setTitle] = useState('');
  const [characters, setCharacters] = useState('');
  const [text, setText] = useState(bookId ? '' : '');
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const apply = useCallback((b: PictureBook) => {
    setBook(b);
    setTitle(b.title);
    setCharacters(b.characters || '');
    setText(b.text || '');
  }, []);

  const load = useCallback(() => {
    if (!bookId) return;
    pictureBookApi.teacher(bookId).then((b) => { apply(b); setLoadError(''); })
      .catch((e) => setLoadError(getErrorMessage(e, '绘本没打开')));
  }, [bookId, apply]);
  useEffect(() => { load(); }, [load]);

  // 有页在画: 8 秒刷新一次图(不动老师正在改的字)
  const drawing = book?.drawing ?? 0;
  useEffect(() => {
    if (!bookId || !drawing || busy) return;
    let live = true;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      pictureBookApi.teacher(bookId).then((b) => { if (live) setBook(b); }).catch(() => { /* 下次再刷 */ });
    }, 8000);
    return () => { live = false; window.clearInterval(t); };
  }, [bookId, drawing, busy]);

  const pages = useMemo(() => previewPages(text), [text]);
  const readOnly = !!book && book.can_edit === false;
  const dirty = !book || title !== book.title || characters !== (book.characters || '') || text !== (book.text || '');

  const save = async () => {
    if (busy) return;
    setSaveError('');
    if (!title.trim()) { setSaveError('给绘本起个名字'); return; }
    if (!pages.length) { setSaveError('写几句英文: 一行一句,空一行就是下一页'); return; }
    setBusy('save');
    try {
      const input = { title: title.trim(), characters: characters.trim(), text };
      if (bookId) {
        const b = await pictureBookApi.update(bookId, input);
        apply(b);
        toast.success(b.saved?.redraw ? `保存好了,${b.saved.redraw} 页的图开始重画` : '保存好了');
      } else {
        const b = await pictureBookApi.create(input);
        toast.success(`建好了,${b.pages.length} 页的图开始画(一页一两分钟)`);
        navigate(`/teacher/picture-books/${b.id}`, { replace: true });
      }
    } catch (e) {
      setSaveError(getErrorMessage(e, '保存失败'));
    } finally {
      setBusy(null);
    }
  };

  const publish = async (on: boolean) => {
    if (!book || busy) return;
    if (dirty) { toast.warning('先保存再发给学生'); return; }
    setBusy('publish');
    try {
      apply(await pictureBookApi.publish(book.id, on));
      toast.success(on ? '发给学生了: 学生在「学习 → 绘本」里能看到' : '收回了,学生看不到了');
    } catch (e) {
      toast.error(getErrorMessage(e, '没改成'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!book || busy) return;
    if (!window.confirm(`删掉「${book.title}」? 学生那边也看不到了,删了不能恢复。`)) return;
    setBusy('delete');
    try {
      await pictureBookApi.remove(book.id);
      toast.success('删掉了');
      navigate('/teacher/picture-books', { replace: true });
    } catch (e) {
      toast.error(getErrorMessage(e, '没删掉'));
      setBusy(null);
    }
  };

  const redo = async (pageId: number) => {
    if (!book || busy) return;
    const cover = book.pages.length > 1 && book.pages[0]?.id === pageId;
    if (!window.confirm(cover ? '重画第 1 页也会重画使用这张参考图的后续页面，消耗多次出图额度。继续吗？' : '重新画这一页？会消耗出图额度。')) return;
    setBusy(`redo-${pageId}`);
    try {
      setBook(await pictureBookApi.redoPage(book.id, pageId));
    } catch (e) {
      toast.error(getErrorMessage(e, '没改成'));
    } finally {
      setBusy(null);
    }
  };

  if (loadError) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {loadError}
        <button type="button" className="ml-3 font-semibold underline" onClick={load}>再试一次</button>
      </div>
    );
  }
  if (bookId && !book) return <div className="flex justify-center py-20"><LoaderCircle className="h-7 w-7 animate-spin text-[#2f8791]" /></div>;

  // 已保存的页(带图)按顺序对到预览上;字改过还没保存的页显示「保存后画」
  const saved = book?.pages ?? [];
  const sameText = (a: PictureBookLine[], b: PictureBookLine[]) => a.map((l) => l.en).join('\n') === b.map((l) => l.en).join('\n');

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {readOnly && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">这本是平台的绘本,只能看,不能改。</p>}
        <label className="block text-sm font-semibold text-slate-700">
          绘本名字
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} disabled={readOnly}
            placeholder="比如: Polly likes…"
            className="teacher-focus-ring mt-1 block w-full rounded-xl border border-slate-200 px-3 py-2 text-base font-normal" />
        </label>
        <label className="block text-sm font-semibold text-slate-700">
          书里的角色(可不填)
          <input value={characters} onChange={(e) => setCharacters(e.target.value)} maxLength={200} disabled={readOnly}
            placeholder="比如: Polly 是一只彩色的鹦鹉;Sam 和 Jesse 是两兄弟"
            className="teacher-focus-ring mt-1 block w-full rounded-xl border border-slate-200 px-3 py-2 text-base font-normal" />
          <span className="mt-1 block text-xs font-normal text-slate-500">每页画图都会带上,画出来的人和动物前后一样。改了它整本重画。</span>
        </label>
        <label className="block text-sm font-semibold text-slate-700">
          内容
          <textarea value={text} onChange={(e) => setText(e.target.value)} disabled={readOnly} rows={16}
            placeholder={SAMPLE}
            className="teacher-focus-ring mt-1 block w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-[15px] font-normal leading-7" />
        </label>
        <ul className="space-y-1 text-xs text-slate-500">
          <li>· 英文一行一句;中文写在下一行,或者同一行用 <b>|</b> 隔开(中文可以不写)</li>
          <li>· <b>空一行 = 下一页</b>。一页最多 6 句,一本最多 40 页;每页系统按这一页的英文画一张图</li>
          <li>· 图里不会有字,字都在网页上;学生读的时候,读到哪句哪句亮、读到哪个词哪个词亮</li>
        </ul>
        {!bookId && !text && (
          <button type="button" className="text-sm font-semibold text-[#2f8791] underline" onClick={() => setText(SAMPLE)}>填一个例子看看</button>
        )}
        {saveError && <p className="text-sm text-red-600" role="alert">{saveError}</p>}
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={save} disabled={busy !== null || !dirty}
              className="teacher-primary teacher-focus-ring inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-50">
              {busy === 'save' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
              {bookId ? '保存' : '建好,开始画图'}
            </button>
            {book && (book.status === 'draft' ? (
              <button type="button" onClick={() => publish(true)} disabled={busy !== null}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#e8f6ef] px-4 text-sm font-semibold text-[#32815f] hover:bg-[#d8efe3] disabled:opacity-50">
                <Send className="h-4 w-4" /> 发给学生
              </button>
            ) : (
              <button type="button" onClick={() => publish(false)} disabled={busy !== null}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">
                <Undo2 className="h-4 w-4" /> 收回成草稿
              </button>
            ))}
            {book && (
              <button type="button" onClick={remove} disabled={busy !== null}
                className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50">
                <Trash2 className="h-4 w-4" /> 删掉
              </button>
            )}
          </div>
        )}
        {book && (
          <p className="text-xs text-slate-500">
            {book.status === 'published' ? '已发给学生: 学生在「学习 → 绘本」里看得到。' : '草稿: 只有老师看得到。'}
            {book.drawing > 0 && ` 还有 ${book.drawing} 页的图在画,这一页会自己刷新。`}
          </p>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[#173047]">分成了 {pages.length} 页</h3>
          {book && !dirty && (
            <button type="button" onClick={() => window.open(`/teacher/picture-books/${book.id}/read`, '_blank', 'noopener')}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-amber-100 px-3 text-sm font-semibold text-amber-800 hover:bg-amber-200">
              <Eye className="h-4 w-4" /> 像学生一样读一遍
            </button>
          )}
        </div>
        {!pages.length && <p className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-400">左边写好内容,这里一页一页显示出来</p>}
        <ol className="grid gap-3 sm:grid-cols-2">
          {pages.map((lines, i) => {
            const sp = saved[i] && sameText(saved[i].lines, lines) ? saved[i] : null;
            return (
              <li key={i} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="relative aspect-video bg-slate-50">
                  {sp?.image_url ? (
                    <img src={sp.image_url} alt={`第 ${i + 1} 页的插图`} loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full items-center justify-center text-xs text-slate-400">
                      {sp ? (sp.art_state === 'drawing' ? <><LoaderCircle className="mr-1 h-4 w-4 animate-spin" />正在画</> : ART_LABEL[sp.art_state] || '') : '保存后开始画'}
                    </span>
                  )}
                  <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-xs font-semibold text-slate-600">第 {i + 1} 页</span>
                  {sp && !readOnly && (sp.art_state === 'ok' || sp.art_state === 'failed') && (
                    <button type="button" onClick={() => redo(sp.id)} disabled={busy !== null} title={sp.art_reason || '重新画一张'}
                      className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-xs font-semibold text-slate-600 hover:bg-white">
                      <RefreshCw className="h-3 w-3" /> 重画
                    </button>
                  )}
                </div>
                <div className="space-y-1 p-3">
                  {lines.map((ln, k) => (
                    <p key={k} className="text-sm leading-6 text-slate-800">
                      {ln.en}
                      {ln.zh && <span className="block text-xs text-slate-500">{ln.zh}</span>}
                    </p>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

function BookList() {
  const navigate = useNavigate();
  const [items, setItems] = useState<PictureBookSummary[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    pictureBookApi.teacherList().then((r) => { setItems(r.items); setError(''); })
      .catch((e) => setError(getErrorMessage(e, '绘本没取到')));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error}<button type="button" className="ml-3 font-semibold underline" onClick={load}>再试一次</button>
      </div>
    );
  }
  if (!items) return <div className="flex justify-center py-20"><LoaderCircle className="h-7 w-7 animate-spin text-[#2f8791]" /></div>;
  if (!items.length) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
        <BookImage className="mx-auto h-12 w-12 text-slate-300" />
        <p className="mt-3 font-semibold text-[#173047]">还没有绘本</p>
        <p className="mt-1 text-sm text-slate-500">写几句英文或一个小故事,系统每页画一张图,学生看图听读。</p>
        <button type="button" onClick={() => navigate('/teacher/picture-books/new')}
          className="teacher-primary teacher-focus-ring mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold">
          <Plus className="h-4 w-4" /> 写第一本
        </button>
      </div>
    );
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((b) => (
        <li key={b.id}>
          <button type="button" onClick={() => navigate(`/teacher/picture-books/${b.id}`)}
            className="teacher-focus-ring block w-full overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <span className="block aspect-video bg-slate-50">
              {b.cover ? <img src={b.cover} alt="" loading="lazy" className="h-full w-full object-cover" />
                : <span className="flex h-full items-center justify-center text-3xl" aria-hidden>📖</span>}
            </span>
            <span className="block p-3">
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-semibold text-[#173047]">{b.title}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${b.status === 'published' ? 'bg-[#e8f6ef] text-[#32815f]' : 'bg-slate-100 text-slate-500'}`}>
                  {b.status === 'published' ? '已发给学生' : '草稿'}
                </span>
              </span>
              <span className="mt-1 block text-xs text-slate-500">
                {b.pages} 页 · 画好 {b.drawn} 页{b.drawing ? ` · ${b.drawing} 页在画` : ''}
                {b.org_id === null ? ' · 平台' : b.created_by_name ? ` · ${b.created_by_name}` : ''}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function TeacherPictureBooks() {
  const { bookId } = useParams<{ bookId: string }>();
  const navigate = useNavigate();
  const editing = bookId !== undefined;
  const id = bookId && bookId !== 'new' ? Number(bookId) : null;
  return (
    <div>
      <StaffWorkspaceHeader
        role="teacher"
        title={editing ? (id ? '改绘本' : '写一本绘本') : '绘本'}
        subtitle="写句子或小故事,系统每页画一张图,学生看图听读"
        icon={BookImage}
        backTo={editing ? '/teacher/picture-books' : undefined}
        action={!editing ? (
          <button type="button" onClick={() => navigate('/teacher/picture-books/new')}
            className="teacher-primary teacher-focus-ring inline-flex min-h-10 items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold">
            <Plus className="h-4 w-4" /> 写一本
          </button>
        ) : undefined}
      />
      <main className="mx-auto max-w-6xl px-4 py-6">
        {editing ? <BookEditor key={bookId} bookId={id} /> : <BookList />}
      </main>
    </div>
  );
}
