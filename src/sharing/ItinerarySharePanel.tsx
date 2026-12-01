import { useEffect, useRef, useState } from 'react'
import { Copy, Send, Share2 } from 'lucide-react'
import { getTripFirestore } from '../lib/firestore'
import type { Trip } from '../trips/trip-store'
import { tripDates } from '../trips/trip-calendar'
import type { useTripDays } from '../scheduling/use-trip-days'
import {
  confirmItineraryShare,
  ItineraryShareChangedError,
  readItineraryShare,
} from './itinerary-share-store'
import type { ItinerarySharePreview } from './itinerary-share-store'
import { itinerarySummaryText } from './itinerary-summary'
import { lineShareUrl } from './share-targets'
import { downloadFile } from './download-file'
import './sharing.css'

export default function ItinerarySharePanel({
  trip,
  uid,
  currentDay,
  workspace,
  fresh,
  onClose,
}: {
  trip: Trip
  uid: string
  currentDay: number
  workspace: Pick<ReturnType<typeof useTripDays>, 'saved' | 'invalidDays' | 'failed' | 'refresh'>
  fresh: boolean
  onClose: () => void
}) {
  const [chosen, setChosen] = useState<number[] | null>(null)
  const [preview, setPreview] = useState<ItinerarySharePreview | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState<'preview' | 'copy' | 'line' | 'pdf' | 'ics' | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [manualCopy, setManualCopy] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    heading.current?.focus()
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    if (preview) previewHeading.current?.focus()
  }, [preview])

  const dates = tripDates(trip.startDay, trip.endDay).map((date, index) => ({
    ...date,
    day: trip.startDay + index,
  }))
  const available = dates.filter(
    ({ day }) => workspace.saved?.has(day) && !workspace.invalidDays.has(day),
  )
  const initialDay = available.find(({ day }) => day === currentDay) ?? available[0]
  const selected = chosen ?? (initialDay ? [initialDay.day] : [])
  const stale = Boolean(
    preview &&
    (!preview.source.tripUpdatedAt.isEqual(trip.updatedAt) ||
      preview.source.days.some(
        ({ day, revision }) =>
          workspace.saved?.get(day)?.revision !== revision || workspace.invalidDays.has(day),
      )),
  )
  const text = preview ? itinerarySummaryText(preview.summary) : ''
  let lineIssue = ''
  if (text) {
    try {
      lineShareUrl(text)
    } catch (reason) {
      lineIssue = reason instanceof Error ? reason.message : '請改用複製完整摘要。'
    }
  }

  function changeSelection(next: number[]) {
    setChosen(next)
    setPreview(null)
    setConfirmed(false)
    setError('')
    setNotice('')
    setManualCopy(false)
  }

  async function loadPreview() {
    if (busy || !fresh || !selected.length) return
    setBusy('preview')
    setError('')
    setNotice('')
    setConfirmed(false)
    setPreview(null)
    setManualCopy(false)
    try {
      const next = await readItineraryShare(getTripFirestore(), trip.id, uid, selected)
      if (alive.current) setPreview(next)
    } catch (reason) {
      if (alive.current)
        setError(
          reason instanceof Error && !('code' in reason)
            ? reason.message
            : '無法確認已儲存行程與分享權限，請確認連線後重試。',
        )
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  async function send(target: 'copy' | 'line' | 'pdf' | 'ics') {
    if (!preview || !confirmed || !fresh || stale || busy) return
    setBusy(target)
    setError('')
    setNotice('')
    setManualCopy(false)
    try {
      const actual = await confirmItineraryShare(getTripFirestore(), preview)
      if (!alive.current) return
      if (!navigator.onLine) throw new Error('目前離線，內容尚未送出。連線後請重新確認。')
      const message = itinerarySummaryText(actual)
      if (target === 'pdf') {
        const { downloadItineraryPdf } = await import('./itinerary-pdf')
        if (!alive.current) return
        const downloaded = await downloadItineraryPdf(
          actual,
          () => alive.current && navigator.onLine,
        )
        if (alive.current && downloaded) setNotice('已產生 PDF 檔案。')
      } else if (target === 'ics') {
        const { createItineraryIcs } = await import('./itinerary-ics')
        if (!alive.current) return
        const value = createItineraryIcs(actual, preview.source.calendarKeys ?? {})
        downloadFile(
          new Blob([value], { type: 'text/calendar;charset=utf-8' }),
          'TripSync-itinerary.ics',
        )
        setNotice('已產生 ICS 檔案。')
      } else if (target === 'line') {
        window.location.assign(lineShareUrl(message))
      } else {
        try {
          if (!navigator.clipboard?.writeText) throw new Error()
          await navigator.clipboard.writeText(message)
          if (alive.current) setNotice('已複製行程摘要。')
        } catch {
          if (alive.current) {
            setManualCopy(true)
            setNotice('瀏覽器無法自動複製，請選取預覽文字後複製。')
          }
        }
      }
    } catch (reason) {
      if (alive.current) {
        setError(
          reason instanceof Error && !('code' in reason)
            ? reason.message
            : '無法重新確認行程或成員權限，內容未送出。請重新預覽。',
        )
        if (reason instanceof ItineraryShareChangedError) setConfirmed(false)
      }
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  return (
    <section className="share-panel" aria-labelledby="share-itinerary-title">
      <div className="share-heading">
        <div>
          <p className="eyebrow">
            <Share2 size={16} aria-hidden="true" /> 把下一段旅程帶著走
          </p>
          <h2 id="share-itinerary-title" ref={heading} tabIndex={-1}>
            分享已儲存行程
          </h2>
        </div>
        <button className="button button-outlined" type="button" onClick={onClose}>
          取消分享
        </button>
      </div>
      <p>
        先選擇日期、核對實際內容，再交給 LINE 或複製。未儲存草稿、私人備註、帳號 Email
        與邀請資料不會加入摘要。
      </p>
      <p className="share-hint">
        預覽包含旅程、目的地與活動名稱，請先移除自己填入的敏感內容。副本可以被轉傳，後續變更不會同步，也無法收回已傳出的副本。
      </p>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      {!fresh ? (
        <p className="notice" role="status">
          連線後重新確認成員權限，才能預覽或送出。
        </p>
      ) : !workspace.saved ? (
        <div>
          {workspace.failed ? (
            <>
              <p className="notice notice-error" role="alert">
                無法讀取已儲存日期。
              </p>
              <button
                className="button button-outlined"
                type="button"
                onClick={workspace.refresh}
              >
                重新讀取已儲存行程
              </button>
            </>
          ) : (
            <p role="status">正在確認已儲存日期…</p>
          )}
        </div>
      ) : (
        <>
          <fieldset className="share-dates" disabled={busy !== null}>
            <legend>選擇分享日期</legend>
            {dates.map(({ day, iso }) => {
              const saved = workspace.saved?.get(day)
              const valid = saved && !workspace.invalidDays.has(day)
              return (
                <label className="share-date" key={day}>
                  <input
                    type="checkbox"
                    disabled={!valid}
                    checked={selected.includes(day)}
                    onChange={(event) =>
                      changeSelection(
                        event.target.checked
                          ? [...selected, day]
                          : selected.filter((value) => value !== day),
                      )
                    }
                  />
                  <span>
                    {iso}
                    <small>
                      {valid
                        ? `${saved.draft.items.length} 個已儲存活動`
                        : workspace.invalidDays.has(day)
                          ? '資料需要核對'
                          : '尚未儲存'}
                    </small>
                  </span>
                </label>
              )
            })}
          </fieldset>
          {!available.length && (
            <p className="share-empty">
              還沒有可分享的共用行程。先在每日行程儲存安排，再回來選擇日期。
            </p>
          )}
          <button
            className="button button-primary"
            type="button"
            disabled={
              busy !== null ||
              !selected.length ||
              selected.some((day) => !available.some((date) => date.day === day))
            }
            onClick={() => void loadPreview()}
          >
            {busy === 'preview' ? '正在讀取已儲存版本…' : '預覽分享內容'}
          </button>
          {preview && (
            <div className="share-preview">
              <h3 ref={previewHeading} tabIndex={-1}>
                確認分享內容
              </h3>
              {stale && (
                <p className="notice notice-error" role="alert">
                  共用行程已有變更，請重新預覽。
                </p>
              )}
              <label className="form-field">
                分享內容預覽
                <textarea
                  ref={textarea}
                  value={text}
                  readOnly
                  rows={Math.min(16, Math.max(6, text.split('\n').length))}
                />
              </label>
              <label className="share-check">
                <input
                  type="checkbox"
                  disabled={busy !== null || stale}
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />{' '}
                我已核對預覽，了解副本可以被轉傳
              </label>
              <div className="trip-actions">
                <button
                  className="button button-outlined"
                  type="button"
                  disabled={!confirmed || stale || busy !== null}
                  onClick={() => void send('ics')}
                >
                  下載 ICS
                </button>
                <button
                  className="button button-outlined"
                  type="button"
                  disabled={!confirmed || stale || busy !== null}
                  onClick={() => void send('pdf')}
                >
                  {busy === 'pdf' ? '正在產生 PDF…' : '下載 PDF'}
                </button>
                <button
                  className="button button-primary"
                  type="button"
                  disabled={!confirmed || stale || busy !== null || Boolean(lineIssue)}
                  onClick={() => void send('line')}
                >
                  <Send size={17} aria-hidden="true" />{' '}
                  {busy === 'line' ? '正在重新確認…' : '確認交給 LINE'}
                </button>
                <button
                  className="button button-outlined"
                  type="button"
                  disabled={!confirmed || stale || busy !== null}
                  onClick={() => void send('copy')}
                >
                  <Copy size={17} aria-hidden="true" />{' '}
                  {busy === 'copy' ? '正在重新確認…' : '複製摘要'}
                </button>
              </div>
              <p className="share-hint">
                LINE 分享入口適用於安裝 LINE 的 iOS／Android 手機。電腦可複製文字貼上；開啟 LINE
                後，仍需自行選擇對象並確認傳送。
              </p>
              {lineIssue && (
                <p className="share-hint">
                  {lineIssue}為維持連結相容性，超過本產品的連結長度上限時不截斷內容。
                </p>
              )}
              {manualCopy && (
                <button
                  className="button button-outlined"
                  type="button"
                  disabled={stale || !confirmed || busy !== null}
                  onClick={() => {
                    textarea.current?.focus()
                    textarea.current?.select()
                  }}
                >
                  選取預覽文字
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
