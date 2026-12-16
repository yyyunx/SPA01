import { useEffect, useState } from 'react'
import type { Ref } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { listenPlaces } from '../places/place-store'
import type { Place } from '../places/place-store'
import { visitPlaceDetails } from './place-visit'
import { destinationId, originId } from './manual-day'
import type { DayDraft, DayItem, ItineraryPoint } from './manual-day'

export function formatMinute(minutes: number) {
  if (!Number.isFinite(minutes)) return '—'
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

export function parseMinute(value: string) {
  if (!/^\d{2}:\d{2}$/u.test(value)) return NaN
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}

interface EditorProps {
  day: number
  draft: DayDraft
  change: (draft: DayDraft) => void
  locked: boolean
  scheduledElsewhere: ReadonlySet<string>
}

export function ItineraryEditor({ tripId, ...props }: EditorProps & { tripId: string }) {
  const db = getTripFirestore()
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [placesError, setPlacesError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(
    () =>
      listenPlaces(
        db,
        tripId,
        (result) => {
          setPlaces(result)
          setPlacesError(false)
        },
        () => {
          setPlaces(null)
          setPlacesError(true)
        },
      ),
    [db, tripId, retry],
  )
  return (
    <ItineraryEditorFields
      {...props}
      places={places}
      placesError={placesError}
      retry={() => setRetry((value) => value + 1)}
    />
  )
}

type EditablePlace = Omit<Place, 'updatedAt' | 'createdBy'>

export function ItineraryEditorFields({
  day,
  draft,
  change,
  locked,
  scheduledElsewhere,
  places,
  placesError = false,
  retry,
  freezePast = false,
  addHeadingRef,
}: EditorProps & {
  places: readonly EditablePlace[] | null
  placesError?: boolean
  retry?: () => void
  freezePast?: boolean
  addHeadingRef?: Ref<HTMLHeadingElement>
}) {
  const [placeId, setPlaceId] = useState('')
  const [fixedName, setFixedName] = useState('')
  const [fixedAt, setFixedAt] = useState('09:00')
  const [fixedDuration, setFixedDuration] = useState('30')
  const [fixedPlace, setFixedPlace] = useState('')

  function addItem(item: Omit<DayItem, 'id'>) {
    change({ ...draft, items: [...draft.items, { ...item, id: crypto.randomUUID() }] })
  }

  function addPlace() {
    const place = places?.find((match) => match.id === placeId)
    if (!place) return
    addItem({
      placeId: place.id,
      kind: 'visit',
      ...visitPlaceDetails(place, day),
      minutes: place.stayMinutes,
      start: null,
    })
    setPlaceId('')
  }

  const fixedMinutes = Number(fixedDuration)
  const canAddFixed =
    Boolean(fixedName.trim()) &&
    Number.isFinite(parseMinute(fixedAt)) &&
    Number.isInteger(fixedMinutes) &&
    fixedMinutes > 0 &&
    fixedMinutes <= 1440

  function addFixed() {
    if (!canAddFixed) return
    const linked = places?.find((place) => place.id === fixedPlace)
    addItem({
      name: fixedName.trim(),
      location: linked?.location ?? null,
      placeId: linked?.id ?? null,
      kind: 'fixed',
      start: parseMinute(fixedAt),
      minutes: fixedMinutes,
      opening: null,
    })
    setFixedName('')
  }

  function placeOptions() {
    return places?.map((place) => (
      <option value={place.id} key={place.id}>
        {place.name}
      </option>
    ))
  }

  function endpoint(key: 'origin' | 'destination', label: string) {
    const point = draft[key]
    const selected =
      point &&
      places?.find(
        (place) =>
          place.name === point.name &&
          place.location?.lat === point.location?.lat &&
          place.location?.lng === point.location?.lng,
      )
    return (
      <label className="form-field">
        {label}
        <select
          disabled={freezePast && key === 'origin'}
          value={selected?.id ?? (point ? '$saved' : '')}
          onChange={(event) => {
            const place = places?.find((value) => value.id === event.target.value)
            const endpoint: ItineraryPoint | null = place
              ? { name: place.name, location: place.location }
              : null
            const anchor = key === 'origin' ? originId : destinationId
            change({
              ...draft,
              [key]: endpoint,
              overrides: draft.overrides.filter(
                (leg) => leg.from !== anchor && leg.to !== anchor,
              ),
            })
          }}
        >
          <option value="">未指定</option>
          {point && !selected && <option value="$saved">{point.name}（已存）</option>}
          {placeOptions()}
        </select>
      </label>
    )
  }

  const points = [
    ...(draft.origin ? [{ id: originId, name: draft.origin.name, routeRevision: 0 }] : []),
    ...draft.items.map(({ id, name, routeRevision }) => ({
      id,
      name,
      routeRevision: routeRevision ?? 0,
    })),
    ...(draft.destination
      ? [{ id: destinationId, name: draft.destination.name, routeRevision: 0 }]
      : []),
  ]
  const scheduled = new Set([
    ...scheduledElsewhere,
    ...draft.items.flatMap((item) => item.placeId ?? []),
  ])
  const missingRequired =
    places?.filter((place) => place.mustVisit && !scheduled.has(place.id)) ?? []
  const minuteField = (key: 'start' | 'end', label: string) => (
    <label className="form-field">
      {label}
      <input
        type="time"
        disabled={freezePast && key === 'start'}
        value={draft[key] === 1440 ? '' : formatMinute(draft[key])}
        onChange={(event) => change({ ...draft, [key]: parseMinute(event.target.value) })}
      />
    </label>
  )

  return (
    <fieldset className="itinerary-editor" disabled={locked}>
      <section className="itinerary-controls" aria-labelledby="itinerary-options">
        <h3 id="itinerary-options">編排設定</h3>
        <div className="trip-form-row">
          {minuteField('start', '可用時間開始')}
          <div>
            {minuteField('end', '可用時間結束')}
            <button
              className="text-button"
              type="button"
              aria-pressed={draft.end === 1440}
              onClick={() => change({ ...draft, end: draft.end === 1440 ? 1080 : 1440 })}
            >
              午夜結束
            </button>
          </div>
        </div>
        <label className="form-field">
          交通模式
          <select
            disabled={freezePast}
            value={draft.mode}
            onChange={(event) =>
              change({ ...draft, mode: event.target.value === 'driving' ? 'driving' : 'walking' })
            }
          >
            <option value="walking">步行</option>
            <option value="driving">車行</option>
          </select>
        </label>
        <div className="trip-form-row">
          {endpoint('origin', '起點')}
          {endpoint('destination', '終點')}
        </div>
      </section>
      <section className="itinerary-controls" aria-labelledby="itinerary-add">
        <h3 id="itinerary-add" ref={addHeadingRef} tabIndex={addHeadingRef ? -1 : undefined}>
          加入景點或活動
        </h3>
        {missingRequired.length > 0 && (
          <p className="notice" role="status">
            尚未排入的必去景點 {missingRequired.map((place) => place.name).join('、')}。
          </p>
        )}
        <div className="itinerary-add-place">
          <label className="form-field">
            選擇收藏景點
            <select value={placeId} onChange={(event) => setPlaceId(event.target.value)}>
              <option value="">{places?.length === 0 ? '收藏清單是空的' : '選擇景點'}</option>
              {placeOptions()}
            </select>
          </label>
          <button
            className="button button-outlined"
            type="button"
            onClick={addPlace}
            disabled={!placeId}
          >
            加入時間軸
          </button>
        </div>
        {placesError ? (
          <p role="alert">
            無法讀取景點收藏。{' '}
            <button className="text-button" type="button" onClick={retry}>
              再試一次
            </button>
          </p>
        ) : (
          !places && <p role="status">正在載入收藏景點…</p>
        )}
        <details className="itinerary-detail">
          <summary>新增固定活動</summary>
          <label className="form-field">
            固定活動名稱
            <input
              value={fixedName}
              maxLength={100}
              onChange={(event) => setFixedName(event.target.value)}
            />
          </label>
          <div className="trip-form-row">
            <label className="form-field">
              固定開始時間
              <input
                type="time"
                value={fixedAt}
                onChange={(event) => setFixedAt(event.target.value)}
              />
            </label>
            <label className="form-field">
              活動分鐘
              <input
                type="number"
                min={1}
                max={1440}
                value={fixedDuration}
                onChange={(event) => setFixedDuration(event.target.value)}
              />
            </label>
          </div>
          <label className="form-field">
            活動位置
            <select value={fixedPlace} onChange={(event) => setFixedPlace(event.target.value)}>
              <option value="">未指定</option>
              {placeOptions()}
            </select>
          </label>
          <button
            className="button button-outlined"
            type="button"
            onClick={addFixed}
            disabled={!canAddFixed}
          >
            加入固定活動
          </button>
        </details>
        {points.length > 1 && (
          <details className="itinerary-detail">
            <summary>手動覆寫交通時間</summary>
            {points.slice(1).map((to, index) => {
              const from = points[index]
              const existing = draft.overrides.find(
                (leg) =>
                  leg.from === from.id &&
                  leg.to === to.id &&
                  (leg.fromRouteRevision ?? 0) === from.routeRevision &&
                  (leg.toRouteRevision ?? 0) === to.routeRevision,
              )
              return (
                <label className="form-field" key={from.id + ':' + to.id}>
                  {from.name} → {to.name}（分鐘）
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={existing?.minutes ?? ''}
                    placeholder="沿用估算"
                    onChange={(event) => {
                      const overrides = draft.overrides.filter(
                        (leg) => leg.from !== from.id || leg.to !== to.id,
                      )
                      if (event.target.value !== '')
                        overrides.push({
                          from: from.id,
                          to: to.id,
                          minutes: event.target.valueAsNumber,
                          fromRouteRevision: from.routeRevision,
                          toRouteRevision: to.routeRevision,
                        })
                      change({ ...draft, overrides })
                    }}
                  />
                </label>
              )
            })}
          </details>
        )}
      </section>
    </fieldset>
  )
}
