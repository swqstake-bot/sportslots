import { Component, type ErrorInfo, type ReactNode } from 'react'
import { getT } from '../../i18n/useT'

/** Fängt Anzeigefehler einer Seite ab, damit die übrigen Bereiche und Bots weiterlaufen. */
export class AreaBoundary extends Component<{ name: string; children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.name}] render error`, error, info)
  }

  render() {
    if (!this.state.error) return this.props.children
    const t = getT()
    return (
      <div className="area-error" role="alert">
        <h2>{t(`${this.props.name} ist abgestürzt`, `${this.props.name} crashed`)}</h2>
        <p>{t('Bots in diesem Bereich wurden dabei beendet, alle anderen laufen weiter. Prüf auf Stake, ob noch eine Runde offen ist.', 'Bots in this area have stopped, all others keep running. Check on Stake whether a round is still open.')}</p>
        <pre>{this.state.error.message}</pre>
        <button type="button" className="workspace-button is-primary" onClick={() => this.setState({ error: null })}>{t('Bereich neu laden', 'Reload area')}</button>
      </div>
    )
  }
}
