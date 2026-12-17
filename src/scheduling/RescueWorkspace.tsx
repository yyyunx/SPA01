import { CarFront, Clock3, CloudRain, DoorClosed, LocateFixed, MapPin, RefreshCw, Timer, XCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { parsePlaceCoordinates } from '../places/place'
import { formatMinute, parseMinute } from './ItineraryEditor'
import { destinationId, evaluateDay, originId } from './manual-day'
import { rescueEventNames, rescuePlan } from './rescue-plan'
import type { RescueEvent } from './rescue-plan'
import { currentActivity } from './rescue-anchors'
import { scheduleIssueText, travelLegLabel } from './itinerary-copy'
import './smart-schedule.css'

import type { DayDraft, ItineraryPoint, ScheduleRow } from './manual-day'
import type { PlaceLocation } from '../places/place'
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
const changeNames = { retained: '保留', shifted: '改時', removed: '移除', added: '新增' }
const eventIcons = { delay: Clock3, 'early-finish': Timer, closure: DoorClosed, cancel: XCircle, rain: CloudRain, traffic: CarFront }

function currentTripMinute(day: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, calendar: 'iso8601', year: 'numeric', month: 'numeric', day: 'numeric',
    hourCycle: 'h23', hour: 'numeric', minute: 'numeric',
  }).formatToParts(new Date())
  const clock = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]))
  if (Date.UTC(clock.year, clock.month - 1, clock.day) / 86400000 === day)
    return clock.hour * 60 + clock.minute
  return null
}

