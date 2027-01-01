import type { ReactNode } from 'react'
import { buildTopSessionMultis, pickBetHistoryShareRaw } from '../Casino/utils/stakeBetShareId'
import { formatAmount } from '../Casino/utils/formatAmount'
import { newestResults, pendingResult, resultMultiplier } from '../Casino/components/slots/workbench/slotResults'
import { formatCount, formatMulti, formatNet, formatPercent, formatUsd, netTone } from './pultFormat'
import { useT } from '../../i18n/useT'
import { Check, CurrencyPick, Num, Row, type Setting } from './kit'

type Option = { value: string | number; label: string }
type OptionGroup = { label: string; options: Option[] }

export interface PultSlotSettingsProps {
  running: boolean
  busy: boolean
  hasSession: boolean
  currency: { source: Setting<string>; sourceGroups: OptionGroup[]; target: Setting<string> | null; targetGroups: OptionGroup[] } | null
  /** null, solange die echten Stufen des Slots unbekannt sind. */
  stake: { value: Setting<number>; options: Option[]; unset: boolean } | null
  extraBet: Setting<boolean>
  spins: Setting<number>
  delayMs: Setting<number>
  stopOnBonus: Setting<boolean>
  minScatter: Setting<number>
  gamble: { value: Setting<number>; targets: number[] } | null
  stopOnMulti: Setting<boolean>
  stopMulti: Setting<number>
  stopMultiOnlyAt010: Setting<boolean>
  stopOnWin: Setting<boolean>
  stopOnLoss: Setting<boolean>
  stopOnStreak: Setting<boolean>
  streakCount: Setting<number>
  streakType: Setting<string>
  stopOnProfit: Setting<boolean>
  profitUsd: Setting<number>
  stopOnNetLoss: Setting<boolean>
  netLossUsd: Setting<number>
  stopOnMinutes: Setting<boolean>
  minutes: Setting<number>
  refreshSpins: Setting<number>
  seed: {
    afterSpins: Setting<number>
    onMulti: Setting<number>
    afterWins: Setting<number>
    afterLosses: Setting<number>
    afterWinStreak: Setting<number>
    afterLossStreak: Setting<number>
    onLoss: Setting<boolean>
    clientSeed: Setting<string>
  } | null
  stats: any
  bets: any[]
  notice: ReactNode
  onSpin: () => void
  onConnect: () => void
  onExport: () => void
  onOpenBonus: (bet: any) => void
}

function CopyId({ id }: { id: unknown }) {
  const t = useT()
  if (typeof id !== 'string' || !id.trim()) return null
  return <button type="button" className="pult-copy" title={id} onClick={() => void navigator?.clipboard?.writeText(id)?.catch(() => {})}>{t('ID kopieren', 'Copy ID')}</button>
}

