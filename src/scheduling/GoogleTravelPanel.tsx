import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowDown, CloudSun, MapPin, Route, Timer } from 'lucide-react'
import { googleHoursEnabled } from '../places/google-place-hours'
import { previewGoogleTravel, rainThreshold } from './google-travel-preview'
import type { RainPreview, TravelPreview } from './google-travel-preview'
import { formatMinute } from './ItineraryEditor'
import { formatTravelDistance, scheduleIssueText, travelDistanceLabel, travelLegLabel } from './itinerary-copy'
import { destinationId, originId } from './manual-day'
import type { DayDraft, DayEvaluation, ScheduleRow } from './manual-day'
import type { LocalSchedulePlace } from './schedule-preview'

export function TimelineTravelLeg({ row, checked = false, simulated = false }: {
  row: ScheduleRow
  checked?: boolean
  simulated?: boolean
}) {
  const { transit } = row
  if (transit.source === 'omitted' || transit.minutes === 0 && !transit.meters) return null
  return (
    <p className="timeline-travel-leg">
      <ArrowDown size={15} aria-hidden="true" />
      <span>{checked && simulated ? '示範 · ' : ''}{travelLegLabel(transit)}</span>
      {checked && transit.source !== 'missing' && <small>預計 {formatMinute(row.arrives)} 抵達</small>}
    </p>
  )
}

