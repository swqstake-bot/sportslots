import { WalletSelector } from '../WalletSelector'
import type { AppView, CasinoMode } from '../../store/uiStore'
import { workspacePageTitle, type WorkspaceDestination } from './workspaceNavigation'
import { WorkspaceSessions } from './WorkspaceSessions'
import { ConnectionMenu } from './ConnectionMenu'

interface AppHeaderProps {
  currentView: AppView
  casinoMode: CasinoMode
  userName?: string
  isLoading: boolean
  onRefresh: () => void
  onLogin: (site?: 'com' | 'eu') => void
  onSessionRevalidate: () => void
  onSiteChanged: () => void
  onNavigate: (destination: WorkspaceDestination) => void
}

export function AppHeader({ currentView, casinoMode, userName, isLoading, onRefresh, onLogin, onSessionRevalidate, onSiteChanged, onNavigate }: AppHeaderProps) {
  return (
    <header className="workspace-header">
      <div className="workspace-header-context">
        <span className="workspace-eyebrow">{currentView === 'casino' && (casinoMode === 'challengeHub' || casinoMode === 'promotions') ? 'Challenges & promotions' : 'Workspace'}</span>
        <h1>{workspacePageTitle(currentView, casinoMode)}</h1>
      </div>
      <div className="workspace-header-actions">
        <ConnectionMenu currentView={currentView} userName={userName} onLogin={onLogin} onSessionRevalidate={onSessionRevalidate} onSiteChanged={onSiteChanged} onNavigate={onNavigate} />
        <WorkspaceSessions onNavigate={onNavigate} />
        {userName && <div className="workspace-header-wallet"><WalletSelector /></div>}
        <button type="button" className={`workspace-header-refresh ${isLoading ? 'is-loading' : ''}`} onClick={onRefresh} disabled={isLoading} aria-label="Refresh account and balances" title="Refresh account and balances">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 6.1A8 8 0 0 1 20 12M4 12a8 8 0 0 0 13.9 5.9"/></svg>
        </button>
        <button type="button" className="workspace-account-button" onClick={() => onNavigate({ view: 'overview' })} title={userName ? `${userName} · Account overview` : 'Open overview'} aria-label={userName ? `${userName}: account overview` : 'Open overview'}>{userName ? userName.slice(0, 2).toUpperCase() : 'SW'}</button>
      </div>
    </header>
  )
}
