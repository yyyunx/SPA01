import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowDown, CloudRain, CloudSun, MapPin, Route, Snowflake, Sun, Timer } from 'lucide-react'
import { googleHoursEnabled } from '../places/google-place-hours'
import { countyBoundarySource } from './county-weather'
import type { StopForecast } from './county-weather'
import { previewGoogleTravel, rainThreshold } from './google-travel-preview'
import type { RainPreview, TravelPreview, WeatherStop } from './google-travel-preview'
import { formatMinute } from './ItineraryEditor'
import { formatTravelDistance, scheduleIssueText, travelDistanceLabel, travelLegLabel } from './itinerary-copy'
import { destinationId, originId } from './manual-day'
import type { DayDraft, ScheduleRow } from './manual-day'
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
      <span>{checked && simulated && transit.source === 'estimate'
        ? ['模擬交通 ' + transit.minutes + ' 分鐘', travelDistanceLabel(transit)].filter(Boolean).join(' · ')
        : travelLegLabel(transit)}</span>
      {checked && transit.source !== 'missing' && <small>預計 {formatMinute(row.arrives)} 抵達</small>}
    </p>
  )
}

export function TimelineWeather({ stop, simulated = false, onRain }: {
  stop?: WeatherStop
  simulated?: boolean
  onRain?: (rain: RainPreview) => void
}) {
  if (!stop) return null
  const { row, county, hour, unavailable, outdoor, rain } = stop
  const rainy = hour?.percent != null && hour.percent >= rainThreshold
  return (
    <aside className="timeline-weather" aria-label="該站天氣">
      <p className="timeline-weather-time">
        {hour && <WeatherIcon hour={hour} />}
        {county ? county + ' · ' : ''}{formatMinute(row.arrives)}{simulated && ' · 模擬'}
      </p>
      {hour ? (
        <>
          <p className="timeline-weather-values">
            {hour.temperature !== null && <strong>{Math.round(hour.temperature)}°C</strong>}
            {hour.percent === null ? '降雨機率未取得' : '降雨 ' + hour.percent + '%'}
          </p>
          {hour.description && <p>{hour.description}</p>}
          {rainy && <p className="timeline-weather-risk">{outdoor ? '戶外活動可能受雨勢影響，建議備雨具' : '前往時留意降雨，建議備雨具'}</p>}
          {rain && onRain && (
            <button className="text-button" type="button"
              aria-label={`用${row.name}的預報規劃雨天備案`} onClick={() => onRain(rain)}>
              規劃雨天備案
            </button>
          )}
        </>
      ) : <p>{unavailable}</p>}
    </aside>
  )
}

function WeatherIcon({ hour }: { hour: StopForecast }) {
  const condition = hour.condition ?? ''
  const rainy = hour.percent != null && hour.percent >= rainThreshold
  const Icon = /SNOW|SLEET/u.test(condition) ? Snowflake : rainy || /RAIN|THUNDER/u.test(condition)
    ? CloudRain : condition === 'CLEAR' ? Sun : CloudSun
  return <Icon size={16} aria-hidden="true" />
}