function RescueTimeline({ label, rows }: { label: string; rows: readonly ScheduleRow[] }) {
  return (
    <section className="rescue-timeline">
      <h4>{label}</h4>
      {rows.length ? (
        <ol role="list" aria-label={label} className="smart-schedule-list" tabIndex={rows.length > 5 ? 0 : undefined}>
          {rows.map((row) => (
            <li key={row.id}>
              <span><time>{formatMinute(row.starts)}</time>–<time>{formatMinute(row.ends)}</time> · {row.name}</span>
              <small>{row.kind === 'fixed' && '固定活動 · '}{travelLegLabel(row.transit)}</small>
            </li>
          ))}
        </ol>
      ) : <p className="rescue-muted">沒有剩餘項目。</p>}
    </section>
  )
}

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
  simulation = false,
  allowDeviceLocation = false,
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
  simulation?: boolean
  allowDeviceLocation?: boolean
  dismiss: () => void
  applied: () => void
}) {
  const heading = useRef<HTMLHeadingElement | null>(null)
  const resultHeading = useRef<HTMLHeadingElement | null>(null)
  const [inputs, setInputs] = useState<RescueInputs | null>(null)
  const [retry, setRetry] = useState(0)
  const [readError, setReadError] = useState('')
  const [error, setError] = useState('')
  const [kind, setKind] = useState<RescueEvent['kind']>(initialRain ? 'rain' : 'delay')
  const [now, setNow] = useState('')
  const [rainUntil, setRainUntil] = useState<string | null>(null)
  const [finishedAt, setFinishedAt] = useState<string | null>(null)
  const [delay, setDelay] = useState('30')
  const [position, setPosition] = useState('auto')
  const [deviceLocation, setDeviceLocation] = useState<PlaceLocation | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationMessage, setLocationMessage] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [affected, setAffected] = useState(() => new Set(initialRain ? [initialRain.itemId] : []))
  const [from, setFrom] = useState(originId)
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
          const sourceTime = initialRain?.now ?? initialTime?.now ??
            (simulation ? null : currentTripMinute(day, timeZone))
          const start = Math.max(resume?.at ?? dayStart, sourceTime ?? dayStart)
          setNow(formatMinute(start))
          if (initialRain)
            setRainUntil(formatMinute(Math.min(Math.max(start + 1, initialRain.until), end)))
          else if (!resume && initialTime)
            setRainUntil(formatMinute(Math.min(Math.max(start + 1, initialTime.rainUntil), end)))
          initialized.current = true
        }
        setReadError('')
      },
      (reason: unknown) => {
        if (current) setReadError(reason instanceof Error ? reason.message : '無法讀取目前行程。')
      },
    )
    return () => {
      current = false
    }
  }, [repository, retry, initialTime, initialRain, simulation, day, timeZone])

  useEffect(() => {
    if (result) resultHeading.current?.focus()
  }, [result])

  const stale =
    inputs &&
    (latestRevision !== inputs.dayRevision ||
      (inputRevision !== undefined && inputRevision !== inputs.scheduleRevision))
  const original = inputs?.original
  const evaluation = original ? evaluateDay(original) : null
  const scheduled = evaluation?.rows ?? []
  const current = parseMinute(now)
  const active = original && evaluation ? currentActivity(original, evaluation, current) : undefined
  const past = scheduled.filter((row) => row.completed || row.starts <= current)
  const next = scheduled.filter((row) => !row.completed && row.starts > current)
  const resume = original?.resume
  const lastLocated = [...past].reverse().find((row) => row.location && row.starts <= current)
  const inferred = active?.location ? active
    : resume?.point.location && resume.at <= current && (!lastLocated || lastLocated.ends <= resume.at)
      ? resume.point
      : lastLocated ?? (original?.origin?.location ? original.origin : null)
  const suggested = initialRain?.location && current === initialRain.now
    ? { name: inferred?.name ?? '預報情境位置', location: initialRain.location }
    : inferred
  const locations = new Map<string, ItineraryPoint>()
  if (original?.origin?.location) locations.set(originId, original.origin)
  if (resume?.point.location) locations.set('resume', resume.point)
  for (const row of scheduled) if (row.location) locations.set(row.id, row)
  const chosenLocation = position === 'auto' ? suggested : locations.get(position)
  const positionName = position === 'manual' ? '自訂位置' : position === 'device' ? '裝置定位'
    : chosenLocation?.name ?? '尚未確認位置'
  const location = position === 'device' ? deviceLocation : chosenLocation?.location
  const eligible = (inputs?.candidates ?? []).filter(({ item }) =>
    selected.has(item.id) && !past.some(({ id }) => id === item.id) && item.kind !== 'fixed')
  const itineraryIds = new Set(next.map(({ id }) => id))
  const affectedScheduled = eligible.filter(({ item }) => itineraryIds.has(item.id) || affected.has(item.id))
  const affectedOther = eligible.filter((candidate) => !affectedScheduled.includes(candidate))
  const affectedIds = eligible.filter(({ item }) => affected.has(item.id)).map(({ item }) => item.id)
  const names = new Map([...scheduled, ...(inputs?.candidates.map(({ item }) => item) ?? [])].map(({ id, name }) => [id, name]))
  const legs = new Map<string, string>([[originId, '目前位置']])
  for (const { item } of eligible) legs.set(item.id, item.name)
  for (const item of next) if (item.kind === 'fixed') legs.set(item.id, item.name)
  if (original?.destination) legs.set(destinationId, original.destination.name)
  names.set(originId, '目前位置')
  names.set(destinationId, original?.destination?.name ?? '終點')
  const nextDestination = [...legs.keys()].find((id) => id !== from && itineraryIds.has(id))
    ?? (legs.has(destinationId) ? destinationId : '')
  const legTo = to || nextDestination
  const delayBase = Math.max(current, active?.ends ?? current)
  const availableAt = delay.trim() ? delayBase + Number(delay) : NaN
  const validTime = Boolean(original && current >= original.start && current < original.end)
  const rainThrough = rainUntil ?? formatMinute(Math.min(delayBase + 60, original?.end ?? 1440))
  const needsAffected = kind === 'rain' || kind === 'closure' || kind === 'cancel'
  const canPreview = validTime && (Boolean(location) || position === 'manual') && !locating &&
    (kind !== 'delay' || (Number.isInteger(availableAt) && availableAt >= delayBase)) &&
    (kind !== 'early-finish' || Boolean(active)) &&
    (!needsAffected || affectedIds.length > 0) &&
    (kind !== 'traffic' || Boolean(legTo && legTo !== from && minutes.trim()))

  function clearPreview() {
    setResult(null)
    setOperationId(null)
    setError('')
  }

  function locateDevice() {
    if (!navigator.geolocation) {
      setLocationMessage('此瀏覽器無法取得裝置位置，仍可選擇行程上的位置。')
      return
    }
    setLocating(true)
    setLocationMessage('')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!alive.current) return
        setDeviceLocation({ lat: coords.latitude, lng: coords.longitude })
        setPosition('device')
        setLocationMessage('已取得裝置位置。')
        setLocating(false)
        clearPreview()
      },
      ({ code }) => {
        if (!alive.current) return
        setLocationMessage(code === 1 ? '定位未授權，可改選行程上的位置。' : '暫時無法取得裝置位置，請重試或改選行程上的位置。')
        setLocating(false)
      },
      { timeout: 8000, maximumAge: 0 },
    )
  }

  function reload() {
    setInputs(null)
    setResult(null)
    setOperationId(null)
    setAffected(new Set())
    setError('')
    setReadError('')
    setRetry((value) => value + 1)
  }

  async function preview() {
    if (!inputs || stale || !connected || !canPreview) return
    setBusy(true)
    clearPreview()
    try {
      const point = position === 'manual' ? parsePlaceCoordinates(latitude, longitude) : location
      if (!point) throw new Error('請在進階設定確認目前位置。')
      if (inputs.candidates.some(({ required, item }) => required && !selected.has(item.id)))
        throw new Error('本次候選須包含全部必去景點。')
      let event: RescueEvent
      if (kind === 'delay') event = { kind, availableAt }
      else if (kind === 'early-finish') event = { kind, finishedAt: parseMinute(finishedAt ?? now) }
      else if (kind === 'rain')
        event = { kind, itemIds: affectedIds, until: parseMinute(rainThrough) }
      else if (kind === 'traffic')
        event = { kind, overrides: [{ from, to: legTo, minutes: Number(minutes) }] }
      else event = { kind, itemIds: affectedIds }
      const context = { day, timeZone, now: current, location: point, activeItemId: active?.id }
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


  const prefixIds = new Set(result?.prefix.map(({ id }) => id))
  const proposedIds = new Set(result?.plan.draft.items.map(({ id }) => id))
  const required = inputs?.candidates.filter(({ required }) => required) ?? []
  const requiredKept = required.filter(({ item }) => prefixIds.has(item.id) || proposedIds.has(item.id))
  const counts = result?.difference.changes.reduce((totals, change) => {
    totals[change.kind]++
    return totals
  }, { retained: 0, shifted: 0, removed: 0, added: 0 })
  const issues = result?.plan.evaluation.issues ?? []
  const unknownHours = issues.filter(({ code }) => code === 'hours-unknown').length

  function affectedList(choices: readonly ScheduleCandidate[]) {
    return (
      <ul className="smart-schedule-list rescue-checklist">
        {choices.map(({ item }) => (
          <li key={item.id}>
            <label>
              <input type="checkbox" checked={affected.has(item.id)} onChange={(event) => {
                const next = new Set(affected)
                if (event.target.checked) next.add(item.id)
                else next.delete(item.id)
                setAffected(next)
              }} />
              {item.name}
            </label>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section className="smart-schedule rescue-workspace" aria-label="行程救援">
      <div className="smart-schedule-header">
        <div>
          <h3 tabIndex={-1} ref={heading}>行程救援</h3>
          <p className="rescue-muted">遇到突發狀況時，可以重新安排剩餘行程。</p>
        </div>
        <button className="text-button" type="button" disabled={busy} onClick={dismiss}>關閉救援</button>
      </div>

      {!inputs && !readError && <p role="status">正在讀取目前行程…</p>}
      {(readError || stale || error) && (
        <div className="notice notice-error">
          <p role="alert">{readError || (stale ? scope + '行程有新版，請重新讀取。' : error)}</p>
          <button className="text-button" type="button" disabled={!connected || busy} onClick={reload}>
            重新讀取救援輸入
          </button>
        </div>
      )}

      {inputs && original && (
        <fieldset className="rescue-form" disabled={!connected || Boolean(stale) || busy} onChange={clearPreview}>
          <legend className="sr-only">救援設定</legend>
          <dl className="rescue-progress">
            <div>
              <dt><Clock3 size={15} aria-hidden="true" /> {simulation ? '示範時間' : '參考時間'}</dt>
              <dd>{now || '待確認'} <small>已完成 {past.length - Number(Boolean(active))} 站 · 剩餘 {next.length} 站</small></dd>
            </div>
            <div>
              <dt><Timer size={15} aria-hidden="true" /> 目前進行中活動</dt>
              <dd>{active?.name ?? '無'}</dd>
            </div>
            <div>
              <dt><MapPin size={15} aria-hidden="true" /> 所在位置</dt>
              <dd>{positionName}</dd>
            </div>
          </dl>

          <fieldset className="rescue-events">
            <legend>發生了什麼事？</legend>
            <div className="rescue-event-grid">
              {(Object.keys(eventIcons) as RescueEvent['kind'][]).map((id) => {
                const Icon = eventIcons[id]
                return (
                  <label className="rescue-event" key={id}>
                    <input type="radio" name="rescue-event" checked={kind === id}
                      onChange={() => setKind(id)} />
                    <Icon size={19} aria-hidden="true" />
                    <span>{rescueEventNames[id]}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <div className="rescue-event-fields">
            {kind === 'delay' && (
              <div className="rescue-field-row">
                <label className="form-field">
                  延誤分鐘數
                  <input type="number" min={0} max={1440} value={delay} onChange={(event) => setDelay(event.target.value)} />
                </label>
                <div className="rescue-quick-times" aria-label="常用延誤時間">
                  {[15, 30, 60].map((value) => (
                    <button className="button button-outlined" key={value} type="button" aria-pressed={delay === String(value)}
                      onClick={() => { setDelay(String(value)); clearPreview() }}>
                      {value} 分鐘
                    </button>
                  ))}
                </div>
                <p className="rescue-muted">延誤後可用時間 <strong>{Number.isInteger(availableAt) && availableAt <= 1440 ? formatMinute(availableAt) : '待確認'}</strong>
                  {active && ' · 從目前活動預計結束時起算'}
                </p>
              </div>
            )}
            {kind === 'early-finish' && (
              active ? (
                <label className="form-field rescue-short-field">
                  實際結束時間
                  <input type="time" value={finishedAt ?? now} onChange={(event) => setFinishedAt(event.target.value)} />
                </label>
              ) : <p className="rescue-muted">目前無進行中的活動。可在進階設定確認參考時間。</p>
            )}
            {kind === 'rain' && (
              <div className="rescue-field-row">
                <label className="form-field">
                  雨勢影響至
                  <input type="time" value={rainThrough === '24:00' ? '' : rainThrough} onChange={(event) => setRainUntil(event.target.value)} />
                </label>
                <button className="button button-outlined" type="button" aria-pressed={parseMinute(rainThrough) === original.end}
                  onClick={() => { setRainUntil(formatMinute(original.end)); clearPreview() }}>到當日結束</button>
              </div>
            )}
            {needsAffected && (
              <fieldset className="rescue-affected">
                <legend>受影響景點</legend>
                {affectedScheduled.length > 0 ? affectedList(affectedScheduled) : (
                  <p className="rescue-muted">剩餘行程沒有可選的景點。</p>
                )}
                {affectedOther.length > 0 && (
                  <details className="rescue-disclosure">
                    <summary>其他可調整景點</summary>
                    {affectedList(affectedOther)}
                  </details>
                )}
              </fieldset>
            )}
            {kind === 'traffic' && (
              <div className="rescue-field-row">
                <label className="form-field">
                  延誤路段起點
                  <select aria-label="延誤路段起點" value={from} onChange={(event) => { setFrom(event.target.value); setTo('') }}>
                    {[...legs].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  延誤路段終點
                  <select aria-label="延誤路段終點" value={legTo} onChange={(event) => setTo(event.target.value)}>
                    <option value="">選擇終點</option>
                    {[...legs].filter(([id]) => id !== from && id !== originId).map(([id, name]) =>
                      <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  更新後交通分鐘
                  <input type="number" min={0} max={1440} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
                </label>
              </div>
            )}
          </div>

          <details className="rescue-disclosure rescue-advanced">
            <summary>進階設定</summary>
            <div className="rescue-field-row">
              <label className="form-field">
                {simulation ? '模擬時間' : '目前時間'}
                <input type="time" value={now} onChange={(event) => { setNow(event.target.value); setFinishedAt(null) }} />
              </label>
              <label className="form-field">
                目前位置
                <select aria-label="目前位置" value={position} disabled={locating} onChange={(event) => { setPosition(event.target.value); setLocationMessage('') }}>
                  <option value="auto">依行程進度</option>
                  {[...locations].map(([id, point]) => <option key={id} value={id}>{point.name}</option>)}
                  {deviceLocation && <option value="device">裝置定位</option>}
                  <option value="manual">手動輸入座標</option>
                </select>
              </label>
              {allowDeviceLocation && (
                <button className="button button-outlined" type="button" disabled={locating} onClick={locateDevice}>
                  <LocateFixed size={17} aria-hidden="true" /> {locating ? '正在取得位置…' : '使用裝置定位'}
                </button>
              )}
            </div>
            {locationMessage && <p role="status">{locationMessage}</p>}
            {position === 'manual' && (
              <div className="rescue-field-row">
                <label className="form-field">目前緯度
                  <input type="text" inputMode="decimal" value={latitude} onChange={(event) => setLatitude(event.target.value)} />
                </label>
                <label className="form-field">目前經度
                  <input type="text" inputMode="decimal" value={longitude} onChange={(event) => setLongitude(event.target.value)} />
                </label>
              </div>
            )}
            {inputs.candidates.length > 0 && (
              <fieldset className="rescue-affected">
                <legend>救援候選 {selected.size}／20</legend>
                <ul className="smart-schedule-list rescue-checklist">
                  {inputs.candidates.map(({ item, required }) => (
                    <li key={item.id}>
                      <label>
                        <input type="checkbox" checked={selected.has(item.id)}
                          disabled={required || (!selected.has(item.id) && selected.size >= 20)}
                          onChange={(event) => {
                            const next = new Set(selected)
                            if (event.target.checked) next.add(item.id)
                            else next.delete(item.id)
                            setSelected(next)
                          }} />
                        {item.name}{required && ' · 必去'}
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
          </details>

          <div className="rescue-actions">
            {!validTime && <p className="rescue-muted">請在進階設定選擇當日可用時段內的時間。</p>}
            {!location && position !== 'manual' && <p className="rescue-muted">無法判定目前位置，請在進階設定選擇位置。</p>}
            {selected.size > 20 && <p role="alert" className="notice notice-error">請將候選調整為 20 個以內。</p>}
            <button className="button button-primary" type="button" disabled={!canPreview || selected.size > 20} onClick={() => void preview()}>
              <RefreshCw size={17} aria-hidden="true" /> 重新規劃行程
            </button>
          </div>
        </fieldset>
      )}

      {busy && <p role="status">正在確認救援資料…</p>}
      {result && counts && (
        <section className="rescue-result" aria-label="救援結果">
          <div className="rescue-result-heading">
            <h4 tabIndex={-1} ref={resultHeading}>重新規劃結果</h4>
            <p role="status" className={result.canApply ? 'rescue-muted' : 'notice notice-error'}>{result.message}</p>
            <p className="rescue-muted">重排起點 {formatMinute(result.anchor)} · 移動 {result.metrics.before.travel} → {result.metrics.after.travel} 分鐘</p>
          </div>
          <dl className="rescue-metrics" aria-label="景點調整摘要">
            {(Object.keys(changeNames) as (keyof typeof changeNames)[]).map((kind) => (
              <div key={kind} data-kind={kind}><dt>{changeNames[kind]}</dt><dd>{counts[kind]} <small>站</small></dd></div>
            ))}
          </dl>
          {result.prefix.length > 0 && (
            <p className="rescue-muted">保留已過與進行中活動 · {result.prefix.map(({ name }) => name).join('、')}</p>
          )}
          {required.length > 0 && (
            <div className="rescue-required">
              <p><strong>必去景點已排入 {requiredKept.length}／{required.length}</strong></p>
              <ul role="list">
                {required.map(({ item }) => (
                  <li key={item.id}>{item.name} · {prefixIds.has(item.id) || proposedIds.has(item.id) ? '已排入' : '未排入'}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="rescue-compare">
            <RescueTimeline label="原本行程" rows={scheduled.filter(({ id }) => !prefixIds.has(id))} />
            <RescueTimeline label="調整後行程" rows={result.plan.evaluation.rows} />
          </div>
          {result.difference.changes.length > 0 && (
            <details className="rescue-disclosure">
              <summary>景點變動與原因</summary>
              <ul role="list" aria-label="救援差異" className="smart-schedule-list rescue-changes">
                {result.difference.changes.map((change) => (
                  <li key={change.id}>
                    <span data-kind={change.kind}>{changeNames[change.kind]}</span>
                    <div>
                      <strong>{change.name}</strong>
                      <p>{change.before === null ? '—' : formatMinute(change.before)} → {change.after === null ? '—' : formatMinute(change.after)}
                        {change.reason && ' · ' + change.reason}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {(issues.length > 0 || result.plan.unplaced.length > 0) && (
            <details className="rescue-disclosure" open={result.canApply ? undefined : true}>
              <summary>限制與未排入項目</summary>
              {unknownHours > 0 && <p>{unknownHours} 個景點的營業時間待確認。</p>}
              <ul role="list" className="rescue-constraints">
                {issues.filter(({ code }) => code !== 'hours-unknown').map((issue, index) => (
                  <li key={index} className={issue.hard ? 'itinerary-item-error' : undefined}>
                    {issue.from && names.has(issue.from) ? names.get(issue.from) + ' → ' : ''}
                    {issue.itemId && names.has(issue.itemId) ? names.get(issue.itemId) + ' · ' : ''}
                    {scheduleIssueText[issue.code]}
                  </li>
                ))}
                {result.plan.unplaced.map(({ id, name, reasons, required }) => (
                  <li key={id} className={required ? 'itinerary-item-error' : undefined}>
                    {name}{required && '（必去）'} · {reasons.map((reason) =>
                      reason === 'low-score' || reason === 'not-selected'
                        ? '本次規劃未排入。'
                        : scheduleIssueText[reason],
                    ).join(' ')}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <details className="rescue-disclosure">
            <summary>試算數據</summary>
            <p>行程變動分數 {result.difference.cost.toFixed(3)} · 等待 {result.metrics.before.wait} → {result.metrics.after.wait} 分鐘</p>
            <p className="rescue-muted">分數越低，代表剩餘行程改動越小，可比較同一事件的草稿，無金額單位。</p>
          </details>
          <div className="rescue-actions">
            <button className="button button-outlined" type="button" disabled={busy} onClick={dismiss}>保留原行程</button>
            {operationId && (
              <button className="button button-primary" type="button" disabled={busy || Boolean(stale) || !connected}
                onClick={() => void apply()}>套用新行程</button>
            )}
          </div>
        </section>
      )}
    </section>
  )
}
