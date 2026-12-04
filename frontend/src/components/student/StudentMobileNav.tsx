import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getTutorStatus } from '../../api/tutor';
import EhIcon, { type EhIconName } from '../eh/EhIcon';

/**
 * 学生端主导航(2026-12 新设计「折纸课桌」): 今天 / 学习 / 问老师 / 乐园 / 我的。
 * 手机在底部,电脑(≥900)变成左边 96px 的竖栏。「问老师」在中间凸起、用小鹰老师头像,本校没开放时不出现。
 * 只在 tab 页和它们下面第一层的列表页出现;再往里(学习舞台、对战、问小鹰老师)不出现。
 */
const visiblePaths = new Set([
  '/dashboard',
  '/student/dashboard',
  '/student/learn',
  '/student/play',
  '/student/me',
  '/student/assignments',
  '/student/homework',
  '/student/reading',
  '/student/leaderboard',
  '/student/achievements',
  '/student/phonetics',
  '/student/phonetics/textbook',
  '/student/analytics',
  '/student/memory-curve',
  '/student/mistake-book',
  '/student/sentences',
  '/student/pet',
  '/student/join-class',
  '/student/handwriting',
  '/student/grammar',
  '/student/live',
  '/student/school-exams',
  '/subscription/redeem',
  '/pk/lobby',
]);

type Tab = { id: string; label: string; path: string; icon?: EhIconName; avatar?: string; active: (p: string) => boolean };

const TODAY: Tab = { id: 'today', label: '今天', path: '/student/dashboard', icon: 't_today',
  active: (p) => p === '/dashboard' || p === '/student/dashboard' || p === '/student/homework' || p === '/student/assignments' };
const LEARN: Tab = { id: 'learn', label: '学习', path: '/student/learn', icon: 't_learn',
  active: (p) => p === '/student/learn' || p.startsWith('/student/books') || p === '/student/memory-curve' || p.startsWith('/student/mistake')
    || p.startsWith('/student/phonetics') || p.startsWith('/student/sentences') || p.startsWith('/student/reading') || p.startsWith('/student/grammar')
    || p === '/student/analytics' || p.startsWith('/student/live') || p.startsWith('/student/handwriting') || p === '/student/paper-quiz'
    || p === '/student/school-exams' || p === '/student/competition' };
const ASK: Tab = { id: 'ask', label: '问老师', path: '/student/tutor', avatar: '/tutor-avatar.jpg',
  active: (p) => p === '/student/tutor' || p === '/student/homework-check' };
const PLAY: Tab = { id: 'play', label: '乐园', path: '/student/play', icon: 't_play',
  active: (p) => p === '/student/play' || p.startsWith('/student/pet') || p === '/student/leaderboard' || p === '/student/achievements' || p.startsWith('/pk') };
const ME: Tab = { id: 'me', label: '我的', path: '/student/me', icon: 't_me',
  active: (p) => p === '/student/me' || p === '/student/join-class' || p === '/subscription/redeem' };

export default function StudentMobileNav() {
  const location = useLocation();
  const navigate = useNavigate();
  // 「问小鹰老师」只在本校开放时进导航(学生第一次看到导航时问一次,之后不再问)
  const [tutorOn, setTutorOn] = useState(false);
  const askedTutor = useRef(false);
  const user = (() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null') as { role?: string } | null;
    } catch {
      return null;
    }
  })();
  const path = location.pathname;
  const studentSurfaceVisible = user?.role === 'student' && (
    path === '/dashboard'
    || path.startsWith('/student')
    || path.startsWith('/learn')
    || path.startsWith('/pk')
    || path === '/subscription/redeem'
  );
  const immersive = path.startsWith('/student/units/')
    || path.startsWith('/student/exam/')
    || path === '/student/competition'
    || path === '/student/completion'
    || path === '/student/mistake-practice'
    || path === '/student/mistake-challenge'
    || path.startsWith('/student/pet/battle')
    || path === '/student/pet/heal'
    || path === '/student/tutor'
    || path.startsWith('/pk/arena');
  const visible = studentSurfaceVisible && visiblePaths.has(path);

  useEffect(() => {
    if (!visible || askedTutor.current) return;
    askedTutor.current = true;
    getTutorStatus().then((s) => setTutorOn(s.enabled)).catch(() => setTutorOn(false));
  }, [visible]);

  useLayoutEffect(() => {
    document.body.classList.toggle('student-interface', Boolean(studentSurfaceVisible));
    document.body.classList.toggle('student-immersive', Boolean(studentSurfaceVisible && immersive));
    document.body.classList.toggle('student-mobile-nav-visible', visible);
    return () => {
      document.body.classList.remove('student-interface');
      document.body.classList.remove('student-immersive');
      document.body.classList.remove('student-mobile-nav-visible');
    };
  }, [visible, studentSurfaceVisible, immersive]);

  if (!visible) return null;

  const tabs: Tab[] = tutorOn ? [TODAY, LEARN, ASK, PLAY, ME] : [TODAY, LEARN, PLAY, ME];

  return (
    <nav className="eh-root eh-tabbar student-mobile-nav" data-tabs={tabs.length} aria-label="学生端主导航">
      <div className="eh-brand"><span className="eh-brand-mark" /></div>
      {tabs.map((t) => {
        const on = t.active(path);
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => navigate(t.path)}
            className={`eh-tab ${on ? 'eh-on' : ''} ${t.avatar ? 'eh-ask' : ''}`}
            aria-current={on ? 'page' : undefined}
          >
            <span className="eh-ico">
              {t.avatar ? <img src={t.avatar} alt="" /> : t.icon ? <EhIcon name={t.icon} /> : null}
            </span>
            <span>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
