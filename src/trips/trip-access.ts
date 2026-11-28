import { FirebaseError } from 'firebase/app'
import type { Firestore } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import type { TripMember } from './member-store'
import { observeMembership } from './member-store'
import type { Trip } from './trip-store'
import { observeTrip } from './trip-store'

type TripAccess =
  | { status: 'loading' }
  | { status: 'denied' }
  | { status: 'error' }
  | { status: 'ready'; trip: Trip; membership: TripMember; fresh: boolean }

export function useTripAccess(db: Firestore, tripId: string, uid: string) {
  const [access, setAccess] = useState<TripAccess>({ status: 'loading' })
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let listening = true
    let confirmedTrip: Trip | null = null
    let confirmedMember: TripMember | null = null
    let tripFresh = false
    let memberFresh = false

    function apply() {
      if (listening && confirmedTrip && confirmedMember) {
        setAccess({
          status: 'ready',
          trip: confirmedTrip,
          membership: confirmedMember,
          fresh: tripFresh && memberFresh,
        })
      }
    }

    function unsubscribe() {
      listening = false
      stopMember()
      stopTrip()
    }

    function stopReading(status: 'denied' | 'error') {
      if (!listening) return
      unsubscribe()
      confirmedTrip = null
      confirmedMember = null
      setAccess({ status })
    }

    function fail(error: unknown) {
      if (error instanceof FirebaseError && error.code === 'permission-denied')
        stopReading('denied')
      else stopReading('error')
    }

    const stopMember = observeMembership(
      db,
      tripId,
      uid,
      (member, fresh) => {
        if (!listening) return
        memberFresh = fresh
        if (fresh && member?.status !== 'active') return stopReading('denied')
        if (fresh) confirmedMember = member
        apply()
      },
      fail,
    )
    const stopTrip = observeTrip(
      db,
      tripId,
      (trip, fresh) => {
        if (!listening) return
        tripFresh = fresh
        if (fresh && !trip) return stopReading('denied')
        if (fresh) confirmedTrip = trip
        apply()
      },
      fail,
    )

    return unsubscribe
  }, [db, tripId, uid, reload])

  return {
    access,
    refresh: () => {
      setAccess({ status: 'loading' })
      setReload((count) => count + 1)
    },
  }
}
