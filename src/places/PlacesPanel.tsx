import { Bookmark, Heart, LocateFixed, MapPin, Plus, Search } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { demoPlaceSource, searchDemoPlaces } from './demo-places'
import { draftPlace, PlaceEditor, placeValues } from './PlaceEditor'
import type { PlaceDraft } from './PlaceEditor'
import {
  duplicatePlaces,
  normalizePlaceName,
  parsePlaceCoordinates,
  placeCategories,
} from './place'
import type { PlaceCategory, PlaceLocation } from './place'
import { listenPlaces, nextPlaceId, removePlace, savePlace } from './place-store'
import type { Place } from './place-store'
import { usePlacePreferences } from './place-preferences'
import './places.css'

const PlaceImportPanel = lazy(() => import('./PlaceImportPanel'))

const PlacesMap = lazy(() =>
  import('./PlacesMap')
    .then(({ PlacesMap }) => ({ default: PlacesMap }))
    .catch(() => ({
      default: () => (
        <p role="status" className="places-empty">
          底圖暫時無法顯示，仍可搜尋或手動輸入座標。
        </p>
      ),
    })),
)

interface EditState {
  id: string
  draft: PlaceDraft
  previous?: Place
  location: PlaceLocation | null
}

export default function PlacesPanel({
  tripId,
  uid,
  voterLabel,
  canWrite,
  canMarkMustVisit,
  scheduledIds,
}: {
  tripId: string
  uid: string
  voterLabel: string
  canWrite: boolean
  canMarkMustVisit: boolean
  scheduledIds?: ReadonlySet<string>
}) {
  const db = getTripFirestore()
  const preferences = usePlacePreferences(db, tripId, uid, canWrite)
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<PlaceCategory | ''>('')
  const [unscheduled, setUnscheduled] = useState(false)
  const [byVotes, setByVotes] = useState(false)
  const [focus, setFocus] = useState<PlaceLocation | null>(null)
  const [editing, setEditing] = useState<EditState | null>(null)
  const [remove, setRemove] = useState<Place | null>(null)
  const [duplicates, setDuplicates] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [readError, setReadError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const editingId = editing?.id
  const search = normalizePlaceName(query)
  const filtered = places?.filter(
    (place) =>
      normalizePlaceName(place.name).includes(search) &&
      (!category || place.category === category) &&
      (!unscheduled || !scheduledIds?.has(place.id)),
  )
  const suggested = searchDemoPlaces(query, category)

  if (byVotes && preferences.counts) {
    const counts = preferences.counts
    filtered?.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
  }

  useEffect(
    () =>
      listenPlaces(
        db,
        tripId,
        (value) => {
          setPlaces(value)
          setReadError(false)
        },
        () => {
          setPlaces(null)
          setReadError(true)
        },
      ),
    [db, tripId, retry],
  )

  useEffect(() => {
    if (editingId)
      document.getElementById('place-editor-heading')?.focus({ preventScroll: false })
  }, [editingId])

  function open(data?: (typeof suggested)[number], previous?: Place, point?: PlaceLocation) {
    if (busy || !canWrite) return
    const value = previous ?? data
    const location = point ?? value?.location ?? null
    setEditing({
      id: previous?.id ?? nextPlaceId(db, tripId),
      previous,
      draft: draftPlace({ ...value, location }),
      location,
    })
    setDuplicates([])
    setError('')
    setNotice('')
    setRemove(null)
  }

  function selectPoint(point: PlaceLocation) {
    if (!canWrite || busy) return
    if (!editing) return open(undefined, undefined, point)
    setEditing({
      ...editing,
      location: point,
      draft: { ...editing.draft, latitude: String(point.lat), longitude: String(point.lng) },
    })
    setDuplicates([])
  }

  function locate(point: PlaceLocation | null) {
    setFocus(point)
    document.getElementById('places-browse-map')?.scrollIntoView({ block: 'nearest' })
  }

  async function save() {
    if (!editing || !canWrite || busy) return
    setError('')
    try {
      const values = placeValues(editing.draft)
      const candidates = duplicatePlaces(
        values,
        (places ?? []).filter(({ id }) => id !== editing.id),
      )
      if (candidates.length && !duplicates.length) {
        setDuplicates(candidates.map(({ name }) => name))
        return
      }
      setBusy(true)
      await savePlace(db, tripId, uid, editing.id, values, editing.previous)
      setFocus(values.location)
      setEditing(null)
      setNotice('景點已儲存。')
    } catch (cause) {
      setError(
        cause instanceof Error && !('code' in cause)
          ? cause.message
          : '未能儲存景點，請確認旅程權限與連線。',
      )
    } finally {
      setBusy(false)
    }
  }

  async function confirmRemoval() {
    if (!remove || !canWrite || busy) return
    setBusy(true)
    setError('')
    try {
      await removePlace(db, tripId, remove)
      setRemove(null)
      setNotice('已移除景點。')
    } catch (cause) {
      setError(
        cause instanceof Error && !('code' in cause)
          ? cause.message
          : '未能移除景點，請確認旅程權限與連線。',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="places-workspace" aria-labelledby="places-title">
      <div className="places-heading">
        <div>
          <h2 id="places-title">景點收藏</h2>
          {canWrite && <p>你的投票身分 · {voterLabel}</p>}
          {places && <p>{places.length} / 60 個景點</p>}
        </div>
        {canWrite && !editing && (
          <div className="trip-actions">
            <button
              className="button button-outlined"
              type="button"
              disabled={!places}
              onClick={() => {
                setImporting(true)
                setRemove(null)
              }}
            >
              批次匯入
            </button>
            <button className="button button-primary" type="button" onClick={() => open()}>
              <Plus size={18} aria-hidden="true" /> 新增景點
            </button>
          </div>
        )}
      </div>
      {importing && places && (
        <Suspense fallback={<p role="status">正在開啟匯入預覽…</p>}>
          <PlaceImportPanel
            key={`${tripId}:${uid}`}
            tripId={tripId}
            uid={uid}
            places={places}
            canWrite={canWrite}
            close={() => setImporting(false)}
          />
        </Suspense>
      )}
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      {(preferences.votesError || preferences.actionError) && (
        <div className="trip-actions">
          <p className="notice notice-error" role="alert">
            {preferences.votesError || preferences.actionError}
          </p>
          <button className="button button-outlined" type="button" onClick={preferences.refresh}>
            重新讀取票數
          </button>
        </div>
      )}
      <div className="places-layout">
        <div className="places-sidebar">
          <div className="places-filters">
            <label className="form-field">
              <span>
                <Search size={15} aria-hidden="true" /> 搜尋景點
              </span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="景點名稱或示範景點區域"
              />
            </label>
            <label className="form-field">
              分類篩選
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value as PlaceCategory | '')}
              >
                <option value="">所有分類</option>
                {Object.entries(placeCategories).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              排序方式
              <select
                value={byVotes ? 'votes' : 'name'}
                onChange={(event) => setByVotes(event.target.value === 'votes')}
              >
                <option value="name">景點名稱</option>
                <option value="votes">票數由高到低</option>
              </select>
            </label>
            {scheduledIds && (
              <label className="places-check">
                <input
                  type="checkbox"
                  checked={unscheduled}
                  onChange={(event) => setUnscheduled(event.target.checked)}
                />{' '}
                只顯示未排入景點
              </label>
            )}
          </div>
          {filtered?.length ? (
            <ul className="place-cards" aria-label="已收藏景點">
              {filtered.map((place) => {
                const voted = preferences.ownVotes?.has(place.id)
                return (
                  <li className="place-card" key={place.id}>
                    <div className="place-card-heading">
                      <h3>{place.name}</h3>
                      <span>{placeCategories[place.category]}</span>
                      {place.mustVisit && <span className="must-visit-tag">必去</span>}
                      {preferences.counts && (
                        <span aria-label="共用票數">
                          {preferences.counts.get(place.id) ?? 0} 票
                        </span>
                      )}
                    </div>
                    <p>
                      {place.stayMinutes} 分鐘{place.location ? '' : ' · 待定位'}
                      {weekdayHasHours(place) ? '' : ' · 營業時間待確認'}
                    </p>
                    {place.notes && <p>{place.notes}</p>}
                    <div className="place-card-actions">
                      {voted !== undefined && (
                        <button
                          className="text-button place-vote"
                          type="button"
                          disabled={preferences.busy}
                          aria-pressed={voted}
                          onClick={() => void preferences.voteFor(place.id, !voted)}
                        >
                          <Heart size={16} aria-hidden="true" /> {voted ? '撤回投票' : '投一票'}
                        </button>
                      )}
                      {canMarkMustVisit && (
                        <button
                          className="text-button"
                          type="button"
                          disabled={preferences.busy}
                          aria-pressed={place.mustVisit}
                          onClick={() =>
                            void preferences.requirePlace(place.id, !place.mustVisit)
                          }
                        >
                          {place.mustVisit ? '取消必去' : '標記必去'}
                        </button>
                      )}
                      {place.location && (
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => locate(place.location)}
                        >
                          <LocateFixed size={16} aria-hidden="true" /> 地圖定位
                        </button>
                      )}
                      {place.sourceUrl && (
                        <a
                          className="context-link"
                          href={place.sourceUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          景點來源
                        </a>
                      )}
                      {canWrite && (
                        <button
                          className="text-button"
                          type="button"
                          disabled={busy}
                          onClick={() => open(undefined, place)}
                        >
                          編輯
                        </button>
                      )}
                      {canWrite && (
                        <button
                          className="text-button"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setRemove(place)
                            setEditing(null)
                            setError('')
                          }}
                        >
                          移除
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : null}
          {filtered?.length === 0 && (
            <div className="places-empty">
              <Bookmark size={22} aria-hidden="true" />
              <p>
                {search || category || unscheduled
                  ? '沒有符合條件的收藏。'
                  : '還沒有收藏景點。搜尋台南示範景點，或新增自己的地點。'}
              </p>
            </div>
          )}
          {!places && !readError && <p role="status">正在讀取景點收藏…</p>}
          {readError && (
            <div className="places-empty">
              <p role="alert">無法讀取景點收藏。</p>
              <button
                className="button button-outlined"
                type="button"
                onClick={() => {
                  setReadError(false)
                  setRetry((n) => n + 1)
                }}
              >
                重新載入收藏
              </button>
            </div>
          )}
          {suggested.length > 0 && (
            <div className="places-suggestions">
              <h3>台南示範景點</h3>
              <p>
                <a href={demoPlaceSource} target="_blank" rel="noreferrer noopener">
                  資料來源為臺南市政府觀光旅遊局「臺南景點」
                </a>
                。營業時間請以景點公告為準。
              </p>
              <ul className="place-cards" aria-label="示範景點">
                {suggested.map((place) => (
                  <li className="place-card" key={place.id}>
                    <div className="place-card-heading">
                      <h3>{place.name}</h3>
                      <span>示範景點</span>
                    </div>
                    <p>
                      {place.district} · {placeCategories[place.category]}
                    </p>
                    <div className="place-card-actions">
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => locate(place.location)}
                      >
                        <MapPin size={16} aria-hidden="true" /> 地圖定位
                      </button>
                      {canWrite && (
                        <button
                          className="text-button"
                          type="button"
                          disabled={busy}
                          onClick={() => open(place)}
                        >
                          加入收藏
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="places-main">
          <Suspense
            fallback={
              <p role="status" className="places-empty">
                正在開啟地圖…
              </p>
            }
          >
            <PlacesMap
              location={editing ? editing.location : focus}
              choose={canWrite ? selectPoint : undefined}
            />
          </Suspense>
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
          {editing && (
            <PlaceEditor
              draft={editing.draft}
              existing={Boolean(editing.previous)}
              busy={busy}
              canWrite={canWrite}
              duplicates={duplicates}
              save={() => void save()}
              update={(draft) => {
                let location = editing.location
                try {
                  location = parsePlaceCoordinates(draft.latitude, draft.longitude)
                } catch {
                  /* 保留上一個可顯示的位置。 */
                }
                setEditing({ ...editing, draft, location })
                setDuplicates([])
                setError('')
              }}
              cancel={() => {
                setEditing(null)
                setError('')
              }}
            />
          )}
          {remove && canWrite && (
            <div className="trip-confirm">
              <p>要將「{remove.name}」從收藏移除嗎？</p>
              <div className="trip-actions">
                <button
                  className="button button-danger"
                  type="button"
                  disabled={busy}
                  onClick={() => void confirmRemoval()}
                >
                  確認移除景點
                </button>
                <button
                  className="button button-outlined"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setRemove(null)
                    setError('')
                  }}
                >
                  取消
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

function weekdayHasHours(place: Place) {
  return Object.values(place.hours).some((day) => day !== null)
}
