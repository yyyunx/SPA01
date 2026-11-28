import type { Firestore } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { setMustVisit } from './place-store'
import { listenOwnVotes, listenVoteCounts, setOwnVote } from './vote-store'

export function usePlacePreferences(
  db: Firestore,
  tripId: string,
  uid: string,
  canVote: boolean,
) {
  const [counts, setCounts] = useState<Map<string, number> | null>(null)
  const [ownVotes, setOwnVotes] = useState<Set<string> | null>(null)
  const [votesError, setVotesError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(
    () =>
      listenVoteCounts(
        db,
        tripId,
        (value) => {
          setCounts(value)
          setVotesError('')
        },
        () => {
          setCounts(null)
          setVotesError('無法讀取共用票數。')
        },
      ),
    [db, tripId, retry],
  )

  useEffect(() => {
    if (!canVote) return
    return listenOwnVotes(db, tripId, uid, setOwnVotes, () => {
      setOwnVotes(null)
      setActionError('無法讀取你的投票狀態。請確認旅程權限與網路連線。')
    })
  }, [canVote, db, tripId, uid, retry])

  async function apply(change: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setActionError('')
    try {
      await change()
    } catch {
      setActionError('無法更新景點偏好，請確認旅程權限與網路連線。')
    } finally {
      setBusy(false)
    }
  }

  return {
    counts,
    ownVotes: canVote ? ownVotes : null,
    busy,
    votesError,
    actionError,
    refresh: () => {
      setVotesError('')
      setActionError('')
      setRetry((count) => count + 1)
    },
    voteFor: (placeId: string, voted: boolean) =>
      apply(() => setOwnVote(db, tripId, { placeId, voterId: uid, voted })),
    requirePlace: (placeId: string, required: boolean) =>
      apply(() => setMustVisit(db, tripId, placeId, required)),
  }
}
