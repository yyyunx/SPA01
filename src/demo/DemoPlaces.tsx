import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { duplicatePlaces, normalizePlaceName, placeCategories } from '../places/place'
import { draftLocation, draftPlace, movePlaceDraft, placeValues } from '../places/place-draft'
import type { PlaceDraft } from '../places/place-draft'
import { PlaceBrowse, usePlaceBrowse } from '../places/PlaceBrowse'
import { PlaceEditor } from '../places/PlaceEditor'
import { PlaceCategoryLabel, PlaceFacts } from '../places/PlaceFacts'
import { demoPlaceCatalog, updateDemoVote } from './demo-trip'
import type { DemoPlace, DemoTrip } from './demo-trip'

const settingNames = { indoor: '室內', outdoor: '戶外', mixed: '室內與戶外' }
const kaohsiungHarbor = { lat: 22.62001, lng: 120.2816 }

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
  const [editing, setEditing] = useState<{ id: string; revision: number; draft: PlaceDraft } | null>(null)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const browse = usePlaceBrowse()
  const editorId = editing?.id
  useEffect(() => {
    if (editorId) document.getElementById('place-editor-heading')?.focus()
  }, [editorId])
  const existing = trip.places.find(({ id }) => id === editorId)
  const stale = editing !== null && editing.revision !== trip.revision
  let duplicates: string[] = []
  if (editing) {
    try {
      duplicates = duplicatePlaces(placeValues(editing.draft), trip.places.filter(({ id }) => id !== editorId))
        .map(({ name }) => name)
    } catch {
      // 欄位尚未填完時，由表單保留草稿。
    }
  }
  const query = normalizePlaceName(search)
  const results = query
    ? demoPlaceCatalog().filter((place) => normalizePlaceName(place.name).includes(query))
    : []
  const visible = trip.places.filter(
    (p) =>
      (!category || p.category === category) &&
      (!query || normalizePlaceName(p.name).includes(query)),
  )

  function openEditor(place?: DemoPlace) {
    setEditing({
      id: place?.id ?? 'demo-custom-' + crypto.randomUUID(),
      revision: trip.revision,
      draft: draftPlace(place),
    })
    setError('')
    setPicking(false)
    browse.setView('list')
    browse.clearPreview()
  }

  function cancelPicking() {
    setPicking(false)
    browse.setView('list')
  }

  function closeEditor() {
    setEditing(null)
    setError('')
    cancelPicking()
    browse.clearPreview()
  }

  async function savePlace() {
    if (!editing || stale || busy) return
    setError('')
    try {
      const place: DemoPlace = {
        ...placeValues(editing.draft),
        id: editing.id,
        mustVisit: existing?.mustVisit ?? false,
        demoDay: existing?.demoDay ?? null,
        setting: existing?.setting ?? 'mixed',
      }
      const places = existing
        ? trip.places.map((current) => current.id === place.id ? place : current)
        : [place, ...trip.places]
      if (await commit({ ...trip, places }, editing.revision)) {
        setSearch('')
        setCategory('')
        closeEditor()
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '景點尚未儲存。')
    }
  }

  return (
    <section aria-label="示範景點收藏">
      <div className="demo-section-heading">
        <h2>景點收藏</h2>
        {!editing && (
          <button className="button button-primary" type="button" disabled={busy || trip.places.length >= 60} onClick={() => openEditor()}>
            <Plus size={18} aria-hidden="true" /> 新增景點
          </button>
        )}
      </div>
      {(error || stale) && (
        <p className="notice notice-error" role="alert">
          {error || '示範資料已有新版，請取消後重新核對。'}
        </p>
      )}
      <PlaceBrowse
        places={editing ? trip.places : visible}
        destination="高雄"
        browse={browse}
        fallbackCenter={kaohsiungHarbor}
        draftLocation={editing ? draftLocation(editing.draft) : null}
        editingId={editorId}
        picking={picking}
        cancelPicking={cancelPicking}
        choose={(point) => {
          if (!editing) return
          setEditing({ ...editing, draft: movePlaceDraft(editing.draft, point) })
          browse.clearPreview()
          cancelPicking()
        }}
      >
        {editing ? (
          <PlaceEditor
            key={editing.id}
            draft={editing.draft}
            existing={Boolean(existing)}
            busy={busy}
            canWrite={!stale}
            duplicates={duplicates}
            destination="高雄"
            update={(draft) => {
              if (draft.latitude !== editing.draft.latitude || draft.longitude !== editing.draft.longitude)
                browse.clearPreview()
              setEditing({ ...editing, draft })
            }}
            preview={(point) => {
              setPicking(false)
              browse.preview(point)
            }}
            pickOnMap={() => {
              setPicking(true)
              browse.setView('map')
            }}
            picking={picking}
            save={() => void savePlace()}
            cancel={closeEditor}
          />
        ) : (
          <>
            <label className="form-field demo-search">
              搜尋示範景點
              <input
                type="search"
                placeholder="試試西子灣、駁二或旗津"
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
            {query && (results.length > 0 || visible.length === 0) && (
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
                            <p>
                              {placeCategories[place.category]} · {settingNames[place.setting]}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="button button-outlined"
                            disabled={busy || saved || trip.places.length >= 60}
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
                      {place.demoDay !== null && ` · ${settingNames[place.setting]}`}
                      {place.mustVisit && ' · 必去'}
                    </p>
                    <h3>{place.name}</h3>
                    <PlaceFacts place={place} destination="高雄" />
                    <div className="place-card-actions">
                      {place.location && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => browse.locate(place.id)}
                        >
                          地圖定位
                        </button>
                      )}
                      <strong>{votes.length} 票</strong>
                      <button
                        type="button"
                        className="text-button"
                        disabled={busy}
                        onClick={() => openEditor(place)}
                      >
                        編輯景點
                      </button>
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
          </>
        )}
      </PlaceBrowse>
    </section>
  )
}
