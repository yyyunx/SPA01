import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { PlaceEditor } from '../places/PlaceEditor'
import { draftLocation, draftPlace, movePlaceDraft, placeValues } from '../places/place-draft'
import type { PlaceDraft } from '../places/place-draft'
import {
  duplicatePlaces,
  normalizePlaceName,
  placeCategories,
} from '../places/place'
import { PlaceBrowse, usePlaceBrowse } from '../places/PlaceBrowse'
import { PlaceCategoryLabel, PlaceFacts } from '../places/PlaceFacts'
import { guestPreferenceOwner, upsertGuestPlace } from './guest-trip'
import type { GuestTrip } from './guest-trip'

export function GuestPlaces({
  trip,
  busy,
  commit,
  editPlaceId,
  basePath = '/guest',
}: {
  trip: GuestTrip
  busy: boolean
  commit: (value: GuestTrip, expectedRevision?: number) => Promise<boolean>
  editPlaceId?: string
  basePath?: string
}) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const selected = trip.places.find(({ id }) => id === editPlaceId)
  const selectedPreferred = trip.votes.some(
    ({ voterId, placeId }) => voterId === guestPreferenceOwner && placeId === editPlaceId,
  )
  const [editing, setEditing] = useState<{
    id: string
    revision: number
    draft: PlaceDraft
  } | null>(() =>
    selected ? { id: selected.id, revision: trip.revision, draft: draftPlace(selected) } : null,
  )
  const [preferred, setPreferred] = useState(selectedPreferred)
  const [mustVisit, setMustVisit] = useState(selected?.mustVisit ?? false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [picking, setPicking] = useState(false)
  const browse = usePlaceBrowse()
  const visible = editPlaceId
    ? selected
      ? [selected]
      : []
    : trip.places.filter(
        (place) =>
          (!category || place.category === category) &&
          normalizePlaceName(place.name + ' ' + (place.address ?? '')).includes(
            normalizePlaceName(query),
          ),
      )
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
  useEffect(() => {
    if (editPlaceId) document.getElementById('place-editor-heading')?.focus()
  }, [editPlaceId])

  function closeEditor() {
    if (editPlaceId) {
      if (state?.fromGuestPlaces === true) void navigate(-1)
      else void navigate(basePath, { replace: true })
      return
    }
    setEditing(null)
    setPicking(false)
    browse.clearPreview()
  }

  async function save() {
    if (!editing || stale || busy) return
    setError('')
    try {
      const next = upsertGuestPlace(
        trip,
        editing.id,
        placeValues(editing.draft),
        editPlaceId ? { preferred, mustVisit } : undefined,
      )
      if (await commit(next, editing.revision)) closeEditor()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '景點尚未儲存。')
    }
  }
  if (editPlaceId && !editing)
    return (
      <section className="trip-empty">
        <h1>找不到這個景點</h1>
        <Link className="context-link" to={basePath}>
          回到景點收藏
        </Link>
      </section>
    )
  return (
    <section aria-label={editPlaceId ? '編輯本機景點' : '本機景點收藏'}>
      {editPlaceId && (
        <Link className="context-link" to={basePath} replace>
          回到景點收藏
        </Link>
      )}
      {!editPlaceId && (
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
                  revision: trip.revision,
                  draft: draftPlace(),
                })
              }}
            >
              新增景點
            </button>
          )}
        </div>
      )}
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
      <PlaceBrowse
        places={visible}
        destination={trip.settings.destination}
        browse={browse}
        picking={picking && Boolean(editing)}
        listLabel={editPlaceId ? '編輯表單' : undefined}
        cancelPicking={() => { setPicking(false); browse.setView('list') }}
        draftLocation={editing ? draftLocation(editing.draft) : null}
        editingId={editing?.id}
        choose={(point) => {
          if (!editing) return
          setEditing({
            ...editing,
            draft: movePlaceDraft(editing.draft, point),
          })
          setPicking(false)
          browse.clearPreview()
          browse.setView('list')
        }}
      >
        {editing && (
          <PlaceEditor
            key={editing.id}
            draft={editing.draft}
            existing={Boolean(editPlaceId)}
            page={Boolean(editPlaceId)}
            busy={busy}
            canWrite={!stale}
            duplicates={duplicates}
            destination={trip.settings.destination}
            preview={(point) => {
              setPicking(false)
              browse.preview(point)
            }}
            pickOnMap={() => {
              setPicking(true)
              browse.setView('map')
            }}
            picking={picking}
            update={(draft) => {
              if (draft.latitude !== editing.draft.latitude || draft.longitude !== editing.draft.longitude)
                browse.clearPreview()
              setEditing({ ...editing, draft })
            }}
            save={() => void save()}
            cancel={closeEditor}
            extraFieldsChanged={Boolean(
              selected && (preferred !== selectedPreferred || mustVisit !== selected.mustVisit),
            )}
            extraFields={
              editPlaceId && (
                <div className="place-card-actions">
                  <label className="places-check">
                    <input
                      type="checkbox"
                      checked={preferred}
                      onChange={(event) => setPreferred(event.target.checked)}
                    />
                    記下本人偏好
                  </label>
                  <label className="places-check">
                    <input
                      type="checkbox"
                      checked={mustVisit}
                      onChange={(event) => setMustVisit(event.target.checked)}
                    />
                    設為必去
                  </label>
                </div>
              )
            }
          />
        )}
        {!editPlaceId && (
          <>
            {trip.places.length === 0 && (
              <p className="notice">尚未收藏景點，先加入自己想去的地方。</p>
            )}
            {trip.places.length > 0 && (
              <div className="place-filter-row">
                <label className="form-field">
                  搜尋收藏
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <label className="form-field">
                  景點分類
                  <select value={category} onChange={(event) => setCategory(event.target.value)}>
                    <option value="">全部分類</option>
                    {Object.entries(placeCategories).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {trip.places.length > 0 && !visible.length && (
              <p role="status">沒有符合條件的收藏。</p>
            )}
            <ul className="demo-place-grid" aria-label="本機景點收藏">
              {visible.map((place) => (
                <li className="demo-place-card" key={place.id}>
                  <p className="demo-place-category">
                    <PlaceCategoryLabel category={place.category} />
                    {place.mustVisit && ' · 必去'}
                  </p>
                  <h3>{place.name}</h3>
                  <PlaceFacts place={place} destination={trip.settings.destination} />
                  <div className="place-card-actions">
                    <Link
                      className="button button-outlined"
                      to={`${basePath}/places/${place.id}/edit`}
                      state={{ fromGuestPlaces: true }}
                    >
                      編輯景點
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </PlaceBrowse>
    </section>
  )
}
