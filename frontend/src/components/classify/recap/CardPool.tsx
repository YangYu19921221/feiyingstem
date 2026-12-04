/**
 * 单元复习 · 第二步「挑一挑」: 把桌上的卡分进「我会了 / 再练」两个筐。
 *
 * 发牌式: 桌上一次最多摆一批(手机 5 张、电脑 8 张),分走一张就从牌堆补一张到同一个位置;
 * 每张卡上直接有「会了 / 再练」按钮(点一下卡就飞进筐),拖到筐上也行;分错了 5 秒内能撤销;
 * 至少分 1 张就能「分好了」,全部分完自动进小结。「摇一摇」把桌上的卡重新洗一下。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PanInfo } from 'framer-motion'
import type { WordData } from '../../../api/progress'
import RecapCard, { type PoolCardState, type Verdict } from './RecapCard'
import FlyingCardLayer, { type FlyingCard } from './FlyingCardLayer'
import { useStageReport } from '../stageContext'
import '../../../styles/pages/result.css'

interface Props {
  words: WordData[]
  playAudio: (word: string, rate?: number, wordId?: number) => void
  onComplete: (result: {
    masteredWordIds: number[]
    practiceWords: WordData[]
  }) => void
  initialCards?: PoolCardState[]  // 用于 localStorage 恢复
}

// 发牌式:桌上最多一批,避免单词太多时一次铺满
// 手机竖屏一屏空间小,5 张最聚焦不挤;桌面 8 张是不挤又不冷清的舒适上限
const BATCH_MOBILE = 5
const BATCH_DESKTOP = 8
const isMobile = () => typeof window !== 'undefined' && window.innerWidth < 768
const pickBatch = () => (isMobile() ? BATCH_MOBILE : BATCH_DESKTOP)
const freshRotation = () => (Math.random() - 0.5) * 20
/** 刚补上来的那张卡 350ms 内的「会了 / 再练」不算(连点两下会把补上来的卡也分走) */
const FRESH_GUARD_MS = 350
const MOUNT_GUARD_MS = 700

/** 初始化:全部卡为数据源,只把前 batch 张未分类卡放上桌(active),其余在牌堆 */
function buildInitial(words: WordData[], initialCards?: PoolCardState[]) {
  const batch = pickBatch()
  const cards: PoolCardState[] = (initialCards && initialCards.length === words.length)
    ? initialCards.map(c => ({ ...c }))
    : words.map(w => ({
        word: w, x: 50, y: 50, rotation: 0, zIndex: 1, flipped: false, verdict: 'unknown' as Verdict,
      }))
  const activeIds: number[] = []
  let slot = 0
  for (const c of cards) {
    if (c.verdict !== 'unknown') continue
    if (slot >= batch) break
    c.rotation = freshRotation(); c.zIndex = slot + 1
    activeIds.push(c.word.id)
    slot++
  }
  return { cards, activeIds }
}