export function GoogleTravelPanel({ draft, places, day, timeZone, onRain, onEvaluation, scenario }: {
  draft: DayDraft
  places: readonly LocalSchedulePlace[]
  day: number
  timeZone: string
  onRain?: (rain: RainPreview) => void
  onEvaluation?: (evaluation: DayEvaluation | null) => void
  scenario?: () => TravelPreview
}) {
  const request = useRef<AbortController | null>(null)
  const [result, setResult] = useState<TravelPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => request.current?.abort(), [])

  if ((!googleHoursEnabled && !scenario) || draft.items.length === 0) return null

  async function preview() {
    const signal = new AbortController()
    request.current?.abort()
    request.current = signal
    setBusy(true)
    setResult(null)
    onEvaluation?.(null)
    setError('')
    try {
      const next = scenario ? scenario() : await previewGoogleTravel(draft, places, day, timeZone, signal.signal)
      if (!signal.signal.aborted) {
        setResult(next)
        onEvaluation?.(next.evaluation)
      }
    } catch {
      if (!signal.signal.aborted) setError('暫時無法完成路線與天氣檢查，請重試。')
    } finally {
      if (!signal.signal.aborted) setBusy(false)
    }
  }

  const evaluation = result?.evaluation
  const legs = evaluation ? [
    ...evaluation.rows.map(({ id, name, arrives, transit }) => ({ id, name, arrives, transit })),
    ...(draft.destination ? [{
      id: destinationId, name: draft.destination.name, arrives: evaluation.finish, transit: evaluation.finalLeg,
    }] : []),
  ].filter(({ transit }) => transit.source !== 'omitted') : []
  const actual = legs.filter(({ transit }) => transit.source === 'google')
  const straight = legs.filter(({ transit }) => transit.source === 'estimate' || transit.source === 'override')
  const missing = legs.filter(({ transit }) => transit.minutes === null).length
  const distance = (rows: typeof legs) => {
    const measured = rows.flatMap(({ transit: { meters } }) =>
      meters !== null && Number.isFinite(meters) && meters >= 0 ? [meters] : [])
    return measured.length
      ? formatTravelDistance(measured.reduce((total, meters) => total + meters, 0)) +
        (measured.length < rows.length ? '（已有資料的路段）' : '')
      : '未取得'
  }
  const weather = result?.weather ?? []
  const forecasts = weather.filter(({ hour }) => hour)
  const rainy = forecasts.filter(({ hour }) => hour && hour.percent >= rainThreshold)
  const conflicts = evaluation?.issues.filter(({ code }) => code !== 'hours-unknown') ?? []
  const unknownHours = evaluation?.issues.filter(({ code }) => code === 'hours-unknown').length ?? 0
  const names = new Map(draft.items.map(({ id, name }) => [id, name]))
  names.set(originId, draft.origin?.name ?? '當日起點')
  names.set(destinationId, draft.destination?.name ?? '當日終點')

  const failed = Boolean(error || result?.failures.length && !actual.length && !forecasts.length)
  const partial = Boolean(result?.failures.length || weather.some(({ unavailable }) => unavailable))
  const state = busy ? 'checking' : failed ? 'failed' : result ? 'complete' : 'idle'
  const stateLabel = busy ? '檢查中' : failed ? '檢查失敗' : result
    ? partial ? '檢查完成・部分資料未取得' : '檢查完成'
    : '尚未檢查'

  return (
    <section className="travel-check" aria-label={scenario ? '路線與天氣示範' : 'Google 路線與天氣'}>
      <div className="travel-check-header">
        <span className="travel-check-icon"><Route size={24} aria-hidden="true" /></span>
        <div>
          <h3>{scenario ? '路線與天氣示範' : 'Google 路線與天氣'}</h3>
          <p className="travel-check-status" data-state={state} role={failed ? 'alert' : 'status'}>
            {stateLabel}{scenario ? ' · 模擬車程、營業時間與降雨資料' : ''}
          </p>
        </div>
        <button type="button" className="button button-outlined" disabled={busy} onClick={() => void preview()}>
          {busy ? '正在檢查…' : result || error ? '重新檢查' : scenario ? '體驗路線與天氣檢查' : '檢查路線與天氣'}
        </button>
      </div>
      {error && <p className="notice notice-error">{error}</p>}

      {result && evaluation && <>
        <dl className="travel-check-summary">
          <div>
            <dt><Timer size={16} aria-hidden="true" /> 預估總交通時間</dt>
            <dd>{legs.length > missing ? evaluation.totalTravel + ' 分鐘' : '未取得'}</dd>
            <small>{missing > 0
              ? missing + ' 段待補，僅計入有估算的路段'
              : scenario ? '示範車程' : actual.length && straight.length ? '含 Google 路線與其餘估算' : actual.length ? 'Google Maps 路線' : '沿用行程估算'}</small>
          </div>
          <div>
            <dt><MapPin size={16} aria-hidden="true" /> 累計距離</dt>
            <dd>實際路線 {distance(actual)}</dd>
            <small>直線 {distance(straight)}</small>
          </div>
          <div>
            <dt><CloudSun size={16} aria-hidden="true" /> 戶外景點天氣</dt>
            <dd>{!weather.length ? '沒有適用景點' : !forecasts.length ? '未取得預報' : rainy.length ? rainy.length + ' 站降雨機率偏高' : '已查景點降雨機率較低'}</dd>
            {weather.length > 0 && <small>已查 {forecasts.length}／{weather.length} 站</small>}
          </div>
          <div>
            <dt><AlertTriangle size={16} aria-hidden="true" /> 行程提醒</dt>
            <dd>{conflicts.length ? conflicts.length + ' 項需確認' : failed ? '暫無完整檢查結果' : '未發現時間或路段衝突'}</dd>
            {unknownHours > 0 && <small>{unknownHours} 個景點營業時間待確認</small>}
          </div>
        </dl>

        {weather.length > 0 && (
          <details className="travel-check-details">
            <summary>各景點天氣</summary>
            <ul className="travel-check-weather" role="list" aria-label="各景點天氣">
              {weather.map(({ row, unavailable, hour, rain }) => (
                <li key={row.id}>
                  <div>
                    <strong>{row.name}</strong>
                    <p>{formatMinute(Math.max(row.arrives, row.starts))} · {hour
                      ? <>降水機率 {hour.percent}%{hour.description ? ' · ' + hour.description : ''}</>
                      : unavailable}</p>
                  </div>
                  {rain && onRain && (
                    <button className="button button-outlined" type="button" onClick={() => onRain(rain)}>
                      用{row.name}的預報規劃雨天備案
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {!scenario && forecasts.length > 0 && <small className="place-muted">資料來源包含 Google 天氣資料</small>}
          </details>
        )}

        {legs.length > 0 && (
          <details className="travel-check-details">
            <summary>詳細路段試算</summary>
            <div className="travel-check-table" tabIndex={0} role="region" aria-label="詳細路段試算表格">
              <table>
                <thead><tr><th scope="col">抵達景點</th><th scope="col">預計抵達</th><th scope="col">交通時間</th><th scope="col">距離</th></tr></thead>
                <tbody>
                  {legs.map(({ id, name, arrives, transit }) => (
                    <tr key={id}>
                      <th scope="row">{name}</th>
                      <td>{transit.minutes === null ? '待確認' : formatMinute(arrives)}</td>
                      <td>{transit.minutes === null ? '待確認' : transit.minutes + ' 分鐘'}
                        {transit.source === 'override' && <small>手動設定</small>}
                      </td>
                      <td>{travelDistanceLabel(transit) || '未取得'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}

        {(result.failures.length > 0 || conflicts.length > 0) && (
          <details className="travel-check-details" open={failed ? true : undefined}>
            <summary>查看行程提醒{conflicts.length > 0 ? '（' + conflicts.length + '）' : ''}</summary>
            {Array.from(new Set(result.failures)).map((reason) => <p key={reason} className="place-muted">{reason}</p>)}
            {conflicts.length > 0 && (
              <ul className="travel-check-conflicts" aria-label="路線試算提醒">
                {conflicts.map((issue, index) => <li key={index}>{names.get(issue.itemId ?? '') ?? '當日行程'} · {scheduleIssueText[issue.code]}</li>)}
              </ul>
            )}
          </details>
        )}
      </>}
    </section>
  )
}
