import {
  CalendarDays,
  Clock3,
  List,
  Map as MapIcon,
  MapPin,
  Route,
  Save,
  Sparkles,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { PlaceRouteSelection } from '../places/place-route'
import { PlaceDirections } from '../places/PlaceFacts'
import { VisitHoursNotice } from '../places/GooglePlaceHours'
import { GoogleTravelPanel, TimelineTravelLeg, TimelineWeather } from './GoogleTravelPanel'
import { travelInputKey } from './google-travel-preview'
import type { RainPreview, TravelPreview } from './google-travel-preview'
import { listenPlaces } from '../places/place-store'
import type { Place } from '../places/place-store'
import { getTripFirestore } from '../lib/firestore'
import { DayMovePanel } from './DayMovePanel'
import type { ItineraryDate } from './DayMovePanel'
import { newDay } from './day-store'
import { projectDayPlaces } from './place-visit'
import { scheduleIssueText, travelLegLabel } from './itinerary-copy'
import { formatMinute, ItineraryEditList, ItineraryEditor } from './ItineraryEditor'
import { itineraryPlace, ItineraryMapPanel } from './ItineraryMapPanel'
import { destinationId, evaluateDay, originId } from './manual-day'
import type { DayDraft, DayItem } from './manual-day'
import { SmartSchedulePanel } from './SmartSchedulePanel'
import { RescuePanel } from './RescuePanel'
import { RescueHistory } from './RescueHistory'
import { rescuePrefixIds } from './rescue-anchors'
import type { useTripDays } from './use-trip-days'
import './itinerary.css'

function listenConnection(listener: () => void) {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}

const isOnline = () => navigator.onLine
const compactLayout = '(max-width: 48rem)'
const isCompact = () => window.matchMedia(compactLayout).matches

function listenLayout(listener: () => void) {
  const media = window.matchMedia(compactLayout)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

interface ItineraryPanelProps {
  tripId: string
  destination: string
  viewerId: string
  day: number
  dateLabel: string
  dates: readonly ItineraryDate[]
  timeZone: string
  canEdit: boolean
  fresh: boolean
  workspace: ReturnType<typeof useTripDays>
}

export function ItineraryPanel({
  tripId,
  destination,
  viewerId,
  day,
  dateLabel,
  dates,
  timeZone,
  canEdit,
  fresh,
  workspace,
}: ItineraryPanelProps) {
  const online = useSyncExternalStore(listenConnection, isOnline)
  const compact = useSyncExternalStore(listenLayout, isCompact)
  const [movingItem, setMovingItem] = useState<DayItem | null>(null)
  const [movedNotice, setMovedNotice] = useState('')
  const [smartOpen, setSmartOpen] = useState(false)
  const [rescueOpen, setRescueOpen] = useState(false)
  const [rainPreview, setRainPreview] = useState<RainPreview>()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [rescueApplied, setRescueApplied] = useState(false)
  const historyButton = useRef<HTMLButtonElement | null>(null)
  const rescueButton = useRef<HTMLButtonElement | null>(null)
  const [smartApplied, setSmartApplied] = useState(false)
  const smartButton = useRef<HTMLButtonElement | null>(null)
  const [view, setView] = useState<'timeline' | 'map'>('timeline')
  const [mapOpened, setMapOpened] = useState(false)
  const [selection, setSelection] = useState<PlaceRouteSelection | null>(null)
  const [orderTarget, setOrderTarget] = useState<string | null>(null)
  const [orderNotice, setOrderNotice] = useState('')
  const [routePreview, setRoutePreview] = useState<{ key: string; result: TravelPreview }>()
  const [places, setPlaces] = useState<Place[]>([])
  const placesById = useMemo(() => new Map(places.map((place) => [place.id, place])), [places])
  const invalid = workspace.invalidDays.has(day)
  const active = canEdit && !invalid ? workspace.editors.get(day) : undefined
  const stored = workspace.saved?.get(day)
  const snapshot = active?.draft ?? stored?.draft
  const hasPlaceStops = snapshot?.items.some(({ placeId }) => placeId !== null) ?? false
  useEffect(() => {
    if (hasPlaceStops) return listenPlaces(getTripFirestore(), tripId, setPlaces, () => setPlaces([]))
  }, [hasPlaceStops, tripId])
  const projection = useMemo(() => snapshot && projectDayPlaces(snapshot, day, (id) => placesById.get(id)),
    [snapshot, day, placesById])
  const model = active?.draft ?? projection?.draft ?? newDay()
  const openEditor = (keepDraft = false) => {
    setView('timeline')
    return workspace.open(day, keepDraft,
      (draft) => projectDayPlaces(draft, day, (id) => placesById.get(id)).draft)
  }
  const stops = useMemo(
    () =>
      model.items.map((item, index) => ({
        id: item.id,
        location: item.location,
        number: index + 1,
        label: `第 ${index + 1} 站 ${item.name}`,
        place: itineraryPlace(item, placesById.get(item.placeId ?? '')),
      })),
    [model.items, placesById],
  )
  useEffect(() => {
    if (selection?.from === 'map') {
      document.getElementById('itinerary-stop-' + selection.id)?.focus()
    }
  }, [selection])
  const evaluation = evaluateDay(model)
  const routeKey = `${tripId}:${day}:${timeZone}:${travelInputKey(model, places)}`
  const liveResult = !active && !rescueOpen && !smartOpen && routePreview?.key === routeKey
    ? routePreview.result : undefined
  const liveEvaluation = liveResult?.evaluation
  const liveRows = liveEvaluation ? new Map(liveEvaluation.rows.map((row) => [row.id, row])) : null
  const weather = new Map(liveResult?.weather.map((stop) => [stop.row.id, stop]))
  const closedStops = new Set(evaluation.issues.filter(({ code }) => code === 'closed').map(({ itemId }) => itemId))
  const protectedPrefix = rescuePrefixIds(model)
  const rows = new Map(evaluation.rows.map((row) => [row.itemId, row]))
  const stale = active && (active.stale || (stored?.revision ?? 0) !== active.baseRevision)
  const busy = workspace.busyDay !== null
  const editable = Boolean(active) && !busy
  const names = new Map(model.items.map((item) => [item.id, item.name]))
  const otherDays = [...(workspace.saved?.values() ?? [])].filter((record) => record.day !== day)
  const scheduledElsewhere = new Set(
    otherDays.flatMap((record) => record.draft.items.flatMap((item) => item.placeId ?? [])),
  )
  names.set(originId, model.origin?.name ?? '當日起點')
  names.set(destinationId, model.destination?.name ?? '當日終點')

  function showMap() {
    setMapOpened(true)
    setView('map')
  }

  function closeSmartSchedule() {
    setSmartOpen(false)
    requestAnimationFrame(() => smartButton.current?.focus())
  }

  function change(draft: DayDraft) {
    workspace.change(day, draft)
  }

  function updateItem(item: DayItem) {
    if (protectedPrefix.has(item.id)) return
    change({
      ...model,
      items: model.items.map((current) => (current.id === item.id ? item : current)),
    })
  }

  function removeItem(id: string) {
    if (protectedPrefix.has(id)) return
    change({
      ...model,
      items: model.items.filter((item) => item.id !== id),
      overrides: model.overrides.filter((leg) => leg.from !== id && leg.to !== id),
    })
  }

  function moveTo(index: number, other: number) {
    const items = [...model.items]
    if (other < 0 || other >= items.length || index === other) return
    if (
      items
        .slice(Math.min(index, other), Math.max(index, other) + 1)
        .some((item) => item.completed || protectedPrefix.has(item.id))
    ) {
      setOrderNotice('已完成與救援保留的活動不能移動或被跨越。')
      return
    }
    const [moving] = items.splice(index, 1)
    items.splice(other, 0, moving)
    change({ ...model, items })
    setOrderNotice(moving.name + '已移至第 ' + String(other + 1) + ' 站，尚未發布。')
  }

  return (
    <section className="itinerary-sheet" aria-labelledby="itinerary-day-heading">
      <header className="itinerary-heading">
        <div>
          <p className="itinerary-zone">
            <CalendarDays size={17} aria-hidden="true" /> {timeZone}
          </p>
          <h2 id="itinerary-day-heading">{dateLabel}的行程</h2>
        </div>
        {canEdit && !active && !movingItem && workspace.saved && !invalid && (
          <div className="trip-actions">
            <button
              className="button button-outlined"
              type="button"
              disabled={smartOpen || rescueOpen || busy}
              onClick={() => openEditor()}
            >
              編輯當日行程
            </button>
            <button
              className="button button-primary"
              type="button"
              ref={smartButton}
              aria-expanded={smartOpen}
              aria-controls="smart-schedule"
              disabled={!fresh || !online || busy || smartOpen || rescueOpen}
              onClick={() => {
                setSmartApplied(false)
                setSmartOpen(true)
              }}
            >
              <Sparkles size={17} aria-hidden="true" /> 智慧排程
            </button>
            {stored && (
              <button
                className="button button-outlined"
                type="button"
                ref={rescueButton}
                disabled={!fresh || !online || busy || smartOpen || rescueOpen}
                onClick={() => {
                  setRescueApplied(false)
                  setRainPreview(undefined)
                  setRescueOpen(true)
                }}
              >
                行程救援
              </button>
            )}
          </div>
        )}
      </header>
      <button
        className="text-button"
        type="button"
        ref={historyButton}
        aria-expanded={historyOpen}
        onClick={() => setHistoryOpen((open) => !open)}
      >
        救援歷史
      </button>
      {historyOpen && (
        <RescueHistory
          key={stored?.revision ?? 0}
          tripId={tripId}
          dismiss={() => {
            setHistoryOpen(false)
            requestAnimationFrame(() => historyButton.current?.focus())
          }}
        />
      )}
      {rescueApplied && (
        <p role="status" className="notice notice-success">
          已套用救援行程。
        </p>
      )}
      {invalid && (
        <p className="notice notice-error" role="alert">
          這天的行程資料有誤，其他日期仍可查看。
        </p>
      )}
      {workspace.failed ? (
        <div className="notice notice-error">
          <p role="alert">無法讀取共用行程。</p>
          <button className="text-button" type="button" onClick={workspace.refresh}>
            重新載入
          </button>
        </div>
      ) : (
        !workspace.saved && <p role="status">正在載入共用行程…</p>
      )}
      {workspace.justSaved === day && (
        <p className="notice notice-success" role="status">
          已儲存共用行程。
        </p>
      )}
      {movedNotice && (
        <p className="notice notice-success" role="status">
          {movedNotice}
        </p>
      )}
      {smartApplied && (
        <p className="notice notice-success" role="status">
          已採用智慧草稿。
        </p>
      )}
      {canEdit && smartOpen && (
        <SmartSchedulePanel
          key={timeZone}
          tripId={tripId}
          viewerId={viewerId}
          day={day}
          timeZone={timeZone}
          latestDayRevision={stored?.revision ?? 0}
          connected={fresh && online}
          dismiss={closeSmartSchedule}
          applied={() => {
            closeSmartSchedule()
            setSmartApplied(true)
          }}
        />
      )}
      {canEdit && rescueOpen && (
        <RescuePanel
          key={timeZone}
          tripId={tripId}
          viewerId={viewerId}
          day={day}
          timeZone={timeZone}
          latestRevision={stored?.revision ?? 0}
          connected={fresh && online}
          initialRain={rainPreview}
          applied={() => {
            setRescueOpen(false)
            setRescueApplied(true)
            requestAnimationFrame(() => rescueButton.current?.focus())
          }}
          dismiss={() => {
            setRescueOpen(false)
            requestAnimationFrame(() => rescueButton.current?.focus())
          }}
        />
      )}
      {canEdit && !active && movingItem && workspace.saved && (
        <DayMovePanel
          tripId={tripId}
          originDay={day}
          item={movingItem}
          timeZone={timeZone}
          saved={workspace.saved}
          invalidDays={workspace.invalidDays}
          dates={dates}
          connected={fresh && online}
          close={() => setMovingItem(null)}
          moved={(label) => {
            setMovingItem(null)
            setMovedNotice('已移至' + label + '。')
          }}
        />
      )}
      {active && (
        <div className="itinerary-edit-status">
          <p role="status" className="itinerary-draft-status">
            {!online || !fresh
              ? '目前離線或尚未確認伺服器權限，草稿留在目前工作區。'
              : '草稿尚未發布'}
          </p>
          {stale && (
            <div className="notice notice-error">
              <p role="alert">旅伴已更新這天的行程。載入已存版本後請核對保留的草稿修改。</p>
              <button
                className="button button-outlined"
                type="button"
                disabled={busy || !fresh}
                onClick={() => openEditor(true)}
              >
                載入已存行程
              </button>
            </div>
          )}
          {active.error && !stale && (
            <p role="alert" className="notice notice-error">
              {active.error}
            </p>
          )}
          {active.conflicts.length > 0 && !stale && (
            <div className="notice notice-error">
              <p role="alert">
                兩個工作階段都修改了 {active.conflicts.join('、')}。請核對下方草稿。
              </p>
              <div className="trip-actions">
                <button
                  className="button button-outlined"
                  type="button"
                  disabled={busy}
                  onClick={() => workspace.resolveConflicts(day)}
                >
                  確認保留草稿的修改
                </button>
                <button
                  className="text-button"
                  type="button"
                  disabled={busy}
                  onClick={() => openEditor()}
                >
                  改用已存版本
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {stored && !active && !rescueOpen && !smartOpen && (
        <GoogleTravelPanel key={routeKey} draft={model} places={places} day={day} timeZone={timeZone}
          result={liveResult} stale={Boolean(routePreview && routePreview.key !== routeKey)}
          onResult={(result) => setRoutePreview(result ? { key: routeKey, result } : undefined)} />
      )}
      {!active && projection && projection.changed.length > 0 && (
        <p className="notice" role="status">景點資料已更新，請核對這天的停留時間與路段。</p>
      )}
      <div className="itinerary-layout">
        {active && (
          <ItineraryEditor
            key={day}
            tripId={tripId}
            day={day}
            draft={model}
            locked={busy}
            change={change}
            scheduledElsewhere={scheduledElsewhere}
          />
        )}
        <div className="itinerary-views" data-view={stops.length ? view : 'timeline'}>
          {stops.length > 0 && (
            <div className="itinerary-view-toggle" role="group" aria-label="當日行程視圖">
              <button
                className={
                  view === 'timeline' ? 'button button-primary' : 'button button-outlined'
                }
                type="button"
                aria-pressed={view === 'timeline'}
                aria-controls="itinerary-timeline"
                onClick={() => setView('timeline')}
              >
                <List size={17} aria-hidden="true" /> 時間軸
              </button>
              <button
                className={view === 'map' ? 'button button-primary' : 'button button-outlined'}
                type="button"
                aria-pressed={view === 'map'}
                aria-controls="itinerary-map"
                onClick={showMap}
              >
                <MapIcon size={17} aria-hidden="true" /> 地圖
              </button>
            </div>
          )}
          <div className="itinerary-view-content" data-has-stops={stops.length > 0}>
            <div className="itinerary-agenda" id="itinerary-timeline">
              {(active || stored) && (
                <div className="itinerary-metrics">
                  <span>
                    <Clock3 size={16} aria-hidden="true" /> {formatMinute(model.start)}–
                    {formatMinute(model.end)}
                  </span>
                  <span>
                    <Route size={16} aria-hidden="true" /> 移動 {evaluation.totalTravel} 分鐘
                  </span>
                  <span>等待 {evaluation.totalWait} 分鐘</span>
                </div>
              )}
              {!active && evaluation.issues.length > 0 && (
                <ul className="itinerary-issues" aria-label="檢查結果">
                  {evaluation.issues.map((issue, index) => (
                    <li
                      className={issue.hard ? 'notice notice-error' : 'notice'}
                      key={`${issue.code}:${issue.itemId}:${index}`}
                    >
                      {issue.hard ? '衝突' : '提醒'} ·{' '}
                      {issue.from && names.get(issue.from) ? names.get(issue.from) + ' → ' : ''}
                      {issue.itemId && names.get(issue.itemId)
                        ? names.get(issue.itemId) + ' · '
                        : ''}
                      {scheduleIssueText[issue.code]}
                    </li>
                  ))}
                </ul>
              )}
              {!active && model.items.length === 0 && workspace.saved && !invalid && (
                <div className="trip-empty trip-day">
                  <MapPin size={24} aria-hidden="true" />
                  <p>這天還沒有行程項目。</p>
                </div>
              )}
              {active ? (
                <ItineraryEditList
                  draft={model}
                  locked={!editable}
                  protectedIds={protectedPrefix}
                  issues={evaluation.issues}
                  orderTarget={orderTarget}
                  orderNotice={orderNotice}
                  highlight={setOrderTarget}
                  move={moveTo}
                  update={updateItem}
                  remove={removeItem}
                  selectedId={selection?.id}
                  hoursNotice={(item) => {
                    const row = rows.get(item.id)
                    if (!row || !item.placeId || item.kind !== 'visit' || item.completed) return null
                    return <VisitHoursNotice place={itineraryPlace(item, placesById.get(item.placeId))}
                      day={day} starts={row.starts} ends={row.ends} fallback={row.opening} alreadyFlagged={false} />
                  }}
                  itemDetails={(item) => {
                    const row = rows.get(item.id)
                    return row && <p>{travelLegLabel(row.transit)}</p>
                  }}
                  itemActions={(item) => (
                    <>
                      {item.location && (
                        <button
                          className="itinerary-edit-menu-action"
                          type="button"
                          aria-label={'在地圖定位' + item.name}
                          onClick={() => {
                            setSelection({ id: item.id, from: 'timeline' })
                            showMap()
                          }}
                        >
                          <MapPin size={16} aria-hidden="true" /> 在地圖定位
                        </button>
                      )}
                      <PlaceDirections place={itineraryPlace(item, placesById.get(item.placeId ?? ''))}
                        destination={destination} />
                    </>
                  )}
                />
              ) : model.items.length > 0 && (
                <ol className="itinerary-timeline" role="list" aria-label="當日時間軸">
                  {model.items.map((item, index) => {
                    const row = rows.get(item.id)
                    const live = liveRows?.get(item.id)
                    return (
                      <li
                        className="itinerary-row"
                        key={item.id}
                        data-selected={selection?.id === item.id}
                      >
                        {row && <TimelineTravelLeg row={live ?? row} checked={Boolean(live)} />}
                        <div className="itinerary-row-time">
                          <span className="itinerary-sequence" aria-label={`第 ${index + 1} 站`}>
                            {index + 1}
                          </span>
                          {row ? formatMinute(row.starts) : '—'}
                          <span>{row && formatMinute(row.ends)}</span>
                        </div>
                        <div className="itinerary-row-main timeline-with-weather">
                          <div className="timeline-stop-main">
                            <div className="itinerary-row-title">
                              <h3
                                id={!item.location ? 'itinerary-stop-' + item.id : undefined}
                                tabIndex={!item.location ? -1 : undefined}
                              >
                                {item.name}
                              </h3>
                              {item.kind === 'fixed' && <span>固定活動</span>}
                              {item.kind === 'visit' && <span className="itinerary-visit-label">景點停留</span>}
                              {protectedPrefix.has(item.id) && <span>救援保留的已過活動</span>}
                            </div>
                            <div className="timeline-actions">
                              {item.location ? (
                                <button
                                  className="button button-outlined itinerary-locate"
                                  type="button"
                                  id={'itinerary-stop-' + item.id}
                                  aria-label={'在地圖定位' + item.name}
                                  aria-pressed={selection?.id === item.id}
                                  onClick={() => {
                                    setSelection({ id: item.id, from: 'timeline' })
                                    showMap()
                                  }}
                                >
                                  <MapPin size={15} aria-hidden="true" /> 在地圖定位
                                </button>
                              ) : (
                                <p>位置待補</p>
                              )}
                              <PlaceDirections button place={stops[index].place} destination={destination} />
                            </div>
                            {row && item.placeId && item.kind === 'visit' && !item.completed && (
                              <VisitHoursNotice place={stops[index].place} day={day}
                                starts={row.starts} ends={row.ends}
                                liveStarts={live ? Math.max(live.arrives, live.starts) : undefined}
                                fallback={row.opening}
                                alreadyFlagged={closedStops.has(item.id)} />
                            )}
                            {row && row.waitMinutes > 0 && <p>等待 {row.waitMinutes} 分鐘</p>}
                            {canEdit &&
                              stored &&
                              !item.completed &&
                              !protectedPrefix.has(item.id) &&
                              dates.length > 1 &&
                              !smartOpen &&
                              !rescueOpen &&
                              !movingItem && (
                                <button
                                  className="text-button itinerary-move-link"
                                  type="button"
                                  disabled={!fresh || !online || busy}
                                  onClick={() => {
                                    setMovedNotice('')
                                    setMovingItem(item)
                                  }}
                                >
                                  移至其他日期
                                </button>
                              )}
                          </div>
                          <TimelineWeather stop={weather.get(item.id)} onRain={canEdit && fresh && online ? (rain) => {
                            setRainPreview(rain)
                            setRescueOpen(true)
                          } : undefined} />
                        </div>
                      </li>
                    )
                  })}
                </ol>
              )}
              {model.destination && (
                <p className="itinerary-end">
                  抵達 {model.destination.name} · {formatMinute(liveEvaluation?.finish ?? evaluation.finish)} ·{' '}
                  {travelLegLabel(liveEvaluation?.finalLeg ?? evaluation.finalLeg)}
                </p>
              )}
            </div>
            {stops.length > 0 && (
              <ItineraryMapPanel
                destination={destination}
                stops={stops}
                selection={selection}
                load={!compact || mapOpened}
                select={(id) => {
                  setSelection({ id, from: 'map' })
                  setView('timeline')
                }}
              />
            )}
          </div>
        </div>
      </div>
      {active && (
        <div className="trip-actions itinerary-submit">
          <button
            className="button button-outlined"
            type="button"
            disabled={busy}
            onClick={() => workspace.cancel(day)}
          >
            取消草稿
          </button>
          <button
            className="button button-primary"
            type="button"
            disabled={
              !online ||
              !fresh ||
              busy ||
              !evaluation.canSave ||
              Boolean(stale) ||
              active.conflicts.length > 0
            }
            onClick={() => void workspace.submit(day)}
          >
            <Save size={17} aria-hidden="true" />{' '}
            {workspace.busyDay === day ? '正在儲存…' : '儲存共用行程'}
          </button>
        </div>
      )}
    </section>
  )
}
