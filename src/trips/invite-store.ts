import { FirebaseError } from 'firebase/app'
import type { User } from 'firebase/auth'
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  increment,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import { readMemberSummary } from '../account/profile-store'
import { decodeTrip, getTrip } from './trip-store'

export type InviteRole = 'editor' | 'viewer'
export type InviteState = 'available' | 'expired' | 'used' | 'revoked'

export interface Invitation {
  token: string
  role: InviteRole
  state: InviteState
  expiresAt: Date
}

const inviteLifetimeMilliseconds = 7 * 24 * 60 * 60 * 1000
export const inviteRoleName: Record<InviteRole, string> = { editor: '編輯者', viewer: '檢視者' }
export const inviteRoleDescription: Record<InviteRole, string> = {
  editor: '可編排行程、新增景點、投票及使用分帳。邀請及成員管理由擁有者處理。',
  viewer: '可查看行程、景點與共用票數。編排、投票及帳務功能僅供有編輯權限的成員使用。',
}
export const inviteStateName: Record<InviteState, string> = {
  available: '可使用',
  expired: '邀請已過期',
  revoked: '邀請已撤銷',
  used: '邀請已使用',
}

export class InviteUnavailableError extends Error {}

function denied(error: unknown) {
  return error instanceof FirebaseError && error.code === 'permission-denied'
}

function unavailableInvitation() {
  return new InviteUnavailableError('邀請無法使用，旅程可能已封存或連結不正確。')
}

function parseInvitation(token: string, data: DocumentData): Invitation {
  const { role, state, createdAt } = data
  if (
    (role !== 'editor' && role !== 'viewer') ||
    (state !== 'available' && state !== 'used' && state !== 'revoked') ||
    !(createdAt instanceof Timestamp)
  )
    throw new InviteUnavailableError('邀請資料無效。')

  const expiresAt = new Date(createdAt.toMillis() + inviteLifetimeMilliseconds)
  return {
    token,
    role,
    state: state === 'available' && expiresAt.getTime() <= Date.now() ? 'expired' : state,
    expiresAt,
  }
}

export function invitationUrl(tripId: string, token: string) {
  return new URL('/invite/' + encodeURIComponent(tripId) + '/' + token, window.location.origin)
    .href
}

export async function listInvitations(db: Firestore, tripId: string): Promise<Invitation[]> {
  const snapshots = await getDocsFromServer(
    query(collection(db, 'trips', tripId, 'invites'), orderBy('createdAt', 'desc')),
  )
  return snapshots.docs.map((snapshot) => parseInvitation(snapshot.id, snapshot.data()))
}

export async function getInvitation(db: Firestore, tripId: string, token: string) {
  if (!/^[a-f0-9]{48}$/u.test(token)) return null
  try {
    const snapshot = await getDocFromServer(doc(db, 'trips', tripId, 'invites', token))
    return snapshot.exists() ? parseInvitation(token, snapshot.data()) : null
  } catch (error) {
    if (denied(error)) throw unavailableInvitation()
    throw error
  }
}

async function getInvitationPreview(db: Firestore, tripId: string, token: string) {
  const snapshot = await getDocFromServer(doc(db, 'trips', tripId, 'invitePreviews', token))
  if (!snapshot.exists()) return null
  const { name, destination, startDay, endDay, inviterName } = snapshot.data()
  if (
    typeof name !== 'string' ||
    typeof destination !== 'string' ||
    typeof inviterName !== 'string' ||
    !Number.isInteger(startDay) ||
    !Number.isInteger(endDay)
  )
    throw new InviteUnavailableError('邀請摘要資料無效。')
  return {
    name,
    destination,
    startDay: startDay as number,
    endDay: endDay as number,
    inviterName,
  }
}

export async function readInvitationDetails(db: Firestore, tripId: string, token: string) {
  if (!/^[a-f0-9]{48}$/u.test(token)) return { invite: null, preview: null }
  // 摘要由規則獨立檢查連結效期，與邀請本身同時讀取。
  const [invitation, summary] = await Promise.allSettled([
    getInvitation(db, tripId, token),
    getInvitationPreview(db, tripId, token),
  ])
  if (invitation.status === 'rejected') throw invitation.reason
  const invite = invitation.value
  if (invite?.state !== 'available') return { invite, preview: null }
  if (summary.status === 'rejected') throw summary.reason
  return { invite, preview: summary.value }
}

