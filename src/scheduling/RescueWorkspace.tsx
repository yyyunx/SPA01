import { useEffect, useRef, useState } from 'react'
import { parsePlaceCoordinates } from '../places/place'
import { formatMinute, parseMinute } from './ItineraryEditor'
import { evaluateDay } from './manual-day'
import { rescueEventNames, rescuePlan } from './rescue-plan'
import type { RescueEvent } from './rescue-plan'
import { currentActivity } from './rescue-anchors'
import { scheduleIssueText, travelLegLabel } from './itinerary-copy'
import './smart-schedule.css'

import type { DayDraft } from './manual-day'
import type { ScheduleCandidate } from './greedy-schedule'
import type { PlaceVote } from '../places/vote-store'
import type { RainPreview } from './google-travel-preview'

export interface RescueInputs {
  original: DayDraft
  candidates: ScheduleCandidate[]
  validVotes: PlaceVote[]
  dayRevision: number
  scheduleRevision: number
}
export interface RescueRepository {
  read: () => Promise<RescueInputs>
  preview: (
    event: RescueEvent,
    context: Parameters<typeof rescuePlan>[4],
    selected: ReadonlySet<string>,
  ) => Promise<{ id: string; result: ReturnType<typeof rescuePlan> }>
  apply: (id: string) => Promise<void>
}
type Result = ReturnType<typeof rescuePlan>
const changeNames = { retained: '保留', shifted: '移時', removed: '移除', added: '新增' }

