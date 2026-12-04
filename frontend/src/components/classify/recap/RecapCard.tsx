/**
 * 单元复习「挑一挑」桌上的一张卡。
 * - 卡上直接有「会了 / 再练」两个按钮,点一下卡就飞进对应的筐(手机上小卡常拖不准,原来半路松手卡又弹回去)
 * - 拖照样能拖: 拖到筐上松手 = 放进那个筐;没落在筐上就弹回原位
 * - 点卡片中间翻面看中文和例句,再点翻回去;长按读音(0.8 秒内不重复读)
 */
import { useRef, useState, useCallback, useEffect } from 'react'
import { motion, type PanInfo } from 'framer-motion'
import type { WordData } from '../../../api/progress'
import { posMeaning } from '../../../utils/wordMeaning'
import EhIcon from '../../eh/EhIcon'

export type Verdict = 'unknown' | 'mastered' | 'practice'

export interface PoolCardState {
  word: WordData
  x: number          // 0-100 百分比(原来的散落摆法留下的字段;现在按桌上的格子排)
  y: number
  rotation: number   // -12..12 度
  zIndex: number
  flipped: boolean
  verdict: Verdict
}

interface Props {
  card: PoolCardState
  onFlip: (wordId: number) => void
  /** 点了「会了 / 再练」;from = 这张卡在屏幕上的位置(飞进筐的起点) */
  onSort: (wordId: number, verdict: 'mastered' | 'practice', from: DOMRect) => void
  onDrag: (wordId: number, info: PanInfo) => void
  /** 拖完松手;返回 true = 落在筐里了 */
  onDragEnd: (wordId: number, info: PanInfo, from: DOMRect) => boolean
  playAudio: (word: string, rate?: number, wordId?: number) => void
}

const LONG_PRESS_MS = 400
const AUDIO_THROTTLE_MS = 800

/** 单词越长字越小,保证一般的词一行放得下(短语在空格处换行) */
function wordSize(word: string): number {
  const n = word.length
  if (n <= 9) return 22
  if (n <= 12) return 19
  if (n <= 16) return 17
  return 15
}

export default function RecapCard({ card, onFlip, onSort, onDrag, onDragEnd, playAudio }: Props) {
  const longPressTimer = useRef<number | null>(null)
  const lastAudioAt = useRef<number>(0)
  const dragMoved = useRef<boolean>(false)
  const longPressed = useRef<boolean>(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const [isLongPressing, setIsLongPressing] = useState(false)
  const [dragging, setDragging] = useState(false)

  // 卸载时清理任何挂着的 timer
  useEffect(() => {
    return () => {
      if (longPressTimer.current !== null) {
        window.clearTimeout(longPressTimer.current)
        longPressTimer.current = null
      }
    }
  }, [])

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }, [])

  const say = useCallback(() => {
    const now = Date.now()
    if (now - lastAudioAt.current < AUDIO_THROTTLE_MS) return
    lastAudioAt.current = now
    setIsLongPressing(true)
    playAudio(card.word.word, 1, card.word.id)
    window.setTimeout(() => setIsLongPressing(false), 600)
  }, [card.word.word, card.word.id, playAudio])

  const handlePointerDown = useCallback(() => {
    dragMoved.current = false
    longPressed.current = false
    cancelLongPress()
    longPressTimer.current = window.setTimeout(() => {
      longPressed.current = true
      say()
    }, LONG_PRESS_MS)
  }, [cancelLongPress, say])

  const handleDragStart = useCallback(() => {
    dragMoved.current = true
    setDragging(true)
    cancelLongPress()
  }, [cancelLongPress])

  const handleClick = useCallback(() => {
    if (dragMoved.current || longPressed.current) return
    onFlip(card.word.id)
  }, [card.word.id, onFlip])

  const rect = () => rootRef.current?.getBoundingClientRect() ?? new DOMRect(0, 0, 0, 0)

  const handleDragEnd = useCallback((_: unknown, info: PanInfo) => {
    cancelLongPress()
    setDragging(false)
    onDragEnd(card.word.id, info, rootRef.current?.getBoundingClientRect() ?? new DOMRect(info.point.x, info.point.y, 0, 0))
  }, [card.word.id, onDragEnd, cancelLongPress])

  const handleDrag = useCallback((_: unknown, info: PanInfo) => {
    onDrag(card.word.id, info)
  }, [card.word.id, onDrag])

  // 按钮自己管点击: 不让它触发长按读音和翻面
  const stop = (e: React.PointerEvent | React.MouseEvent) => { e.stopPropagation() }
  const w = card.word
  const meaning = posMeaning(w)

  return (
    <div
      ref={rootRef}
      className={`eh-rs-rc${card.flipped ? ' is-flipped' : ''}${dragging ? ' is-dragging' : ''}`}
      style={{ '--rot': `${card.rotation * 0.18}deg` } as React.CSSProperties}
    >
      <motion.div
        drag
        dragSnapToOrigin
        dragMomentum={false}
        dragElastic={0.6}
        onPointerDown={handlePointerDown}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onPointerLeave={cancelLongPress}
        onDragStart={handleDragStart}
        onDrag={handleDrag}
        onDragEnd={handleDragEnd}
        whileDrag={{ scale: 1.06, zIndex: 50 }}
        onClick={handleClick}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); onFlip(w.id) }
        }}
        role="button"
        tabIndex={0}
        aria-pressed={card.flipped}
        aria-label={card.flipped ? `${w.word}:${meaning}。再点一下翻回去` : `${w.word},点一下看中文`}
        className="eh-rs-rcface"
        style={{ WebkitTouchCallout: 'none', userSelect: 'none', touchAction: 'none' }}
      >
        {!card.flipped ? (
          <>
            <div className="eh-word eh-rs-rcw" style={{ fontSize: wordSize(w.word) }}>{w.word}</div>
            {w.phonetic && <div className="eh-rs-rcip">{w.phonetic}</div>}
            <button
              type="button"
              className={`eh-speak eh-sm eh-rs-rcspeak${isLongPressing ? ' is-on' : ''}`}
              aria-label={`读 ${w.word}`}
              onPointerDown={stop}
              onClick={(e) => { stop(e); lastAudioAt.current = 0; say() }}
            >
              <EhIcon name="speaker" />
            </button>
          </>
        ) : (
          <>
            <div className="eh-rs-rczh">{meaning}</div>
            {w.example_sentence && <div className="eh-rs-rceg">{w.example_sentence}</div>}
            <span className="eh-rs-rchint">再点一下翻回去</span>
          </>
        )}
      </motion.div>
      <div className="eh-rs-rctwo">
        <button
          type="button"
          className="eh-rs-rck"
          onPointerDown={stop}
          onClick={(e) => { stop(e); onSort(w.id, 'mastered', rect()) }}
          aria-label={`${w.word} 会了`}
        >
          会了
        </button>
        <button
          type="button"
          className="eh-rs-rcr"
          onPointerDown={stop}
          onClick={(e) => { stop(e); onSort(w.id, 'practice', rect()) }}
          aria-label={`${w.word} 再练`}
        >
          再练
        </button>
      </div>
    </div>
  )
}
