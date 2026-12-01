import { useEffect, useRef, useState } from 'react'
import type { Auth, User } from 'firebase/auth'
import { Link, Navigate } from 'react-router-dom'
import { useSession } from '../account/auth-session'
import { accessPath } from '../account/account-routes'
import { getFirebaseServices } from '../lib/firebase'
import { getTripFirestore } from '../lib/firestore'
import { tripDates } from '../trips/trip-calendar'
import { readGuestTrip } from './guest-store'
import { prepareGuestImport } from './guest-import'
import type { GuestImportPlan } from './guest-import'
import {
  beginGuestImport,
  finishGuestImport,
  listPendingGuestImports,
  readGuestImport,
  stageNextGuestImport,
} from './guest-import-store'
import type { GuestImportState, PendingGuestImportPage } from './guest-import-store'
import '../trips/trips.css'
import '../demo/demo.css'
import './guest-import.css'

function ImportPreview({ auth, user }: { auth: Auth; user: User }) {
  const db = getTripFirestore()
  const [local, setLocal] = useState<GuestImportPlan | null>(null)
  const [saved, setSaved] = useState<GuestImportState | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pausing, setPausing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState<PendingGuestImportPage | null>(null)
  const [listing, setListing] = useState(false)
  const selectedSource = useRef<string | null>(null)
  const listBusy = useRef(false)
  const alive = useRef(true)
  const stop = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      stop.current = true
    }
  }, [])
  useEffect(() => {
    let current = true
    queueMicrotask(() => {
      void (async () => {
        try {
          const source = readGuestTrip()
          const plan = source ? prepareGuestImport(source) : null
          if (current) setLocal(plan)
          const sourceId = selectedSource.current ?? plan?.sourceId
          const [existing, unfinished] = await Promise.all([
            sourceId ? readGuestImport(db, user.uid, sourceId) : Promise.resolve(null),
            listPendingGuestImports(db, user.uid),
          ])
          if (!current) return
          setSaved(existing)
          setPending(unfinished)
          setReady(true)
          setError('')
        } catch (reason) {
          if (current)
            setError(
              reason instanceof Error ? reason.message : '無法讀取匯入預覽，本機資料仍保留。',
            )
        }
      })()
    })
    return () => {
      current = false
    }
  }, [db, user.uid, attempt])

  function reload() {
    setReady(false)
    setError('')
    setConfirmed(false)
    setAttempt((value) => value + 1)
  }
  function checkAccount() {
    if (!alive.current || auth.currentUser?.uid !== user.uid)
      throw new Error('目前帳號已變更，匯入已停止，本機資料仍保留。')
  }
  async function resume(sourceId: string) {
    if (busy || listBusy.current) return
    listBusy.current = true
    setListing(true)
    setError('')
    try {
      checkAccount()
      const existing = await readGuestImport(db, user.uid, sourceId)
      checkAccount()
      if (!existing) throw new Error('這份匯入已無法讀取，請重新整理清單。')
      selectedSource.current = sourceId
      setSaved(existing)
      setConfirmed(false)
      setNotice('')
    } catch (reason) {
      if (alive.current) setError(reason instanceof Error ? reason.message : '無法讀取這份匯入。')
    } finally {
      listBusy.current = false
      if (alive.current) setListing(false)
    }
  }
  async function more() {
    if (!pending?.hasMore || listBusy.current || busy) return
    listBusy.current = true
    setListing(true)
    try {
      checkAccount()
      const next = await listPendingGuestImports(db, user.uid, pending.cursor)
      checkAccount()
      setPending({ ...next, rows: [...pending.rows, ...next.rows] })
    } catch {
      if (alive.current) setError('無法讀取下一頁匯入，請確認連線後再試。')
    } finally {
      listBusy.current = false
      if (alive.current) setListing(false)
    }
  }
  async function run() {
    if (!ready || (!local && !saved) || busy || listing || !confirmed) return
    if (!navigator.onLine) {
      setError('目前離線，這次操作尚未送出，本機資料仍保留。請恢復連線後重試。')
      return
    }
    stop.current = false
    setBusy(true)
    setPausing(false)
    setError('')
    setNotice('')
    let finished = false
    function acceptProgress(state: GuestImportState) {
      finished = state.status === 'complete'
      checkAccount()
      setSaved(state)
    }
    try {
      checkAccount()
      let state = saved ?? (await beginGuestImport(db, user, local!))
      acceptProgress(state)
      while (
        state.status === 'pending' &&
        (state.nextPlace < state.plan.places.length || state.nextDay < state.plan.days.length)
      ) {
        if (stop.current) return
        checkAccount()
        state = await stageNextGuestImport(db, user, state)
        acceptProgress(state)
      }
      if (stop.current) return
      checkAccount()
      state = await finishGuestImport(db, user, state)
      acceptProgress(state)
    } catch (reason) {
      if (alive.current)
        setError(
          reason instanceof Error && !('code' in reason)
            ? reason.message
            : '匯入尚未確認完成，已保存的進度可重新讀取。本機資料仍保留。',
        )
    } finally {
      if (alive.current) {
        setBusy(false)
        setPausing(false)
        if (stop.current && !finished) {
          setNotice('已暫停匯入，已確認的進度與本機資料都保留。')
          setConfirmed(false)
        }
      }
    }
  }
  const plan = saved?.plan ?? local
  const complete = saved?.status === 'complete'
  const total = (plan?.places.length ?? 0) + (plan?.days.length ?? 0) + 1
  const progress = complete ? total : (saved?.nextPlace ?? 0) + (saved?.nextDay ?? 0)
  const alternatives = pending?.rows.filter(({ sourceId }) => sourceId !== saved?.sourceId) ?? []
  return (
    <main id="main" className="container demo-page guest-import-page">
      <Link className="context-link" to="/guest">
        回到自己的本機旅程
      </Link>
      <p className="demo-eyebrow">從自己的規劃，接續到私人帳號</p>
      <h1>匯入自己的本機旅程</h1>
      <p>
        匯入到目前登入的帳號 · <strong>{user.email ?? user.displayName ?? '目前帳號'}</strong>
      </p>
      <p className="notice">確認前請核對內容與帳號。完成後可邀請真正的旅伴，本機原稿也會保留。</p>
      {!ready && !error && <p role="status">正在核對本機內容與伺服器進度…</p>}
      {error && (
        <div className="notice notice-error">
          <p role="alert">{error}</p>
          <button className="text-button" type="button" disabled={busy} onClick={reload}>
            重新讀取匯入進度
          </button>
        </div>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {ready && !plan && (
        <section className="guest-import-preview">
          <h2>此分頁還沒有自己的本機旅程</h2>
          <p>虛構示範不會被當成自己的資料匯入。先建立本機旅程，再帶著自己的安排回來。</p>
          <Link className="button button-primary" to="/guest">
            建立自己的本機旅程
          </Link>
        </section>
      )}
      {plan && (
        <section className="guest-import-preview" aria-label="匯入內容預覽">
          <div>
            <h2>{plan.settings.name}</h2>
            <p>
              {plan.settings.destination} ·{' '}
              {tripDates(plan.settings.startDay, plan.settings.endDay)
                .map(({ iso }) => iso)
                .join('、')}{' '}
              · {plan.settings.timeZone}
            </p>
            {plan.settings.description && <p>{plan.settings.description}</p>}
          </div>
          {saved &&
            local &&
            (saved.sourceId !== local.sourceId ||
              saved.sourceRevision !== local.sourceRevision) && (
              <p className="notice">
                {saved.sourceId !== local.sourceId
                  ? '這次接續另一份已保存的旅程，此分頁的本機旅程不會被替換。'
                  : '這次會接續已保存的匯入內容。本機後續更動仍保留，請先核對下方預覽，再決定是否繼續。'}
              </p>
            )}
          <p>本機偏好與救援歷史不會匯入，私人旅程只先加入目前帳號。</p>
          <div className="guest-import-columns">
            <section>
              <h3>自己的收藏 · {plan.places.length} 個</h3>
              {!plan.places.length && <p>目前沒有收藏，仍可匯入旅程設定與日程。</p>}
              <ul className="guest-import-list">
                {plan.places.map(({ id, value, mustVisit }) => (
                  <li key={id}>
                    <strong>{value.name}</strong>
                    <p>
                      {value.stayMinutes} 分鐘{mustVisit && ' · 必去'} ·{' '}
                      {value.location ? '有本人提供的座標' : '位置待補'}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3>每日安排 · {plan.days.length} 天</h3>
              <ul className="guest-import-list">
                {plan.days.map(({ day, draft }) => (
                  <li key={day}>
                    <strong>{tripDates(day, day)[0].label}</strong>
                    <p>{draft.items.length} 項安排</p>
                    <p>
                      {draft.items.map(({ name }) => name).join('、') ||
                        '尚未安排行程，可於匯入後繼續規劃。'}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          {saved && (
            <div className="guest-import-progress">
              <label htmlFor="guest-import-progress">
                已保存 {saved.nextPlace}／{plan.places.length} 收藏、{saved.nextDay}／
                {plan.days.length} 日程
              </label>
              <progress id="guest-import-progress" value={progress} max={total} />
              <p>全部內容保存後才發布，未完成的旅程不會出現在正式清單。</p>
            </div>
          )}
          {complete ? (
            <div className="notice notice-success">
              <p role="status">已匯入私人帳號。</p>
              <p>再次開啟會接續同一旅程。本機後續更動不會自動同步，可到私人旅程繼續調整。</p>
              <Link className="button button-primary" to={'/trips/' + saved.tripId}>
                開啟私人旅程
              </Link>
            </div>
          ) : (
            <div className="form-stack">
              <label className="guest-import-confirm">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={!ready || busy}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                確認以此帳號建立私人旅程
              </label>
              <div className="trip-actions">
                <button
                  type="button"
                  className="button button-primary"
                  disabled={!ready || !confirmed || busy}
                  onClick={() => void run()}
                >
                  {busy ? '正在匯入…' : saved ? '繼續匯入私人帳號' : '確認匯入私人帳號'}
                </button>
                {busy ? (
                  <button
                    type="button"
                    className="button button-outlined"
                    disabled={pausing}
                    onClick={() => {
                      stop.current = true
                      setPausing(true)
                    }}
                  >
                    {pausing ? '正在保留進度…' : '暫停匯入'}
                  </button>
                ) : (
                  <Link className="button button-outlined" to="/guest">
                    取消並保留本機旅程
                  </Link>
                )}
              </div>
            </div>
          )}
        </section>
      )}
      {ready && alternatives.length > 0 && (
        <section className="guest-import-preview" aria-label="未完成的匯入">
          <h2>接續先前保存的規劃</h2>
          <p>這些匯入只對目前帳號可見。重新核對內容後，可從已確認的進度接續。</p>
          <ul className="guest-import-list">
            {alternatives.map((entry) => (
              <li key={entry.sourceId}>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy || listing}
                  onClick={() => void resume(entry.sourceId)}
                >
                  接續「{entry.name}」
                </button>
              </li>
            ))}
          </ul>
          {pending?.hasMore && (
            <button
              type="button"
              className="button button-outlined"
              disabled={busy || listing}
              onClick={() => void more()}
            >
              載入更多未完成匯入
            </button>
          )}
        </section>
      )}
      {listing && <p role="status">正在讀取已保存的匯入…</p>}
    </main>
  )
}

function ImportSession({ auth }: { auth: Auth }) {
  const { session } = useSession(auth)
  if (session.status === 'loading')
    return (
      <main id="main" className="container simple-page">
        <p role="status">正在確認登入帳號…</p>
      </main>
    )
  if (session.status === 'error')
    return (
      <main id="main" className="container simple-page">
        <h1>無法確認登入帳號</h1>
        <p role="alert">請檢查連線後重新整理，本機旅程仍保留。</p>
        <Link to="/guest">回到自己的本機旅程</Link>
      </main>
    )
  const user = session.user
  if (!user) return <Navigate to={accessPath('login', '/guest/import')} replace />
  if (!user.emailVerified)
    return <Navigate to={accessPath('verify-email', '/guest/import')} replace />
  return <ImportPreview key={user.uid} auth={auth} user={user} />
}

export default function GuestImportWorkspace() {
  try {
    return <ImportSession auth={getFirebaseServices().auth} />
  } catch {
    return (
      <main id="main" className="container simple-page">
        <h1>帳號匯入服務暫時無法使用</h1>
        <p role="alert">本機旅程仍保留，請稍後重試。</p>
        <Link to="/guest">回到自己的本機旅程</Link>
      </main>
    )
  }
}
