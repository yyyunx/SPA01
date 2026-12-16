import { CalendarDays, Clock3, LifeBuoy, MapPin, Pencil, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { rescuePrefixIds } from './rescue-anchors'
import { BaselineComparison, BeforeAfterComparison } from './BeforeAfterComparison'
import { compareBaselineSchedules } from './baseline-comparison'
import { compareFairSchedules } from './compare-schedules'
import { ItineraryEditList, ItineraryEditorFields, formatMinute } from './ItineraryEditor'
import { itineraryPlace, ItineraryMapPanel } from './ItineraryMapPanel'
import { PlaceDirections } from '../places/PlaceFacts'
import { VisitHoursNotice } from '../places/GooglePlaceHours'
import { GoogleTravelPanel, TimelineTravelLeg, TimelineWeather } from './GoogleTravelPanel'
import { travelInputKey } from './google-travel-preview'
import type { RainPreview, TravelPreview } from './google-travel-preview'
import { projectDayPlaces } from './place-visit'
import { evaluateDay } from './manual-day'
import { travelLegLabel } from './itinerary-copy'
import type { DayDraft, ScheduleRow } from './manual-day'
import { ScheduleComparison } from './ScheduleComparison'
import { SmartScheduleSummary } from './SmartScheduleSummary'
import type {
  SchedulePreview,
  PreviewOption,
  LocalScheduleInput,
  LocalSchedulePlace,
} from './schedule-preview'
import type { PlaceRouteSelection } from '../places/place-route'
import { tripDates } from '../trips/trip-calendar'
import type { PlaceVote } from '../places/vote-store'
import { sameScheduleValue } from './rebase-day'
import { useWarnUnsavedChanges } from '../lib/use-warn-unsaved-changes'
import './itinerary.css'
import './smart-schedule.css'
import '../trips/trips.css'

interface Proposal {
  revision: number
  viewerId: string
  options: PreviewOption[]
  selected: SchedulePreview
  input: LocalScheduleInput
  baselines: ReturnType<typeof compareBaselineSchedules>
}
export function LocalSchedule({
  revision,
  inputs,
  places,
  votes,
  member,
  busy,
  persistDay,
  scope,
  destination,
  rescue,
  dayTitles,
  previewScenario,
}: {
  revision: number
  inputs: readonly LocalScheduleInput[]
  places: readonly LocalSchedulePlace[]
  votes: readonly PlaceVote[]
  member: string
  busy: boolean
  scope: '示範' | '本機'
  destination: string
  dayTitles?: readonly string[]
  previewScenario?: (draft: DayDraft, dayIndex: number) => TravelPreview
  rescue?: (index: number, dismiss: () => void, rain?: RainPreview) => ReactNode
  persistDay: (index: number, draft: DayDraft, expectedRevision: number) => Promise<boolean>
}) {
  const [day, setDay] = useState(0)
  const [editing, setEditing] = useState<{ revision: number; draft: DayDraft } | null>(null)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [showMap, setShowMap] = useState(() => window.matchMedia('(min-width: 900px)').matches)
  const [selection, setSelection] = useState<PlaceRouteSelection | null>(null)
  const [error, setError] = useState('')
  const [orderTarget, setOrderTarget] = useState<string | null>(null)
  const [orderNotice, setOrderNotice] = useState('')
  const [rescuing, setRescuing] = useState(false)
  const [rainPreview, setRainPreview] = useState<RainPreview>()
  const [routePreview, setRoutePreview] = useState<{ key: string; result: TravelPreview }>()
  const [choice, setChoice] = useState<{ key: string; ids: Set<string> } | null>(null)
  const input = inputs[day]
  const choiceKey = JSON.stringify([
    input.date.day,
    input.candidates.map(({ item, required }) => [item.id, required]),
  ])
  const chosen =
    choice?.key === choiceKey
      ? choice.ids
      : new Set(input.candidates.slice(0, 20).map(({ item }) => item.id))
  const projection = projectDayPlaces(input.original, input.date.day, (id) => places.find((place) => place.id === id))
  const saved = projection.draft
  const routeKey = `${input.date.day}:${input.date.timeZone}:${travelInputKey(saved, places)}`
  const liveResult = routePreview?.key === routeKey && !editing && !rescuing ? routePreview.result : undefined
  const liveEvaluation = liveResult?.evaluation
  const liveRows = liveEvaluation ? new Map(liveEvaluation.rows.map((row) => [row.id, row])) : null
  const weather = new Map(liveResult?.weather.map((stop) => [stop.row.id, stop]))
  useWarnUnsavedChanges(editing !== null && !sameScheduleValue(editing.draft, saved))
  const protectedIds = rescuePrefixIds(saved)
  for (const item of saved.items) if (item.completed) protectedIds.add(item.id)
  const evaluation = evaluateDay(editing?.draft ?? saved)
  const rows = new Map(evaluation.rows.map((row) => [row.itemId, row]))
  const stale = editing?.revision !== undefined && editing.revision !== revision
  const expired =
    proposal !== null && (proposal.revision !== revision || proposal.viewerId !== member)

  function openRainRescue(rain: RainPreview) {
    setProposal(null)
    setRainPreview(rain)
    setRescuing(true)
  }

  function moveItem(from: number, to: number) {
    if (!editing || stale || busy || from === to || to < 0 || to >= editing.draft.items.length) return
    const items = [...editing.draft.items]
    if (items.slice(Math.min(from, to), Math.max(from, to) + 1).some(({ id }) => protectedIds.has(id))) {
      setOrderNotice('已完成與救援保留的活動不能移動或被跨越。')
      return
    }
    const [moving] = items.splice(from, 1)
    items.splice(to, 0, moving)
    setEditing({ ...editing, draft: { ...editing.draft, items } })
    setOrderNotice(`${moving.name}已移至第 ${to + 1} 站。`)
  }

  useEffect(() => {
    if (selection?.from === 'map') {
      const row = document.getElementById('demo-stop-' + selection.id)
      row?.focus()
      row?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
    }
  }, [selection])

  function visitHoursNotice(row?: ScheduleRow) {
    if (!row || !row.placeId || row.kind !== 'visit' || row.completed) return null
    const place = places.find(({ id }) => id === row.placeId)
    if (!place) return null
    const live = liveRows?.get(row.id)
    const starts = live ? Math.max(live.starts, live.arrives) : row.starts
    return <VisitHoursNotice place={place} day={input.date.day} starts={row.starts} ends={row.ends}
      liveStarts={starts !== row.starts ? starts : undefined}
      fallback={row.opening} alreadyFlagged={false} />
  }

  function generate() {
    setError('')
    try {
      if (
        chosen.size > 20 ||
        input.candidates.some(({ required, item }) => required && !chosen.has(item.id))
      )
        throw new Error('本次候選須在 20 個以內，且包含全部必去景點。請先調整必去設定。')
      const selectedInput = {
        ...input,
        candidates: input.candidates.filter(({ item }) => chosen.has(item.id)),
      }
      const result = compareFairSchedules(input.base, selectedInput.candidates, votes, {
        date: input.date,
        viewerId: member,
      })
      function bind(plan: NonNullable<typeof result.diagnostic>): SchedulePreview {
        const { preferences, ...schedule } = plan
        return {
          result: schedule,
          preferences,
        }
      }
      const options = result.plans.map(({ preset, plan }) => ({ preset, proposal: bind(plan) }))
      const selected =
        options[0]?.proposal ?? (result.diagnostic ? bind(result.diagnostic) : null)
      if (selected)
        setProposal({
          revision: revision,
          viewerId: member,
          options,
          selected,
          input,
          baselines: compareBaselineSchedules(
            input.base,
            selectedInput.candidates,
            input.original,
            input.date,
          ),
        })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '暫時無法產生本機草稿。')
    }
  }

  async function save(draft: DayDraft, expectedRevision: number) {
    if (await persistDay(day, draft, expectedRevision)) {
      setEditing(null)
      setProposal(null)
    }
  }
  return (
    <section aria-label={`${scope}每日行程`}>
      <div className="trip-date-buttons" aria-label={`切換${scope}日期`}>
        {inputs.map((entry, index) => (
          <button
            type="button"
            className="button button-outlined"
            key={index}
            aria-pressed={day === index}
            disabled={!!editing || rescuing || busy}
            onClick={() => {
              setDay(index)
              setProposal(null)
              setSelection(null)
            }}
          >
            <CalendarDays size={16} aria-hidden="true" />
            {tripDates(entry.date.day, entry.date.day)[0].label}
          </button>
        ))}
      </div>
      <div className="local-day-heading">
        <h2>
          {dayTitles?.[day] ?? `${tripDates(input.date.day, input.date.day)[0].label}的行程`}
        </h2>
        {!editing && !rescuing && (
          <div className="local-day-actions">
            <section className="local-schedule-actions" aria-label="智慧排程操作">
              <button
                className="button button-primary"
                type="button"
                disabled={busy}
                onClick={generate}
              >
                <Sparkles size={17} aria-hidden="true" />
                智慧排程
              </button>
              {input.candidates.length > 20 ? (
                <details className="candidate-disclosure">
                  <summary>調整排程候選 · {chosen.size}／20</summary>
                  <fieldset className="smart-schedule-candidates" disabled={busy}>
                    <legend>本次排程候選 {chosen.size}／20</legend>
                    <p>最多 20 個景點，必去景點會保留。</p>
                    <ul className="smart-schedule-list">
                      {input.candidates.map(({ item, required }) => (
                        <li key={item.id}>
                          <label>
                            <input
                              type="checkbox"
                              checked={chosen.has(item.id)}
                              disabled={required || (!chosen.has(item.id) && chosen.size >= 20)}
                              onChange={(event) => {
                                const ids = new Set(chosen)
                                if (event.target.checked) ids.add(item.id)
                                else ids.delete(item.id)
                                setChoice({ key: choiceKey, ids })
                                setProposal(null)
                              }}
                            />
                            {item.name}
                            {required && ' · 必去'}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </fieldset>
                </details>
              ) : (
                <span className="workspace-status">候選 {chosen.size}／20</span>
              )}
            </section>
            {rescue && (
              <button
                className="button button-outlined"
                type="button"
                disabled={busy}
                onClick={() => {
                  setProposal(null)
                  setRainPreview(undefined)
                  setRescuing(true)
                }}
              >
                <LifeBuoy size={17} aria-hidden="true" />
                行程救援
              </button>
            )}
            <button
              className="button button-outlined"
              type="button"
              disabled={busy}
              onClick={() => {
                setProposal(null)
                setOrderNotice('')
                setEditing({ revision, draft: structuredClone(saved) })
              }}
            >
              <Pencil size={17} aria-hidden="true" />
              編輯{scope}行程
            </button>
          </div>
        )}
      </div>
      {rescuing && rescue?.(day, () => setRescuing(false), rainPreview)}
      {!rescuing && !editing && (
        <GoogleTravelPanel key={routeKey} draft={saved} places={places}
          day={input.date.day} timeZone={input.date.timeZone}
          scenario={previewScenario ? () => previewScenario(saved, day) : undefined}
          result={liveResult} stale={Boolean(routePreview && routePreview.key !== routeKey)}
          onResult={(result) => setRoutePreview(result ? { key: routeKey, result } : undefined)} />
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {!editing && !rescuing && projection.changed.length > 0 && (
        <p className="notice" role="status">景點資料已更新，請核對這天的停留時間與路段。</p>
      )}
      {editing && (
        <>
          <p className="itinerary-draft-status" role="status">草稿尚未儲存</p>
          {stale && (
            <p className="notice notice-error" role="alert">
              {scope}資料已有新版，目前草稿尚未覆寫；請取消並重新編排。
            </p>
          )}
          <ItineraryEditorFields
            day={input.date.day}
            draft={editing.draft}
            change={(draft) => setEditing({ ...editing, draft })}
            locked={busy || stale}
            freezePast={protectedIds.size > 0}
            places={places}
            scheduledElsewhere={new Set(inputs.flatMap(({ original }, index) =>
              index === day ? [] : original.items.flatMap(({ placeId }) => placeId ?? []),
            ))}
          />
          <ItineraryEditList
            draft={editing.draft}
            label={`${scope}當日時間軸`}
            locked={busy || stale}
            protectedIds={protectedIds}
            issues={evaluation.issues}
            orderTarget={orderTarget}
            orderNotice={orderNotice}
            highlight={setOrderTarget}
            move={moveItem}
            update={(item) => setEditing({
              ...editing,
              draft: {
                ...editing.draft,
                items: editing.draft.items.map((current) => current.id === item.id ? item : current),
              },
            })}
            remove={(id) => setEditing({
              ...editing,
              draft: {
                ...editing.draft,
                items: editing.draft.items.filter((item) => item.id !== id),
              },
            })}
            hoursNotice={(item) => visitHoursNotice(rows.get(item.id))}
          />
          <div className="trip-actions itinerary-submit">
            <button
              type="button"
              className="button button-outlined"
              disabled={busy}
              onClick={() => {
                setEditing(null)
                setError('')
              }}
            >
              取消編排
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={busy || stale || !evaluation.canSave}
              onClick={() => void save(editing.draft, editing.revision)}
            >
              儲存{scope}行程
            </button>
          </div>
        </>
      )}
      {proposal && (
        <section className="smart-schedule" aria-label={`${scope}智慧草稿`}>
          {expired && (
            <p className="notice notice-error" role="alert">
              {scope}輸入已更新，請重新產生草稿。
            </p>
          )}
          <ScheduleComparison
            options={proposal.options}
            active={proposal.selected}
            required={proposal.input.candidates.filter(({ required }) => required).length}
            disabled={busy || expired}
            pick={(selected) => setProposal({ ...proposal, selected })}
            actions={
              <div className="trip-actions" role="group" aria-label="智慧草稿操作">
                <button
                  type="button"
                  className="button button-primary"
                  disabled={busy || expired || !proposal.selected.result.canApply}
                  onClick={() => void save(proposal.selected.result.draft, proposal.revision)}
                >
                  套用{scope}草稿
                </button>
                <button
                  type="button"
                  className="button button-outlined"
                  disabled={busy}
                  onClick={() => setProposal(null)}
                >
                  關閉{scope}草稿
                </button>
              </div>
            }
          />
          <BeforeAfterComparison
            scope={scope}
            before={proposal.input.original}
            after={proposal.selected.result}
            candidates={proposal.input.candidates}
          />
          <details>
            <summary>四法比較與方法說明</summary>
            <BaselineComparison plans={proposal.baselines} />
          </details>
          <SmartScheduleSummary proposal={proposal.selected} local />
        </section>
      )}
      {!editing && (
        <>
          <div className="local-itinerary" data-show-map={showMap}>
            <ItineraryMapPanel
              load={showMap}
              onToggle={() => setShowMap((current) => !current)}
              destination={destination}
              stops={saved.items.map((item, index) => ({
                id: item.id,
                number: index + 1,
                label: `${index + 1}. ${item.name}`,
                location: item.location,
                place: itineraryPlace(
                  item,
                  places.find(({ id }) => id === item.placeId),
                ),
              }))}
              selection={selection}
              select={(id) => setSelection({ id, from: 'map' })}
            />
            <ol className="demo-timeline" aria-label={`${scope}當日時間軸`}>
              {evaluation.rows.map((row, index) => (
                <li
                  key={row.itemId}
                  id={'demo-stop-' + row.itemId}
                  tabIndex={-1}
                  data-selected={selection?.id === row.itemId}
                >
                  <div className="demo-stop-number">{index + 1}</div>
                  <div className="timeline-stop-content">
                    <TimelineTravelLeg row={liveRows?.get(row.id) ?? row} checked={liveRows?.has(row.id)} simulated={Boolean(previewScenario)} />
                    <div className="timeline-stop-card timeline-with-weather">
                      <div className="timeline-stop-main">
                        <p className="demo-stop-time">
                          <Clock3 size={15} aria-hidden="true" />
                          {formatMinute(row.starts)}–{formatMinute(row.ends)}
                        </p>
                        <h3>{row.name}</h3>
                        <p>
                          {row.completed && '已完成 · '}
                          {row.kind === 'fixed' ? '固定活動' : '景點停留'}
                          {row.waitMinutes > 0 && ` · 等待 ${row.waitMinutes} 分鐘`}
                        </p>
                        <div className="timeline-actions">
                          <PlaceDirections
                            button
                            destination={destination}
                            place={itineraryPlace(
                              row,
                              places.find(({ id }) => id === row.placeId),
                            )}
                          />
                          <button
                            type="button"
                            className="button button-outlined timeline-map-link"
                            aria-label={`在地圖查看 ${row.name}`}
                            onClick={() => {
                              setShowMap(true)
                              setSelection({ id: row.itemId, from: 'timeline' })
                            }}
                          >
                            <MapPin size={16} aria-hidden="true" />
                            在地圖定位
                          </button>
                        </div>
                        {visitHoursNotice(row)}
                      </div>
                      <TimelineWeather stop={weather.get(row.id)} simulated={Boolean(previewScenario)}
                        onRain={rescue ? openRainRescue : undefined} />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            {saved.destination && (
              <p className="itinerary-end local-itinerary-end">
                抵達 {saved.destination.name} · {formatMinute(liveEvaluation?.finish ?? evaluation.finish)} ·{' '}
                {travelLegLabel(liveEvaluation?.finalLeg ?? evaluation.finalLeg)}
              </p>
            )}
          </div>
          {!evaluation.rows.length && (
            <p className="notice">這天還沒有行程，加入收藏或固定活動開始規劃。</p>
          )}
        </>
      )}
    </section>
  )
}
