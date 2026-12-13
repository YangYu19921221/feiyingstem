/**
 * 错题本每个词下面的「看记忆图 / 画一张记忆图」(2026-10-27,后端 services/word_picture)。
 *
 * 一个词全平台只画一张: 先问有没有(不扣次数);有就直接打开,没有才写「画一张(用 1 次)」,
 * 孩子点了才扣次数开画。按钮文字必须把「要不要用次数」说清楚 —— 次数是家长花钱买的。
 *
 * 2026-12 新设计: 图放在底部弹层里看(电脑上居中);正在画时每 3 秒问一次(同 PictureCard 的节奏,关了弹层也接着问),
 * 画好显示图 + 「听 xxx」;没画出来写明「没扣次数」。图里只有单词的画面,没有孩子的信息,所以能长按保存。
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { getPicture, getWordPicture, requestWordPicture, type WordPictureOut } from '../../api/tutor';
import { getErrorMessage } from '../../utils/errorMessage';
import { useAudio } from '../../hooks/useAudio';
import { toast } from '../Toast';
import EhIcon from '../eh/EhIcon';
import EhSheet from '../eh/EhSheet';
import '../../styles/pages/mistakes.css';

const POLL_MS = 3000;
const MAX_POLL = 60; // 最多问 3 分钟(后端 5 分钟没画完算卡住)

function PictureBody({ pic, word, wordId, secs }: {
  pic: WordPictureOut; word: string; wordId: number; secs: number;
}) {
  const { playAudio } = useAudio();
  const [speaking, setSpeaking] = useState(false);
  const speakTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(speakTimer.current), []);
  const say = useCallback(() => {
    // 有 word_id 按 id 读(区分一词多音),和单词发音同一个声音
    void playAudio(word, 1, wordId);
    setSpeaking(true);
    window.clearTimeout(speakTimer.current);
    speakTimer.current = window.setTimeout(() => setSpeaking(false), 1400);
  }, [playAudio, word, wordId]);

  const pending = pic.status === 'pending';
  if (pic.status === 'ready' && pic.url) {
    return (
      <div className="eh-fade">
        <img
          className="eh-mk-pic allow-select"
          data-allow-save
          src={pic.url}
          alt={`${word} 的记忆图`}
        />
        <button type="button" className="eh-btn eh-btn-ghost eh-block eh-mk-pic-say eh-mt-12" onClick={say}>
          <EhIcon name="speaker" className={speaking ? 'eh-mk-speaking' : ''} /> 听 <span className="eh-word">{word}</span>
        </button>
        <p className="eh-t-xs eh-muted eh-center eh-mk-pic-note">这张图画好了,以后再看不扣次数。长按可以存到相册。</p>
      </div>
    );
  }
  if (pending) {
    // 和画好的图同样大小占位(画好时不跳);进度条按 30 秒估,到 95% 停住等真的画完
    const pct = Math.min(95, Math.round((secs / 30) * 100));
    return (
      <div className="eh-mk-pic eh-mk-pic-wait" role="status" aria-live="polite">
        <span className="eh-mk-pic-brush" aria-hidden>🖌️</span>
        <b>正在画 <span className="eh-word">{word}</span></b>
        <span className="eh-t-sm eh-muted">{secs >= 40 ? '这张画得久一点,马上好' : '大约 30 秒,关上弹层先看别的也行'}</span>
        <span className="eh-bar eh-thin eh-mk-pic-bar" aria-hidden><i style={{ width: `${pct}%` }} /></span>
      </div>
    );
  }
  return (
    <div className="eh-inset eh-t-sm eh-mk-pic-fail">
      {pic.status === 'removed' ? '这张图被老师撤下了。' : '这张图没画出来,没扣次数。过一会儿再点一次「看记忆图」。'}
    </div>
  );
}

function WordPictureButton({ wordId, word }: { wordId: number; word: string }) {
  const [pic, setPic] = useState<WordPictureOut | null>(null);
  const [asked, setAsked] = useState<null | { exists: boolean; cost: number; enabled: boolean }>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const [secs, setSecs] = useState(0);

  // 正在画: 每 3 秒问一次(同 PictureCard 的节奏)。放在按钮这一层: 孩子关了弹层也接着问,画好了按钮直接变「看记忆图」
  const pending = pic?.status === 'pending';
  const picId = pic?.pic_id;
  useEffect(() => {
    if (!pending || picId == null) return;
    let alive = true;
    let n = 0;
    const tick = window.setInterval(() => setSecs((x) => x + 1), 1000);
    const poll = window.setInterval(() => {
      n += 1;
      getPicture(picId).then((p) => {
        if (!alive) return;
        if (p.status !== 'pending') setPic(p);
      }).catch(() => { /* 网断了下次再问 */ });
      if (n >= MAX_POLL) setPic((cur) => (cur ? { ...cur, status: 'failed' } : cur));
    }, POLL_MS);
    return () => { alive = false; window.clearInterval(tick); window.clearInterval(poll); };
  }, [picId, pending]);

  const look = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await getWordPicture(wordId);
      setAsked({ exists: r.exists, cost: r.cost, enabled: r.enabled });
      if (r.exists && r.picture) { setSecs(0); setPic(r.picture); setOpen(true); }
    } catch (e) {
      toast.error(getErrorMessage(e, '没查到,再点一次'));
    } finally {
      setBusy(false);
    }
  };

  const draw = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await requestWordPicture(wordId);
      setSecs(0);
      setPic(r);
      setOpen(true);
      if (r.charged) toast.success(`开始画了,用掉 ${r.charged} 次`);
    } catch (e) {
      toast.error(getErrorMessage(e, '没画成,再点一次'));
    } finally {
      setBusy(false);
    }
  };

  let button: React.ReactNode;
  if (pic) {
    // 没画出来 / 被撤下: 再点一次重新问(和原来「过一会儿再让小鹰老师画一次」同一个意思)
    const again = pic.status === 'failed' || pic.status === 'removed';
    button = (
      <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-mk-act" disabled={busy}
        onClick={() => { if (again) { setPic(null); void look(); } else setOpen(true); }}>
        {pic.status === 'pending' ? '正在画记忆图…' : '看记忆图'}
      </button>
    );
  } else if (asked && !asked.exists) {
    if (!asked.enabled) return <span className="eh-t-xs eh-muted eh-mk-nopic">这个词还没有记忆图</span>;
    button = (
      <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-mk-act" onClick={() => { void draw(); }} disabled={busy}>
        {busy ? '正在开画…' : `画一张记忆图(用 ${asked.cost} 次)`}
      </button>
    );
  } else {
    button = (
      <button type="button" className="eh-btn eh-btn-ghost eh-sm eh-mk-act" onClick={() => { void look(); }} disabled={busy}>
        {busy ? '正在找…' : '看记忆图'}
      </button>
    );
  }

  return (
    <>
      {button}
      <EhSheet open={open && !!pic} onClose={close} label={`${word} 的记忆图`}
        title={<span data-autofocus tabIndex={-1}><span className="eh-word eh-mk-pic-word">{word}</span> 的记忆图</span>}>
        {pic && <PictureBody pic={pic} word={word} wordId={wordId} secs={secs} />}
      </EhSheet>
    </>
  );
}

export default memo(WordPictureButton);
