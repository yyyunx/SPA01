import { useEffect, useRef, useState } from 'react'
import { Route } from 'lucide-react'
import { googleHoursEnabled } from '../places/google-place-hours'
import { previewGoogleTravel, rainThreshold } from './google-travel-preview'
import type { RainPreview, TravelPreview } from './google-travel-preview'
import { formatMinute } from './ItineraryEditor'
import { scheduleIssueText, travelLegLabel } from './itinerary-copy'
import type { DayDraft, DayEvaluation } from './manual-day'
import type { LocalSchedulePlace } from './schedule-preview'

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
      if (!signal.signal.aborted) setError('暫時無法完成 Google 路線與天氣查詢。')
    } finally {
      if (!signal.signal.aborted) setBusy(false)
    }
  }

  const evaluation = result?.evaluation
  const source = scenario ? 'estimate' : 'google'
  const road = evaluation?.rows.filter(({ transit }) => transit.source === source) ?? []
  const finalLeg = evaluation?.finalLeg.source === source ? evaluation.finalLeg : null
  const conflicts = evaluation?.issues.filter(({ code }) => code === 'travel-short' || code === 'closed' || code === 'day-overflow') ?? []
  const names = new Map(draft.items.map(({ id, name }) => [id, name]))

  return (
    <section className="travel-check" aria-label={scenario ? '路線與天氣示範' : 'Google 路線與天氣'}>
      <div className="travel-check-header">
        <span className="travel-check-icon"><Route size={24} aria-hidden="true" /></span>
        <div>
          <h3>{scenario ? '路線與天氣示範' : 'Google 路線與天氣'}</h3>
          {scenario && <p className="place-muted">此情境使用模擬車程、營業時間與降雨資料。</p>}
        </div>
        <button type="button" className="button button-outlined" disabled={busy} onClick={() => void preview()}>
          {scenario ? '體驗路線與天氣檢查' : busy ? '正在查詢路線與天氣…' : result ? '重新查詢路線與天氣' : '檢查路線與天氣'}
        </button>
      </div>
      {busy && <p role="status">正在向 Google 查詢當日路線和戶外景點預報。</p>}
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {result && evaluation && <div className="travel-check-results">
        <div aria-live="polite">
          <h3>{scenario ? '情境路線試算' : 'Google Maps 路線試算'}</h3>
          {road.length || finalLeg ? <ul>
            {road.map((row) => <li key={row.id}>{row.name} · 預計 {formatMinute(row.arrives)} 抵達 · {travelLegLabel(row.transit)}</li>)}
            {finalLeg && <li>{draft.destination?.name} · 預計 {formatMinute(evaluation.finish)} 抵達 · {travelLegLabel(finalLeg)}</li>}
          </ul> : <p>這次沒有可以試算的路段。</p>}
          {!scenario && (road.length > 0 || finalLeg) && <p className="place-muted">
            {draft.mode === 'driving' ? '開車估算會納入路況。' : '步行路線依 Google Maps 資料估算。'}
            其餘路段沿用原本的交通設定。試算保留已排定的開始時間，請先處理時間衝突。
          </p>}
          {result.failures.map((reason) => <p key={reason} className="notice">{reason}</p>)}
          {conflicts.length > 0 && <ul aria-label="路線試算提醒">
            {conflicts.map((issue, index) => <li key={index}>{names.get(issue.itemId ?? '') ?? '當日行程'} · {scheduleIssueText[issue.code]}</li>)}
          </ul>}
        </div>
        <div>
          <h3>戶外景點逐時天氣</h3>
          {result.weather.length ? <ul>
            {result.weather.map(({ row, unavailable, hour, rain }) => <li key={row.id}>
              <strong>{row.name}</strong>{' · '}{formatMinute(Math.max(row.arrives, row.starts))}{' · '}
              {hour ? <>{hour.description && `${hour.description} · `}降水機率 {hour.percent}%
                {hour.percent >= rainThreshold && ' · 建議準備室內備案'}</> : unavailable}
              {rain && onRain && <div><button className="text-button" type="button" onClick={() => onRain(rain)}>
                用{row.name}的預報規劃雨天備案
              </button></div>}
            </li>)}
          </ul> : <p>當日沒有歸類為自然戶外的造訪景點。</p>}
          {!scenario && result.weather.some(({ hour }) => hour) && <small className="place-muted">資料來源包含 Google 天氣資料</small>}
        </div>
      </div>}
    </section>
  )
}
