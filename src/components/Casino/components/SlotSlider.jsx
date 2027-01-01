/**
 * Zieht zufällig den nächsten Bonus, der geöffnet wird.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../../i18n/useT'
import './slotSlider.css'

const STEP_PX = 130 // Kachel 120 + Abstand 10, siehe slotSlider.css
const STRIP_ITEMS = 320
const DRAW_MS = 4000

export default function SlotSlider({ slots = [], openedSlugs = [], onWinner }) {
  const t = useT()
  const [offset, setOffset] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [winnerName, setWinnerName] = useState('')
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const openedSet = useMemo(() => new Set(openedSlugs), [openedSlugs])
  const availableSlots = useMemo(() => slots.filter((slot) => !openedSet.has(slot.slug)), [slots, openedSet])
  const stripItems = useMemo(() => {
    const repeat = slots.length ? Math.max(20, Math.ceil(STRIP_ITEMS / slots.length)) : 0
    return Array.from({ length: repeat }, () => slots).flat()
  }, [slots])

  const spin = () => {
    if (spinning || availableSlots.length === 0) return
    const winner = availableSlots[Math.floor(Math.random() * availableSlots.length)]
    // In der hinteren Hälfte landen, damit der Streifen sichtbar läuft.
    const places = stripItems.flatMap((slot, i) => (slot.slug === winner.slug && i >= stripItems.length / 2 ? [i] : []))
    const target = places[Math.floor(Math.random() * places.length)]
    setWinnerName('')
    setOffset(0)
    timer.current = setTimeout(() => {
      setSpinning(true)
      setOffset(-target * STEP_PX)
      timer.current = setTimeout(() => {
        setSpinning(false)
        setWinnerName(winner.name || winner.slug)
        onWinner?.(winner)
      }, DRAW_MS)
    }, 50)
  }

  if (slots.length === 0) return null

  return (
    <div className="slot-slider">
      <div className="slot-slider-view">
        <div className={`slot-slider-strip${spinning ? ' is-moving' : ''}`} style={{ transform: `translateX(${offset}px)` }}>
          {stripItems.map((slot, i) => <div key={i} className={openedSet.has(slot.slug) ? 'is-drawn' : undefined}>{slot.name}</div>)}
        </div>
      </div>
      <div className="slot-slider-foot">
        <strong aria-live="polite">{winnerName || (spinning ? t('Zieht …', 'Drawing …') : t(`${availableSlots.length} noch im Topf`, `${availableSlots.length} left to draw`))}</strong>
        <button type="button" className="pult-btn is-primary" onClick={spin} disabled={spinning || availableSlots.length === 0}>
          {availableSlots.length === 0 ? t('Alle gezogen', 'All drawn') : t('Nächsten Slot ziehen', 'Draw the next slot')}
        </button>
      </div>
    </div>
  )
}
