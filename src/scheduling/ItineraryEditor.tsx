import { ArrowDown, ArrowUp, Ellipsis, LockKeyhole, Plus, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { listenPlaces } from '../places/place-store'
import type { Place } from '../places/place-store'
import { visitPlaceDetails } from './place-visit'
import { destinationId, originId } from './manual-day'
import type { DayDraft, DayItem, ItineraryPoint, ScheduleIssue } from './manual-day'
import { scheduleIssueText } from './itinerary-copy'
import { ItineraryOrderHandle } from './ItineraryOrderHandle'

export function formatMinute(minutes: number) {
  if (!Number.isFinite(minutes)) return '—'
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

export function parseMinute(value: string) {
  if (!/^\d{2}:\d{2}$/u.test(value)) return NaN
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}

export function ItineraryEditList({
  draft,
  label = '當日時間軸',
  locked,
  protectedIds,
  issues,
  orderTarget,
  orderNotice,
  highlight,
  move,
  update,
  remove,
  selectedId,
  itemDetails,
  itemActions,
  hoursNotice,
}: {
  draft: DayDraft
  label?: string
  locked: boolean
  protectedIds: ReadonlySet<string>
  issues: readonly ScheduleIssue[]
  orderTarget: string | null
  orderNotice: string
  highlight: (id: string | null) => void
  move: (from: number, to: number) => void
  update: (item: DayItem) => void
  remove: (id: string) => void
  selectedId?: string
  itemDetails?: (item: DayItem) => ReactNode
  itemActions?: (item: DayItem) => ReactNode
  hoursNotice?: (item: DayItem) => ReactNode
}) {
  const { items } = draft
  const names = new Map(items.map(({ id, name }) => [id, name]))
  names.set(originId, draft.origin?.name ?? '當日起點')
  names.set(destinationId, draft.destination?.name ?? '當日終點')
  const general: ScheduleIssue[] = []
  const byItem = new Map<string, ScheduleIssue[]>()
  let unknownHours = 0
  for (const issue of issues) {
    if (issue.code === 'hours-unknown') {
      unknownHours += 1
    } else if (issue.itemId && items.some(({ id }) => id === issue.itemId)) {
      const related = byItem.get(issue.itemId) ?? []
      related.push(issue)
      byItem.set(issue.itemId, related)
    } else {
      general.push(issue)
    }
  }

  return (
    <section className="itinerary-edit-list" aria-label="編輯時間軸">
      <p className="itinerary-edit-hint" id="itinerary-order-help">
        手機長按把手，電腦可拖曳或按方向鍵排序。Esc 取消拖曳。
      </p>
      <p role="status" className="itinerary-order-status">{orderNotice}</p>
      {unknownHours > 0 && (
        <p className="itinerary-edit-hint" role="status">{unknownHours} 個景點的營業時間待確認。</p>
      )}
      {general.map((issue, index) => (
        <p className={issue.hard ? 'notice notice-error' : 'notice'} key={index}>
          {issue.itemId ? names.get(issue.itemId) && names.get(issue.itemId) + ' · ' : ''}
          {scheduleIssueText[issue.code]}
        </p>
      ))}
      {items.length === 0 ? <p className="notice">這天還沒有行程項目。</p> : (
        <ol className="itinerary-edit-rows" data-itinerary-order-list role="list" aria-label={label}>
          {items.map((item, index) => {
            const protectedItem = item.completed || protectedIds.has(item.id)
            const disabled = locked || protectedItem
            const fixed = item.kind === 'fixed'
            const automatic = !fixed && item.start === null
            const itemIssues = byItem.get(item.id) ?? []
            const adjacentBlocked = (offset: -1 | 1) => {
              const adjacent = items[index + offset]
              return !adjacent || adjacent.completed || protectedIds.has(adjacent.id)
            }
            return (
              <li
                key={item.id}
                className="itinerary-edit-row"
                data-order-item={item.id}
                data-order-target={orderTarget === item.id}
                data-selected={selectedId === item.id}
              >
                <ItineraryOrderHandle
                  name={item.name}
                  disabled={disabled}
                  highlight={highlight}
                  nudge={(offset) => move(index, index + offset)}
                  drop={(target) => move(index, items.findIndex(({ id }) => id === target))}
                />
                <span className="itinerary-edit-number" aria-label={`第 ${index + 1} 站`}>{index + 1}</span>
                <div className="itinerary-edit-name">
                  <h3 id={'itinerary-stop-' + item.id} tabIndex={-1}>{item.name}</h3>
                  <span className="itinerary-edit-kind">
                    {(fixed || protectedItem) && <LockKeyhole size={13} aria-hidden="true" />}
                    {fixed ? '固定活動' : '景點停留'}
                    {item.completed ? ' · 已完成' : protectedItem ? ' · 救援保留' : ''}
                  </span>
                </div>
                <label className="itinerary-edit-time" data-automatic={automatic}>
                  {automatic && <span aria-hidden="true">自動安排</span>}
                  <input
                    type="time"
                    aria-label={item.name + '的開始時間'}
                    value={item.start !== null && Number.isFinite(item.start) ? formatMinute(item.start) : ''}
                    disabled={disabled}
                    onChange={(event) => update({
                      ...item,
                      start: event.target.value || fixed ? parseMinute(event.target.value) : null,
                    })}
                  />
                </label>
                <details
                  className="itinerary-edit-menu"
                  onToggle={(event) => {
                    const menu = event.currentTarget
                    const panel = menu.querySelector('.itinerary-edit-menu-panel')
                    if (!menu.open || !panel) {
                      delete menu.dataset.above
                      return
                    }
                    const bounds = menu.getBoundingClientRect()
                    const height = panel.getBoundingClientRect().height
                    menu.dataset.above = String(bounds.bottom + height > window.innerHeight && bounds.top > height)
                  }}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape' || !event.currentTarget.open) return
                    event.preventDefault()
                    event.currentTarget.open = false
                    event.currentTarget.querySelector('summary')?.focus()
                  }}
                >
                  <summary aria-label={`更多操作（${item.name}）`}>
                    <Ellipsis size={21} aria-hidden="true" />
                  </summary>
                  <div className="itinerary-edit-menu-panel">
                    <label className="form-field">
                      停留分鐘
                      <input
                        type="number"
                        aria-label={item.name + '的停留分鐘'}
                        min={1}
                        max={1440}
                        value={Number.isFinite(item.minutes) ? item.minutes : ''}
                        disabled={disabled}
                        onChange={(event) => update({ ...item, minutes: event.target.valueAsNumber })}
                      />
                    </label>
                    {([-1, 1] as const).map((offset) => {
                      const Icon = offset < 0 ? ArrowUp : ArrowDown
                      return (
                        <button
                          key={offset}
                          type="button"
                          className="itinerary-edit-menu-action"
                          aria-label={(offset < 0 ? '上移' : '下移') + item.name}
                          disabled={disabled || adjacentBlocked(offset)}
                          onClick={(event) => {
                            const menu = event.currentTarget.closest('details')
                            if (menu) menu.open = false
                            menu?.querySelector('summary')?.focus()
                            move(index, index + offset)
                          }}
                        >
                          <Icon size={16} aria-hidden="true" />
                          {offset < 0 ? '往前移' : '往後移'}
                        </button>
                      )
                    })}
                    {itemActions?.(item)}
                    <button
                      type="button"
                      className="itinerary-edit-menu-action itinerary-edit-remove"
                      disabled={disabled}
                      onClick={(event) => {
                        const row = event.currentTarget.closest('li')
                        const next = row?.nextElementSibling ?? row?.previousElementSibling
                        next?.querySelector<HTMLElement>('summary')?.focus()
                        remove(item.id)
                      }}
                    >
                      <Trash2 size={16} aria-hidden="true" /> 移除項目
                    </button>
                  </div>
                </details>
                <div className="itinerary-edit-notices">
                  {itemIssues.map((issue, issueIndex) => (
                    <p className={issue.hard ? 'itinerary-item-error' : undefined} key={issueIndex}>
                      {issue.from && names.has(issue.from) ? names.get(issue.from) + ' → 此站：' : ''}
                      {scheduleIssueText[issue.code]}
                    </p>
                  ))}
                  {!itemIssues.some(({ code }) => code === 'closed') && hoursNotice?.(item)}
                  {itemDetails?.(item)}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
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
}: EditorProps & {
  places: readonly EditablePlace[] | null
  placesError?: boolean
  retry?: () => void
  freezePast?: boolean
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
      <section className="itinerary-controls" aria-label="加入景點或活動">
        {missingRequired.length > 0 && (
          <p className="notice" role="status">
            尚未排入的必去景點 {missingRequired.map((place) => place.name).join('、')}。
          </p>
        )}
        <div className="itinerary-add-place">
          <label className="form-field">
            <select aria-label="選擇收藏景點" value={placeId} onChange={(event) => setPlaceId(event.target.value)}>
              <option value="">{places?.length === 0 ? '收藏清單是空的' : '選擇收藏景點'}</option>
              {placeOptions()}
            </select>
          </label>
          <button
            className="button button-outlined"
            type="button"
            onClick={addPlace}
            disabled={!placeId}
          >
            <Plus size={16} aria-hidden="true" /> 加入時間軸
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
      </section>
      <details className="itinerary-editor-disclosure">
        <summary className="button button-outlined"><LockKeyhole size={16} aria-hidden="true" /> 新增固定活動</summary>
        <div className="itinerary-disclosure-content">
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
        </div>
      </details>
      <details className="itinerary-editor-disclosure">
        <summary className="button button-outlined"><SlidersHorizontal size={16} aria-hidden="true" /> 進階設定</summary>
        <div className="itinerary-disclosure-content">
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
        </div>
      </details>
    </fieldset>
  )
}
