import { lazy, Suspense, useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { ArrowLeft, ArrowRight, CalendarDays, MapPin, Plus, Route } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { accessPath } from '../account/account-routes'
import { useSession } from '../account/auth-session'
import { getFirebaseServices } from '../lib/firebase'
import { getTripFirestore } from '../lib/firestore'
import { ItineraryPanel } from '../scheduling/ItineraryPanel'
import { useTripDays } from '../scheduling/use-trip-days'
import { InvitePanel } from './InvitePanel'
import { MemberPanel } from './MemberPanel'
import { archiveTrip, changeMember, memberRoleName } from './member-store'
import type { TripMember } from './member-store'
import { TripForm, emptyTripDraft } from './TripForm'
import { useTripAccess } from './trip-access'
import { tripDates } from './trip-calendar'
import type { TripDraft } from './trip-calendar'
import { createTrip, getTrip, newTripId, observeTripList, updateTrip } from './trip-store'
import type { Trip } from './trip-store'
import './trips.css'

const PlacesPanel = lazy(() => import('../places/PlacesPanel'))
const FinancePanel = lazy(() => import('../finance/FinancePanel'))
const ItinerarySharePanel = lazy(() => import('../sharing/ItinerarySharePanel'))

type Resource<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: T }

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
  const [state, setState] = useState<Resource<Trip[]>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [draftId, setDraftId] = useState<string | null>(null)

  useEffect(
    () =>
      observeTripList(
        db,
        uid,
        () => setState({ status: 'loading' }),
        (value) => setState({ status: 'ready', value }),
        () => setState({ status: 'error' }),
      ),
    [db, uid, attempt],
  )

  return (
    <main id="main" className="container trip-page">
      <div className="trip-heading">
        <div>
          <h1>我的旅程</h1>
          <Link className="context-link" to="/profile">
            個人資料
          </Link>
          <Link className="context-link" to="/guest/import">
            匯入本機旅程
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
              <button
                className="button button-outlined"
                type="button"
                onClick={() => {
                  setState({ status: 'loading' })
                  setAttempt((current) => current + 1)
                }}
              >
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
                        {trip.status === 'archived' && (
                          <span className="trip-status">已封存</span>
                        )}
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
  const { access, refresh } = useTripAccess(db, id, uid)
  const denied = access.status === 'denied'

  useEffect(() => {
    if (denied) document.getElementById('trip-access-denied')?.focus()
  }, [denied])

  return (
    <main id="main" className="container trip-page">
      <Link className="trip-return" to="/trips">
        <ArrowLeft size={17} aria-hidden="true" /> 所有旅程
      </Link>
      {access.status === 'loading' && <p role="status">正在讀取旅行日期…</p>}
      {access.status === 'denied' && (
        <section className="trip-empty">
          <h1 id="trip-access-denied" tabIndex={-1}>
            旅程存取已結束
          </h1>
          <p>請聯絡旅程擁有者確認存取權限。</p>
        </section>
      )}
      {access.status === 'error' && (
        <section className="trip-empty">
          <h1>無法開啟旅程</h1>
          <p role="alert">請確認連線後重試。</p>
          <button className="button button-outlined" type="button" onClick={refresh}>
            重新載入
          </button>
        </section>
      )}
      {access.status === 'ready' && (
        <TripContent trip={access.trip} member={access.membership} fresh={access.fresh} />
      )}
    </main>
  )
}

