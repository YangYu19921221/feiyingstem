import { type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import EhIcon from './EhIcon';

/**
 * 子页面顶栏(返回 + 标题)。tab 页不用它;学习舞台用 EhStageTop。
 * back: 不传 = 浏览器后退,没有上一页(直接打开的链接)时回 fallback。
 */
export default function EhTopbar({ title, sub, right, back, fallback = '/student/dashboard', lined = false }: {
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  back?: string | (() => void);
  fallback?: string;
  lined?: boolean;
}) {
  const navigate = useNavigate();
  const goBack = () => {
    if (typeof back === 'function') { back(); return; }
    if (typeof back === 'string') { navigate(back); return; }
    if (window.history.length > 1) navigate(-1); else navigate(fallback);
  };
  return (
    <header className={`eh-topbar ${lined ? 'eh-lined' : ''}`}>
      <button type="button" className="eh-icon-btn" onClick={goBack} aria-label="返回"><EhIcon name="back" /></button>
      <div className="eh-title">{title}{sub ? <small>{sub}</small> : null}</div>
      <div className="eh-topbar-right">{right}</div>
    </header>
  );
}
