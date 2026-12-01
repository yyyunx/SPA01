import { useState } from 'react'
import { normalizePlaceName, placeCategories } from '../places/place'
import { demoPlaceCatalog, updateDemoVote } from './demo-trip'
import type { DemoTrip } from './demo-trip'

export function DemoPlaces({
  trip,
  member,
  busy,
  commit,
}: {
  trip: DemoTrip
  member: string
  busy: boolean
  commit: (value: DemoTrip, expectedRevision?: number) => Promise<boolean>
}) {
  const [search, setSearch] = useState('')
  const query = normalizePlaceName(search)
  const results = query
    ? demoPlaceCatalog().filter((place) => normalizePlaceName(place.name).includes(query))
    : []
  return (
    <section aria-label="示範景點收藏">
      <h2>把想去的地方放在一起</h2>
      <p>名稱與座標沿用臺南市政府景點資料；示範停留時間為虛構設定，營業時間待確認。</p>
      <label className="form-field demo-search">
        搜尋示範景點
        <input
          type="search"
          placeholder="試試四草、安平或博物館"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      {query && (
        <section className="demo-search-results" aria-label="示範搜尋結果">
          {results.length === 0 ? (
            <p role="status">沒有找到符合的示範景點，試試其他名稱。</p>
          ) : (
            <ul>
              {results.map((place) => {
                const saved = trip.places.some(({ id }) => id === place.id)
                return (
                  <li key={place.id}>
                    <div>
                      <strong>{place.name}</strong>
                      <p>{placeCategories[place.category]} · 座標有來源</p>
                    </div>
                    <button
                      type="button"
                      className="button button-outlined"
                      disabled={busy || saved}
                      onClick={() => void commit({ ...trip, places: [...trip.places, place] })}
                    >
                      {saved ? `已收藏 ${place.name}` : `收藏 ${place.name}`}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
      <ul className="demo-place-grid" aria-label="已收藏示範景點">
        {trip.places.map((place) => {
          const votes = trip.votes.filter(({ placeId }) => placeId === place.id)
          const voted = votes.some(({ voterId }) => voterId === member)
          return (
            <li className="demo-place-card" key={place.id}>
              <p className="demo-place-category">
                {placeCategories[place.category]}
                {place.mustVisit && ' · 必去'}
              </p>
              <h3>{place.name}</h3>
              <p>停留 {place.stayMinutes} 分鐘 · 營業時間待確認</p>
              <a href={place.sourceUrl} target="_blank" rel="noreferrer">
                查看景點來源
              </a>
              <div>
                <strong>{votes.length} 票</strong>
                <button
                  type="button"
                  className="button button-outlined"
                  disabled={busy}
                  onClick={() => void commit(updateDemoVote(trip, member, place.id, !voted))}
                >
                  {voted ? '撤回投票' : '投一票'}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
