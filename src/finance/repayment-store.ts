import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  Timestamp,
  where,
} from 'firebase/firestore'
import type { DocumentData, Firestore, QuerySnapshot } from 'firebase/firestore'
import { currencies } from './money'
import type { Currency } from './money'
import type { SettlementPayment } from './settlement'
import { readLedger } from './ledger-store'
import { readFinanceSettings } from './finance-store'

export type RepaymentAction = 'register' | 'confirm' | 'reject' | 'withdraw' | 'void' | 'reverse'
export type RepaymentCommand =
  | {
      action: 'register'
      id: string
      toId: string
      currency: Currency
      amountMinor: number
      paidDay: number
    }
  | { action: 'reverse'; id: string; reason: string }
  | {
      action: 'confirm' | 'reject' | 'withdraw' | 'void'
      id: string
      revision: number
      reason?: string
    }
export interface Repayment extends SettlementPayment {
  revision: number
  createdBy: string
  requestedBy: string
  paidDay: number
  reason: string
  lastOperationId: string
  lastAction: RepaymentAction
  createdAt: Timestamp
  updatedAt: Timestamp
}
const validId = (value: string) => /^[A-Za-z0-9_-]{1,128}$/u.test(value)
const statuses = ['pending', 'confirmed', 'rejected', 'withdrawn', 'voided']
function decode(id: string, value: DocumentData): Repayment {
  if (
    !statuses.includes(value.status) ||
    !Number.isSafeInteger(value.amountMinor) ||
    value.amountMinor <= 0 ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    !Object.hasOwn(currencies, value.currency) ||
    !(value.createdAt instanceof Timestamp) ||
    !(value.updatedAt instanceof Timestamp) ||
    typeof value.fromId !== 'string' ||
    typeof value.toId !== 'string' ||
    value.fromId === value.toId ||
    !value.memberNames ||
    typeof value.reason !== 'string'
  )
    throw new Error('還款帳本資料有誤。')
  return { ...value, id } as Repayment
}
function signature(command: RepaymentCommand) {
  return JSON.stringify(
    command.action === 'register'
      ? [
          command.action,
          command.id,
          command.toId,
          command.currency,
          command.amountMinor,
          command.paidDay,
        ]
      : [
          command.action,
          command.id,
          'revision' in command ? command.revision : null,
          ('reason' in command ? command.reason : '')?.trim() ?? '',
        ],
  )
}

export async function writeRepayment(
  db: Firestore,
  tripId: string,
  actorId: string,
  operationId: string,
  command: RepaymentCommand,
): Promise<string> {
  const id = command.action === 'reverse' ? `reverse-${command.id}` : command.id
  if (!validId(id) || !validId(operationId)) throw new Error('還款異動識別有誤。')
  if (command.action === 'register' && (id.startsWith('reverse-') || id.length > 120))
    throw new Error('還款識別保留給反向更正。')
  const request = signature(command),
    root = doc(db, 'trips', tripId),
    op = doc(root, 'repaymentOps', operationId),
    reference = doc(root, 'repayments', id),
    state = doc(root, 'finance', 'repaymentState')
  const matches = (data: DocumentData | undefined) =>
    data?.actorId === actorId && data?.recordId === id && data?.request === request
  try {
    return await runTransaction(db, async (transaction) => {
      const receipt = await transaction.get(op)
      if (receipt.exists()) {
        if (!matches(receipt.data())) throw new Error('異動識別已使用，請核對原紀錄。')
        return id
      }
      const oldState = await transaction.get(state),
        previous = await transaction.get(reference),
        settings = await transaction.get(doc(root, 'finance', 'settings'))
      const actor = (await transaction.get(doc(root, 'tripMembers', actorId))).data(),
        trip = (await transaction.get(root)).data()
      if (
        actor?.status !== 'active' ||
        !['owner', 'editor'].includes(actor.role) ||
        trip?.status !== 'active'
      )
        throw new Error('目前無權更改還款紀錄。')
      const current = previous.exists() ? decode(id, previous.data()) : null
      const now = serverTimestamp(),
        reason = ('reason' in command ? command.reason : '')?.trim() ?? ''
      if (reason.length > 300 || /\p{Cc}/u.test(reason))
        throw new Error('原因須在300字內且不含控制字元。')
      let next: DocumentData
      const parties = async (fromId: string, toId: string) => {
        const records = await Promise.all(
          [fromId, toId].map(async (uid) => ({
            uid,
            data: (await transaction.get(doc(root, 'tripMembers', uid))).data(),
          })),
        )
        if (
          records.some(
            ({ data }) => data?.status !== 'active' || !['owner', 'editor'].includes(data.role),
          )
        )
          throw new Error('付款及收款雙方都須仍具帳務權限。')
        return Object.fromEntries(records.map(({ uid, data }) => [uid, data!.displayName]))
      }
      if (command.action === 'register') {
        if (
          current ||
          actorId === command.toId ||
          !Number.isSafeInteger(command.amountMinor) ||
          command.amountMinor <= 0 ||
          !Number.isInteger(command.paidDay) ||
          command.paidDay < -719162 ||
          command.paidDay > 2932896
        )
          throw new Error('請確認還款金額、日期及收款人。')
        const names = await parties(actorId, command.toId)
        next = {
          fromId: actorId,
          toId: command.toId,
          currency: command.currency,
          amountMinor: command.amountMinor,
          paidDay: command.paidDay,
          memberNames: names,
          reversesId: null,
          createdBy: actorId,
          createdAt: now,
          requestedBy: actorId,
          status: 'pending',
        }
      } else if (command.action === 'reverse') {
        const originalSnapshot = await transaction.get(doc(root, 'repayments', command.id))
        if (!originalSnapshot.exists()) throw new Error('找不到原還款紀錄。')
        const original = decode(command.id, originalSnapshot.data())
        if (
          original.status !== 'confirmed' ||
          original.reversesId !== null ||
          ![original.fromId, original.toId].includes(actorId) ||
          !reason ||
          (current && ['pending', 'confirmed'].includes(current.status))
        )
          throw new Error('無法重複要求更正，請核對目前狀態及原因。')
        await parties(original.fromId, original.toId)
        next = current
          ? { ...current, status: 'pending', requestedBy: actorId }
          : {
              fromId: original.toId,
              toId: original.fromId,
              currency: original.currency,
              amountMinor: original.amountMinor,
              paidDay: original.paidDay,
              memberNames: original.memberNames,
              reversesId: original.id,
              createdBy: actorId,
              createdAt: now,
              requestedBy: actorId,
              status: 'pending',
            }
      } else {
        if (!current || current.status !== 'pending' || current.revision !== command.revision)
          throw new Error('還款狀態已有新版，請重新核對。')
        const responder =
          current.reversesId === null
            ? actorId === current.toId
            : [current.fromId, current.toId].includes(actorId) && actorId !== current.requestedBy
        if (
          (['confirm', 'reject'].includes(command.action) && !responder) ||
          (command.action === 'withdraw' && actorId !== current.requestedBy) ||
          (command.action === 'void' && (actor.role !== 'owner' || !reason))
        )
          throw new Error('這個動作不符合付款或收款身分。')
        if (command.action === 'confirm') await parties(current.fromId, current.toId)
        next = {
          ...current,
          status: (
            {
              confirm: 'confirmed',
              reject: 'rejected',
              withdraw: 'withdrawn',
              void: 'voided',
            } as const
          )[command.action],
        }
      }
      if (next.currency !== settings.data()?.currency)
        throw new Error('還款幣別與旅程幣別不一致。')
      delete next.id
      next = {
        ...next,
        revision: (current?.revision ?? 0) + 1,
        updatedAt: now,
        reason,
        lastOperationId: operationId,
        lastAction: command.action,
      }
      transaction.set(reference, next)
      transaction.set(op, {
        reason,
        recordId: id,
        actorId,
        action: command.action,
        request,
        revision: next.revision,
        at: now,
      })
      transaction.set(state, {
        revision: (oldState.data()?.revision ?? 0) + 1,
        count: (oldState.data()?.count ?? 0) + (previous.exists() ? 0 : 1),
        recordId: id,
        operationId,
        updatedAt: now,
      })
      return id
    })
  } catch (cause) {
    try {
      if (matches((await getDocFromServer(op)).data())) return id
    } catch {
      /* 沒有伺服器證據或已撤權，保留失敗。 */
    }
    throw cause
  }
}

