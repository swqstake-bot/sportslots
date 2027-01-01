import { useEffect, useRef } from 'react'
import { useT } from '../../../../i18n/useT'
import { useInAppNotificationStore } from '../../../../store/inAppNotificationStore'
import { formatClock } from '../../../Pult/pultFormat'

/** Meldungen der Bots: fertige Jagden, neue Aktionen, Fehler. Öffnen markiert sie als gelesen. */
export function ChallengeHubNotificationCenter() {
  const t = useT()
  const box = useRef<HTMLDetailsElement>(null)
  const { items, markAllRead, clear } = useInAppNotificationStore()
  const unread = items.filter((item) => !item.read).length

  useEffect(() => {
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !box.current?.contains(event.target as Node)) box.current?.removeAttribute('open')
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])

  return (
    <details ref={box} className="kit pult-inbox" onToggle={(event) => { if (!event.currentTarget.open) markAllRead() }}>
      <summary className="pult-btn is-quiet">{t('Meldungen', 'Messages')}{unread > 0 && <b>{unread}</b>}</summary>
      <div className="kit-panel">
        {items.length === 0 ? <p className="kit-note">{t('Keine Meldungen', 'No messages')}</p> : (
          <>
            <ul className="kit-scroll">
              {items.slice(0, 50).map((item) => (
                <li key={item.id} className={item.read ? undefined : 'is-new'}>
                  <strong>{item.title}</strong><small>{formatClock(item.ts)}</small>
                  {item.body && <p>{item.body}</p>}
                </li>
              ))}
            </ul>
            <button type="button" className="pult-btn is-quiet" onClick={clear}>{t('Alle löschen', 'Delete all')}</button>
          </>
        )}
      </div>
    </details>
  )
}
