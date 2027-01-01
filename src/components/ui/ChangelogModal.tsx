import { useEffect, useRef } from 'react'
import { useT } from '../../i18n/useT'

/** Erscheint einmal nach jedem Update. */
export function ChangelogModal({ isOpen, onClose, version, changes }: {
  isOpen: boolean
  onClose: () => void
  version: string
  changes: string[]
}) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (isOpen) ref.current?.showModal()
  }, [isOpen])
  if (!isOpen) return null
  return (
    <dialog ref={ref} className="kit news-dialog" aria-labelledby="news-title" onClose={onClose}>
      <h2 id="news-title">{t(`Neu in Version ${version}`, `New in version ${version}`)}</h2>
      {changes.length > 0 ? <ul>{changes.map((change) => <li key={change}>{change}</li>)}</ul> : <p className="kit-note">{t('Zu dieser Version gibt es keine Notizen.', 'There are no notes for this version.')}</p>}
      <form method="dialog"><button type="submit" className="pult-btn is-primary">{t('Schließen', 'Close')}</button></form>
    </dialog>
  )
}
