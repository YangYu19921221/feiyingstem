/**
 * 单元复习 · 第三步「小结」: 只说分了多少;要再练的可以马上听写一遍,也能直接去结算。
 * 全部「我会了」时换成「单元收官 · 完美」+ 领取奖励。
 * 主按钮和上一步「分好了」在同一个位置: 出现后 350ms 内的点击 / 回车不算(防一下点穿)。
 */
import { useCallback, useEffect, useRef } from 'react'
import type { WordData } from '../../../api/progress'
import useAccidentalTapGuard from '../../../hooks/useAccidentalTapGuard'
import { useStageReport } from '../stageContext'
import '../../../styles/pages/result.css'

interface Props {
  unitName?: string
  masteredCount: number
  practiceWords: WordData[]
  onRetryDictation: (words: WordData[]) => void
  onSkipToSummary: () => void
}

const SHOW_CHIPS = 12

export default function RecapSummary({
  unitName, masteredCount, practiceWords, onRetryDictation, onSkipToSummary,
}: Props) {
  const total = masteredCount + practiceWords.length
  const isPerfect = practiceWords.length === 0 && masteredCount > 0
  const { markShown, isAccidentalTap } = useAccidentalTapGuard(350)
  useEffect(() => { markShown() }, [markShown])

  useStageReport({ count: `${total}/${total}`, progress: 0.9 })

  const retry = useCallback(() => {
    if (isAccidentalTap() || practiceWords.length === 0) return
    onRetryDictation(practiceWords)
  }, [isAccidentalTap, practiceWords, onRetryDictation])
  const skip = useCallback(() => {
    if (isAccidentalTap()) return
    onSkipToSummary()
  }, [isAccidentalTap, onSkipToSummary])

  // 回车 = 主按钮(完美: 领取奖励;否则: 立刻听写)
  const mainRef = useRef<() => void>(() => {})
  useEffect(() => { mainRef.current = isPerfect ? skip : retry })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return
      if (document.querySelector('[aria-modal="true"]')) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('button, a, input, textarea')) return
      e.preventDefault()
      mainRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <main className="eh-stage-body eh-rs-recapsum">
        {isPerfect ? (
          <article className="eh-qcard eh-rs-rsum is-perfect">
            <span className="eh-rs-rsumburst" aria-hidden="true" />
            <img src="/eh/art/result-review-great.webp" alt="" width={140} height={140} className="eh-rs-rsumart" draggable={false} />
            <h1 className="eh-h2">单元收官 · 完美</h1>
            <p className="eh-rs-rsumtext">
              {unitName ? `《${unitName}》` : ''}全部 <b className="eh-num">{masteredCount}</b> 个词都被你认领,了不起。
            </p>
            <p className="eh-rs-rsumtotal">共 {total} 个词</p>
          </article>
        ) : (
          <article className="eh-qcard eh-rs-rsum">
            <img src="/eh/art/review.webp" alt="" width={130} height={130} className="eh-rs-rsumart" draggable={false} />
            <h1 className="eh-h2">单元复习完成</h1>
            <div className="eh-rs-rsumchips">
              <span className="eh-chip eh-green eh-lg">我会了 <b className="eh-num">{masteredCount}</b></span>
              <span className="eh-chip eh-coral eh-lg">再练 <b className="eh-num">{practiceWords.length}</b></span>
            </div>
            {practiceWords.length > 0 && (
              <>
                <p className="eh-rs-rsumtext">这 {practiceWords.length} 个再听写一遍,记得更牢</p>
                <div className="eh-rs-chips eh-rs-chipscenter">
                  {practiceWords.slice(0, SHOW_CHIPS).map(w => (
                    <span key={w.id} className="eh-rs-wchip eh-word">{w.word}</span>
                  ))}
                  {practiceWords.length > SHOW_CHIPS && (
                    <span className="eh-rs-wchip eh-rs-wchipmore">+{practiceWords.length - SHOW_CHIPS}</span>
                  )}
                </div>
              </>
            )}
            <p className="eh-rs-rsumtotal">本单元一共 {total} 个词</p>
          </article>
        )}
      </main>

      <div className="eh-stage-dock eh-rs-recapdock">
        {isPerfect ? (
          <button type="button" onClick={skip} className="eh-btn eh-btn-green eh-lg eh-block">
            领取奖励
            <span className="eh-kbd eh-hide-m" aria-hidden="true">↵</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={retry}
              disabled={practiceWords.length === 0}
              className="eh-btn eh-btn-primary eh-lg eh-block"
            >
              立刻听写这 {practiceWords.length} 个
              <span className="eh-kbd eh-hide-m" aria-hidden="true">↵</span>
            </button>
            <button type="button" onClick={skip} className="eh-btn eh-btn-text eh-block">
              跳过,去结算
            </button>
          </>
        )}
      </div>
    </>
  )
}