export function RescueWorkspace({
  repository,
  inputRevision,
  scope = '共用',
  day,
  timeZone,
  latestRevision,
  connected,
  initialTime,
  initialRain,
  dismiss,
  applied,
}: {
  repository: RescueRepository
  inputRevision?: number
  scope?: '共用' | '本機'
  day: number
  timeZone: string
  latestRevision: number
  connected: boolean
  initialTime?: { now: number; rainUntil: number }
  initialRain?: RainPreview
  dismiss: () => void
  applied: () => void
}) {
  const heading = useRef<HTMLHeadingElement | null>(null)
  const [inputs, setInputs] = useState<RescueInputs | null>(null)
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState('')
  const [kind, setKind] = useState<RescueEvent['kind']>(initialRain ? 'rain' : 'delay')
  const [now, setNow] = useState('')
  const [until, setUntil] = useState('')
  const [rainUntil, setRainUntil] = useState<string | null>(null)
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [affected, setAffected] = useState(() => new Set(initialRain ? [initialRain.itemId] : []))
  const [from, setFrom] = useState('origin')
  const [to, setTo] = useState('')
  const [minutes, setMinutes] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [selected, setSelected] = useState(new Set<string>())
  const [operationId, setOperationId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  const initialized = useRef(false)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    heading.current?.focus()
  }, [])
  useEffect(() => {
    let current = true
    void repository.read().then(
      (value) => {
        if (!current) return
        setInputs(value)
        const present = new Set(value.original.items.map(({ id }) => id))
        const choices = [...value.candidates].sort(
          (a, b) =>
            Number(b.required) - Number(a.required) ||
            Number(present.has(b.item.id)) - Number(present.has(a.item.id)),
        )
        setSelected(new Set(choices.slice(0, 20).map(({ item }) => item.id)))
        if (!initialized.current) {
          const { resume, start: dayStart, end } = value.original
          const start =
            Math.min(Math.max(resume?.at ?? dayStart, initialRain?.now ?? resume?.at ?? initialTime?.now ?? dayStart), end - 1)
          setNow(formatMinute(start))
          setUntil(formatMinute(Math.min(start + 60, end)))
          if (initialRain)
            setRainUntil(formatMinute(Math.min(Math.max(start + 1, initialRain.until), end)))
          else if (!resume && initialTime)
            setRainUntil(formatMinute(Math.min(Math.max(start + 1, initialTime.rainUntil), end)))
          const origin = initialRain?.location ?? value.original.resume?.point.location ?? value.original.origin?.location
          setLatitude(origin ? String(origin.lat) : '')
          setLongitude(origin ? String(origin.lng) : '')
          initialized.current = true
        }
        setFailed(false)
      },
      () => {
        if (current) setFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [repository, retry, initialTime, initialRain])

  const useRainPreset = kind === 'rain' && rainUntil !== null
  const eventTime = useRainPreset ? rainUntil : until
  const stale =
    inputs &&
    (latestRevision !== inputs.dayRevision ||
      (inputRevision !== undefined && inputRevision !== inputs.scheduleRevision))
  const scheduled = inputs ? evaluateDay(inputs.original).rows : []
  const active = inputs
    ? currentActivity(inputs.original, evaluateDay(inputs.original), parseMinute(now))
    : undefined
  const remaining =
    inputs?.candidates.filter(
      ({ item }) =>
        (scheduled.find(({ id }) => id === item.id)?.starts ?? Infinity) >= parseMinute(now),
    ) ?? []
  const names = new Map(
    [...scheduled, ...(inputs?.candidates.map(({ item }) => item) ?? [])].map(({ id, name }) => [
      id,
      name,
    ]),
  )
  names.set('origin', '目前位置')
  names.set('destination', inputs?.original.destination?.name ?? '終點')

  function reload() {
    setInputs(null)
    setResult(null)
    setOperationId(null)
    setAffected(new Set())
    setError('')
    setFailed(false)
    setRetry((value) => value + 1)
  }

  async function preview() {
    if (!inputs || stale || !connected) return
    setBusy(true)
    setOperationId(null)
    try {
      const location = parsePlaceCoordinates(latitude, longitude)
      if (!location) throw new Error('請確認目前位置的緯度與經度。')
      if (inputs.candidates.some(({ required, item }) => required && !selected.has(item.id)))
        throw new Error('本次候選須包含全部必去景點。')
      let event: RescueEvent
      if (kind === 'delay') event = { kind, availableAt: parseMinute(eventTime) }
      else if (kind === 'early-finish') event = { kind, finishedAt: parseMinute(eventTime) }
      else if (kind === 'rain')
        event = { kind, itemIds: [...affected], until: parseMinute(eventTime) }
      else if (kind === 'traffic')
        event = { kind, overrides: [{ from, to, minutes: Number(minutes) }] }
      else event = { kind, itemIds: [...affected] }
      const context = { day, timeZone, now: parseMinute(now), location, activeItemId: active?.id }
      const localResult = rescuePlan(
        inputs.original,
        inputs.candidates.filter(({ item }) => selected.has(item.id)),
        inputs.validVotes,
        event,
        context,
      )
      if (localResult.canApply) {
        const saved = await repository.preview(event, context, selected)
        if (!alive.current) return
        setResult(saved.result)
        setOperationId(saved.id)
      } else setResult(localResult)
      setError('')
    } catch (reason) {
      if (!alive.current) return
      setResult(null)
      setError(reason instanceof Error ? reason.message : '目前無法產生救援草稿。')
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  async function apply() {
    if (!operationId || busy || stale || !connected) return
    setBusy(true)
    setError('')
    try {
      await repository.apply(operationId)
      if (alive.current) applied()
    } catch (reason) {
      if (alive.current)
        setError(reason instanceof Error ? reason.message : '救援未套用，請重新讀取並預覽。')
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  const limitReached = selected.size > 20
  return (
    <section className="smart-schedule" aria-label="行程救援">
      <div className="smart-schedule-header">
        <div>
          <h3 tabIndex={-1} ref={heading}>
            行程救援
          </h3>
          <p>回報事件，重新安排當日剩餘行程。</p>
        </div>
        <button className="text-button" type="button" disabled={busy} onClick={dismiss}>
          關閉救援預覽
        </button>
      </div>
      {!inputs && !failed && <p role="status">正在讀取目前行程…</p>}
      {(failed || stale || error) && (
        <div className="notice notice-error">
          {(failed || stale) && (
            <p role="alert">
              {failed ? '無法讀取救援輸入。' : `${scope}行程有新版，請重新讀取。`}
            </p>
          )}
          <button
            className="text-button"
            type="button"
            disabled={!connected || busy}
            onClick={reload}
          >
            重新讀取救援輸入
          </button>
        </div>
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {inputs && (
        <fieldset
          className="smart-schedule-candidates"
          disabled={!connected || Boolean(stale) || busy}
          onChange={() => {
            setResult(null)
            setOperationId(null)
          }}
        >
          <legend className="sr-only">事件資訊</legend>
          <div className="trip-form-row">
            <label className="form-field">
              目前時間
              <input type="time" value={now} onChange={(e) => setNow(e.target.value)} />
            </label>
            <label className="form-field">
              發生事件
              <select
                aria-label="發生事件"
                value={kind}
                onChange={(e) => setKind(e.target.value as RescueEvent['kind'])}
              >
                {Object.entries(rescueEventNames).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="trip-form-row">
            <label className="form-field">
              目前緯度
              <input
                type="text"
                inputMode="decimal"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
              />
            </label>
            <label className="form-field">
              目前經度
              <input
                type="text"
                inputMode="decimal"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
              />
            </label>
          </div>
          <p>目前進行中活動 · {active?.name ?? '無'}</p>
          {(kind === 'delay' || kind === 'early-finish' || kind === 'rain') && (
            <label className="form-field">
              {kind === 'delay'
                ? '延誤後可用時間'
                : kind === 'rain'
                  ? '雨勢影響至'
                  : '實際結束時間'}
              <input
                type="time"
                value={eventTime}
                onChange={(e) =>
                  useRainPreset ? setRainUntil(e.target.value) : setUntil(e.target.value)
                }
              />
            </label>
          )}
          {(kind === 'rain' || kind === 'closure' || kind === 'cancel') && (
            <fieldset className="smart-schedule-candidates">
              <legend>受影響景點</legend>
              <ul className="smart-schedule-list">
                {remaining.map(({ item }) => (
                  <li key={item.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={affected.has(item.id)}
                        onChange={(e) => {
                          const next = new Set(affected)
                          if (e.target.checked) next.add(item.id)
                          else next.delete(item.id)
                          setAffected(next)
                        }}
                      />
                      {item.name}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          {kind === 'traffic' && (
            <div className="trip-form-row">
              <label className="form-field">
                延誤路段起點
                <select
                  aria-label="延誤路段起點"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                >
                  {[...names].map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                延誤路段終點
                <select
                  aria-label="延誤路段終點"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                >
                  <option value="">選擇終點</option>
                  {[...names].map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                更新後交通分鐘
                <input
                  type="number"
                  min="0"
                  max="1440"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              </label>
            </div>
          )}
          {limitReached && (
            <p role="alert" className="notice notice-error">
              請先將本次候選調整為 20 個以內。
            </p>
          )}
          {inputs.candidates.length > 20 && (
            <fieldset className="smart-schedule-candidates">
              <legend>救援候選 {selected.size}／20</legend>
              <ul className="smart-schedule-list">
                {inputs.candidates.map(({ item, required }) => (
                  <li key={item.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.has(item.id)}
                        disabled={required || (!selected.has(item.id) && selected.size >= 20)}
                        onChange={(e) => {
                          const next = new Set(selected)
                          if (e.target.checked) next.add(item.id)
                          else next.delete(item.id)
                          setSelected(next)
                        }}
                      />
                      {item.name}
                      {required && ' · 必去'}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          <button
            className="button button-primary"
            type="button"
            disabled={limitReached}
            onClick={() => void preview()}
          >
            預覽救援草稿
          </button>
        </fieldset>
      )}
      {busy && <p role="status">正在確認救援資料…</p>}
      {result && (
        <div className="smart-schedule-preview">
          <p role="status">{result.message}</p>
          <p>
            重排起點 {formatMinute(result.anchor)} · 行程變動分數{' '}
            {result.difference.cost.toFixed(3)}
          </p>
          <p>
            分數越低，代表剩餘行程改動越小。分數依新增、移除、改時的站數與時間位移加權，可比較同一事件的草稿，無金額單位。
          </p>
          <p>
            移動 {result.metrics.before.travel} → {result.metrics.after.travel} 分鐘 · 等待{' '}
            {result.metrics.before.wait} → {result.metrics.after.wait} 分鐘 · 景點{' '}
            {result.metrics.before.visits} → {result.metrics.after.visits} 站
          </p>
          {result.prefix.length > 0 && (
            <p>保留已過與進行中活動 · {result.prefix.map(({ name }) => name).join('、')}</p>
          )}
          <h4>救援差異</h4>
          {result.difference.changes.length === 0 && (
            <p>剩餘項目的順序與開始時間未改變，將保存本次事件與新錨點。</p>
          )}
          <ul role="list" aria-label="救援差異" className="smart-schedule-list">
            {result.difference.changes.map((change) => (
              <li key={change.id}>
                {change.name} · {changeNames[change.kind]} ·{' '}
                {change.before === null ? '新增' : formatMinute(change.before)} →{' '}
                {change.after === null ? '移除' : formatMinute(change.after)}
                {change.reason && ' · ' + change.reason}
              </li>
            ))}
          </ul>
          <h4>剩餘行程</h4>
          <ol role="list" aria-label="剩餘行程" className="smart-schedule-list">
            {result.plan.evaluation.rows.map((row) => (
              <li key={row.id}>
                {formatMinute(row.starts)}–{formatMinute(row.ends)} · {row.name}
                {row.kind === 'fixed' && ' · 固定活動'} · {travelLegLabel(row.transit)}
              </li>
            ))}
          </ol>
          {result.plan.evaluation.issues.map((issue, index) => (
            <p key={index} className="notice" role={issue.hard ? 'alert' : undefined}>
              {issue.from && names.get(issue.from) + ' → '}
              {issue.itemId && names.get(issue.itemId) + ' · '}
              {scheduleIssueText[issue.code]}
            </p>
          ))}
          {result.plan.unplaced.map(({ id, name, reasons }) => (
            <p key={id}>
              {name} ·{' '}
              {reasons
                .map((reason) =>
                  reason === 'low-score'
                    ? '本次分數未達門檻。'
                    : reason === 'not-selected'
                      ? '本次搜尋未選入。'
                      : scheduleIssueText[reason],
                )
                .join(' ')}
            </p>
          ))}
          {operationId && (
            <div className="trip-actions">
              <p>確認後將更新{scope}行程，並保存本次事件與差異紀錄。</p>
              <button
                className="button button-primary"
                type="button"
                disabled={busy || Boolean(stale) || !connected}
                onClick={() => void apply()}
              >
                確認套用救援
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
