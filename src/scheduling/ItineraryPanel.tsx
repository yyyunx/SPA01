import {
  ArrowDown,
  ArrowUp,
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
import { GoogleTravelPanel } from './GoogleTravelPanel'
import { listenPlaces } from '../places/place-store'
import type { Place } from '../places/place-store'
import { getTripFirestore } from '../lib/firestore'
import { DayMovePanel } from './DayMovePanel'
import type { ItineraryDate } from './DayMovePanel'
import { newDay } from './day-store'
import { projectDayPlaces } from './place-visit'
import { scheduleIssueText, travelLegLabel } from './itinerary-copy'
import { formatMinute, ItineraryEditor, parseMinute } from './ItineraryEditor'
import { itineraryPlace, ItineraryMapPanel } from './ItineraryMapPanel'
import { ItineraryOrderHandle } from './ItineraryOrderHandle'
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
  const openEditor = (keepDraft = false) => workspace.open(day, keepDraft,
    (draft) => projectDayPlaces(draft, day, (id) => placesById.get(id)).draft)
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

  function reorder(index: number, offset: -1 | 1) {
    moveTo(index, index + offset)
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
          <p id="itinerary-order-help">
            手機長按排序把手再拖曳，電腦可直接拖曳。靠近畫面邊緣會捲動，也可用方向鍵或上下移按鈕。按 Esc
            取消拖曳。
          </p>
          <p role="status" aria-live="polite" className="itinerary-order-status">
            {orderNotice}
          </p>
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
        <GoogleTravelPanel key={`${tripId}:${day}:${stored.revision}`} draft={model} places={places}
          day={day} timeZone={timeZone} />
      )}
      {!active && projection && projection.changed.length > 0 && (
        <p className="notice" role="status">景點資料已更新，請核對這天的停留時間與路段。</p>
      )}
      <div className={active ? 'itinerary-layout' : 'itinerary-layout itinerary-readonly'}>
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
              {evaluation.issues.length > 0 && (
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
              {model.items.length === 0 && workspace.saved && !invalid && (
                <div className="trip-empty trip-day">
                  <MapPin size={24} aria-hidden="true" />
                  <p>這天還沒有行程項目。</p>
                </div>
              )}
              {model.items.length > 0 && (
                <ol className="itinerary-timeline" data-itinerary-order-list role="list" aria-label="當日時間軸">
                  {model.items.map((item, index) => {
                    const row = rows.get(item.id)
                    return (
                      <li
                        className="itinerary-row"
                        key={item.id}
                        data-selected={selection?.id === item.id}
                        data-order-item={item.id}
                        data-order-target={orderTarget === item.id}
                      >
                        <div className="itinerary-row-time">
                          <span className="itinerary-sequence" aria-label={`第 ${index + 1} 站`}>
                            {index + 1}
                          </span>
                          {row ? formatMinute(row.starts) : '—'}
                          <span>{row && formatMinute(row.ends)}</span>
                        </div>
                        <div className="itinerary-row-main">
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
                              fallback={row.opening}
                              alreadyFlagged={closedStops.has(item.id)} />
                          )}
                          {row && (
                            <p>
                              {travelLegLabel(row.transit)}
                              {row.waitMinutes ? ' · 等待 ' + row.waitMinutes + ' 分鐘' : ''}
                            </p>
                          )}
                          {canEdit &&
                            !active &&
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
                          {active && !item.completed && !protectedPrefix.has(item.id) && (
                            <div className="itinerary-row-actions">
                              <ItineraryOrderHandle
                                name={item.name}
                                disabled={!editable}
                                highlight={setOrderTarget}
                                nudge={(direction) => reorder(index, direction)}
                                drop={(target) =>
                                  moveTo(
                                    index,
                                    model.items.findIndex(({ id }) => id === target),
                                  )
                                }
                              />
                              <label className="form-field">
                                {item.name}的開始時間
                                <input
                                  type="time"
                                  value={
                                    item.start === null || !Number.isFinite(item.start)
                                      ? ''
                                      : formatMinute(item.start)
                                  }
                                  disabled={!editable}
                                  onChange={(event) =>
                                    updateItem({
                                      ...item,
                                      start:
                                        event.target.value || item.kind === 'fixed'
                                          ? parseMinute(event.target.value)
                                          : null,
                                    })
                                  }
                                />
                              </label>
                              <label className="form-field">
                                {item.name}的停留分鐘
                                <input
                                  type="number"
                                  min={1}
                                  max={1440}
                                  value={Number.isFinite(item.minutes) ? item.minutes : ''}
                                  disabled={!editable}
                                  onChange={(event) =>
                                    updateItem({ ...item, minutes: event.target.valueAsNumber })
                                  }
                                />
                              </label>
                              <div className="trip-actions">
                                <button
                                  className="text-button"
                                  type="button"
                                  aria-label={'上移' + item.name}
                                  disabled={
                                    !editable ||
                                    index === 0 ||
                                    model.items[index - 1]?.completed ||
                                    protectedPrefix.has(model.items[index - 1]?.id)
                                  }
                                  onClick={() => reorder(index, -1)}
                                >
                                  <ArrowUp size={16} aria-hidden="true" /> 上移
                                </button>
                                <button
                                  className="text-button"
                                  type="button"
                                  aria-label={'下移' + item.name}
                                  disabled={
                                    !editable ||
                                    index === model.items.length - 1 ||
                                    model.items[index + 1]?.completed
                                  }
                                  onClick={() => reorder(index, 1)}
                                >
                                  <ArrowDown size={16} aria-hidden="true" /> 下移
                                </button>
                                <button
                                  className="text-button"
                                  type="button"
                                  disabled={!editable}
                                  onClick={() => removeItem(item.id)}
                                >
                                  移除項目
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              )}
              {model.destination && (
                <p className="itinerary-end">
                  抵達 {model.destination.name} · {formatMinute(evaluation.finish)} ·{' '}
                  {travelLegLabel(evaluation.finalLeg)}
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
          <button
            className="button button-outlined"
            type="button"
            disabled={busy}
            onClick={() => workspace.cancel(day)}
          >
            取消草稿
          </button>
        </div>
      )}
    </section>
  )
}
