import { useState } from 'react'
import { normalizePlaceName, placeCategories } from '../places/place'
import { PlaceBrowse, usePlaceBrowse } from '../places/PlaceBrowse'
import { PlaceCategoryLabel, PlaceFacts } from '../places/PlaceFacts'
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
  const [category, setCategory] = useState('')
  const browse = usePlaceBrowse()
  const query = normalizePlaceName(search)
  const results = query
    ? demoPlaceCatalog().filter((place) => normalizePlaceName(place.name).includes(query))
    : []
  const visible = trip.places.filter((p) =>
    (!category || p.category === category) && (!query || normalizePlaceName(p.name).includes(query)),
  )
  return (
    <section aria-label="示範景點收藏">
      <h2>把想去的地方放在一起</h2>
      <p>名稱與座標沿用臺南市政府景點資料；示範停留時間為虛構設定，營業時間待確認。</p>
      <PlaceBrowse places={visible} destination="台南" browse={browse}>
      <label className="form-field demo-search">
        搜尋示範景點
        <input
          type="search"
          placeholder="試試四草、安平或博物館"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <label className="form-field">
        景點分類
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">全部分類</option>
          {Object.entries(placeCategories).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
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
        {visible.map((place) => {
            const votes = trip.votes.filter(({ placeId }) => placeId === place.id)
            const voted = votes.some(({ voterId }) => voterId === member)
            return (
              <li className="demo-place-card" key={place.id}>
                <p className="demo-place-category">
                  <PlaceCategoryLabel category={place.category} />
                  {place.mustVisit && ' · 必去'}
                </p>
                <h3>{place.name}</h3>
                <PlaceFacts place={place} destination="台南" />
                <div>
                  {place.location && <button type="button" className="text-button"
                    onClick={() => browse.locate(place.id)}>地圖定位</button>}
                  <strong>{votes.length} 票</strong>
                  <button
                    type="button"
                    className="text-button"
                    disabled={
                      busy ||
                      place.mustVisit ||
                      trip.days.some((day) => day.items.some((item) => item.placeId === place.id))
                    }
                    onClick={() =>
                      void commit({
                        ...trip,
                        places: trip.places.filter((p) => p.id !== place.id),
                        votes: trip.votes.filter((v) => v.placeId !== place.id),
                      })
                    }
                  >
                    移出收藏
                  </button>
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
      </PlaceBrowse>
    </section>
  )
}
