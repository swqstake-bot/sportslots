import { useMemo } from 'react'
import { useWorkspaceSessions } from '../../hooks/useWorkspaceSessions'
import { useUiStore } from '../../store/uiStore'
import { WalletSelector } from '../WalletSelector'
import { ConnectionMenu, type ConnectionMenuProps } from '../AppShell/ConnectionMenu'
import { PULT_AREAS, areaOfDestination, type PultAreaId } from './pultNavigation'
import { PultThemeSwitch } from './PultThemeSwitch'
import { useT } from '../../i18n/useT'

interface PultRailProps {
  current: PultAreaId
  hideSports: boolean
  onSelect: (area: PultAreaId) => void
  connection: ConnectionMenuProps
}

export function PultRail({ current, hideSports, onSelect, connection }: PultRailProps) {
  const t = useT()
  const { activeSessions } = useWorkspaceSessions()
  const counts = useMemo(() => {
    const out: Partial<Record<PultAreaId, number>> = {}
    for (const session of activeSessions) {
      const area = areaOfDestination(session.destination)
      out[area] = (out[area] ?? 0) + 1
    }
    return out
  }, [activeSessions])
  const showToast = useUiStore((s) => s.showToast)
  const revalidate = async () => {
    showToast(t('Verbindung wird geprüft', 'Checking the connection'), 'info')
    await connection.onSessionRevalidate()
  }

  return (
    <aside className="pult-rail" aria-label={t('Bereiche', 'Areas')}>
      <span className="pult-brand">swqbot</span>
      <nav className="pult-nav" aria-label={t('Hauptnavigation', 'Main navigation')}>
        {PULT_AREAS.filter((area) => !(hideSports && area.id === 'sport')).map((area) => {
          const count = counts[area.id] ?? 0
          return (
            <button
              key={area.id}
              type="button"
              className="pult-nav-item"
              aria-current={area.id === current ? 'page' : undefined}
              onClick={() => onSelect(area.id)}
            >
              <span>{t(area.label.de, area.label.en)}</span>
              {count > 0 && <span className="pult-badge" aria-label={t(`${count} laufen`, `${count} running`)}>{count}</span>}
            </button>
          )
        })}
      </nav>
      <div className="pult-rail-foot">
        {connection.userName && <div className="pult-wallet"><WalletSelector /></div>}
        <PultThemeSwitch />
        <div className="pult-connection"><ConnectionMenu {...connection} onSessionRevalidate={revalidate} /></div>
      </div>
    </aside>
  )
}
