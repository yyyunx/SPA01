import { useEffect, useState } from 'react'
import { BaselineComparison, BeforeAfterComparison } from '../scheduling/BeforeAfterComparison'
import { compareBaselineSchedules } from '../scheduling/baseline-comparison'
import { compareFairSchedules } from '../scheduling/compare-schedules'
import { ItineraryEditorFields, formatMinute, parseMinute } from '../scheduling/ItineraryEditor'
import { ItineraryMapPanel } from '../scheduling/ItineraryMapPanel'
import { scheduleIssueText } from '../scheduling/itinerary-copy'
import { evaluateDay } from '../scheduling/manual-day'
import type { DayDraft } from '../scheduling/manual-day'
import { ScheduleComparison } from '../scheduling/ScheduleComparison'
import { SmartScheduleSummary } from '../scheduling/SmartSchedulePanel'
import type { SmartDraft, SmartScheduleOption } from '../scheduling/smart-schedule-store'
import type { PlaceRouteSelection } from '../places/place-route'
import { demoDates, demoScheduleInput } from './demo-trip'
import type { DemoTrip } from './demo-trip'
import '../scheduling/itinerary.css'
import '../scheduling/smart-schedule.css'
import '../trips/trips.css'

interface Proposal {
  revision: number
  viewerId: string
  options: SmartScheduleOption[]
  selected: SmartDraft
  input: ReturnType<typeof demoScheduleInput>
  baselines: ReturnType<typeof compareBaselineSchedules>
}
export function DemoSchedule({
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
  const [day, setDay] = useState<0 | 1>(0)
  const [editing, setEditing] = useState<{ revision: number; draft: DayDraft } | null>(null)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [showMap, setShowMap] = useState(false)
  const [selection, setSelection] = useState<PlaceRouteSelection | null>(null)
  const [error, setError] = useState('')
  const saved = trip.days[day]
  const evaluation = evaluateDay(editing?.draft ?? saved)
  const input = demoScheduleInput(trip, day)
  const stale = editing?.revision !== undefined && editing.revision !== trip.revision
  const expired =
    proposal !== null && (proposal.revision !== trip.revision || proposal.viewerId !== member)

  useEffect(() => {
    if (selection?.from === 'map') {
      const row = document.getElementById('demo-stop-' + selection.id)
      row?.focus()
      row?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
    }
  }, [selection])

  function generate() {
    setError('')
    try {
      const result = compareFairSchedules(input.base, input.candidates, trip.votes, {
        date: input.date,
        viewerId: member,
      })
      function bind(plan: NonNullable<typeof result.diagnostic>): SmartDraft {
        const { preferences, ...schedule } = plan
        return {
          day: demoDates[day],
          timeZone: input.date.timeZone,
          dayRevision: trip.revision,
          scheduleRevision: trip.revision,
          result: schedule,
          preferences,
        }
      }
      const options = result.plans.map(({ preset, plan }) => ({ preset, proposal: bind(plan) }))
      const selected =
        options[0]?.proposal ?? (result.diagnostic ? bind(result.diagnostic) : null)
      if (selected)
        setProposal({
          revision: trip.revision,
          viewerId: member,
          options,
          selected,
          input,
          baselines: compareBaselineSchedules(
            input.base,
            input.candidates,
            input.original,
            input.date,
          ),
        })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '暫時無法產生示範草稿。')
    }
  }

  async function save(draft: DayDraft, revision: number) {
    const days: DemoTrip['days'] = [...trip.days]
    days[day] = draft
    if (await commit({ ...trip, days }, revision)) {
      setEditing(null)
      setProposal(null)
    }
  }

  return (
    <section aria-label="示範每日行程">
      <div className="trip-date-buttons" aria-label="切換示範日期">
        {([0, 1] as const).map((index) => (
          <button
            type="button"
            className="button button-outlined"
            key={index}
            aria-pressed={day === index}
            disabled={!!editing || busy}
            onClick={() => {
              setDay(index)
              setProposal(null)
              setSelection(null)
            }}
          >
            12月{4 + index}日
          </button>
        ))}
      </div>
      <div className="demo-section-heading">
        <div>
          <p className="demo-eyebrow">DAY {day + 1} · 台南</p>
          <h2>今天，照著大家的步調走。</h2>
        </div>
        {!editing && (
          <div className="trip-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={busy}
              onClick={generate}
            >
              智慧排程
            </button>
            <button
              className="button button-outlined"
              type="button"
              disabled={busy}
              onClick={() => {
                setProposal(null)
                setEditing({ revision: trip.revision, draft: structuredClone(saved) })
              }}
            >
              編輯示範行程
            </button>
          </div>
        )}
      </div>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {editing && (
        <>
          <p className="notice" role="status">
            正在編輯本機草稿，尚未儲存。請先儲存或取消，再切換日期。
          </p>
          {stale && (
            <p className="notice notice-error" role="alert">
              示範資料已有新版，目前草稿尚未覆寫；請取消並重新編排。
            </p>
          )}
          <ItineraryEditorFields
            day={demoDates[day]}
            draft={editing.draft}
            change={(draft) => setEditing({ ...editing, draft })}
            locked={busy || stale}
            places={trip.places}
            scheduledElsewhere={new Set()}
          />
          <ol className="demo-edit-items">
            {editing.draft.items.map((item, index) => (
              <li key={item.id}>
                <strong>{item.name}</strong>
                <label className="form-field">
                  {item.name}的開始時間
                  <input
                    type="time"
                    value={item.start === null ? '' : formatMinute(item.start)}
                    disabled={busy || stale}
                    onChange={(event) =>
                      setEditing({
                        ...editing,
                        draft: {
                          ...editing.draft,
                          items: editing.draft.items.map((current) =>
                            current.id === item.id
                              ? {
                                  ...current,
                                  start: event.target.value
                                    ? parseMinute(event.target.value)
                                    : null,
                                }
                              : current,
                          ),
                        },
                      })
                    }
                  />
                </label>
                <div className="trip-actions">
                  {([-1, 1] as const).map((offset) => (
                    <button
                      type="button"
                      className="text-button"
                      key={offset}
                      disabled={
                        busy ||
                        stale ||
                        index + offset < 0 ||
                        index + offset >= editing.draft.items.length
                      }
                      onClick={() => {
                        const items = [...editing.draft.items]
                        ;[items[index], items[index + offset]] = [
                          items[index + offset],
                          items[index],
                        ]
                        setEditing({ ...editing, draft: { ...editing.draft, items } })
                      }}
                    >
                      {offset < 0 ? '往前移' : '往後移'}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy || stale}
                    onClick={() =>
                      setEditing({
                        ...editing,
                        draft: {
                          ...editing.draft,
                          items: editing.draft.items.filter(({ id }) => id !== item.id),
                        },
                      })
                    }
                  >
                    移除項目
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {evaluation.issues.map((issue, index) => (
            <p key={index} className={issue.hard ? 'notice notice-error' : 'notice'}>
              {scheduleIssueText[issue.code]}
            </p>
          ))}
          <div className="trip-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={busy || stale || !evaluation.canSave}
              onClick={() => void save(editing.draft, editing.revision)}
            >
              儲存示範行程
            </button>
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
          </div>
        </>
      )}
      {proposal && (
        <section className="smart-schedule" aria-label="示範智慧草稿">
          {expired && (
            <p className="notice notice-error" role="alert">
              示範輸入已更新，請重新產生草稿。
            </p>
          )}
          <ScheduleComparison
            options={proposal.options}
            active={proposal.selected}
            required={proposal.input.candidates.filter(({ required }) => required).length}
            disabled={busy || expired}
            pick={(selected) => setProposal({ ...proposal, selected })}
          />
          <BeforeAfterComparison
            before={proposal.input.original}
            after={proposal.selected.result}
            candidates={proposal.input.candidates}
          />
          <details>
            <summary>四法比較與方法說明</summary>
            <BaselineComparison plans={proposal.baselines} />
          </details>
          <SmartScheduleSummary proposal={proposal.selected} />
          <div className="trip-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={busy || expired || !proposal.selected.result.canApply}
              onClick={() => void save(proposal.selected.result.draft, proposal.revision)}
            >
              套用示範草稿
            </button>
            <button
              type="button"
              className="button button-outlined"
              disabled={busy}
              onClick={() => setProposal(null)}
            >
              關閉示範草稿
            </button>
          </div>
        </section>
      )}
      {!editing && (
        <>
          <button
            type="button"
            className="text-button"
            aria-pressed={showMap}
            onClick={() => setShowMap((current) => !current)}
          >
            {showMap ? '收合行程地圖' : '查看行程地圖'}
          </button>
          {showMap && (
            <ItineraryMapPanel
              load
              stops={saved.items.map((item, index) => ({
                id: item.id,
                number: index + 1,
                label: `${index + 1}. ${item.name}`,
                location: item.location,
              }))}
              selection={selection}
              select={(id) => setSelection({ id, from: 'map' })}
            />
          )}
          <ol className="demo-timeline" aria-label="示範當日時間軸">
            {evaluation.rows.map((row, index) => (
              <li
                key={row.itemId}
                id={'demo-stop-' + row.itemId}
                tabIndex={-1}
                data-selected={selection?.id === row.itemId}
              >
                <div className="demo-stop-number">{index + 1}</div>
                <div>
                  <p className="demo-stop-time">
                    {formatMinute(row.starts)}–{formatMinute(row.ends)}
                  </p>
                  <h3>{row.name}</h3>
                  <p>
                    {row.kind === 'fixed' ? '固定活動' : '景點停留'} · 移動 {row.travelMinutes}{' '}
                    分鐘 · 等待 {row.waitMinutes} 分鐘
                  </p>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setShowMap(true)
                      setSelection({ id: row.itemId, from: 'timeline' })
                    }}
                  >
                    在地圖查看 {row.name}
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {!evaluation.rows.length && (
            <p className="notice">這天還沒有行程，加入收藏或固定活動開始規劃。</p>
          )}
        </>
      )}
    </section>
  )
}
