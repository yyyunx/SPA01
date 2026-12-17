import { WorkspaceTabs } from '../app/WorkspaceTabs'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { openDemoTrip, readTainanDemoBackups, resetDemoTrip, saveDemoTrip } from './demo-store'
import { DemoPlaces } from './DemoPlaces'
import type { DemoTrip } from './demo-trip'
import { DemoSchedule } from './DemoSchedule'
import { DemoFinance } from './DemoFinance'
import './demo.css'

export default function DemoWorkspace() {
  const [trip, setTrip] = useState<DemoTrip | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState<'itinerary' | 'places' | 'finance'>('itinerary')
  const [member, setMember] = useState('demo-a')
  const [confirmReset, setConfirmReset] = useState(false)
  const [legacy, setLegacy] = useState<Awaited<ReturnType<typeof readTainanDemoBackups>>>([])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 5000)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (confirmReset) document.getElementById('demo-reset-title')?.focus()
  }, [confirmReset])
  useEffect(() => {
    let current = true
    void readTainanDemoBackups().then(
      (copies) => {
        if (current) setLegacy(copies)
      },
      () => undefined,
    )
    void openDemoTrip().then(
      (value) => {
        if (current) setTrip(value)
      },
      (reason) => {
        if (current)
          setError(
            reason instanceof Error
              ? reason.message
              : '無法開啟本機示範，請確認瀏覽器儲存權限後重試。',
          )
      },
    )
    return () => {
      current = false
    }
  }, [attempt])

  const refreshRescueTrip = useCallback((expected: DemoTrip, latest: DemoTrip) => {
    setTrip((current) =>
      current?.instanceId === expected.instanceId && current.revision === expected.revision
        ? latest
        : current,
    )
  }, [])

  function downloadLegacy() {
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(legacy, null, 2)], {
        type: 'application/json',
      }),
    )
    const link = document.createElement('a')
    link.href = href
    link.download = 'tripsync-tainan-demo-backup.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }

  async function commit(value: DemoTrip, expectedRevision = trip?.revision) {
    if (!trip || busy || expectedRevision === undefined) return false
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setTrip(await saveDemoTrip(expectedRevision, value))
      setNotice('已儲存於此瀏覽器。')
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '示範尚未儲存，請重試。')
      return false
    } finally {
      setBusy(false)
    }
  }
  return (
    <main id="main" className="container demo-page">
      <header className="workspace-header workspace-hero demo-header">
        <h1>高雄港都三天兩夜好友之旅</h1>
        <span className="demo-badge">虛構示範・免登入</span>
        <details className="workspace-help">
          <summary>示範說明</summary>
          <p>景點可查來源。旅伴、投票、訂位、支出與還款皆為虛構。</p>
          <a className="text-button" href="https://commons.wikimedia.org/wiki/File:The_Sunset_in_National_Sun_Yat-sen_University.jpg" target="_blank" rel="noreferrer">
            西子灣照片：Tze Chiang Hao（CC BY-SA 4.0）
          </a>
          <p>
            修改只保存在此瀏覽器，不會匯入私人帳號。登入後可在私人旅程協作、跨日拖曳及確認真實還款。
          </p>
          {legacy.length > 0 && <p>舊台南示範仍保存在這個瀏覽器。</p>}
          <div className="trip-actions">
            <Link className="text-button" to="/trips">
              開啟私人旅程
            </Link>
            {legacy.length > 0 && (
              <button type="button" className="text-button" onClick={downloadLegacy}>
                下載舊台南示範備份
              </button>
            )}
            <button
              className="text-button secondary-text-button"
              type="button"
              id="demo-reset-open"
              disabled={busy}
              onClick={() => setConfirmReset(true)}
            >
              重設虛構示範
            </button>
          </div>
        </details>
        {legacy.length > 0 && (
          <span className="workspace-status" role="status">
            舊台南示範可備份
          </span>
        )}
        {trip && (
          <label className="demo-member-control">
            體驗旅伴偏好
            <select value={member} onChange={(event) => setMember(event.target.value)}>
              {trip.members.map(({ uid, displayName, preference }) => (
                <option key={uid} value={uid}>
                  {displayName} · {preference}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {confirmReset && (
        <section className="trip-form-panel" aria-labelledby="demo-reset-title">
          <h2 id="demo-reset-title" tabIndex={-1}>
            重設這份虛構示範？
          </h2>
          <p>
            這會還原高雄示範並清除自訂示範旅程。舊台南備份、私人帳號與自訂訪客資料仍保留。
          </p>
          <div className="trip-actions">
            <button
              type="button"
              className="button button-danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  setTrip(await resetDemoTrip())
                  setError('')
                  setNotice('虛構示範已重設。')
                  setConfirmReset(false)
                  setView('itinerary')
                  setMember('demo-a')
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : '無法重設示範。')
                } finally {
                  setBusy(false)
                }
              }}
            >
              確認重設示範
            </button>
            <button
              type="button"
              className="button button-outlined"
              disabled={busy}
              onClick={() => {
                setConfirmReset(false)
                requestAnimationFrame(() => document.getElementById('demo-reset-open')?.focus())
              }}
            >
              取消重設
            </button>
          </div>
        </section>
      )}
      {error && (
        <div>
          <p className="notice notice-error" role="alert">
            {error}
          </p>
          <button
            className="button button-outlined"
            type="button"
            onClick={() => {
              setError('')
              setTrip(null)
              setAttempt((value) => value + 1)
            }}
          >
            重新讀取示範
          </button>
        </div>
      )}
      {notice && (
        <p className="workspace-status" role="status">
          {notice}
        </p>
      )}
      {busy && (
        <p className="workspace-status" role="status">
          正在儲存本機示範…
        </p>
      )}
      {!trip && !error && <p role="status">正在開啟本機虛構旅程…</p>}
      {trip && (
        <>
          <WorkspaceTabs
            label="示範工作區"
            views={['itinerary', 'places', 'finance']}
            selected={view}
            onSelect={setView}
          />
          {view === 'itinerary' && (
            <DemoSchedule
              key={trip.instanceId}
              trip={trip}
              member={member}
              busy={busy || confirmReset}
              commit={commit}
              refreshRescueTrip={refreshRescueTrip}
            />
          )}
          {view === 'places' && (
            <DemoPlaces trip={trip} member={member} busy={busy || confirmReset} commit={commit} />
          )}
        </>
      )}
      {trip && view === 'finance' && (
        <DemoFinance
          key={trip.instanceId}
          trip={trip}
          member={member}
          busy={busy || confirmReset}
          commit={commit}
        />
      )}
    </main>
  )
}
