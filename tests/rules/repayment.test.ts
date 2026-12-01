import {
  doc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { expect, it } from 'vitest'
import { saveFinanceSettings } from '../../src/finance/finance-store'
import { readRepayments, writeRepayment } from '../../src/finance/repayment-store'
import { asUser, privateTripFixture } from './trip-fixture'

async function forgedConfirmation(
  db: Firestore,
  tripId: string,
  id: string,
  actorId: string,
  changes: Record<string, unknown> = {},
) {
  const reference = doc(db, 'trips', tripId, 'repayments', id),
    state = doc(db, 'trips', tripId, 'finance', 'repaymentState')
  const before = (await getDocFromServer(reference)).data()!,
    counter = (await getDocFromServer(state)).data()!,
    op = crypto.randomUUID(),
    now = serverTimestamp()
  const next = {
    ...before,
    ...changes,
    status: 'confirmed',
    revision: before.revision + 1,
    updatedAt: now,
    lastOperationId: op,
    lastAction: 'confirm',
  }
  return writeBatch(db)
    .set(reference, next)
    .set(doc(db, 'trips', tripId, 'repaymentOps', op), {
      recordId: id,
      actorId,
      action: 'confirm',
      request: 'malicious',
      reason: before.reason,
      revision: next.revision,
      at: now,
    })
    .set(state, {
      revision: counter.revision + 1,
      count: counter.count,
      recordId: id,
      operationId: op,
      updatedAt: now,
    })
    .commit()
}

async function fixture() {
  const f = privateTripFixture()
  await f.complete()
  await saveFinanceSettings(f.owner, f.id, 0, { currency: 'TWD', budgetMinor: null })
  const payer = crypto.randomUUID(),
    stranger = crypto.randomUUID(),
    viewer = crypto.randomUUID(),
    admin = asUser(undefined, true)
  for (const [uid, role] of [
    [payer, 'editor'],
    [stranger, 'editor'],
    [viewer, 'viewer'],
  ])
    await setDoc(doc(admin, 'trips', f.id, 'tripMembers', uid), {
      uid,
      role,
      status: 'active',
      displayName: role,
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
  return { ...f, payer, stranger, viewer, admin, payerDb: asUser(payer) }
}
it('付款人登記、只有收款人確認；並行及重送只入帳一次，歷史與計數原子配對', async () => {
  const f = await fixture(),
    id = crypto.randomUUID(),
    op = crypto.randomUUID()
  const command = {
    action: 'register' as const,
    id,
    toId: f.uid,
    currency: 'TWD' as const,
    amountMinor: 4000,
    paidDay: 20791,
  }
  await writeRepayment(f.payerDb, f.id, f.payer, op, command)
  await expect(forgedConfirmation(f.payerDb, f.id, id, f.payer)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(
    forgedConfirmation(asUser(f.stranger), f.id, id, f.stranger),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(
    forgedConfirmation(f.owner, f.id, id, f.uid, { amountMinor: 0.1 }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await writeRepayment(f.payerDb, f.id, f.payer, op, command)
  await expect(
    writeRepayment(f.payerDb, f.id, f.payer, crypto.randomUUID(), {
      action: 'confirm',
      id,
      revision: 1,
    }),
  ).rejects.toThrow()
  await expect(
    writeRepayment(asUser(f.stranger), f.id, f.stranger, crypto.randomUUID(), {
      action: 'confirm',
      id,
      revision: 1,
    }),
  ).rejects.toThrow()
  const confirmId = crypto.randomUUID()
  await Promise.all([
    writeRepayment(f.owner, f.id, f.uid, confirmId, { action: 'confirm', id, revision: 1 }),
    writeRepayment(asUser(f.uid), f.id, f.uid, confirmId, { action: 'confirm', id, revision: 1 }),
  ])
  const ledger = await readRepayments(f.owner, f.id)
  expect(ledger.records).toHaveLength(1)
  expect(ledger.records[0]).toMatchObject({ status: 'confirmed', revision: 2, amountMinor: 4000 })
  expect(ledger.revision).toBe(2)
  await expect(
    updateDoc(doc(f.owner, 'trips', f.id, 'repayments', id), {
      amountMinor: 1,
      revision: 3,
      updatedAt: serverTimestamp(),
    }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(
    saveFinanceSettings(f.owner, f.id, 1, { currency: 'USD', budgetMinor: null }),
  ).rejects.toThrow('幣別')
})
it('拒絕、撤回、附原因作廢、雙方覆核唯一反向更正，原確認紀錄不被改寫', async () => {
  const f = await fixture()
  async function register() {
    const id = crypto.randomUUID()
    await writeRepayment(f.payerDb, f.id, f.payer, crypto.randomUUID(), {
      action: 'register',
      id,
      toId: f.uid,
      currency: 'TWD',
      amountMinor: 123,
      paidDay: 20791,
    })
    return id
  }
  const rejected = await register()
  await writeRepayment(f.owner, f.id, f.uid, crypto.randomUUID(), {
    action: 'reject',
    id: rejected,
    revision: 1,
  })
  const withdrawn = await register()
  await writeRepayment(f.payerDb, f.id, f.payer, crypto.randomUUID(), {
    action: 'withdraw',
    id: withdrawn,
    revision: 1,
  })
  const voided = await register()
  await expect(
    writeRepayment(f.owner, f.id, f.uid, crypto.randomUUID(), {
      action: 'void',
      id: voided,
      revision: 1,
    }),
  ).rejects.toThrow()
  await writeRepayment(f.owner, f.id, f.uid, crypto.randomUUID(), {
    action: 'void',
    id: voided,
    revision: 1,
    reason: '重複登記',
  })
  const id = await register()
  await writeRepayment(f.owner, f.id, f.uid, crypto.randomUUID(), {
    action: 'confirm',
    id,
    revision: 1,
  })
  const reverseId = await writeRepayment(f.payerDb, f.id, f.payer, crypto.randomUUID(), {
    action: 'reverse',
    id,
    reason: '原金額有誤',
  })
  await expect(
    writeRepayment(f.payerDb, f.id, f.payer, crypto.randomUUID(), {
      action: 'confirm',
      id: reverseId,
      revision: 1,
    }),
  ).rejects.toThrow()
  await writeRepayment(f.owner, f.id, f.uid, crypto.randomUUID(), {
    action: 'confirm',
    id: reverseId,
    revision: 1,
  })
  const records = (await readRepayments(f.owner, f.id)).records
  expect(records.find((r) => r.id === id)).toMatchObject({
    status: 'confirmed',
    revision: 2,
    amountMinor: 123,
  })
  expect(records.find((r) => r.id === reverseId)).toMatchObject({
    status: 'confirmed',
    reversesId: id,
    fromId: f.uid,
    toId: f.payer,
    amountMinor: 123,
  })
  await expect(
    writeRepayment(f.payerDb, f.id, f.payer, crypto.randomUUID(), {
      action: 'reverse',
      id,
      reason: '再次更正',
    }),
  ).rejects.toThrow()
})
it('匿名、檢視者、撤權、封存、小數與孤立操作不得寫入', async () => {
  const f = await fixture(),
    id = crypto.randomUUID()
  const command = {
    action: 'register' as const,
    id,
    toId: f.uid,
    currency: 'TWD' as const,
    amountMinor: 1,
    paidDay: 20791,
  }
  await expect(
    writeRepayment(asUser(), f.id, f.payer, crypto.randomUUID(), command),
  ).rejects.toThrow()
  await expect(
    writeRepayment(asUser(f.viewer), f.id, f.viewer, crypto.randomUUID(), command),
  ).rejects.toThrow()
  await expect(
    writeRepayment(f.payerDb, f.id, f.payer, crypto.randomUUID(), {
      ...command,
      amountMinor: 0.1,
    }),
  ).rejects.toThrow()
  await expect(
    setDoc(doc(f.owner, 'trips', f.id, 'repaymentOps', 'fake'), {
      recordId: id,
      actorId: f.uid,
      action: 'confirm',
      request: '',
      revision: 1,
      at: serverTimestamp(),
    }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await writeRepayment(f.payerDb, f.id, f.payer, crypto.randomUUID(), command)
  await updateDoc(doc(f.admin, 'trips', f.id, 'tripMembers', f.payer), { status: 'removed' })
  await expect(forgedConfirmation(f.owner, f.id, id, f.uid)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(
    writeRepayment(f.owner, f.id, f.uid, crypto.randomUUID(), {
      action: 'confirm',
      id,
      revision: 1,
    }),
  ).rejects.toThrow()
  await updateDoc(doc(f.admin, 'trips', f.id), { status: 'archived' })
  await expect(forgedConfirmation(f.owner, f.id, id, f.uid)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(
    writeRepayment(f.owner, f.id, f.uid, crypto.randomUUID(), {
      action: 'void',
      id,
      revision: 1,
      reason: '封存後不允許',
    }),
  ).rejects.toThrow()
  expect(
    (await getDocFromServer(doc(f.owner, 'trips', f.id, 'repayments', id))).data()?.status,
  ).toBe('pending')
})