export function observeRepaymentRevision(
  db: Firestore,
  tripId: string,
  read: (revision: number) => void,
  fail: () => void,
) {
  return onSnapshot(
    doc(db, 'trips', tripId, 'finance', 'repaymentState'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites)
        read(snapshot.data()?.revision ?? 0)
    },
    fail,
  )
}
export async function readRepayments(db: Firestore, tripId: string) {
  const state = doc(db, 'trips', tripId, 'finance', 'repaymentState')
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = (await getDocFromServer(state)).data(),
      records: Repayment[] = []
    let cursor: string | null = null
    while (records.length < (before?.count ?? 0)) {
      const page: QuerySnapshot = await getDocsFromServer(
        query(
          collection(db, 'trips', tripId, 'repayments'),
          orderBy(documentId()),
          ...(cursor ? [startAfter(cursor)] : []),
          limit(100),
        ),
      )
      records.push(...page.docs.map((entry) => decode(entry.id, entry.data())))
      if (page.size < 100) break
      cursor = page.docs.at(-1)!.id
    }
    const after = (await getDocFromServer(state)).data()
    if (
      (before?.revision ?? 0) === (after?.revision ?? 0) &&
      records.length === (after?.count ?? 0) &&
      new Set(records.map((entry) => entry.id)).size === records.length
    )
      return { revision: after?.revision ?? 0, records }
  }
  throw new Error('還款帳本持續變更，請重新讀取。')
}
export async function readRepaymentHistory(db: Firestore, tripId: string, id: string) {
  const records: DocumentData[] = []
  let cursor: string | null = null
  for (;;) {
    const page: QuerySnapshot = await getDocsFromServer(
      query(
        collection(db, 'trips', tripId, 'repaymentOps'),
        where('recordId', '==', id),
        orderBy(documentId()),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(100),
      ),
    )
    records.push(...page.docs.map((entry) => entry.data()))
    if (page.size < 100) break
    cursor = page.docs.at(-1)!.id
  }
  return records.sort((a, b) => a.revision - b.revision)
}

export async function readSettlementLedger(db: Firestore, tripId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ledger = await readLedger(db, tripId),
      repayments = await readRepayments(db, tripId),
      after = await readFinanceSettings(db, tripId)
    if (after?.revision === ledger.settings.revision) return { ledger, repayments }
  }
  throw new Error('支出帳本已有變更，請重新讀取。')
}
