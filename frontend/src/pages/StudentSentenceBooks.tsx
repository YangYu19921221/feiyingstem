import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listSentenceBooks, type SentenceBook } from '../api/sentences';
import { parseError } from '../utils/errorMessage';
import EhIcon from '../components/eh/EhIcon';
import EhJacket from '../components/eh/EhJacket';
import EhState from '../components/eh/EhState';
import { SentenceFlow } from '../components/sentence/ui';
import '../styles/pages/sentences.css';

/**
 * 句子背诵 · 选书(2026-12 新设计「折纸课桌」,原型 screens/modules/sentence-books.html)。
 * 学习 tab 下第一层列表页: 带全局底部导航,不画返回(导航「学习」就是回去的路)。
 * 一个单元分几组、每组五步(听读 → 连词成句 → 开口背 → 默写 → 过关),介绍照实写这五步。
 * 加载失败另有一屏,写明是网络的问题,不显示成「老师还没有上传」。
 */
export default function StudentSentenceBooks() {
  const navigate = useNavigate();
  const [books, setBooks] = useState<SentenceBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try { setBooks(await listSentenceBooks()); }
    catch (err) { setError(parseError(err, '加载失败').message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="eh-root eh-app">
      <main className="eh-page">
        <section className="eh-scene" style={{ backgroundImage: 'url(/eh/art/hub-sentence.jpg)' }}>
          <div className="eh-tag">
            <h1 className="eh-h1">句子背诵</h1>
            <p>一组几句话,一步一步背下来。</p>
            <SentenceFlow />
          </div>
        </section>

        {loading ? (
          <section className="eh-section" aria-busy="true">
            <div className="eh-section-head"><h2 className="eh-h2">选一本书</h2></div>
            <div className="eh-sn-books">
              {[0, 1, 2].map((i) => <div key={i} className="eh-skel eh-sn-skel-bk" />)}
            </div>
          </section>
        ) : error ? (
          <section className="eh-card eh-sn-state">
            <EhState kind="error" title="句子列表没打开"
              desc={<>{error}。不是没有内容,背过的进度都记着。</>}
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => void load()}>再试一次</button>} />
          </section>
        ) : books.length === 0 ? (
          <section className="eh-card eh-sn-state">
            <EhState kind="empty" title="老师还没有上传句子"
              desc="老师在后台传好以后,这里就会出现。先去背今天的单词吧。"
              action={<button type="button" className="eh-btn eh-btn-ghost" onClick={() => navigate('/student/learn')}>回到学习</button>} />
          </section>
        ) : (
          <section className="eh-section eh-fade">
            <div className="eh-section-head">
              <h2 className="eh-h2">选一本书</h2>
              <span className="eh-t-xs eh-muted">共 <span className="eh-num">{books.length}</span> 本</span>
            </div>
            <div className="eh-sn-books">
              {books.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  className="eh-card eh-tap eh-sn-bk"
                  onClick={() => navigate(`/student/sentences/${b.id}`, { state: { book: b } })}
                >
                  <EhJacket book={{ name: b.name, grade_level: b.grade_level, volume: b.volume }} />
                  <div className="eh-grow">
                    <div className="eh-sn-bk-t">{b.name}</div>
                    <div className="eh-sn-bk-m">
                      {[b.grade_level, b.volume].filter(Boolean).join(' · ')}
                      {(b.grade_level || b.volume) ? ' · ' : ''}
                      <span className="eh-num">{b.unit_count}</span> 单元 · <span className="eh-num">{b.sentence_count}</span> 句
                    </div>
                    {b.description && <div className="eh-sn-bk-d">{b.description}</div>}
                  </div>
                  <EhIcon name="chevron" className="eh-sn-chev" />
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
