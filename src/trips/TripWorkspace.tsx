import { useCallback, useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { ArrowLeft, ArrowRight, CalendarDays, MapPin, Plus, Route } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { accessPath } from '../account/account-routes'
import { useSession } from '../account/auth-session'
import { getFirebaseServices } from '../lib/firebase'
import { getTripFirestore } from '../lib/firestore'
import { InvitePanel } from './InvitePanel'
import { TripForm, emptyTripDraft } from './TripForm'
import { tripDates } from './trip-calendar'
import type { TripDraft } from './trip-calendar'
import { createTrip, getTrip, listTrips, newTripId, updateTrip } from './trip-store'
import type { Trip } from './trip-store'
import './trips.css'

type Resource<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: T }

function useTripResource<T>(load: () => Promise<T>) {
  const [state, setState] = useState<Resource<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    void load()
      .then((value) => {
        if (active) setState({ status: 'ready', value })
      })
      .catch(() => {
        if (active) setState({ status: 'error' })
      })
    return () => {
      active = false
    }
  }, [load, attempt])

  return {
    state,
    replace: (value: T) => setState({ status: 'ready', value }),
    refresh: () => {
      setState({ status: 'loading' })
      setAttempt((current) => current + 1)
    },
  }
}

function TripCover({ url }: { url: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="trip-cover" aria-hidden="true">
      {url && !failed ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <Route size={56} strokeWidth={1.25} />
      )}
    </div>
  )
}

function tripDateRange(trip: Trip) {
  const dates = tripDates(trip.startDay, trip.endDay)
  return dates.length === 1 ? dates[0].iso : dates[0].iso + ' 至 ' + dates[dates.length - 1].iso
}

function toDraft(trip: Trip): TripDraft {
  const dates = tripDates(trip.startDay, trip.endDay)
  return {
    name: trip.name,
    destination: trip.destination,
    startDate: dates[0].iso,
    endDate: dates[dates.length - 1].iso,
    timeZone: trip.timeZone,
    coverUrl: trip.coverUrl,
    description: trip.description,
  }
}

