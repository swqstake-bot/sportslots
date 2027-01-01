import { useEffect, useRef } from 'react'
import { useUiStore } from '../../store/uiStore'
import type { SlotSet } from '../Casino/types'
import type { WorkbenchSessionPublish } from '../Casino/components/slots/workbench/SlotWorkbenchStatsPanel'
import { formatUsd } from './pultFormat'
import type { PultSlotInstance } from './PultSlotWall'
import { useT } from '../../i18n/useT'

const STAKES_USD = [0.02, 0.1, 0.2, 1]

interface PultSlotToolbarProps {
  instances: PultSlotInstance[]
  sessionsById: Record<string, WorkbenchSessionPublish | undefined>
  getSlotControl: (id: string) => any
  slotSets: SlotSet[]
  loadedSetId: string
  onLoadSet: (id: string) => void
  onDeleteSet: (id: string, event: any) => void
  onSaveSet: () => void
  onExportSets: () => void
  onImportSets: (event: React.ChangeEvent<HTMLInputElement>) => void
  onCopyFirst: () => void
}

export function PultSlotToolbar({ instances, sessionsById, getSlotControl, slotSets, loadedSetId, onLoadSet, onDeleteSet, onSaveSet, onExportSets, onImportSets, onCopyFirst }: PultSlotToolbarProps) {
  const t = useT()
  const showToast = useUiStore((s) => s.showToast)
  const menu = useRef<HTMLDetailsElement>(null)
  const isBusy = (id: string) => !!(sessionsById[id]?.isRunning || sessionsById[id]?.isStarting || sessionsById[id]?.isSpinning)
  const idle = instances.filter((instance) => !isBusy(instance.id))
  const busy = instances.length - idle.length

  useEffect(() => {
    const close = (event: Event) => {
      if (!menu.current?.open) return
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menu.current.contains(event.target as Node)) menu.current.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])

  const setStakeForAll = (usd: number) => {
    let changed = 0
    for (const instance of idle) if (getSlotControl(instance.id)?.setBetUsd?.(usd)) changed += 1
    showToast(
      busy
        ? t(`Einsatz bis ${formatUsd(usd)} für ${changed} Slots. ${busy} laufende behalten ihren Einsatz.`, `Stake up to ${formatUsd(usd)} for ${changed} slots. ${busy} running keep their stake.`)
        : t(`Einsatz bis ${formatUsd(usd)} für ${changed} Slots`, `Stake up to ${formatUsd(usd)} for ${changed} slots`),
      'success'
    )
  }

  const loadSet = (id: string) => {
    if (busy && !window.confirm(t(`${busy} Slots laufen noch. Beim Laden eines Sets werden sie gestoppt. Trotzdem laden?`, `${busy} slots are still running. Loading a set stops them. Load it anyway?`))) return
    onLoadSet(id)
  }

  const item = (action: () => void) => () => {
    if (menu.current) menu.current.open = false
    action()
  }

  return (
    <div className="pult-toolbar">
      <select aria-label={t('Slot-Set', 'Slot set')} value={loadedSetId} onChange={(event) => loadSet(event.target.value)}>
        <option value="" disabled>{slotSets.length ? t('Set laden', 'Load set') : t('Noch kein Set', 'No set yet')}</option>
        {slotSets.map((set) => <option key={set.id} value={set.id}>{set.name} ({(set.slugs || []).length})</option>)}
      </select>
      <details className="pult-menu" ref={menu}>
        <summary className="pult-btn">{t('Set bearbeiten', 'Edit set')}</summary>
        <div>
          <button type="button" disabled={!instances.length} onClick={item(onSaveSet)}>{t('Auswahl als Set speichern', 'Save selection as set')}</button>
          <button type="button" disabled={instances.length < 2} onClick={item(onCopyFirst)}>{t('Einstellungen der ersten Kachel auf alle übertragen', 'Copy the first tile’s settings to all')}</button>
          <button type="button" disabled={!slotSets.length} onClick={item(onExportSets)}>{t('Sets als Datei sichern', 'Save sets to a file')}</button>
          <label>{t('Sets aus Datei laden', 'Load sets from a file')}<input type="file" accept=".json" aria-label={t('Sets aus Datei laden', 'Load sets from a file')} onChange={onImportSets} /></label>
          {loadedSetId && <button type="button" className="is-danger" onClick={(event) => { if (menu.current) menu.current.open = false; onDeleteSet(loadedSetId, event) }}>{t('Geladenes Set löschen', 'Delete loaded set')}</button>}
        </div>
      </details>
      <div className="pult-stakes" role="group" aria-label={t('Einsatz für alle', 'Stake for all')}>
        <span>{t('Einsatz für alle', 'Stake for all')}</span>
        {STAKES_USD.map((usd) => <button key={usd} type="button" className="pult-btn" disabled={!idle.length} onClick={() => setStakeForAll(usd)} title={t(`Größte Stufe bis ${formatUsd(usd)}`, `Highest level up to ${formatUsd(usd)}`)}>{formatUsd(usd)}</button>)}
      </div>
      <div className="pult-toolbar-run">
        <button type="button" className="pult-btn" disabled={!busy} onClick={() => instances.forEach((instance) => { if (isBusy(instance.id)) getSlotControl(instance.id)?.stopRun?.() })}>{t('Slots stoppen', 'Stop slots')}</button>
        <button type="button" className="pult-btn is-primary" disabled={!idle.length} onClick={() => idle.forEach((instance) => void getSlotControl(instance.id)?.startAutospin?.())}>{t('Slots starten', 'Start slots')}</button>
      </div>
    </div>
  )
}