function TripContent({
  trip,
  member,
  fresh,
}: {
  trip: Trip
  member: TripMember
  fresh: boolean
}) {
  const db = getTripFirestore()
  const navigate = useNavigate()
  const [editing, setEditing] = useState<Trip | null>(null)
  const schedule = useTripDays(db, trip.id, trip.timeZone)
  const [panel, setPanel] = useState<'invite' | 'members' | 'share' | null>(null)
  const [confirm, setConfirm] = useState<'archive' | 'leave' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('')
  const [view, setView] = useState<'itinerary' | 'places' | 'finance'>('itinerary')
  const [saved, setSaved] = useState(false)
  const archived = trip.status === 'archived'
  const isOwner = member.role === 'owner'
  const manage = !archived && isOwner && fresh
  const draft = !archived && isOwner ? editing : null
  const dates = tripDates(trip.startDay, trip.endDay)
  const date = dates.find((item) => item.iso === selected) ?? dates[0]
  const day = trip.startDay + dates.indexOf(date)

  useEffect(() => {
    document.getElementById('trip-title')?.focus()
  }, [])

  function closePanel(buttonId: string) {
    setPanel(null)
    requestAnimationFrame(() => document.getElementById(buttonId)?.focus())
  }

  async function finishMembershipAction() {
    if (!confirm || !fresh || archived) return
    setBusy(true)
    setError('')
    try {
      if (confirm === 'archive') await archiveTrip(db, trip.id)
      else {
        await changeMember(db, trip.id, member.uid, { operation: 'leave' })
        navigate('/trips', { replace: true })
      }
      setConfirm(null)
    } catch {
      setError('無法完成操作，請確認旅程權限與網路連線。')
    } finally {
      setBusy(false)
    }
  }

  return (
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
          <div className="trip-actions">
            <span className="trip-status" aria-label="目前角色">
              {memberRoleName[member.role]}
            </span>
            {archived && (
              <span className="trip-status" role="status">
                旅程已封存
              </span>
            )}
          </div>
          {trip.description && <p className="trip-description">{trip.description}</p>}
          {!draft && !panel && !confirm && (
            <div className="trip-actions">
              {manage && (
                <>
                  <button
                    id="edit-trip-button"
                    className="button button-outlined"
                    type="button"
                    onClick={() => {
                      setSaved(false)
                      setEditing(trip)
                    }}
                  >
                    編輯旅程
                  </button>
                  <button
                    id="open-trip-invite"
                    className="button button-primary"
                    type="button"
                    onClick={() => setPanel('invite')}
                  >
                    邀請旅伴
                  </button>
                </>
              )}
              {fresh && (
                <button
                  id="open-itinerary-share"
                  className="button button-outlined"
                  type="button"
                  onClick={() => setPanel('share')}
                >
                  分享行程
                </button>
              )}
              {fresh && (
                <button
                  id="open-trip-members"
                  className="button button-outlined"
                  type="button"
                  onClick={() => setPanel('members')}
                >
                  {manage ? '管理成員' : '查看成員'}
                </button>
              )}
              {fresh && !archived && (
                <button
                  id="trip-membership-action"
                  className="text-button"
                  type="button"
                  onClick={() => setConfirm(isOwner ? 'archive' : 'leave')}
                >
                  {isOwner ? '封存旅程' : '退出旅程'}
                </button>
              )}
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
      {!fresh && (
        <p className="notice" role="status">
          等待重新確認旅程權限，連線後即可繼續操作。
        </p>
      )}
      {panel === 'invite' && !archived && isOwner && (
        <InvitePanel
          tripId={trip.id}
          canWrite={manage}
          onClose={() => closePanel('open-trip-invite')}
        />
      )}
      {panel === 'members' && (
        <MemberPanel
          tripId={trip.id}
          canManage={manage}
          onClose={() => closePanel('open-trip-members')}
        />
      )}
      {panel === 'share' && (
        <Suspense fallback={<p role="status">正在開啟行程分享…</p>}>
          <ItinerarySharePanel
            trip={trip}
            uid={member.uid}
            currentDay={day}
            workspace={schedule}
            fresh={fresh}
            onClose={() => closePanel('open-itinerary-share')}
          />
        </Suspense>
      )}
      {confirm && !archived && (
        <section className="trip-form-panel" aria-labelledby="trip-confirm-title">
          <h2 id="trip-confirm-title">
            {confirm === 'archive' ? '封存這趟旅程？' : '退出這趟旅程？'}
          </h2>
          <p>
            {confirm === 'archive'
              ? '已加入的成員仍可查看旅程，封存後旅程將鎖定。'
              : '退出後，你將失去旅程存取權。'}
          </p>
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
          <div className="trip-actions">
            <button
              className="button button-danger"
              type="button"
              disabled={busy || !fresh}
              onClick={() => void finishMembershipAction()}
            >
              {confirm === 'archive' ? '確認封存' : '確認退出'}
            </button>
            <button
              className="button button-outlined"
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirm(null)
                setError('')
                requestAnimationFrame(() =>
                  document.getElementById('trip-membership-action')?.focus(),
                )
              }}
            >
              取消
            </button>
          </div>
        </section>
      )}
      {!draft && (
        <nav className="trip-actions trip-views" aria-label="旅程工作區">
          <button
            className="button button-outlined"
            type="button"
            aria-pressed={view === 'itinerary'}
            onClick={() => setView('itinerary')}
          >
            每日行程
          </button>
          <button
            className="button button-outlined"
            type="button"
            aria-pressed={view === 'places'}
            onClick={() => setView('places')}
          >
            景點收藏
          </button>
          {member.role !== 'viewer' && (
            <button
              className="button button-outlined"
              type="button"
              aria-pressed={view === 'finance'}
              onClick={() => setView('finance')}
            >
              旅費分帳
            </button>
          )}
        </nav>
      )}
      {draft ? (
        <TripForm
          title="編輯旅程設定"
          initial={toDraft(draft)}
          canSave={fresh}
          onCancel={() => {
            setEditing(null)
            requestAnimationFrame(() => document.getElementById('edit-trip-button')?.focus())
          }}
          onReload={async () => {
            const latest = await getTrip(db, trip.id)
            if (!latest || latest.status !== 'active') throw new Error('找不到可編輯的新版旅程。')
            setEditing(latest)
            return toDraft(latest)
          }}
          onSave={async (value) => {
            await updateTrip(db, draft, value)
            setEditing(null)
            setSaved(true)
          }}
        />
      ) : view === 'finance' ? (
        member.role === 'viewer' ? (
          <p className="notice">目前無權查看帳務。</p>
        ) : (
          <Suspense fallback={<p role="status">正在開啟旅費分帳…</p>}>
            <FinancePanel
              key={trip.id}
              tripId={trip.id}
              viewerId={member.uid}
              timeZone={trip.timeZone}
              isOwner={isOwner}
              canWrite={fresh && !archived}
            />
          </Suspense>
        )
      ) : view === 'places' ? (
        <Suspense fallback={<p role="status">正在開啟景點收藏…</p>}>
          <PlacesPanel
            tripId={trip.id}
            uid={member.uid}
            canWrite={fresh && !archived && member.role !== 'viewer'}
            canMarkMustVisit={manage}
            scheduledIds={schedule.scheduledIds}
          />
        </Suspense>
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
          <ItineraryPanel
            key={day}
            tripId={trip.id}
            viewerId={member.uid}
            day={day}
            dateLabel={date.label}
            dates={dates.map((entry, index) => ({
              day: trip.startDay + index,
              label: entry.label,
            }))}
            timeZone={trip.timeZone}
            canEdit={!archived && member.role !== 'viewer'}
            fresh={fresh}
            workspace={schedule}
          />
        </section>
      )}
    </>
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
