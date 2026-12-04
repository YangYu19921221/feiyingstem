/**
 * 单元复习 · 第一步「过一遍」: 本单元的词一张张闪过,每张停 2.5 秒并自动读一遍;都认识就点「跳过」直接去挑。
 * 深色只铺在舞台顶栏下面(顶栏的 ✕ 退出、步骤条照旧看得见),别的步骤还是浅色学习舞台。
 * 计时、读音、跳过的逻辑和原来一样: 入场 0.4s → 停 1.5s → 出场 0.4s → 间隔 0.2s;卸载清干净所有 timer。
 */
import { useEffect, useState, useRef } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import type { WordData } from '../../../api/progress'
import { posMeaning } from '../../../utils/wordMeaning'
import ColoredWord from '../../ColoredWord'
import { useStageReport } from '../stageContext'
import '../../../styles/pages/result.css'

interface Props {
  words: WordData[]
  playAudio: (word: string, rate?: number, wordId?: number) => void
  onDone: () => void
}

const ENTER_MS = 400
const HOLD_MS = 1500
const EXIT_MS = 400
const GAP_MS = 200
const PER_CARD_MS = ENTER_MS + HOLD_MS + EXIT_MS + GAP_MS
const MOUNT_GUARD_MS = 700

export default function FlashStage({ words, playAudio, onDone }: Props) {
  const [index, setIndex] = useState(0)
  // 跳过了,或者全部播完: 盖上「现在挑一挑」那一屏,稍等再进下一步
  const [skipped, setSkipped] = useState(false)
  const showCurtain = skipped || index >= words.length
  const advanceTimer = useRef<number | null>(null)
  const audioTimer = useRef<number | null>(null)
  const cancelled = useRef(false)
  const doneCalled = useRef(false)
  const mountedAt = useRef(0)
  const reduce = useReducedMotion()

  const shown = Math.min(index + 1, words.length)
  // 顶栏右上角写「第几张」,步骤条「复习」那一段走到三分之一
  useStageReport({
    count: `${shown}/${words.length}`,
    progress: words.length > 0 ? (shown / words.length) * 0.34 : 0,
  })

  // 卸载时清干净所有 timer + 标记取消
  useEffect(() => {
    cancelled.current = false
    mountedAt.current = Date.now()
    return () => {
      cancelled.current = true
      if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current)
      if (audioTimer.current !== null) window.clearTimeout(audioTimer.current)
    }
  }, [])

  useEffect(() => {
    if (skipped) return
    if (index >= words.length) {
      // 全部播完, 黑屏过渡然后调 onDone
      const t = window.setTimeout(() => {
        if (!cancelled.current && !doneCalled.current) {
          doneCalled.current = true
          onDone()
        }
      }, 800)
      return () => window.clearTimeout(t)
    }
    const word = words[index]
    // 入场后 0.2s 触发 TTS
    audioTimer.current = window.setTimeout(() => {
      if (!cancelled.current) playAudio(word.word, 1, word.id)
    }, ENTER_MS - 200 > 0 ? ENTER_MS - 200 : 0)
    advanceTimer.current = window.setTimeout(() => {
      if (!cancelled.current) setIndex(i => i + 1)
    }, PER_CARD_MS)
    return () => {
      if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current)
      if (audioTimer.current !== null) window.clearTimeout(audioTimer.current)
    }
  }, [index, words, playAudio, onDone, skipped])

  function skip() {
    if (showCurtain) return
    // 上一页(过关页)那一下点 / 回车穿过来,别直接把这一步跳掉
    if (Date.now() - mountedAt.current < MOUNT_GUARD_MS) return
    setSkipped(true)
    window.setTimeout(() => {
      if (!cancelled.current && !doneCalled.current) {
        doneCalled.current = true
        onDone()
      }
    }, 500)
  }
  const skipRef = useRef(skip)
  useEffect(() => { skipRef.current = skip })

  // 回车 = 「都认识,跳过」(按住不连发、输入法组字不算、弹层开着不算)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return
      if (document.querySelector('[aria-modal="true"]')) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('button, a, input, textarea')) return
      e.preventDefault()
      skipRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (showCurtain) {
    return (
      <div className="eh-rs-flash eh-rs-flashcurtain" role="status">
        <p>现在挑一挑:哪些会了、哪些要再练</p>
      </div>
    )
  }

  const current = words[index]

  return (
    <div className="eh-rs-flash" role="region" aria-label="快速过一遍本单元的词">
      <div className="eh-rs-flashtop">
        <span className="eh-rs-flashcnt eh-num" aria-live="off">{shown} / {words.length}</span>
        {/* 已经熟悉的学生可随时跳过快闪,直接进分类 */}
        <button type="button" className="eh-rs-flashskip" onClick={skip}>
          都认识,跳过 ›<span className="eh-kbd eh-hide-m" aria-hidden="true">↵</span>
        </button>
      </div>

      <div className="eh-rs-flashmid">
        <AnimatePresence mode="wait">
          {current && (
            <motion.div
              key={current.id}
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.86, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 1.06 }}
              transition={{ duration: ENTER_MS / 1000, ease: [0.16, 1, 0.3, 1] }}
              className="eh-rs-flashcard"
            >
              <div className="eh-bigword eh-rs-flashword" aria-label={current.word}>
                <ColoredWord word={current.word} syllables={current.syllables} />
              </div>
              {current.phonetic && <div className="eh-rs-flashipa">{current.phonetic}</div>}
              <div className="eh-rs-flashmn">{posMeaning(current)}</div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="eh-rs-flashfoot">
        <div className="eh-rs-flashtick" aria-hidden="true"><b style={{ width: `${(shown / Math.max(1, words.length)) * 100}%` }} /></div>
        <p className="eh-rs-flashcap">每张停 2.5 秒,会自动读 · 读完 {words.length} 张进入「挑一挑」</p>
      </div>
    </div>
  )
}
