import { WorkspaceTabs } from '../app/WorkspaceTabs'
import { useCallback, useEffect, useState } from 'react'
import { Link, useMatch, useNavigate } from 'react-router-dom'
import { TripForm, emptyTripDraft } from '../trips/TripForm'
import { GuestChangedError, readGuestTrip, saveGuestTrip, storeNewGuestTrip } from './guest-store'
import type { GuestTrip } from './guest-trip'
import { guestPreferenceOwner, guestScheduleInput } from './guest-trip'
import { LocalSchedule } from '../scheduling/LocalSchedule'
import { sameScheduleValue } from '../scheduling/rebase-day'
import { GuestPlaces } from './GuestPlaces'
import { GuestRescuePanel } from './GuestRescuePanel'
import type { GuestRescueStore } from './GuestRescuePanel'
import { rescueEventNames } from '../scheduling/rescue-plan'
import '../trips/trips.css'
import '../demo/demo.css'

interface DemoWorkspaceStorage {
  read: () => Promise<GuestTrip | null>
  create: (settings: Parameters<typeof storeNewGuestTrip>[0]) => Promise<GuestTrip>
  save: (...args: Parameters<typeof saveGuestTrip>) => Promise<GuestTrip>
  createRescueStore: () => GuestRescueStore
}

export default function GuestWorkspace({ demo }: { demo?: DemoWorkspaceStorage }) {
  const basePath = demo ? '/demo/new' : '/guest'
  const editPlaceId = useMatch(`${basePath}/places/:placeId/edit`)?.params.placeId
  const navigate = useNavigate()
  const [trip, setTrip] = useState<GuestTrip | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState<'places' | 'itinerary'>('places')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 5000)
    return () => window.clearTimeout(timer)
  }, [notice])
  const rescued = useCallback((next: GuestTrip) => {
    setTrip(next)
    setNotice('已套用本機救援行程。')
  }, [])
  useEffect(() => {
    let current = true
    void (async () => {
      await Promise.resolve()
      if (!current) return
      try {
        const value = demo ? await demo.read() : readGuestTrip()
        if (!current) return
        setTrip(value)
        setReady(true)
      } catch (reason) {
        if (current) setError(reason instanceof Error ? reason.message : '無法讀取本機旅程。')
      }
    })()
    return () => {
      current = false
    }
  }, [attempt, demo])
  async function commit(value: GuestTrip, revision = trip?.revision) {
    if (!trip || busy || revision === undefined) return false
    setBusy(true)
    setNotice('')
    setError('')
    try {
      setTrip(demo ? await demo.save(trip.localId, revision, value) : saveGuestTrip(trip.localId, revision, value))
      setNotice(demo ? '已儲存於此瀏覽器。' : '已儲存於此分頁。')
      return true
    } catch (reason) {
      if (reason instanceof GuestChangedError) {
        try {
          const latest = demo ? await demo.read() : readGuestTrip()
          if (latest?.localId === trip.localId) setTrip(latest)
        } catch {
          /* 來源暫時無法讀取時仍保留畫面上的草稿。 */
        }
      }
      setError(reason instanceof Error ? reason.message : '本機旅程尚未儲存。')
      return false
    } finally {
      setBusy(false)
    }
  }
  return (
    <main id="main" className="container demo-page">
      {!editPlaceId && (
        <Link className="context-link" to={demo ? '/demo' : '/'}>
          {demo ? '回到高雄示範' : '回到首頁'}
        </Link>
      )}
      {error && !trip ? (
        <section>
          <h1>本機旅程暫時無法開啟</h1>
          <p className="notice notice-error" role="alert">
            {error}
          </p>
          <button
            type="button"
            className="button button-outlined"
            onClick={() => {
              setError('')
              setReady(false)
              setAttempt((value) => value + 1)
            }}
          >
            重新讀取本機旅程
          </button>
        </section>
      ) : !ready ? (
        <p role="status">正在讀取此分頁的本機旅程…</p>
      ) : editPlaceId ? (
        <>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          {trip ? (
            <GuestPlaces key={editPlaceId} trip={trip} busy={busy} commit={commit} editPlaceId={editPlaceId} basePath={basePath} />
          ) : (
            <section className="trip-empty">
              <h1>此分頁沒有本機景點</h1>
              <Link className="context-link" to={basePath}>回到旅程</Link>
            </section>
          )}
        </>
      ) : !trip ? (
        <TripForm
          local
          initial={emptyTripDraft}
          title={demo ? '建立示範旅程' : '建立自己的本機旅程'}
          onCancel={() => {
            if (demo) void navigate('/demo')
            else window.history.back()
          }}
          onSave={async (settings) => {
            setTrip(demo ? await demo.create(settings) : storeNewGuestTrip(settings))
          }}
        />
      ) : (
        <section>
          <header className="workspace-header workspace-hero">
            <h1>{trip.settings.name}</h1>
            <p className="workspace-status">
              {trip.settings.destination}・{trip.days.length} 天・{trip.settings.timeZone}
            </p>
            <div className="guest-header-actions">
              {demo ? <span className="demo-badge">自訂示範・僅存於此瀏覽器</span> : <>
              <details className="workspace-help">
                <summary>資料僅儲存在此分頁</summary>
                <p>重新整理可續用。關閉分頁或清除網站資料可能遺失本機內容。</p>
              </details>
              <Link className="text-button" to="/guest/import">
                登入並預覽匯入
              </Link>
              </>}
              {notice && (
                <span className="workspace-status" role="status">
                  {notice}
                </span>
              )}
            </div>
          </header>
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
          <WorkspaceTabs
            label="本機旅程工作區"
            views={['itinerary', 'places']}
            selected={view}
            onSelect={setView}
          />
          {view === 'places' ? (
            <GuestPlaces trip={trip} busy={busy} commit={commit} basePath={basePath} />
          ) : (
            <LocalSchedule
              key={trip.localId}
              revision={trip.revision}
              inputs={trip.days.map(({ day }) => guestScheduleInput(trip, day))}
              places={trip.places}
              votes={trip.votes}
              member={guestPreferenceOwner}
              busy={busy}
              scope={demo ? '示範' : '本機'}
              destination={trip.settings.destination}
              rescue={(index, dismiss, rain) => (
                <GuestRescuePanel
                  trip={trip}
                  day={trip.days[index].day}
                  dismiss={dismiss}
                  applied={rescued}
                  refreshed={setTrip}
                  rain={rain}
                  createStore={demo?.createRescueStore}
                />
              )}
              persistDay={async (index, draft, revision) => {
                const days = trip.days.map((entry, position) =>
                  position === index
                    ? {
                        ...entry,
                        draft,
                        revision:
                          entry.revision + (sameScheduleValue(entry.draft, draft) ? 0 : 1),
                      }
                    : entry,
                )
                return commit({ ...trip, days }, revision)
              }}
            />
          )}
          {trip.rescueHistory.length > 0 && (
            <details>
              <summary>本機救援歷史</summary>
              <ol aria-label="本機救援歷史紀錄" className="smart-schedule-list">
                {trip.rescueHistory
                  .slice(-20)
                  .reverse()
                  .map((entry) => (
                    <li key={entry.id}>
                      <h3>{rescueEventNames[entry.event.kind]}</h3>
                      <p>
                        {new Date(entry.day * 86400000).toISOString().slice(0, 10)} · 變動成本{' '}
                        {entry.cost.toFixed(3)}
                      </p>
                      <p>
                        日程版本 {entry.dayRevision} → {entry.dayRevision + 1} · 輸入版本{' '}
                        {entry.inputRevision}
                      </p>
                      {entry.changes.map((change) => (
                        <p key={change.id}>
                          {change.name} · {change.reason ?? '已保存時刻差異'}
                        </p>
                      ))}
                    </li>
                  ))}
              </ol>
            </details>
          )}
        </section>
      )}
    </main>
  )
}
