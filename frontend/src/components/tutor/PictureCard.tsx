/**
 * 单词记忆图(2026-10-27,后端 services/word_picture)。
 *
 * 一个词全平台只画一张: 正在画时每 3 秒问一次,画好显示图;没画出来写明「没扣次数」。
 * 图在公开目录(只有单词的画面,没有孩子的信息),点一下放大看。
 * 图是 4:5: 上面是画,下面服务器印好了单词、音标、中文(画图模型拼不准单词,所以不让它写)。
 * 大图走 ImageLightbox(portal 到 body: 气泡的入场动画带 transform,遮罩放在气泡里只盖住那个气泡)。
 * 2026-12 新设计「折纸课桌」: 只换了样子(styles/pages/tutor.css 的 eh-tu-pic),轮询和放大没动。
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import EhIcon from '../eh/EhIcon';
import ImageLightbox from './ImageLightbox';
import { useAudio } from '../../hooks/useAudio';
import { getPicture, type PictureStatus } from '../../api/tutor';

const POLL_MS = 3000;
const MAX_POLL = 60; // 最多问 3 分钟(后端 5 分钟没画完算卡住)

function PictureCard({ picId, word, wordId, status: initStatus, url: initUrl }: {
  picId: number; word: string; wordId?: number; status: PictureStatus; url: string | null;
}) {
  const { playAudio } = useAudio();
  // 图下面印着单词: 点「听」读这个词(同一个 Edge TTS 英式女声;有 word_id 时按 id 读,区分一词多音)
  const [speaking, setSpeaking] = useState(false);
  const speakTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(speakTimer.current), []);
  const say = useCallback(() => {
    void playAudio(word, 1, wordId);
    setSpeaking(true);
    window.clearTimeout(speakTimer.current);
    speakTimer.current = window.setTimeout(() => setSpeaking(false), 1400);
  }, [playAudio, word, wordId]);
  const [status, setStatus] = useState<PictureStatus>(initStatus);
  const [url, setUrl] = useState<string | null>(initUrl);
  const [secs, setSecs] = useState(0);
  const [big, setBig] = useState(false);
  const close = useCallback(() => setBig(false), []);

  useEffect(() => {
    if (status !== 'pending') return;
    let alive = true;
    let n = 0;
    const tick = window.setInterval(() => setSecs((s) => s + 1), 1000);
    const poll = window.setInterval(() => {
      n += 1;
      getPicture(picId).then((p) => {
        if (!alive) return;
        if (p.status !== 'pending') {
          setStatus(p.status);
          setUrl(p.url);
        }
      }).catch(() => { /* 网断了下次再问 */ });
      if (n >= MAX_POLL) setStatus('failed');
    }, POLL_MS);
    return () => { alive = false; window.clearInterval(tick); window.clearInterval(poll); };
  }, [picId, status]);

  if (status === 'ready' && url) {
    return (
      <div className="eh-tu-icard eh-tu-pic">
        <button type="button" onClick={() => setBig(true)} className="eh-tu-pic-btn" aria-label={`放大看 ${word} 的记忆图`}>
          <img src={url} alt={`${word} 的记忆图`} className="tutor-in" loading="lazy" />
          <span className="eh-tu-pic-zoom" aria-hidden="true">⤢</span>
        </button>
        <button type="button" onClick={say} className="eh-btn eh-btn-sky eh-sm eh-block" aria-label={`听 ${word} 的发音`}>
          <EhIcon name="speaker" size={18} className={speaking ? 'eh-tu-speaking' : ''} />
          <span className="eh-trunc">听 <span className="eh-word">{word}</span></span>
        </button>
        <p className="eh-tu-pic-note">点图片能放大 · 这张图大家共用,再看不算次数</p>
        {big && <ImageLightbox url={url} word={word} onClose={close} onSpeak={say} speaking={speaking} />}
      </div>
    );
  }
  if (status === 'pending') {
    // 和画好的图同样大小占位(画好时不跳);进度条按 30 秒估,到 95% 停住等真的画完
    const pct = Math.min(95, Math.round((secs / 30) * 100));
    return (
      <div className="eh-tu-icard" style={{ maxWidth: 240 + 24 }}>
        <div className="eh-tu-pic-wait" role="status" aria-live="polite">
          <img className="eh-tu-pic-art tutor-scribble" src="/eh/art/tu-drawing.webp" alt="" />
          <span className="eh-b">正在画 <span className="eh-word">{word}</span></span>
          <span className="eh-t-xs eh-faint">
            {secs >= 40 ? '这张画得久一点,马上好' : '大约 30 秒,先往下看也行'}
          </span>
          <span className="eh-bar eh-thin" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
        </div>
      </div>
    );
  }
  return (
    <div className="eh-tu-icard eh-tu-pic-off eh-t-sm eh-muted">
      <span aria-hidden="true">🖼️</span>
      <span>{status === 'removed' ? '这张图被老师撤下了' : '这张图没画出来,没扣次数,过一会儿再让小鹰老师画一次'}</span>
    </div>
  );
}

export default memo(PictureCard);