function TripList({ user }: { user: User }) {
  const { uid } = user
  const db = getTripFirestore()
  const navigate = useNavigate()
  const load = useCallback(() => listTrips(db, uid), [db, uid])
  const { state, refresh } = useTripResource(load)
  const [draftId, setDraftId] = useState<string | null>(null)

  return (
    <main id="main" className="container trip-page">
      <div className="trip-heading">
        <div>
          <h1>我的旅程</h1>
          <Link className="context-link" to="/profile">
            個人資料
          </Link>
        </div>
        {!draftId && (
          <button
            id="new-trip-button"
            className="button button-primary"
            type="button"
            onClick={() => setDraftId(newTripId(db))}
          >
            <Plus size={19} aria-hidden="true" /> 建立旅程
          </button>
        )}
      </div>
      {draftId ? (
        <TripForm
          initial={emptyTripDraft}
          title="建立私人旅程"
          onCancel={() => {
            setDraftId(null)
            refresh()
            requestAnimationFrame(() => document.getElementById('new-trip-button')?.focus())
          }}
          onSave={async (value) => {
            await createTrip(db, user, draftId, value)
            navigate('/trips/' + draftId)
          }}
        />
      ) : (
        <>
          {state.status === 'loading' && <p role="status">正在讀取私人旅程…</p>}
          {state.status === 'error' && (
            <div className="trip-empty">
              <p className="notice notice-error" role="alert">
                無法讀取旅程，請確認網路連線。
              </p>
              <button className="button button-outlined" type="button" onClick={refresh}>
                重新載入
              </button>
            </div>
          )}
          {state.status === 'ready' &&
            (state.value.length === 0 ? (
              <section className="trip-empty">
                <CalendarDays size={28} aria-hidden="true" />
                <h2>還沒有旅程</h2>
                <p>建立一趟旅程，先決定目的地與旅行日期。</p>
              </section>
            ) : (
              <ul className="trip-grid" aria-label="私人旅程清單">
                {state.value.map((trip) => (
                  <li key={trip.id}>
                    <Link className="trip-card" to={'/trips/' + trip.id}>
                      <TripCover url={trip.coverUrl} key={trip.coverUrl} />
                      <div className="trip-card-content">
                        <p>
                          <MapPin size={15} aria-hidden="true" /> {trip.destination}
                        </p>
                        <h2>{trip.name}</h2>
                        <p>
                          <CalendarDays size={15} aria-hidden="true" /> {tripDateRange(trip)}
                        </p>
                        <span className="trip-card-open">
                          開啟旅程 <ArrowRight size={15} aria-hidden="true" />
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ))}
        </>
      )}
    </main>
  )
}

function TripDetails({ id, uid }: { id: string; uid: string }) {
  const db = getTripFirestore()
  const load = useCallback(() => getTrip(db, id), [db, id])
  const { state, refresh, replace } = useTripResource(load)
  const [editing, setEditing] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [selected, setSelected] = useState('')
  const [saved, setSaved] = useState(false)
  const trip = state.status === 'ready' ? state.value : null
  const dates = trip ? tripDates(trip.startDay, trip.endDay) : []
  const date = dates.find((item) => item.iso === selected) ?? dates[0]
  const title = trip?.name
  useEffect(() => {
    if (title && !editing) document.getElementById('trip-title')?.focus()
  }, [title, editing])

  return (
    <main id="main" className="container trip-page">
      <Link className="trip-return" to="/trips">
        <ArrowLeft size={17} aria-hidden="true" /> 所有旅程
      </Link>
      {state.status === 'loading' && <p role="status">正在讀取旅行日期…</p>}
      {!trip && state.status !== 'loading' && (
        <section className="trip-empty">
          <h1>無法開啟旅程</h1>
          <p role="alert">請確認連線及旅程存取權限。</p>
          <button className="button button-outlined" type="button" onClick={refresh}>
            重新載入
          </button>
        </section>
      )}
      {trip && (
        <>
          <section className="trip-banner" aria-labelledby="trip-title">
            <div className="trip-banner-content">
              <p className="trip-location">
                <MapPin size={17} aria-hidden="true" /> {trip.destination}
              </p>
              <h1 id="trip-title" tabIndex={-1}>
                {trip.name}
              </h1>
              <p>
                {tripDateRange(trip)} <span className="trip-zone">{trip.timeZone}</span>
              </p>
              {trip.description && <p className="trip-description">{trip.description}</p>}
              {!editing && !inviteOpen && trip.ownerId === uid && (
                <div className="trip-actions">
                  <button
                    id="edit-trip-button"
                    className="button button-outlined"
                    type="button"
                    onClick={() => {
                      setSaved(false)
                      setEditing(true)
                    }}
                  >
                    編輯旅程
                  </button>
                  <button
                    id="open-trip-invite"
                    className="button button-primary"
                    type="button"
                    onClick={() => setInviteOpen(true)}
                  >
                    邀請旅伴
                  </button>
                </div>
              )}
            </div>
            <TripCover url={trip.coverUrl} key={trip.coverUrl} />
          </section>
          {saved && (
            <p className="notice notice-success" role="status">
              旅程已更新。
            </p>
          )}
          {inviteOpen && trip.ownerId === uid && (
            <InvitePanel
              tripId={trip.id}
              onClose={() => {
                setInviteOpen(false)
                requestAnimationFrame(() => document.getElementById('open-trip-invite')?.focus())
              }}
            />
          )}
          {editing ? (
            <TripForm
              title="編輯旅程設定"
              initial={toDraft(trip)}
              onCancel={() => {
                setEditing(false)
                requestAnimationFrame(() => document.getElementById('edit-trip-button')?.focus())
              }}
              onReload={async () => {
                const latest = await load()
                if (!latest) throw new Error('找不到新版旅程。')
                replace(latest)
                return toDraft(latest)
              }}
              onSave={async (value) => {
                await updateTrip(db, trip, value)
                setEditing(false)
                setSaved(true)
                refresh()
              }}
            />
          ) : (
            <section className="trip-daily" aria-label="旅行日期">
              <div className="trip-date-buttons" aria-label="切換日期">
                {dates.map((item) => (
                  <button
                    className="button button-outlined"
                    key={item.iso}
                    type="button"
                    aria-pressed={item.iso === date.iso}
                    onClick={() => setSelected(item.iso)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="trip-empty trip-day">
                <CalendarDays size={24} aria-hidden="true" />
                <h2>{date.label}的行程</h2>
                <p>這天還沒有行程項目。</p>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  )
}

function WorkspaceSession({ services }: { services: ReturnType<typeof getFirebaseServices> }) {
  const { session } = useSession(services.auth)
  const current = useLocation()
  const { tripId } = useParams()
  const next = current.pathname + current.search + current.hash
  if (session.status === 'error') {
    return (
      <main id="main" className="container simple-page">
        <p role="alert">無法確認登入狀態，請重新整理。</p>
      </main>
    )
  }
  if (session.status === 'loading') {
    return (
      <main id="main" className="container simple-page">
        <p role="status">正在確認登入狀態…</p>
      </main>
    )
  }
  if (!session.user) return <Navigate to={accessPath('login', next)} replace />
  if (!session.user.emailVerified)
    return <Navigate to={accessPath('verify-email', next)} replace />

  const uid = session.user.uid
  return tripId ? (
    <TripDetails key={uid + ':' + tripId} id={tripId} uid={uid} />
  ) : (
    <TripList key={uid} user={session.user} />
  )
}

export default function TripWorkspace() {
  let services: ReturnType<typeof getFirebaseServices>
  try {
    services = getFirebaseServices()
  } catch {
    return (
      <main id="main" className="container simple-page">
        <h1>旅程服務暫時無法使用</h1>
      </main>
    )
  }
  return <WorkspaceSession services={services} />
}
