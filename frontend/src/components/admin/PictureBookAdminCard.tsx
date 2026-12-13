/**
 * 管理端首页「绘本 · 插图」(2026-12-10)。规则真源 backend/app/services/picture_book.py。
 * 开关、每天最多请求几次出图、出图模型、最近画的图(画得不合适点「重画」或「不配图」)、画不出来的页和原因。
 */
import { useEffect, useState } from 'react';
import { BookImage } from 'lucide-react';
import { pictureBookApi, type PictureBookAdmin, type PictureBookArt } from '../../api/pictureBook';
import { getErrorMessage } from '../../utils/errorMessage';

export default function PictureBookAdminCard() {
  const [state, setState] = useState<PictureBookAdmin | null>(null);
  const [limit, setLimit] = useState('');
  const [model, setModel] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const apply = (s: PictureBookAdmin) => {
    setState(s);
    setLimit(String(s.daily_limit));
    setModel(s.model);
  };

  useEffect(() => {
    pictureBookApi.admin().then(apply).catch((e) => setError(`读不到绘本插图的状态: ${getErrorMessage(e)}`));
  }, []);

  const run = async (key: string, fn: () => Promise<PictureBookAdmin>) => {
    if (busy) return;
    setBusy(key);
    setError('');
    try {
      apply(await fn());
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const toggle = () => {
    if (!state) return;
    if (state.enabled && !window.confirm('关掉后绘本不再画新的插图(已经画好的照常显示,没画的页只有字)。确定关掉?')) return;
    run('toggle', () => pictureBookApi.saveAdmin(!state.enabled, state.daily_limit));
  };

  const saveLimit = () => {
    if (!state) return;
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 0 || n > 2000) {
      setError('每天最多请求几次要填 0 到 2000 之间的整数');
      return;
    }
    const m = model.trim();
    if (!m) {
      setError('出图模型不能空着');
      return;
    }
    run('limit', () => pictureBookApi.saveAdmin(state.enabled, n, m));
  };
  const dirty = !!state && (limit !== String(state.daily_limit) || model.trim() !== state.model);

  const redo = (t: PictureBookArt) => {
    if (!window.confirm(`重画「${t.book_title || '绘本'}」这一页会消耗出图额度；重画第 1 页还会重新绘制后续配图。继续吗？`)) return;
    run(`redo-${t.id}`, () => pictureBookApi.redo(t.id));
  };

  const drop = (t: PictureBookArt) => {
    if (!window.confirm(`「${t.book_title || '绘本'}」这一页不配图了: 图删掉,这一页只有字。确定?`)) return;
    run(`drop-${t.id}`, () => pictureBookApi.drop(t.id));
  };

  const c = state?.counts;
  return (
    <section className="admin-panel rounded-2xl p-5 sm:p-6" aria-labelledby="picture-book-admin-heading">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e4f3f5] text-[#2f8791]">
            <BookImage className="h-5 w-5" />
          </span>
          <div>
            <h3 id="picture-book-admin-heading" className="font-bold text-[#173047]">绘本 · 插图</h3>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
              老师写的绘本每页一张图,按那一页的英文画(图里不写字),后面的页照第一页的样子画。老师保存后几分钟内画好,
              改了字只重画改了的那页。一次约 0.03 美元,和小鹰老师用同一个中转钱包,钱包低于 30 美元先不画。
            </p>
          </div>
        </div>
        {state && (
          <button
            type="button"
            onClick={toggle}
            disabled={busy !== null}
            aria-pressed={state.enabled}
            className={`admin-focus-ring inline-flex min-h-11 shrink-0 items-center rounded-xl px-4 text-sm font-semibold transition disabled:opacity-60 ${
              state.enabled ? 'bg-[#e8f6ef] text-[#32815f] hover:bg-[#d8efe3]' : 'bg-slate-200 text-slate-600 hover:bg-slate-300'}`}
          >
            {busy === 'toggle' ? '保存中…' : state.enabled ? '开着(点击关掉)' : '关着(点击打开)'}
          </button>
        )}
      </div>

      {error && <p className="mt-3 text-sm text-red-600" role="alert">{error}</p>}
      {state?.enabled && state.stopped && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">现在没在画: {state.stopped}</p>
      )}
      {state?.enabled && !state.stopped && state.daily_limit > 0 && state.calls_today >= state.daily_limit && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
          今天的 {state.daily_limit} 次已经用完,剩下的明天接着画。急的话把下面的上限调大。
        </p>
      )}

      {state && c && (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-[#f5f8fa] px-3.5 py-3">
              <dt className="text-xs text-slate-500">今天请求出图</dt>
              <dd className="mt-1 text-lg font-bold text-[#173047]">{state.calls_today} / {state.daily_limit} 次</dd>
            </div>
            <div className="rounded-xl bg-[#f5f8fa] px-3.5 py-3">
              <dt className="text-xs text-slate-500">排队 / 正在画</dt>
              <dd className="mt-1 text-lg font-bold text-[#173047]">{c.pending + c.drawing} 张</dd>
            </div>
            <div className="rounded-xl bg-[#f5f8fa] px-3.5 py-3">
              <dt className="text-xs text-slate-500">画好了</dt>
              <dd className="mt-1 text-lg font-bold text-[#173047]">{c.ok} 张</dd>
            </div>
            <div className="rounded-xl bg-[#f5f8fa] px-3.5 py-3">
              <dt className="text-xs text-slate-500">画不出来 / 不画</dt>
              <dd className="mt-1 text-lg font-bold text-[#173047]">{c.failed} / {c.none}</dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="text-sm text-slate-600">
              每天最多请求几次出图
              <input
                type="number"
                min={0}
                max={2000}
                step={1}
                inputMode="numeric"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                className="admin-focus-ring ml-2 w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-sm text-slate-600">
              出图模型
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                spellCheck={false}
                autoCapitalize="off"
                className="admin-focus-ring ml-2 w-56 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-sm"
              />
            </label>
            <button
              type="button"
              onClick={saveLimit}
              disabled={busy !== null || !dirty}
              className="admin-focus-ring min-h-9 rounded-lg bg-[#173047] px-3.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy === 'limit' ? '保存中…' : '保存'}
            </button>
            <span className="text-xs text-slate-400">超时、被拒的那次中转也扣钱,所以按请求次数算;200 次约 6 美元。Key 用「画单词记忆图」那一栏的。</span>
          </div>

          {state.recent.length > 0 && (
            <div className="mt-5">
              <p className="text-sm font-semibold text-[#173047]">最近画的图</p>
              <p className="mt-0.5 text-xs text-slate-500">画得不对的点「重画」;这一页不适合配图点「不配图」。</p>
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-4">
                {state.recent.map((t) => (
                  <li key={t.id} className="overflow-hidden rounded-xl border border-slate-100 bg-white">
                    {t.url && <img src={t.url} alt={`${t.book_title || '绘本'} 的一页`} loading="lazy" className="aspect-video w-full object-cover" />}
                    <div className="px-2.5 py-2">
                      <p className="truncate text-sm font-semibold text-[#173047]" title={t.book_title || ''}>{t.book_title || '绘本'}</p>
                      <p className="truncate text-xs text-slate-500" title={t.text}>{t.text}</p>
                      <div className="mt-2 flex gap-1.5">
                        <button type="button" onClick={() => redo(t)} disabled={busy !== null}
                          className="admin-focus-ring min-h-8 flex-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">
                          {busy === `redo-${t.id}` ? '…' : '重画'}
                        </button>
                        <button type="button" onClick={() => drop(t)} disabled={busy !== null}
                          className="admin-focus-ring min-h-8 flex-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">
                          {busy === `drop-${t.id}` ? '…' : '不配图'}
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {state.failed.length > 0 && (
            <div className="mt-5">
              <p className="text-sm font-semibold text-[#173047]">画了三轮都没画出来的页</p>
              <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-100">
                {state.failed.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="text-sm font-semibold text-[#173047]">{t.book_title || '绘本'}</span>
                      <span className="ml-2 text-xs text-slate-500">{t.text}</span>
                      <span className="mt-0.5 block truncate text-xs text-slate-400" title={t.reason || ''}>原因: {t.reason || '没画出来'}</span>
                    </span>
                    <button type="button" onClick={() => redo(t)} disabled={busy !== null}
                      className="admin-focus-ring min-h-8 rounded-lg bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">
                      {busy === `redo-${t.id}` ? '…' : '再画一次'}
                    </button>
                    <button type="button" onClick={() => drop(t)} disabled={busy !== null}
                      className="admin-focus-ring min-h-8 rounded-lg bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">
                      不配图
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
