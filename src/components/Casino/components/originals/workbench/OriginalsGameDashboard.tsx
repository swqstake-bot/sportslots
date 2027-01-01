import { useState } from 'react'
import { useT } from '../../../../../i18n/useT'
import '../../../../Pult/kit.css'
import { CATEGORY_LABELS, getGameCategory, type OriginalsGameCategory } from '../registry/gameMeta'
import { ORIGINALS_REGISTRY, type OriginalsGameEntry } from '../registry/originalsRegistry'

const ORDER: OriginalsGameCategory[] = ['core', 'action', 'slots', 'table']
const PLAYABLE = ORIGINALS_REGISTRY.filter((game) => game.apiReady && game.uiReady)

export default function OriginalsGameDashboard({ selectedSlug, onSelect }: { selectedSlug: string; onSelect: (game: OriginalsGameEntry) => void }) {
  const t = useT()
  const [query, setQuery] = useState('')
  const wanted = query.trim().toLowerCase()
  const games = PLAYABLE.filter((game) => game.name.toLowerCase().includes(wanted))
  const recent = PLAYABLE.find((game) => game.slug === selectedSlug)

  return (
    <div className="kit kit-main">
      <div className="kit-bar">
        <input type="search" aria-label={t('Spiel suchen', 'Search games')} placeholder={t(`${PLAYABLE.length} Spiele durchsuchen`, `Search ${PLAYABLE.length} games`)} value={query} onChange={(event) => setQuery(event.target.value)} />
        {recent && <button type="button" className="pult-btn" onClick={() => onSelect(recent)}>{t(`Weiter mit ${recent.name}`, `Continue with ${recent.name}`)}</button>}
      </div>
      {ORDER.map((category) => {
        const own = games.filter((game) => getGameCategory(game.slug) === category)
        return own.length > 0 && (
          <section key={category}>
            <h2>{CATEGORY_LABELS[category]}</h2>
            <div className="kit-games">
              {own.map((game) => (
                <button key={game.slug} type="button" onClick={() => onSelect(game)}>
                  <img src={game.thumbnailUrl} alt="" loading="lazy" />
                  <span>{game.name}</span>
                </button>
              ))}
            </div>
          </section>
        )
      })}
      {!games.length && <p className="kit-empty">{t('Kein Spiel passt dazu.', 'No game matches.')}</p>}
    </div>
  )
}