export function newInvitationToken() {
  const random = crypto.getRandomValues(new Uint8Array(24))
  return Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function issueInvitation(
  db: Firestore,
  tripId: string,
  role: InviteRole,
  token: string,
) {
  const root = doc(db, 'trips', tripId)
  const reference = doc(root, 'invites', token)
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(reference)
    if (existing.exists()) {
      const invitation = parseInvitation(token, existing.data())
      if (invitation.role === role && invitation.state === 'available') return
      throw new InviteUnavailableError('原先的邀請已變更，請重新產生連結。')
    }

    const tripSnapshot = await transaction.get(root)
    const { ownerId, name, destination, startDay, endDay } = decodeTrip(
      tripId,
      tripSnapshot.data() ?? {},
    )
    const inviter = await transaction.get(doc(root, 'tripMembers', ownerId))
    transaction.set(reference, { role, state: 'available', createdAt: serverTimestamp() })
    transaction.set(doc(root, 'invitePreviews', token), {
      name,
      destination,
      startDay,
      endDay,
      inviterName: inviter.data()?.displayName,
    })
  })
}

export async function revokeInvitation(db: Firestore, tripId: string, token: string) {
  const reference = doc(db, 'trips', tripId, 'invites', token)
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(reference)
    if (!existing.exists()) throw new InviteUnavailableError('找不到這份邀請。')
    const invitation = parseInvitation(token, existing.data())
    if (invitation.state === 'revoked') return
    if (invitation.state !== 'available')
      throw new InviteUnavailableError(inviteStateName[invitation.state])
    transaction.update(reference, { state: 'revoked', resolvedAt: serverTimestamp() })
  })
}

export async function redeemInvitation(db: Firestore, tripId: string, token: string, user: User) {
  const root = doc(db, 'trips', tripId)
  const invite = doc(root, 'invites', token)
  const member = doc(root, 'tripMembers', user.uid)
  const evidence = doc(root, 'joinEvidence', user.uid)
  const epoch = doc(root, 'meta', 'scheduleInputs')
  const summary = await readMemberSummary(db, user, '旅伴')

  function commitJoin(restore: boolean) {
    return runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(invite)
      if (!snapshot.exists()) throw new InviteUnavailableError('找不到這份邀請。')
      const current = parseInvitation(token, snapshot.data())
      if (current.state !== 'available')
        throw new InviteUnavailableError(inviteStateName[current.state])

      const now = serverTimestamp()
      transaction.update(invite, { state: 'used', resolvedAt: now })
      if (restore) {
        transaction.update(member, { role: current.role, status: 'active', updatedAt: now })
      } else {
        transaction.set(member, {
          uid: user.uid,
          role: current.role,
          status: 'active',
          ...summary,
          joinedAt: now,
        })
      }
      transaction.set(evidence, { token, joinedAt: now })
      transaction.update(epoch, {
        revision: increment(1),
        updatedAt: now,
        mutation: { kind: 'membership', sourceId: user.uid, operation: 'join' },
      })
    })
  }

  try {
    try {
      await commitJoin(false)
    } catch (error) {
      if (!denied(error)) throw error
      // 失權帳號無法讀取成員文件。用新邀請原子恢復身分，保留初次加入快照。
      await commitJoin(true)
    }
  } catch (error) {
    // 成功回應遺失或同帳號重送時，以目前的旅程存取權作為確認。
    if ((await getTrip(db, tripId).catch(() => null))?.status === 'active') return
    if (error instanceof InviteUnavailableError) throw error
    const current = await getInvitation(db, tripId, token).catch((cause: unknown) => {
      if (cause instanceof InviteUnavailableError) throw cause
      return null
    })
    if (current && current.state !== 'available')
      throw new InviteUnavailableError(inviteStateName[current.state])
    throw error
  }
}