/** Seitenfach der Kachelwand: alles zu einem Slot, was nicht auf der Kachel steht. */
export function PultSlotSettings(p: PultSlotSettingsProps) {
  const t = useT()
  const spins = Number(p.stats?.spins) || 0
  const wagered = (Number(p.stats?.totalWagered) || 0) / 100
  const won = (Number(p.stats?.totalWon) || 0) / 100
  const recent = newestResults(p.bets, 25)
  const top = buildTopSessionMultis(p.bets, 5) as Array<{ multi: number; shareId: unknown }>
  const stopRules = [p.stopOnMulti, p.stopOnWin, p.stopOnLoss, p.stopOnStreak, p.stopOnProfit, p.stopOnNetLoss, p.stopOnMinutes].filter(([on]) => on).length

  return (
    <div className="pult-settings">
      {p.notice}

      <section>
        <h3>{t('Einsatz', 'Stake')}</h3>
        {p.currency && (
          <div className="pult-set-pair">
            <CurrencyPick of={p.currency.source} groups={p.currency.sourceGroups} label={t('Konto', 'Account')} disabled={p.busy} />
            {p.currency.target && <CurrencyPick of={p.currency.target} groups={p.currency.targetGroups} label={t('Im Spiel', 'In game')} disabled={p.busy} />}
          </div>
        )}
        {p.stake ? (
          <label className="pult-set-field">
            <span>{t('Einsatz pro Spin', 'Stake per spin')}</span>
            <select value={p.stake.unset ? '' : p.stake.value[0]} disabled={p.busy} onChange={(event) => p.stake?.value[1](Number(event.target.value))}>
              {p.stake.unset && <option value="" disabled>{t('Kleinster', 'Lowest')}</option>}
              {p.stake.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        ) : (
          <p>{t('Die Einsatzstufen kommen mit der ersten Verbindung. Ohne Auswahl startet der Slot mit dem kleinsten Einsatz.', 'Stake levels arrive with the first connection. Without a choice the slot starts at the lowest stake.')}</p>
        )}
        <Check of={p.extraBet} label={t('Extra-Einsatz', 'Extra bet')} disabled={p.busy} title={t('Nur bei Slots, die einen Extra- oder Ante-Einsatz anbieten', 'Only for slots that offer an extra or ante bet')} />
      </section>

      <section>
        <h3>{t('Lauf', 'Run')}</h3>
        <Row label="Spins" unit={p.spins[0] === 0 ? t('ohne Ende', 'endless') : undefined} title={t('0 bedeutet: ohne Ende', '0 means endless')}>
          <Num of={p.spins} label={t('Spins je Lauf, 0 bedeutet ohne Ende', 'Spins per run, 0 means endless')} disabled={p.running} />
        </Row>
        <Row label={t('Pause zwischen Spins', 'Pause between spins')} unit="ms"><Num of={p.delayMs} max={60_000} step={10} label={t('Pause in Millisekunden', 'Pause in milliseconds')} disabled={p.running} /></Row>
        <Check of={p.stopOnBonus} label={t('Bei Bonus stoppen', 'Stop on bonus')} disabled={p.running}>
          <select aria-label={t('Ab wie vielen Scattern', 'From how many scatters')} value={p.minScatter[0]} disabled={p.running || !p.stopOnBonus[0]} onChange={(event) => p.minScatter[1](Number(event.target.value))}>
            <option value={0}>{t('jeder', 'any')}</option>
            <option value={3}>{t('ab 3 Scatter', '3+ scatters')}</option>
            <option value={4}>{t('ab 4 Scatter', '4+ scatters')}</option>
            <option value={5}>{t('ab 5 Scatter', '5 scatters')}</option>
          </select>
        </Check>
        {p.gamble && (
          <Row label={t('Freispiele hochspielen bis', 'Gamble free spins up to')} title={t('Ein verlorener Versuch kostet den ganzen Bonus. Etwa 1 von 5 kommt von 10 auf 30 (Power of Merlin), 1 von 3 von 10 auf 22 (Power of Thor).', 'A lost gamble costs the whole bonus. About 1 in 5 makes it from 10 to 30 (Power of Merlin), 1 in 3 from 10 to 22 (Power of Thor).')}>
            <select aria-label={t('Freispiele hochspielen bis', 'Gamble free spins up to')} value={p.gamble.value[0]} disabled={p.running} onChange={(event) => p.gamble?.value[1](Number(event.target.value))}>
              <option value={0}>{t('aus', 'off')}</option>
              {p.gamble.targets.map((target) => <option key={target} value={target}>{target}</option>)}
            </select>
          </Row>
        )}
      </section>

      <details>
        <summary>{t('Weitere Stopp-Regeln', 'More stop rules')}{stopRules > 0 && <span>{t(`${stopRules} aktiv`, `${stopRules} active`)}</span>}</summary>
        <Check of={p.stopOnProfit} label={t('Gewinn ab', 'Profit from')} disabled={p.running}><Num of={p.profitUsd} decimals step={0.5} label={t('Gewinn in Dollar', 'Profit in dollars')} disabled={p.running || !p.stopOnProfit[0]} /><small>$</small></Check>
        <Check of={p.stopOnNetLoss} label={t('Verlust ab', 'Loss from')} disabled={p.running}><Num of={p.netLossUsd} decimals step={0.5} label={t('Verlust in Dollar', 'Loss in dollars')} disabled={p.running || !p.stopOnNetLoss[0]} /><small>$</small></Check>
        <Check of={p.stopOnMulti} label={t('Multiplikator ab', 'Multiplier from')} disabled={p.running}><Num of={p.stopMulti} min={2} label={t('Multiplikator', 'Multiplier')} disabled={p.running || !p.stopOnMulti[0]} /><small>×</small></Check>
        {p.stopOnMulti[0] && <Check of={p.stopMultiOnlyAt010} label={t('Multiplikator nur bei etwa 0,10 $ Einsatz', 'Multiplier only at about $0.10 stake')} disabled={p.running} />}
        <Check of={p.stopOnMinutes} label={t('Laufzeit', 'Run time')} disabled={p.running}><Num of={p.minutes} min={1} label={t('Laufzeit in Minuten', 'Run time in minutes')} disabled={p.running || !p.stopOnMinutes[0]} /><small>min</small></Check>
        <Check of={p.stopOnStreak} label={t('Serie', 'Streak')} disabled={p.running}>
          <Num of={p.streakCount} min={1} label={t('Länge der Serie', 'Streak length')} disabled={p.running || !p.stopOnStreak[0]} />
          <select aria-label={t('Art der Serie', 'Streak type')} value={p.streakType[0]} disabled={p.running || !p.stopOnStreak[0]} onChange={(event) => p.streakType[1](event.target.value)}>
            <option value="win">{t('Gewinne', 'wins')}</option>
            <option value="loss">{t('Verluste', 'losses')}</option>
          </select>
        </Check>
        <Check of={p.stopOnWin} label={t('Nach dem ersten Gewinn', 'After the first win')} disabled={p.running} />
        <Check of={p.stopOnLoss} label={t('Nach dem ersten Verlust', 'After the first loss')} disabled={p.running} />
        <Row label={t('Neu verbinden nach', 'Reconnect after')} unit="Spins" title={t('0 bedeutet: nie', '0 means never')}><Num of={p.refreshSpins} placeholder={t('nie', 'never')} label={t('Neu verbinden nach Spins', 'Reconnect after spins')} disabled={p.running} /></Row>
      </details>

      {p.seed && (
        <details>
          <summary>{t('Seed wechseln', 'Change seed')}</summary>
          <Row label={t('Nach', 'After')} unit="Spins"><Num of={p.seed.afterSpins} placeholder={t('aus', 'off')} label={t('Seed nach Spins', 'Seed after spins')} disabled={p.running} /></Row>
          <Row label={t('Ab Multiplikator', 'From multiplier')} unit="×"><Num of={p.seed.onMulti} decimals step={0.1} placeholder={t('aus', 'off')} label={t('Seed ab Multiplikator', 'Seed from multiplier')} disabled={p.running} /></Row>
          <Row label={t('Nach', 'After')} unit={t('Gewinnen', 'wins')}><Num of={p.seed.afterWins} placeholder={t('aus', 'off')} label={t('Seed nach Gewinnen', 'Seed after wins')} disabled={p.running} /></Row>
          <Row label={t('Nach', 'After')} unit={t('Verlusten', 'losses')}><Num of={p.seed.afterLosses} placeholder={t('aus', 'off')} label={t('Seed nach Verlusten', 'Seed after losses')} disabled={p.running} /></Row>
          <Row label={t('Gewinnserie', 'Win streak')}><Num of={p.seed.afterWinStreak} placeholder={t('aus', 'off')} label={t('Seed nach Gewinnserie', 'Seed after win streak')} disabled={p.running} /></Row>
          <Row label={t('Verlustserie', 'Loss streak')}><Num of={p.seed.afterLossStreak} placeholder={t('aus', 'off')} label={t('Seed nach Verlustserie', 'Seed after loss streak')} disabled={p.running} /></Row>
          <Check of={p.seed.onLoss} label={t('Bei jedem Verlust', 'On every loss')} disabled={p.running} />
          <Row label={t('Eigener Client-Seed', 'Own client seed')} title={t('8 Buchstaben oder Ziffern, leer bedeutet zufällig', '8 letters or digits, empty means random')}>
            <input type="text" className="pult-seed" aria-label={t('Eigener Client-Seed', 'Own client seed')} value={p.seed.clientSeed[0]} maxLength={8} placeholder={t('zufällig', 'random')} disabled={p.running} onChange={(event) => p.seed?.clientSeed[1](event.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 8))} />
          </Row>
        </details>
      )}

      <section>
        <h3>{t('Diese Sitzung', 'This session')}</h3>
        <dl className="pult-facts">
          <div><dt>Spins</dt><dd>{formatCount(spins)}</dd></div>
          <div><dt>{t('Umsatz', 'Wagered')}</dt><dd>{formatUsd(wagered)}</dd></div>
          <div><dt>{t('Gewonnen', 'Won')}</dt><dd>{formatUsd(won)}</dd></div>
          <div><dt>{t('Ergebnis', 'Result')}</dt><dd className={`pult-net is-${netTone(won - wagered)}`}>{formatNet(won - wagered)}</dd></div>
          <div><dt>{t('Auszahlung', 'Payout')}</dt><dd>{wagered > 0 ? formatPercent((won / wagered) * 100) : '–'}</dd></div>
          <div><dt>{t('Boni', 'Bonuses')}</dt><dd>{formatCount(Number(p.stats?.bonusCount) || 0)}</dd></div>
        </dl>
        {top.length > 0 && (
          <>
            <h4>{t('Beste Treffer', 'Best hits')}</h4>
            <ul className="pult-hits">
              {top.map((hit, index) => <li key={index}><strong>{formatMulti(hit.multi)}</strong><CopyId id={hit.shareId} /></li>)}
            </ul>
          </>
        )}
        {recent.length > 0 && (
          <details>
            <summary>{t('Letzte Spins', 'Latest spins')}</summary>
            <ul className="pult-hits">
              {recent.map((bet, index) => {
                const multi = resultMultiplier(bet)
                const code = String(bet?.currencyCode || 'usd')
                const open = pendingResult(bet)
                return (
                  <li key={`${bet?.id ?? bet?.roundId ?? 'r'}-${index}`}>
                    <strong>{open ? 'Bonus' : multi == null ? '…' : formatMulti(multi)}</strong>
                    <span>{formatAmount(bet?.betAmount ?? 0, code)}{!open && ` → ${formatAmount(bet?.winAmount ?? 0, code)}`} {code.toUpperCase()}</span>
                    {open && bet?.slotSlug ? <button type="button" className="pult-copy" onClick={() => p.onOpenBonus(bet)}>{t('Öffnen', 'Open')}</button> : <CopyId id={pickBetHistoryShareRaw(bet)} />}
                  </li>
                )
              })}
            </ul>
          </details>
        )}
      </section>

      <div className="pult-set-actions">
        <button type="button" className="pult-btn" onClick={p.onSpin} disabled={!p.hasSession || p.busy}>{t('Einzelner Spin', 'Single spin')}</button>
        <button type="button" className="pult-btn" onClick={p.onConnect} disabled={p.busy}>{p.hasSession ? t('Neu verbinden', 'Reconnect') : t('Verbinden', 'Connect')}</button>
        <button type="button" className="pult-btn is-quiet" onClick={p.onExport} disabled={p.bets.length === 0}>{t('Als CSV speichern', 'Save as CSV')}</button>
      </div>
    </div>
  )
}