function shuffled<T>(list: T[]): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export default function CardPool({ words, playAudio, onComplete, initialCards }: Props) {
  const masteredBasketRef = useRef<HTMLDivElement>(null)
  const practiceBasketRef = useRef<HTMLDivElement>(null)
  const undoTimer = useRef<number | null>(null)
  const didFinish = useRef(false)
  const cardsRef = useRef<PoolCardState[]>([])
  const freshAt = useRef<Record<number, number>>({})
  const mountedAt = useRef(0)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const init = useMemo(() => buildInitial(words, initialCards), [])  // 仅挂载时
  const [cards, setCards] = useState<PoolCardState[]>(init.cards)
  const [activeIds, setActiveIds] = useState<number[]>(init.activeIds)

  const [lastSorted, setLastSorted] = useState<{ wordId: number; prev: Verdict } | null>(null)
  const [flying, setFlying] = useState<FlyingCard[]>([])
  const [caught, setCaught] = useState<{ mastered: number; practice: number }>({ mastered: 0, practice: 0 })
  // 拖动中指针悬停在哪个筐上方 → 该筐实时放大「准备接住」
  const [hoverBasket, setHoverBasket] = useState<'mastered' | 'practice' | null>(null)
  const flyId = useRef(0)

  const sortedCount = useMemo(() => cards.filter(c => c.verdict !== 'unknown').length, [cards])
  const masteredCount = useMemo(() => cards.filter(c => c.verdict === 'mastered').length, [cards])
  const practiceCount = useMemo(() => cards.filter(c => c.verdict === 'practice').length, [cards])
  const unknownCount = cards.length - sortedCount
  const deckCount = Math.max(0, unknownCount - activeIds.length)

  useStageReport({
    count: `${sortedCount}/${words.length}`,
    progress: 0.34 + (words.length > 0 ? (sortedCount / words.length) * 0.5 : 0),
  })

  function finish() {
    if (didFinish.current) return
    didFinish.current = true
    const latest = cardsRef.current.length > 0 ? cardsRef.current : cards
    const masteredWordIds: number[] = []
    const practiceWords: WordData[] = []
    for (const c of latest) {
      if (c.verdict === 'mastered') masteredWordIds.push(c.word.id)
      else if (c.verdict === 'practice') practiceWords.push(c.word)
    }
    onComplete({ masteredWordIds, practiceWords })
  }

  useEffect(() => { cardsRef.current = cards }, [cards])

  useEffect(() => {
    if (sortedCount === words.length && words.length > 0 && !didFinish.current) finish()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortedCount, words.length])

  useEffect(() => {
    mountedAt.current = Date.now()
    return () => {
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current)
    }
  }, [])

  // 回车 = 「分好了,看小结」(至少分了 1 张;按住不连发、输入法组字不算、焦点在按钮上让按钮自己响应)
  const finishRef = useRef<() => void>(() => {})
  useEffect(() => {
    finishRef.current = () => {
      if (sortedCount > 0 && Date.now() - mountedAt.current >= MOUNT_GUARD_MS) finish()
    }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return
      if (document.querySelector('[aria-modal="true"]')) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('button, a, input, textarea, [role="button"]')) return
      e.preventDefault()
      finishRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function flipCard(wordId: number) {
    setCards(prev => prev.map(c => c.word.id === wordId ? { ...c, flipped: !c.flipped } : c))
  }

  // 命中判定略放大: 两个筐都命中按最近的中心
  const MARGIN_X = 16
  const MARGIN_Y = 36
  function hitBasket(px: number, py: number): 'mastered' | 'practice' | null {
    const zones: { verdict: 'mastered' | 'practice'; rect: DOMRect; cx: number; cy: number }[] = []
    if (masteredBasketRef.current) {
      const r = masteredBasketRef.current.getBoundingClientRect()
      zones.push({ verdict: 'mastered', rect: r, cx: r.left + r.width / 2, cy: r.top + r.height / 2 })
    }
    if (practiceBasketRef.current) {
      const r = practiceBasketRef.current.getBoundingClientRect()
      zones.push({ verdict: 'practice', rect: r, cx: r.left + r.width / 2, cy: r.top + r.height / 2 })
    }
    const candidates = zones.filter(z =>
      px >= z.rect.left - MARGIN_X && px <= z.rect.right + MARGIN_X &&
      py >= z.rect.top - MARGIN_Y && py <= z.rect.bottom + MARGIN_Y)
    if (candidates.length === 0) return null
    candidates.sort((a, b) =>
      ((px - a.cx) ** 2 + (py - a.cy) ** 2) - ((px - b.cx) ** 2 + (py - b.cy) ** 2))
    return candidates[0].verdict
  }

  // 拖动中实时反馈:指针进入某个筐 → 该筐放大「准备接住」
  function handleDrag(_wordId: number, info: PanInfo) {
    const hit = hitBasket(info.point.x, info.point.y)
    setHoverBasket(prev => (prev === hit ? prev : hit))
  }

  /** 把一张卡放进筐: 飞过去、标记、从牌堆补一张到它的位置、记下来给「撤销」 */
  function sortInto(wordId: number, verdict: 'mastered' | 'practice', from: { x: number; y: number; w: number; h: number }) {
    const z = verdict === 'mastered'
      ? masteredBasketRef.current?.getBoundingClientRect()
      : practiceBasketRef.current?.getBoundingClientRect()
    const freed = cards.find(c => c.word.id === wordId)
    if (!freed || freed.verdict !== 'unknown' || !activeIds.includes(wordId)) return
    const prev = freed.verdict
    // 牌堆里下一张(未分类且不在桌上),发到刚空出的位置
    const deckCard = cards.find(c =>
      c.verdict === 'unknown' && c.word.id !== wordId && !activeIds.includes(c.word.id))

    if (z) {
      flyId.current += 1
      setFlying(p => [...p, {
        id: flyId.current, word: freed.word,
        from: { x: from.x, y: from.y }, to: { x: z.left + z.width / 2, y: z.top + z.height / 2 },
        verdict, rotation: freed.rotation * 0.18, w: from.w, h: from.h,
      }])
    }
    setCards(prevCards => prevCards.map(c => {
      if (c.word.id === wordId) return { ...c, verdict, flipped: false }
      if (deckCard && c.word.id === deckCard.word.id) {
        return { ...c, rotation: freshRotation(), zIndex: freed.zIndex }
      }
      return c
    }))
    if (deckCard) freshAt.current[deckCard.word.id] = Date.now()
    setActiveIds(prevIds => (deckCard
      ? prevIds.map(id => (id === wordId ? deckCard.word.id : id))
      : prevIds.filter(id => id !== wordId)))
    setLastSorted({ wordId, prev })
    if (undoTimer.current) window.clearTimeout(undoTimer.current)
    undoTimer.current = window.setTimeout(() => setLastSorted(null), 5000)
  }

  function handleSort(wordId: number, verdict: 'mastered' | 'practice', r: DOMRect) {
    if (Date.now() - (freshAt.current[wordId] || 0) < FRESH_GUARD_MS) return
    sortInto(wordId, verdict, { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height })
  }

  function handleDragEnd(wordId: number, info: PanInfo, r: DOMRect): boolean {
    setHoverBasket(null)
    const verdict = hitBasket(info.point.x, info.point.y)
    if (!verdict) return false
    sortInto(wordId, verdict, { x: info.point.x, y: info.point.y, w: r.width, h: r.height })
    return true
  }

  function removeFlying(id: number) {
    setFlying(prev => {
      const landed = prev.find(f => f.id === id)
      if (landed) {
        setCaught(c => landed.verdict === 'mastered'
          ? { ...c, mastered: c.mastered + 1 }
          : { ...c, practice: c.practice + 1 })
      }
      return prev.filter(f => f.id !== id)
    })
  }

  function undoLast() {
    if (!lastSorted) return
    const { wordId, prev } = lastSorted
    setCards(prevCards => prevCards.map(c =>
      c.word.id === wordId
        ? { ...c, verdict: prev, flipped: false, rotation: freshRotation() }
        : c
    ))
    if (prev === 'unknown') {
      // 撤回来的卡放回桌上第一张
      setActiveIds(ids => ids.includes(wordId) ? ids : [wordId, ...ids])
      freshAt.current[wordId] = Date.now()
    }
    setLastSorted(null)
    if (undoTimer.current) window.clearTimeout(undoTimer.current)
  }

  function shake() {
    setActiveIds(ids => shuffled(ids))
    setCards(prev => prev.map(c => (
      c.verdict === 'unknown' && activeIds.includes(c.word.id) ? { ...c, rotation: freshRotation() } : c
    )))
  }

  const byId = useMemo(() => new Map(cards.map(c => [c.word.id, c])), [cards])
  const visibleCards = activeIds
    .map(id => byId.get(id))
    .filter((c): c is PoolCardState => !!c && c.verdict === 'unknown')
  const undoCard = lastSorted ? byId.get(lastSorted.wordId) : null

  return (
    <>
      <main className="eh-stage-body eh-rs-pool">
        <div className="eh-rs-deckrow">
          <span className="eh-rs-deckinfo">
            分了 <b className="eh-num">{sortedCount}</b> 张 · 桌上还剩 <b className="eh-num">{unknownCount}</b> 张
            {deckCount > 0 && <span className="eh-rs-deckmore">(牌堆里 {deckCount} 张)</span>}
          </span>
          <button type="button" onClick={shake} className="eh-btn eh-btn-white eh-sm">
            <span aria-hidden="true">🎲</span>摇一摇
          </button>
        </div>

        <div className="eh-rs-table">
          {visibleCards.map(c => (
              <RecapCard
                key={c.word.id}
                card={c}
                onFlip={flipCard}
                onSort={handleSort}
                onDrag={handleDrag}
                onDragEnd={handleDragEnd}
                playAudio={playAudio}
              />
          ))}
        </div>

        <div className="eh-rs-bins">
          <div
            ref={masteredBasketRef}
            className={`eh-rs-bin is-know${hoverBasket === 'mastered' ? ' is-hover' : ''}`}
            aria-label={`我会了 ${masteredCount} 张`}
          >
            <span className="eh-tile-ico" aria-hidden="true">{hoverBasket === 'mastered' ? '🤲' : '🏆'}</span>
            <div>
              <div key={`m-${caught.mastered}`} className={`eh-rs-binn eh-num${caught.mastered > 0 ? ' is-pop' : ''}`}>{masteredCount}</div>
              <div className="eh-rs-bink">我会了</div>
            </div>
          </div>
          <div
            ref={practiceBasketRef}
            className={`eh-rs-bin is-again${hoverBasket === 'practice' ? ' is-hover' : ''}`}
            aria-label={`再练 ${practiceCount} 张`}
          >
            <span className="eh-tile-ico" aria-hidden="true">{hoverBasket === 'practice' ? '🤲' : '💪'}</span>
            <div>
              <div key={`p-${caught.practice}`} className={`eh-rs-binn eh-num${caught.practice > 0 ? ' is-pop' : ''}`}>{practiceCount}</div>
              <div className="eh-rs-bink">再练</div>
            </div>
          </div>
        </div>
      </main>

      <div className="eh-stage-dock eh-rs-pooldock">
        {lastSorted && undoCard && (
          <div className="eh-rs-undo eh-fade" role="status">
            <span>
              <b className="eh-word">{undoCard.word.word}</b> 放进了「{undoCard.verdict === 'mastered' ? '我会了' : '再练'}」
            </span>
            <button type="button" className="eh-btn eh-sm" onClick={undoLast}>撤销</button>
          </div>
        )}
        <button
          type="button"
          onClick={finish}
          disabled={sortedCount === 0}
          className="eh-btn eh-btn-primary eh-lg eh-block"
        >
          分好了,看小结
          <span className="eh-kbd eh-hide-m" aria-hidden="true">↵</span>
        </button>
        <p className="eh-rs-docknote">
          {sortedCount === 0 ? '至少分 1 张就能点 · ' : ''}点卡片看中文,长按读音;也能把卡拖进筐里
        </p>
      </div>

      {/* 飞进筐的过场层: portal 到 body,避免被有 transform 的祖先把 fixed 定位顶歪 */}
      {typeof document !== 'undefined' && createPortal(
        flying.map(f => (
          <FlyingCardLayer key={f.id} fly={f} onDone={removeFlying} />
        )),
        document.body,
      )}
    </>
  )
}
