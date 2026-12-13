/**
 * 读一句话,同时告诉页面「现在读到第几个词」(2026-12-10 绘本: 读到哪个词哪个词亮)。
 * 声音和每个词的时间来自 GET /pronunciation/read-along(和全站发音同一个 Edge TTS 英式女声)。
 * - 时间接口失败时仍用同一播放器播放 Edge 原句,无高亮,也等到 ended 才继续
 * - 一次只有一个声音: 开始读之前调页面给的 stopOthers(停掉 useAudio 那边),页面读单词前要先调 stop()
 * - play(text, true) 等这一句读完(或被打断 / 没放出来)才返回,页面靠它一句接一句往下读
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import client from '../../api/client';
import { rawTtsUrl } from '../../hooks/useAudio';

export interface ReadMark { t: number; d: number; w: string }
export type PlayResult = 'ok' | 'blocked' | 'stale';

interface Loaded { url: string; marks: ReadMark[] }

const cache = new Map<string, Loaded>();
const LEAD = 0.06;   // 提前一点点亮,看着和声音对得上

function toBlobUrl(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
}

async function load(text: string): Promise<Loaded> {
  const hit = cache.get(text);
  if (hit) return hit;
  const r: { audio: string; marks: ReadMark[] } = await client.get('/pronunciation/read-along', { params: { text } });
  const got = { url: toBlobUrl(r.audio), marks: Array.isArray(r.marks) ? r.marks : [] };
  // 重复点同一句只保留一份音频,限制常驻的 Blob 数量。
  const other = cache.get(text);
  if (other) { URL.revokeObjectURL(got.url); return other; }
  if (cache.size >= 64) {
    const first = cache.keys().next().value;
    if (first !== undefined) {
      URL.revokeObjectURL(cache.get(first)!.url);
      cache.delete(first);
    }
  }
  cache.set(text, got);
  return got;
}

export function useReadAlong(stopOthers: () => void) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef(0);
  const tokenRef = useRef(0);
  /** text = 正在读 / 刚读完的那句;at = 读到第几个词(-1 还没开始,marks.length = 读完了) */
  const [state, setState] = useState<{ text: string; marks: ReadMark[]; at: number; playing: boolean } | null>(null);

  const stopLoop = () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); rafRef.current = 0; };

  const stop = useCallback(() => {
    tokenRef.current++;
    stopLoop();
    const a = audioRef.current;
    if (a) { try { a.pause(); } catch { /* 已经停了 */ } }
    setState((s) => (s ? { ...s, playing: false } : s));
  }, []);

  const reset = useCallback(() => { stop(); setState(null); }, [stop]);

  /** 读这一句。返回 ok 读了 / blocked 没放出来 / stale 被别的打断。
   *  untilEnd = 读完才返回 */
  const play = useCallback(async (text: string, untilEnd = false): Promise<PlayResult> => {
    const token = ++tokenRef.current;
    stopLoop();
    audioRef.current?.pause();
    stopOthers();
    let got: Loaded;
    try {
      got = await load(text);
    } catch {
      got = { url: rawTtsUrl(text), marks: [] };
    }
    if (token !== tokenRef.current) return 'stale';    // 等的时候又点了别的,这次作废
    if (!audioRef.current) audioRef.current = new Audio();
    const a = audioRef.current;
    a.src = got.url;
    a.currentTime = 0;
    setState({ text, marks: got.marks, at: -1, playing: true });
    const tick = () => {
      if (token !== tokenRef.current) return;
      const t = a.currentTime + LEAD;
      let at = -1;
      for (let i = 0; i < got.marks.length; i++) if (got.marks[i].t <= t) at = i;
      setState((s) => (s && s.text === text && s.at !== at ? { ...s, at } : s));
      rafRef.current = requestAnimationFrame(tick);
    };
    let finish: (ok: boolean) => void = () => {};
    const ended = new Promise<boolean>((resolve) => { finish = resolve; });
    a.onplaying = () => { stopLoop(); rafRef.current = requestAnimationFrame(tick); };
    a.onended = () => {
      finish(true);
      if (token !== tokenRef.current) return;
      stopLoop();
      setState((s) => (s && s.text === text ? { ...s, at: got.marks.length, playing: false } : s));
    };
    a.onpause = () => { if (!a.ended && a.paused) finish(false); };
    a.onerror = () => finish(false);
    const stopWatch = window.setInterval(() => { if (token !== tokenRef.current) finish(false); }, 200);
    const timeout = window.setTimeout(() => finish(false), 90000);
    try {
      const played = a.play().then(() => untilEnd ? ended : true);
      const ok = await Promise.race([played, ended]);
      if (token !== tokenRef.current) return 'stale';
      if (!ok) {
        stop();
        return 'blocked';
      }
      return 'ok';
    } catch {
      // 浏览器拦了自动播放: 不亮也不响,孩子点「听这一页」就好
      if (token === tokenRef.current) setState((s) => (s && s.text === text ? { ...s, playing: false } : s));
      return 'blocked';
    } finally {
      window.clearInterval(stopWatch);
      window.clearTimeout(timeout);
    }
  }, [stopOthers, stop]);

  useEffect(() => () => {
    tokenRef.current++;
    stopLoop();
    audioRef.current?.pause();
  }, []);

  return { play, stop, reset, state };
}

/** 把每个词的时间对到句子里的字符位置(按顺序找,大小写不分;找不到的词跳过) */
export function markRanges(sentence: string, marks: ReadMark[]): Array<{ start: number; end: number; i: number }> {
  const low = sentence.toLowerCase();
  const out: Array<{ start: number; end: number; i: number }> = [];
  let from = 0;
  marks.forEach((m, i) => {
    const w = (m.w || '').toLowerCase();
    if (!w) return;
    const at = low.indexOf(w, from);
    if (at < 0) return;
    out.push({ start: at, end: at + w.length, i });
    from = at + w.length;
  });
  return out;
}