export function GoogleTravelPanel({ draft, places, day, timeZone, result, stale, onResult, scenario }: {
  draft: DayDraft
  places: readonly LocalSchedulePlace[]
  day: number
  timeZone: string
  result?: TravelPreview
  stale?: boolean
  onResult: (result: TravelPreview | null) => void
  scenario?: () => TravelPreview
}) {
  const request = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => request.current?.abort(), [])

  if (draft.items.length === 0) return null

  async function preview() {
    const signal = new AbortController()
    request.current?.abort()
    request.current = signal
    setBusy(true)
    onResult(null)
    setError('')
    try {
      const next = scenario ? scenario() : await previewGoogleTravel(draft, places, day, timeZone, signal.signal)
      if (!signal.signal.aborted) {
        onResult(next)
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
  const counties = result?.counties ?? []
  const forecasts = weather.filter(({ hour }) => hour)
  const rainy = forecasts.filter(({ hour }) => hour?.percent != null && hour.percent >= rainThreshold)
  const conflicts = evaluation?.issues.filter(({ code }) => code !== 'hours-unknown') ?? []
  const unknownHours = evaluation?.issues.filter(({ code }) => code === 'hours-unknown').length ?? 0
  const names = new Map(draft.items.map(({ id, name }) => [id, name]))
  names.set(originId, draft.origin?.name ?? '當日起點')
  names.set(destinationId, draft.destination?.name ?? '當日終點')

  const weatherFailed = counties.some(({ unavailable }) => unavailable && /連線|逾時|額度|暫時|未授權/u.test(unavailable))
  const failed = Boolean(error || (googleHoursEnabled && result?.failures.length || weatherFailed) && !actual.length && !forecasts.length)
  const partial = Boolean(result?.failures.length || weather.some(({ unavailable }) => unavailable))
  const state = busy ? 'checking' : failed ? 'failed' : result ? 'complete' : 'idle'
  const stateLabel = busy ? '檢查中' : failed ? '檢查失敗' : result
    ? partial ? '檢查完成・部分資料未取得' : '檢查完成'
    : stale ? '行程已更新，請重新檢查' : '尚未檢查'
  const title = scenario ? '路線與天氣示範' : googleHoursEnabled ? 'Google 路線與天氣' : '路線與天氣檢查'
  const timeLabel = new Intl.DateTimeFormat('zh-TW', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })

  return (
    <section className="travel-check" aria-label={title}>
      <div className="travel-check-header">
        <span className="travel-check-icon"><Route size={24} aria-hidden="true" /></span>
        <div>
          <h3>{title}</h3>
          <p className="travel-check-status" data-state={state} role={failed ? 'alert' : 'status'}>
            {stateLabel}{scenario ? ' · 模擬車程、營業時間與降雨資料' : ''}
          </p>
        </div>
        <button type="button" className="button button-outlined" disabled={busy} onClick={() => void preview()}>
          {busy ? '正在檢查…' : result || error || stale ? '重新檢查' : scenario ? '體驗路線與天氣檢查' : '檢查路線與天氣'}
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
            {scenario && <small className="travel-source-note">示範模式未查詢導航路線</small>}
          </div>
          <div>
            <dt><CloudSun size={16} aria-hidden="true" /> 當日天氣</dt>
            {counties.length ? counties.map(({ name, date, hours, unavailable }) => {
              const hour = hours.find((entry) => weather.some((stop) => stop.county === name && stop.hour === entry)) ?? hours[0]
              return <dd className="county-weather-summary" key={name + date}>
                {hour && <WeatherIcon hour={hour} />}
                <span>{name}{hour?.temperature != null && ' ' + Math.round(hour.temperature) + '°C'}
                  {hour?.percent != null && ' · 降雨 ' + hour.percent + '%'}</span>
                {unavailable && <small>{unavailable}</small>}
              </dd>
            }) : <dd>無法辨識景點所在地</dd>}
            {rainy.length > 0 && <small>{rainy.length} 站降雨機率偏高</small>}
            {weather.length > 0 && <small>已取得 {forecasts.length}／{weather.length} 站抵達時段的預報</small>}
          </div>
          <div>
            <dt><AlertTriangle size={16} aria-hidden="true" /> 行程提醒</dt>
            <dd>{conflicts.length ? conflicts.length + ' 項需確認' : failed ? '暫無完整檢查結果' : '未發現時間或路段衝突'}</dd>
            {unknownHours > 0 && <small>{unknownHours} 個景點營業時間待確認</small>}
          </div>
        </dl>

        {counties.some(({ source }) => source === 'Open-Meteo') && (
          <small className="place-muted">區域預報來源 <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></small>
        )}
        {counties.some(({ hours }) => hours.length > 0) && (
          <details className="travel-check-details">
            <summary>查看逐時天氣</summary>
            {counties.filter(({ hours }) => hours.length > 0).map(({ name, date, hours, source }) => (
              <section className="county-weather-hours" key={name + date} aria-label={name + '逐時天氣'}>
                <h4>{name} · {date} · {source}</h4>
                <ul tabIndex={0} aria-label={name + '逐時預報清單'}>
                  {hours.map((hour) => (
                    <li key={hour.start}>
                      <time dateTime={new Date(hour.start).toISOString()}>{timeLabel.format(hour.start)}</time>
                      <span title={hour.description}><WeatherIcon hour={hour} />{hour.temperature == null ? '—' : Math.round(hour.temperature) + '°C'}</span>
                      <small>{hour.percent == null ? '降雨機率未知' : '降雨 ' + hour.percent + '%'}</small>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <small className="place-muted">縣市界線資料由<a href={countyBoundarySource} target="_blank" rel="noreferrer">內政部國土測繪中心</a>提供。</small>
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
                        {transit.source === 'estimate' && <small>{scenario ? '模擬交通' : '直線估算'}</small>}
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
