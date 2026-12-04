import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { listSentenceUnits, type SentenceBook, type SentenceUnit } from '../api/sentences';
import { parseError } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhJacket from '../components/eh/EhJacket';
import EhState from '../components/eh/EhState';
import EhTopbar from '../components/eh/EhTopbar';
import { SentenceFlow } from '../components/sentence/ui';
import '../styles/pages/sentences.css';

/**
 * 句子背诵 · 选单元(2026-12 新设计,原型 sentence-books.html 的 units 状态)。
 * 没有句子的单元照旧灰掉不能点,写明「还没有句子」。电脑上书在左、单元在右。
 * 书名 / 封面从选书页带过来(navigate state);直接打开链接没有时只写「选单元」,不另调接口。
 */
export default function StudentSentenceUnits() {
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const location = useLocation();
  const book = ((location.state as { book?: SentenceBook } | null)?.book) ?? null;
  const { bookId } = useParams<{ bookId: string }>();
  const bid = parseInt(bookId || '0', 10);
  const [units, setUnits] = useState<SentenceUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!bid) return;
    setLoading(true);
    setError('');
    try { setUnits(await listSentenceUnits(bid)); }
    catch (err) { setError(parseError(err, '加载失败').message); }
    finally { setLoading(false); }
  }, [bid]);
  useEffect(() => { void load(); }, [load]);

  const ready = units.filter((u) => u.sentence_count > 0);
  const total = units.reduce((n, u) => n + u.sentence_count, 0);

  return (
    <div className="eh-root eh-sn-upage">
      <EhTopbar title={book?.name || '选单元'} sub="选一个单元,从没背完的那组接着来" back={goBack} lined />
      <main className="eh-page">
        <div className="eh-sn-ulay">
          <aside className="eh-sn-uside">
            <section className="eh-card eh-sn-bookhead">
              {book && <EhJacket book={{ name: book.name, grade_level: book.grade_level, volume: book.volume }} />}
              <div className="eh-grow">
                <h2 className="eh-h3">{book?.name || '这本书的单元'}</h2>
                <div className="eh-t-sm eh-muted">
                  {loading || error
                    ? ' '
                    : <><span className="eh-num">{units.length}</span> 单元 · <span className="eh-num">{total}</span> 句{ready.length < units.length ? ` · ${units.length - ready.length} 个单元还没有句子` : ''}</>}
                </div>
                <SentenceFlow />
              </div>
            </section>
          </aside>

          {loading ? (
            <section className="eh-card eh-sn-units" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="eh-li"><div className="eh-skel" style={{ width: 40, height: 40 }} /><div className="eh-grow"><div className="eh-skel" style={{ height: 16, width: '60%' }} /></div></div>
              ))}
            </section>
          ) : error ? (
            <section className="eh-card">
              <EhState kind="error" title="单元列表没打开"
                desc={<>{error}。不是没有内容,背过的进度都记着。</>}
                action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => void load()}>再试一次</button>} />
            </section>
          ) : units.length === 0 ? (
            <section className="eh-card">
              <EhState kind="empty" title="这本书还没有单元"
                desc="老师在后台加好单元和句子以后,这里就会出现。"
                action={<button type="button" className="eh-btn eh-btn-ghost" onClick={() => goBack()}>换一本书</button>} />
            </section>
          ) : (
            <section className="eh-card eh-sn-units eh-fade" aria-label="单元">
              {units.map((u) => {
                const off = u.sentence_count === 0;
                return (
                  <button
                    type="button"
                    key={u.id}
                    disabled={off}
                    aria-disabled={off || undefined}
                    onClick={() => u.sentence_count > 0 && navigate(`/student/sentences/${bid}/${u.id}/learn`)}
                    className={`eh-li ${off ? 'eh-sn-off' : ''}`}
                  >
                    <span className="eh-sn-un">{u.unit_number}</span>
                    <div className="eh-grow">
                      <div className="eh-h3">{u.name}</div>
                      <div className="eh-meta">
                        <span className="eh-num">{u.sentence_count}</span> 句{off ? ' · 这个单元还没有句子' : ''}
                      </div>
                    </div>
                    {!off && <EhIcon name="chevron" className="eh-sn-chev" />}
                  </button>
                );
              })}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
