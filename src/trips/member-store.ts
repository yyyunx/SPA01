import {
  collection,
  arrayRemove,
  doc,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import type { InviteRole } from './invite-store'
import { inviteRoleName } from './invite-store'

export type MemberRole = 'owner' | InviteRole
export type MemberStatus = 'active' | 'removed' | 'left'
export interface TripMember {
  uid: string
  role: MemberRole
  status: MemberStatus
  displayName: string
  photoUrl: string
  joinedAt: Timestamp
}

export const memberRoleName: Record<MemberRole, string> = { owner: '擁有者', ...inviteRoleName }

export type MemberChange =
  { operation: 'role'; role: InviteRole } | { operation: 'remove' | 'leave' }

function parseMember(uid: string, data: DocumentData): TripMember {
  const { role, status, displayName, photoUrl, joinedAt } = data
  if (
    data.uid !== uid ||
    (role !== 'owner' && role !== 'editor' && role !== 'viewer') ||
    (status !== 'active' && status !== 'removed' && status !== 'left') ||
    typeof displayName !== 'string' ||
    typeof photoUrl !== 'string' ||
    !(joinedAt instanceof Timestamp)
  )
    throw new Error('成員資料格式有誤。')

  return { uid, role, status, displayName, photoUrl, joinedAt }
}

export function observeMembership(
  db: Firestore,
  tripId: string,
  uid: string,
  read: (member: TripMember | null, fresh: boolean) => void,
  fail: (error: unknown) => void,
) {
  return onSnapshot(
    doc(db, 'trips', tripId, 'tripMembers', uid),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)
        return read(null, false)
      try {
        read(snapshot.exists() ? parseMember(uid, snapshot.data()) : null, true)
      } catch (error) {
        fail(error)
      }
    },
    fail,
  )
}

export function observeRoster(
  db: Firestore,
  tripId: string,
  read: (members: TripMember[]) => void,
  fail: (error: unknown) => void,
) {
  const members = query(
    collection(db, 'trips', tripId, 'tripMembers'),
    where('status', '==', 'active'),
  )
  return onSnapshot(
    members,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      try {
        read(
          snapshot.docs
            .map((member) => parseMember(member.id, member.data()))
            .sort(
              (left, right) =>
                Number(right.role === 'owner') - Number(left.role === 'owner') ||
                left.joinedAt.toMillis() - right.joinedAt.toMillis() ||
                left.uid.localeCompare(right.uid),
            ),
        )
      } catch (error) {
        fail(error)
      }
    },
    fail,
  )
}

export async function changeMember(
  db: Firestore,
  tripId: string,
  uid: string,
  change: MemberChange,
) {
  const root = doc(db, 'trips', tripId)
  const reference = doc(root, 'tripMembers', uid)
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (!snapshot.exists()) throw new Error('找不到旅伴。')
    const member = parseMember(uid, snapshot.data())
    if (member.status !== 'active') throw new Error('這位旅伴已離開。')
    const financeRoster =
      change.operation === 'role'
        ? null
        : await transaction.get(doc(root, 'meta', 'financeRoster'))

    const now = serverTimestamp()
    if (change.operation === 'role') {
      if (member.role === change.role) return
      transaction.update(reference, { role: change.role, updatedAt: now })
    } else {
      transaction.update(reference, {
        status: change.operation === 'leave' ? 'left' : 'removed',
        updatedAt: now,
      })
      if (financeRoster?.exists() && financeRoster.data().activeIds.includes(uid))
        transaction.set(
          financeRoster.ref,
          { activeIds: arrayRemove(uid), sourceId: uid, updatedAt: now },
          { merge: true },
        )
    }

    transaction.update(doc(root, 'meta', 'scheduleInputs'), {
      revision: increment(1),
      updatedAt: now,
      mutation: { kind: 'membership', sourceId: uid, operation: change.operation },
    })
  })
}

export async function archiveTrip(db: Firestore, tripId: string) {
  const root = doc(db, 'trips', tripId)
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(root)
    if (!snapshot.exists()) throw new Error('找不到旅程。')
    if (snapshot.data().status === 'archived') return

    const now = serverTimestamp()
    transaction.update(root, { status: 'archived', archivedAt: now, updatedAt: now })
    transaction.update(doc(root, 'meta', 'scheduleInputs'), {
      revision: increment(1),
      updatedAt: now,
      mutation: { kind: 'trip-settings', sourceId: tripId, operation: 'archive' },
    })
  })
}
