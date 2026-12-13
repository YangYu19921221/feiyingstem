/**
 * 学生端绘本书架(2026-12-10): 老师发给学生的绘本(本机构的 + 平台的),点开就读。
 * 入口: 底部「学习」→「练读和写」里的「绘本」。规则真源 backend/app/services/picture_book.py。
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { pictureBookApi, type PictureBookSummary } from '../api/pictureBook';
import EhState from '../components/eh/EhState';
import EhTopbar from '../components/eh/EhTopbar';
import { getErrorMessage } from '../utils/errorMessage';
import '../styles/pages/picture-book.css';

export default function PictureBookHome() {
  const navigate = useNavigate();
  const [items, setItems] = useState<PictureBookSummary[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    pictureBookApi.studentList()
      .then((r) => { setItems(r.items); setError(''); })
      .catch((e) => setError(getErrorMessage(e, '绘本没取到')));
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="eh-root eh-app">
      <main className="eh-page">
        <EhTopbar title="绘本" sub="看图听故事,读到哪里哪里亮" back="/student/learn" />
        {error ? (
          <EhState kind="error" title="绘本没取到" desc={error}
            action={<button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={() => { setError(''); load(); }}>再试一次</button>} />
        ) : !items ? (
          <EhState kind="loading" />
        ) : !items.length ? (
          <EhState kind="empty" art="/eh/art/em-reading.webp" title="还没有绘本" desc="老师写好绘本发给大家,就会出现在这里。" />
        ) : (
          <div className="eh-pb-grid">
            {items.map((b) => (
              <button key={b.id} type="button" className="eh-card eh-tap eh-pb-cover" onClick={() => navigate(`/student/picture-books/${b.id}`)}>
                <span className="eh-pb-cover-img">
                  {b.cover ? <img src={b.cover} alt="" loading="lazy" /> : <span aria-hidden>📖</span>}
                </span>
                <span className="eh-pb-cover-t">
                  <b>{b.title}</b>
                  <span className="eh-t-xs eh-muted">{b.pages} 页{b.drawing > 0 ? ` · ${b.drawing} 页的图还在画` : ''}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
