import { useState } from 'react'
import { PlaceEditor, draftPlace, placeValues } from '../places/PlaceEditor'
import type { PlaceDraft } from '../places/PlaceEditor'
import { duplicatePlaces, normalizePlaceName, parsePlaceCoordinates, placeCategories } from '../places/place'
import type { PlaceLocation } from '../places/place'
import { PlaceBrowse, usePlaceBrowse } from '../places/PlaceBrowse'
import { PlaceCategoryLabel, PlaceFacts } from '../places/PlaceFacts'
import { guestPreferenceOwner, setGuestVote, upsertGuestPlace } from './guest-trip'
import type { GuestTrip } from './guest-trip'

export function GuestPlaces({
  trip,
  busy,
  commit,
}: {
  trip: GuestTrip
  busy: boolean
  commit: (value: GuestTrip, expectedRevision?: number) => Promise<boolean>
}) {
  const [editing, setEditing] = useState<{
    id: string
    existing: boolean
    revision: number
    draft: PlaceDraft
  } | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [picking, setPicking] = useState(false)
  const browse = usePlaceBrowse()
  const visible = trip.places.filter((place) =>
    (!category || place.category === category) &&
    normalizePlaceName(place.name + ' ' + (place.address ?? '')).includes(normalizePlaceName(query)),
  )
  let draftLocation: PlaceLocation | null = null
  let duplicates: string[] = []
  if (editing) {
    try {
      draftLocation = parsePlaceCoordinates(editing.draft.latitude, editing.draft.longitude)
      duplicates = duplicatePlaces(
        placeValues(editing.draft),
        trip.places.filter(({ id }) => id !== editing.id),
      ).map(({ name }) => name)
    } catch {
      /* 輸入未完整時，仍保留使用者草稿。 */
    }
  }
  const stale = editing !== null && editing.revision !== trip.revision
  async function save() {
    if (!editing || stale || busy) return
    setError('')
    try {
      const next = upsertGuestPlace(trip, editing.id, placeValues(editing.draft))
      if (await commit(next, editing.revision)) {
        setEditing(null)
        setPicking(false)
        browse.clearPreview()
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '景點尚未儲存。')
    }
  }
  return (
    <section aria-label="本機景點收藏">
      <div className="demo-section-heading">
        <div>
          <h2>景點收藏</h2>
          <p>搜尋景點或手動加入，搭配地圖查看收藏。</p>
        </div>
        {!editing && (
          <button
            type="button"
            className="button button-primary"
            disabled={busy || trip.places.length >= 60}
            onClick={() => {
              browse.setView('list')
              setError('')
              setEditing({
                id: crypto.randomUUID(),
                existing: false,
                revision: trip.revision,
                draft: draftPlace(),
              })
            }}
          >
            新增景點
          </button>
        )}
      </div>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {stale && (
        <p className="notice notice-error" role="alert">
          景點輸入已有新版，草稿仍保留；請取消後重新核對。
        </p>
      )}
      <PlaceBrowse places={visible} destination={trip.settings.destination} browse={browse} picking={picking && Boolean(editing)}
        draftLocation={draftLocation} choose={(point) => {
          if (!editing) return
          setEditing({ ...editing, draft: {
            ...editing.draft, latitude: String(point.lat), longitude: String(point.lng),
          } })
          setPicking(false)
          browse.setView('list')
        }}>
      {editing && (
        <PlaceEditor
          key={editing.id}
          draft={editing.draft}
          existing={editing.existing}
          busy={busy}
          canWrite={!stale}
          duplicates={duplicates}
          destination={trip.settings.destination}
          preview={(point) => { setPicking(false); browse.preview(point) }}
          pickOnMap={() => { setPicking(true); browse.setView('map') }}
          update={(draft) => setEditing({ ...editing, draft })}
          save={() => void save()}
          cancel={() => { setEditing(null); setPicking(false) }}
        />
      )}
      {trip.places.length === 0 && <p className="notice">尚未收藏景點，先加入自己想去的地方。</p>}
      {trip.places.length > 0 && (
        <div className="place-filter-row">
          <label className="form-field">搜尋收藏
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className="form-field">景點分類
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">全部分類</option>
              {Object.entries(placeCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
      )}
      {trip.places.length > 0 && !visible.length && <p role="status">沒有符合條件的收藏。</p>}
      <small className="place-muted">本人偏好只記錄在此分頁。</small>
      <ul className="demo-place-grid" aria-label="本機景點收藏">
        {visible.map((place) => {
          const preferred = trip.votes.some(
            ({ voterId, placeId }) => voterId === guestPreferenceOwner && placeId === place.id,
          )
          return (
            <li className="demo-place-card" key={place.id}>
              <p className="demo-place-category">
                <PlaceCategoryLabel category={place.category} />
                {place.mustVisit && ' · 必去'}
              </p>
              <h3>{place.name}</h3>
              <PlaceFacts place={place} destination={trip.settings.destination} />
              {place.location && (
                <button type="button" className="text-button"
                  onClick={() => { setPicking(false); browse.locate(place.id) }}>地圖定位</button>
              )}
              <div>
                <button
                  type="button"
                  className="button button-outlined"
                  disabled={busy}
                  onClick={() => void commit(setGuestVote(trip, place.id, !preferred))}
                >
                  {preferred ? '取消本人偏好' : '記下本人偏好'}
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    setPicking(false)
                    setEditing({
                      id: place.id,
                      existing: true,
                      revision: trip.revision,
                      draft: draftPlace(place),
                    })
                  }}
                >
                  編輯景點
                </button>
              </div>
              <button
                type="button"
                className="text-button"
                aria-pressed={place.mustVisit}
                disabled={busy}
                onClick={() =>
                  void commit({
                    ...trip,
                    places: trip.places.map((current) =>
                      current.id === place.id
                        ? { ...current, mustVisit: !current.mustVisit }
                        : current,
                    ),
                  })
                }
              >
                {place.mustVisit ? '取消必去' : '設為必去'}
              </button>
            </li>
          )
        })}
      </ul>
      </PlaceBrowse>
    </section>
  )
}
