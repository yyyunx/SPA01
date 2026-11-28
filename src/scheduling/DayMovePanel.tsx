import { useEffect, useRef, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { formatMinute } from './ItineraryEditor'
import { DayReviewError } from './day-store'
import type { SavedDay } from './day-store'
import { scheduleIssueText } from './itinerary-copy'
import { destinationId, originId } from './manual-day'
import type { DayItem, DayEvaluation } from './manual-day'
import { applyMove, MoveVersionError, previewMove } from './move-store'
import type { CrossDayPreview } from './move-store'

export interface ItineraryDate {
  day: number
  label: string
}

interface MovePanelProps {
  tripId: string
  originDay: number
  item: DayItem
  timeZone: string
  saved: ReadonlyMap<number, SavedDay>
  invalidDays: ReadonlySet<number>
  dates: readonly ItineraryDate[]
  connected: boolean
  close: () => void
  moved: (destination: string) => void
}

function MoveConflicts({
  evaluation,
  day,
}: {
  evaluation: DayEvaluation
  day: '來源日' | '目的日'
}) {
  const hard = evaluation.issues.filter((issue) => issue.hard)
  if (hard.length === 0) return null
  return (
    <div className="notice notice-error">
      <p>{day}有時間衝突</p>
      <ul>
        {hard.map((issue, index) => {
          const title = (id?: string) =>
            evaluation.rows.find((row) => row.itemId === id)?.name ??
            (id === originId ? '當日起點' : id === destinationId ? '當日終點' : '')
          const stops = [title(issue.from), title(issue.itemId)].filter(Boolean).join(' → ')
          return (
            <li key={`${issue.code}:${issue.itemId}:${index}`}>
              {stops ? stops + ' · ' : ''}
              {scheduleIssueText[issue.code]}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function DayMovePanel({
  tripId,
  originDay,
  item,
  timeZone,
  saved,
  invalidDays,
  dates,
  connected,
  close,
  moved,
}: MovePanelProps) {
  const db = getTripFirestore()
  const [destination, setDestination] = useState('')
  const [preview, setPreview] = useState<CrossDayPreview | null>(null)
  const [needsReview, setNeedsReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const select = useRef<HTMLSelectElement>(null)
  const choices = dates.filter((date) => date.day !== originDay)
  const target = choices.find((date) => String(date.day) === destination)
  const currentSource = saved.get(originDay)
  const currentTarget = target ? saved.get(target.day) : undefined
  const canPreview = Boolean(target && currentSource && connected && !invalidDays.has(target.day))
  const stale =
    preview &&
    (needsReview ||
      (target && invalidDays.has(target.day)) ||
      preview.timeZone !== timeZone ||
      currentSource?.revision !== preview.operation.fromRevision ||
      (currentTarget?.revision ?? 0) !== preview.operation.toRevision)

  useEffect(() => select.current?.focus(), [])

  async function buildPreview() {
    if (!target || !currentSource || !canPreview || busy) return
    setError('')
    setBusy(true)
    try {
      setPreview(
        await previewMove(
          db,
          tripId,
          currentSource,
          target.day,
          currentTarget,
          item.id,
          timeZone,
        ),
      )
      setNeedsReview(false)
    } catch (cause) {
      setPreview(null)
      setError(
        cause instanceof DayReviewError ? cause.message : '無法預覽跨日移動，請確認權限與網路。',
      )
    } finally {
      setBusy(false)
    }
  }

  async function commit() {
    if (
      !preview ||
      !target ||
      stale ||
      !connected ||
      !preview.plan.canApply ||
      !preview.fitsTimeZone ||
      busy
    )
      return
    setError('')
    setBusy(true)
    try {
      await applyMove(db, tripId, preview)
      moved(target.label)
    } catch (cause) {
      const changed = cause instanceof MoveVersionError || cause instanceof DayReviewError
      setNeedsReview(changed)
      setError(changed ? cause.message : '跨日移動尚未確認，請確認旅程權限與網路連線。')
    } finally {
      setBusy(false)
    }
  }

  const previewRow = preview?.plan.destinationEvaluation.rows.find(
    (row) => row.itemId === item.id,
  )

  return (
    <section className="trip-form-panel itinerary-move" aria-labelledby="itinerary-move-title">
      <h3 id="itinerary-move-title">移動「{item.name}」</h3>
      <label className="form-field">
        目的日期
        <select
          ref={select}
          value={destination}
          disabled={busy}
          onChange={(event) => {
            setDestination(event.target.value)
            setPreview(null)
            setError('')
            setNeedsReview(false)
          }}
        >
          <option value="">選擇日期</option>
          {choices.map((date) => (
            <option key={date.day} value={date.day} disabled={invalidDays.has(date.day)}>
              {date.label}
            </option>
          ))}
        </select>
      </label>
      {!connected && (
        <p className="notice" role="status">
          請恢復連線並確認兩天的版本。
        </p>
      )}
      {stale && (
        <p className="notice notice-error" role="status">
          來源日或目的日已有新版，請重新預覽跨日移動。
        </p>
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {preview && !stale && (
        <div className="itinerary-move-preview" aria-label="跨日移動預覽">
          <MoveConflicts evaluation={preview.plan.sourceEvaluation} day="來源日" />
          <MoveConflicts evaluation={preview.plan.destinationEvaluation} day="目的日" />
          {preview.plan.canApply && !preview.fitsTimeZone && (
            <p className="notice notice-error">移動後的時段遇到時區切換，請先調整。</p>
          )}
          {previewRow && preview.plan.canApply && preview.fitsTimeZone && (
            <p>
              移動後排在 {target?.label} {formatMinute(previewRow.starts)}–
              {formatMinute(previewRow.ends)}。
            </p>
          )}
        </div>
      )}
      <div className="trip-actions">
        <button
          className="button button-outlined"
          type="button"
          disabled={!canPreview || busy}
          onClick={() => void buildPreview()}
        >
          {preview ? '重新預覽跨日移動' : '預覽跨日移動'}
        </button>
        {preview && (
          <button
            className="button button-primary"
            type="button"
            disabled={
              !connected ||
              busy ||
              Boolean(stale) ||
              !preview.plan.canApply ||
              !preview.fitsTimeZone
            }
            onClick={() => void commit()}
          >
            確認跨日移動
          </button>
        )}
        <button className="text-button" type="button" disabled={busy} onClick={close}>
          取消移動
        </button>
      </div>
      {busy && <p role="status">正在核對日期與版本…</p>}
    </section>
  )
}
