import {
  collection,
  doc,
  getDocsFromServer,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'

export interface PlaceVote {
  placeId: string
  voterId: string
}

function voteId(placeId: string, uid: string) {
  return placeId + '~' + uid
}

export function listenVoteCounts(
  db: Firestore,
  tripId: string,
  read: (counts: Map<string, number>) => void,
  fail: () => void,
) {
  return onSnapshot(
    collection(db, 'trips', tripId, 'voteCounts'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      read(new Map(snapshot.docs.map((d) => [d.id, d.data().count as number])))
    },
    fail,
  )
}

export function listenOwnVotes(
  db: Firestore,
  tripId: string,
  uid: string,
  read: (placeIds: Set<string>) => void,
  fail: () => void,
) {
  const votes = query(collection(db, 'trips', tripId, 'votes'), where('voterId', '==', uid))
  return onSnapshot(
    votes,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      read(new Set(snapshot.docs.map((d) => d.data().placeId as string)))
    },
    fail,
  )
}

export async function readPlaceVotes(
  db: Firestore,
  tripId: string,
  candidateIds: readonly string[],
): Promise<PlaceVote[]> {
  const ids = [...new Set(candidateIds)]
  const choices = collection(db, 'trips', tripId, 'votes')
  const reads = []
  for (let start = 0; start < ids.length; start += 30) {
    reads.push(
      getDocsFromServer(query(choices, where('placeId', 'in', ids.slice(start, start + 30)))),
    )
  }
  const votes = await Promise.all(reads)
  return votes
    .flatMap((result) => result.docs)
    .map((data) => {
      const { placeId, voterId } = data.data()
      if (
        typeof placeId !== 'string' ||
        typeof voterId !== 'string' ||
        data.id !== voteId(placeId, voterId)
      ) {
        throw new Error('共用投票資料格式有誤。')
      }
      return { placeId, voterId }
    })
}

export async function setOwnVote(
  db: Firestore,
  tripId: string,
  { placeId, voterId, voted }: PlaceVote & { voted: boolean },
) {
  const root = doc(db, 'trips', tripId)
  const id = voteId(placeId, voterId)
  const choice = doc(root, 'votes', id)
  const summary = doc(root, 'voteCounts', placeId)
  await runTransaction(db, async (transaction) => {
    const current = await transaction.get(choice)
    if (current.exists() === voted) return
    const beforeCount = (await transaction.get(summary)).data()?.count ?? 0
    if (!Number.isSafeInteger(beforeCount) || (!voted && beforeCount < 1))
      throw new Error('共用票數目前無法更新。')
    const now = serverTimestamp()
    if (voted) transaction.set(choice, { placeId, voterId, createdAt: now })
    else transaction.delete(choice)
    transaction.set(summary, { count: beforeCount + (voted ? 1 : -1), updatedAt: now })
    transaction.update(doc(root, 'meta', 'scheduleInputs'), {
      revision: increment(1),
      updatedAt: now,
      mutation: { kind: 'vote', sourceId: id, operation: voted ? 'cast' : 'withdraw' },
    })
  })
}
