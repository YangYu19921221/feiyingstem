import { motion } from 'framer-motion'
import type { WordData } from '../../../api/progress'

export interface FlyingCard {
  id: number              // 自增 key
  word: WordData
  from: { x: number; y: number }   // 起点(卡片中心 / 松手点,视口坐标 px)
  to: { x: number; y: number }     // 筐的中心(视口坐标 px)
  verdict: 'mastered' | 'practice'
  rotation: number
  /** 飞出去那张卡的大小(和桌上那张一样大,松手瞬间视觉连续) */
  w: number
  h: number
}

interface Props {
  fly: FlyingCard
  onDone: (id: number) => void
}

const EASE = [0.16, 1, 0.3, 1] as const  // ease-out-expo,丝滑收束

/**
 * 卡片放进筐里的「飞入并收窄」过场。
 * 从起点飞向筐的中心,过程中宽度快速收窄、高度只略缩,像一张卡被竖着塞进投币口,最后淡出。
 * 只动 transform / opacity;系统开了「减少动态效果」直接快速淡出。
 */
export default function FlyingCardLayer({ fly, onDone }: Props) {
  const reduce =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const baseStyle: React.CSSProperties = {
    position: 'fixed',
    left: fly.from.x - fly.w / 2,
    top: fly.from.y - fly.h / 2,
    width: fly.w,
    height: fly.h,
    zIndex: 1000,
    pointerEvents: 'none',
  }
  const dx = fly.to.x - fly.from.x
  const dy = fly.to.y - fly.from.y
  const cls = `eh-root eh-rs-flycard ${fly.verdict === 'mastered' ? 'is-know' : 'is-again'}`

  if (reduce) {
    return (
      <motion.div
        initial={{ opacity: 0.9 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onAnimationComplete={() => onDone(fly.id)}
        style={{ ...baseStyle, transform: `translate(${dx}px, ${dy}px) scale(.4)` }}
        className={cls}
      >
        <span className="eh-word">{fly.word.word}</span>
      </motion.div>
    )
  }

  return (
    <motion.div
      initial={{ x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1, rotate: fly.rotation }}
      animate={{
        x: dx,
        y: dy,
        // 宽变窄: 1 → 略撑 → 收到很窄;高度只收一半,像竖条被吸进去
        scaleX: [1, 1.05, 0.06],
        scaleY: [1, 1.05, 0.4],
        opacity: [1, 1, 0],
        rotate: 0,
      }}
      transition={{ duration: 0.6, ease: EASE, times: [0, 0.22, 1] }}
      onAnimationComplete={() => onDone(fly.id)}
      style={{ ...baseStyle, transformOrigin: 'center center' }}
      className={cls}
    >
      <span className="eh-word">{fly.word.word}</span>
    </motion.div>
  )
}
