/**
 * 语音校验卡片 - 使用 Whisper 本地语音识别
 * 显示英文单词 → 自动录音3秒 → 发送后端 Whisper 识别 → 对了立马过，错了播放正确发音后自动重录
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import type { WordData } from '../../api/progress';
import { verifyWordPronunciation } from '../../api/pronunciation';
import ColoredWord from '../ColoredWord';
import AutoFitText from '../AutoFitText';
import EhIcon from '../eh/EhIcon';
import { SpeakerGlyph } from './SpeakerButton';
import { EhIpaLine, EhMeaning } from './DictationPhase';
import '../../styles/pages/classify-steps.css';

interface SpeechVerifyCardProps {
  word: WordData;
  onNext: () => void;
  onSkip?: () => void;
  playAudio: (word: string, rate?: number, wordId?: number) => void;
  disabled?: boolean;
}

type VerifyPhase = 'recording' | 'evaluating' | 'success' | 'error' | 'mic-error';

const RECORD_MAX_DURATION = 3000; // 最长录音 3 秒
const VAD_SILENCE_THRESHOLD = 0.01; // 静音能量阈值
const VAD_SILENCE_DURATION = 600; // 静音持续 600ms 则自动停止

export default function SpeechVerifyCard({
  word,
  onNext,
  onSkip,
  playAudio,
  disabled = false,
}: SpeechVerifyCardProps) {
  const [phase, setPhase] = useState<VerifyPhase>('recording');
  const [transcript, setTranscript] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [score, setScore] = useState<number | null>(null);

  const mountedRef = useRef(true);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startRecordingRef = useRef<() => void>(() => {});
  const analyserRef = useRef<AnalyserNode | null>(null);
  const vadTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const cleanup = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (recorderRef.current?.state === 'recording') {
      try { recorderRef.current.stop(); } catch { /* ignore */ }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    recorderRef.current = null;
  }, []);

  // 开始录音 → 自动停止 → 送 Whisper 识别
  const startRecording = useCallback(async () => {
    if (!mountedRef.current) return;
    cleanup();
    chunksRef.current = [];
    setPhase('recording');
    setErrorMsg('');
    setTranscript('');
    setScore(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }

      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm',
      });

      // VAD: 用 AnalyserNode 实时检测音量，说完自动停录
      let hadSpeech = false;
      let silenceStart = 0;
      try {
        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        analyserRef.current = analyser;
        const dataArr = new Float32Array(analyser.fftSize);

        vadTimerRef.current = setInterval(() => {
          if (!analyserRef.current || recorderRef.current?.state !== 'recording') return;
          analyserRef.current.getFloatTimeDomainData(dataArr);
          // RMS 能量
          let sum = 0;
          for (let i = 0; i < dataArr.length; i++) sum += dataArr[i] * dataArr[i];
          const rms = Math.sqrt(sum / dataArr.length);

          if (rms > VAD_SILENCE_THRESHOLD) {
            hadSpeech = true;
            silenceStart = 0;
          } else if (hadSpeech) {
            if (silenceStart === 0) {
              silenceStart = Date.now();
            } else if (Date.now() - silenceStart >= VAD_SILENCE_DURATION) {
              // 说完了，自动停录
              if (recorderRef.current?.state === 'recording') {
                recorderRef.current.stop();
              }
            }
          }
        }, 50);
      } catch {
        // AudioContext 不可用时忽略 VAD，靠超时兜底
      }

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        streamRef.current = null;
        if (!mountedRef.current || chunksRef.current.length === 0) return;

        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });

        // 前端噪音检测：录音文件太小说明没有有效语音
        if (blob.size < 3000) {
          if (!mountedRef.current) return;
          setTranscript('');
          setErrorMsg('未检测到语音，请靠近麦克风重新朗读');
          setPhase('error');
          timerRef.current = setTimeout(() => {
            if (mountedRef.current) startRecordingRef.current();
          }, 1500);
          return;
        }

        // 送 Whisper 识别
        setPhase('evaluating');
        try {
          const result = await verifyWordPronunciation(blob, word.word);
          if (!mountedRef.current) return;

          setTranscript(result.transcript);
          setScore(result.score ?? null);

          if (result.matched) {
            setPhase('success');
            // 延迟一下让用户看到分数
            timerRef.current = setTimeout(() => {
              if (mountedRef.current) onNext();
            }, 1200);
          } else {
            setPhase('error');
            playAudio(word.word, 1, word.id);
            timerRef.current = setTimeout(() => {
              if (mountedRef.current) startRecordingRef.current();
            }, 2000);
          }
        } catch (err) {
          if (!mountedRef.current) return;
          setErrorMsg(err instanceof Error ? err.message : '识别失败');
          setPhase('error');
          timerRef.current = setTimeout(() => {
            if (mountedRef.current) startRecordingRef.current();
          }, 1500);
        }
      };

      recorderRef.current = recorder;
      recorder.start(100);

      // 最长 3 秒兜底停止（VAD 会更早停）
      timerRef.current = setTimeout(() => {
        if (recorderRef.current?.state === 'recording') {
          recorderRef.current.stop();
        }
      }, RECORD_MAX_DURATION);
    } catch (err) {
      if (!mountedRef.current) return;
      setPhase('mic-error');
      setErrorMsg(
        (err instanceof DOMException && err.name === 'NotAllowedError')
          ? '请允许麦克风权限'
          : '无法访问麦克风',
      );
    }
  }, [word.word, onNext, playAudio, cleanup]);

  // 保持 ref 最新
  useEffect(() => {
    startRecordingRef.current = startRecording;
  }, [startRecording]);

  // 切换单词时自动开始
  useEffect(() => {
    mountedRef.current = true;
    if (disabled) {
      return () => {
        mountedRef.current = false;
        cleanup();
      };
    }
    const t = setTimeout(() => startRecordingRef.current(), 400);
    return () => {
      mountedRef.current = false;
      clearTimeout(t);
      cleanup();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id, disabled]);

  // ---------- 下面只管样子 ----------
  const head = (
    <>
      <AutoFitText maxPx={48} minPx={22} fitKey={word.word} className="eh-cs-speech-word eh-cs-syl">
        <ColoredWord word={word.word} syllables={word.syllables} />
      </AutoFitText>
      <EhIpaLine phonetic={word.phonetic} />
      <EhMeaning word={word} className="eh-cs-mean eh-cs-speech-mean" />
    </>
  );

  // 麦克风不可用
  if (phase === 'mic-error') {
    return (
      <MotionConfig reducedMotion="user">
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        className="eh-root eh-cs eh-cs-speechwrap"
      >
        <article className="eh-qcard eh-cs-card eh-cs-speech">
          {head}
          <div className="eh-cs-fb eh-cs-fb-warn" role="alert">
            <img className="eh-permart" src="/eh/art/perm-mic.webp" alt="" />
            <div>
              <b>{errorMsg}</b>
              <span>没有麦克风也能往下学,这一步先跳过。</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { if (disabled) return; onNext(); }}
            disabled={disabled}
            className="eh-btn eh-btn-primary eh-lg eh-block"
          >
            跳过,下一个
          </button>
        </article>
      </motion.div>
      </MotionConfig>
    );
  }

  const ring = 2 * Math.PI * 44;
  const scoreRing = 2 * Math.PI * 42;
  // 分数颜色: 90 以上绿、70 以上天蓝、再低黄(和原来同三档)
  const tone = score !== null && score >= 90 ? 'is-great' : score !== null && score >= 70 ? 'is-good' : 'is-ok';

  return (
    <MotionConfig reducedMotion="user">
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      className="eh-root eh-cs eh-cs-speechwrap"
    >
      <article className="eh-qcard eh-cs-card eh-cs-speech">
        {head}

        <div className="eh-cs-speech-stage" aria-live="polite">
          <AnimatePresence mode="wait">
            {/* 正在录音: 麦克风 + 一圈倒计时 + 往外扩的波纹 */}
            {phase === 'recording' && (
              <motion.div key="recording" className="eh-cs-speech-state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div className="eh-cs-mic is-recording">
                  <span className="eh-cs-mic-pulse" aria-hidden="true" />
                  <span className="eh-cs-mic-pulse" aria-hidden="true" />
                  <svg className="eh-cs-mic-ring" viewBox="0 0 100 100" aria-hidden="true">
                    <circle cx="50" cy="50" r="44" fill="none" stroke="var(--orange-soft)" strokeWidth="5" />
                    <motion.circle
                      cx="50" cy="50" r="44"
                      fill="none" stroke="var(--orange)" strokeWidth="5" strokeLinecap="round"
                      strokeDasharray={ring}
                      initial={{ strokeDashoffset: 0 }}
                      animate={{ strokeDashoffset: ring }}
                      transition={{ duration: RECORD_MAX_DURATION / 1000, ease: 'linear' }}
                    />
                  </svg>
                  <span className="eh-cs-mic-core"><EhIcon name="mic" /></span>
                </div>
                <div className="eh-cs-bars" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
                <p className="eh-cs-speech-say">大声读出这个单词</p>
                <p className="eh-cs-speech-sub">读完停一下,会自己停</p>
              </motion.div>
            )}

            {/* 识别中 */}
            {phase === 'evaluating' && (
              <motion.div key="evaluating" className="eh-cs-speech-state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div className="eh-cs-bars is-listening" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <i key={i} />)}</div>
                <p className="eh-cs-speech-say">正在听你读得怎么样…</p>
              </motion.div>
            )}

            {/* 通过: 分数环 */}
            {phase === 'success' && (
              <motion.div key="success" className="eh-cs-speech-state" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                <div className={`eh-cs-score ${tone}`}>
                  <svg viewBox="0 0 100 100" aria-hidden="true">
                    <circle cx="50" cy="50" r="42" fill="none" stroke="var(--paper-2)" strokeWidth="8" />
                    <motion.circle
                      cx="50" cy="50" r="42"
                      fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round"
                      strokeDasharray={scoreRing}
                      initial={{ strokeDashoffset: scoreRing }}
                      animate={{ strokeDashoffset: scoreRing * (1 - (score || 0) / 100) }}
                      transition={{ duration: 0.8, ease: 'easeOut' }}
                    />
                  </svg>
                  <b className="eh-num">{score ?? 0}</b>
                </div>
                <p className={`eh-cs-speech-say ${tone}`}>
                  {score !== null && score >= 90 ? '发音优秀!' : score !== null && score >= 70 ? '发音不错!' : '发音通过'}
                </p>
              </motion.div>
            )}

            {/* 没通过: 放一遍正确发音,马上再录 */}
            {phase === 'error' && (
              <motion.div key="error" className="eh-cs-speech-state" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {score !== null && score > 0 ? (
                  <>
                    <div className="eh-cs-score is-low">
                      <svg viewBox="0 0 100 100" aria-hidden="true">
                        <circle cx="50" cy="50" r="42" fill="none" stroke="var(--paper-2)" strokeWidth="8" />
                        <motion.circle
                          cx="50" cy="50" r="42"
                          fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round"
                          strokeDasharray={scoreRing}
                          initial={{ strokeDashoffset: scoreRing }}
                          animate={{ strokeDashoffset: scoreRing * (1 - score / 100) }}
                          transition={{ duration: 0.6 }}
                        />
                      </svg>
                      <b className="eh-num">{score}</b>
                    </div>
                    <p className="eh-cs-speech-say is-low">还差一点,再试试!</p>
                    <p className="eh-cs-speech-sub">60 分以上通过</p>
                  </>
                ) : transcript ? (
                  <p className="eh-cs-speech-heard">听到的是「<b>{transcript}</b>」</p>
                ) : (
                  <p className="eh-cs-speech-sub">没听到声音</p>
                )}
                {!score && <p className="eh-cs-speech-say is-low">再读一遍!</p>}
                {errorMsg && <p className="eh-cs-speech-sub">{errorMsg}</p>}
                <p className="eh-cs-speech-replay"><SpeakerGlyph playing className="eh-cs-btn-glyph" />听一遍正确发音,马上再录</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 跳过 - 录音/识别/没通过时都有(过 1 秒才出来,免得一进来就点到) */}
        {onSkip && phase !== 'success' && (
          <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1 }}
            onClick={() => { if (disabled) return; cleanup(); onSkip(); }}
            disabled={disabled}
            className="eh-btn eh-btn-text eh-cs-speech-skip"
          >
            跳过(标记为未掌握)
          </motion.button>
        )}
      </article>
    </motion.div>
    </MotionConfig>
  );
}
