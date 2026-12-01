import { useState } from 'react'
import { PlaceEditor, draftPlace, placeValues } from '../places/PlaceEditor'
import type { PlaceDraft } from '../places/PlaceEditor'
import { duplicatePlaces, placeCategories } from '../places/place'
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
  let duplicates: string[] = []
  if (editing) {
    try {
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
      if (await commit(next, editing.revision)) setEditing(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '景點尚未儲存。')
    }
  }
  return (
    <section aria-label="本機景點收藏">
      <div className="demo-section-heading">
        <div>
          <h2>自己的景點，自己的選擇</h2>
          <p>座標及營業資訊由你自行輸入；留白會標示待確認，不會自動補造。</p>
        </div>
        {!editing && (
          <button
            type="button"
            className="button button-primary"
            disabled={busy || trip.places.length >= 60}
            onClick={() => {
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
      {editing && (
        <PlaceEditor
          draft={editing.draft}
          existing={editing.existing}
          busy={busy}
          canWrite={!stale}
          duplicates={duplicates}
          update={(draft) => setEditing({ ...editing, draft })}
          save={() => void save()}
          cancel={() => setEditing(null)}
        />
      )}
      {trip.places.length === 0 && <p className="notice">尚未收藏景點，先加入自己想去的地方。</p>}
      <p>本人偏好只表示你在此分頁自行記錄的選擇，不代表其他旅伴已投票。</p>
      <ul className="demo-place-grid" aria-label="本機景點收藏">
        {trip.places.map((place) => {
          const preferred = trip.votes.some(
            ({ voterId, placeId }) => voterId === guestPreferenceOwner && placeId === place.id,
          )
          return (
            <li className="demo-place-card" key={place.id}>
              <p className="demo-place-category">
                {placeCategories[place.category]}
                {place.mustVisit && ' · 必去'}
              </p>
              <h3>{place.name}</h3>
              <p>
                停留 {place.stayMinutes} 分鐘 · {place.location ? '使用你提供的座標' : '位置待補'}
              </p>
              {place.sourceUrl && (
                <a href={place.sourceUrl} target="_blank" rel="noreferrer">
                  開啟提供的來源
                </a>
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
                  onClick={() =>
                    setEditing({
                      id: place.id,
                      existing: true,
                      revision: trip.revision,
                      draft: draftPlace(place),
                    })
                  }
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
    </section>
  )
}
