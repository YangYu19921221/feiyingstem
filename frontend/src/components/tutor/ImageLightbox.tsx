/**
 * 看大图(学习助手的记忆图;2026-10-27 用户「对话中返回的图片点击放大显示有问题」)。
 *
 * **必须 portal 到 body**: 聊天气泡有入场动画,带 transform 的祖先会变成 fixed 的包含块,
 * 放在气泡里的「全屏」遮罩只会盖住那个气泡(实测: 手机上缩在消息里、电脑上歪到一边、Esc 关不掉)。
 *
 * - 关: 右上角叉、点空白处、Esc;打开时焦点放在关闭键,关了回到原来的按钮;Tab 只在两个按钮间转
 * - 背后的页面不跟着滚(锁 body)
 * - 底部大按钮「听 xxx」;图可以长按保存(只有单词的画面,没有孩子的信息;学生端默认拦长按,这里放开)
 * - 2026-12 新设计「折纸课桌」: 样子在 styles/pages/tutor.css(eh-tu-lb);外层带 eh-root(portal 出去了拿不到页面的字体)
 */
import { memo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import EhIcon from '../eh/EhIcon';

function ImageLightbox({ url, word, onClose, onSpeak, speaking }: {
  url: string; word: string; onClose: () => void; onSpeak: () => void; speaking: boolean;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const speakRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Tab') {
        // 只有两个按钮: 在它们之间转,别跑到背后的页面
        e.preventDefault();
        (document.activeElement === closeRef.current ? speakRef.current : closeRef.current)?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [onClose]);

  return createPortal(
    <div
      className="eh-root eh-tu-lb"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${word} 的记忆图`}
    >
      <div className="eh-tu-lb-top">
        <p><span className="eh-word">{word}</span> 的记忆图</p>
        <button
          ref={closeRef}
          type="button"
          onClick={(e) => { e.stopPropagation(); onClose(); }}
          className="eh-tu-lb-x"
          aria-label="关闭"
        >
          <EhIcon name="close" />
        </button>
      </div>

      <div className="eh-tu-lb-mid">
        <img
          src={url}
          alt={`${word} 的记忆图`}
          data-allow-save
          onClick={(e) => e.stopPropagation()}
          className="allow-select"
        />
      </div>

      <div className="eh-tu-lb-bot">
        <button
          ref={speakRef}
          type="button"
          onClick={(e) => { e.stopPropagation(); onSpeak(); }}
          className="eh-btn eh-btn-white"
          aria-label={`听 ${word} 的发音`}
        >
          <EhIcon name="speaker" size={20} className={speaking ? 'eh-tu-speaking' : ''} />
          <span className="eh-trunc">听 <span className="eh-word">{word}</span></span>
        </button>
        <p>点空白处关闭 · 长按图片可以保存</p>
      </div>
    </div>,
    document.body,
  );
}

export default memo(ImageLightbox);
