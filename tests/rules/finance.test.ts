import { describe, expect, it } from 'vitest'
import {
  doc,
  getDocFromServer,
  deleteDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  increment,
} from 'firebase/firestore'
import { readFinanceSettings, saveFinanceSettings } from '../../src/finance/finance-store'
import { asUser, privateTripFixture } from './trip-fixture'
import { saveExpense, readExpense } from '../../src/finance/expense-store'
import { changeMember, archiveTrip } from '../../src/trips/member-store'

async function accountingFixture() {
  const trip = privateTripFixture()
  await trip.complete()
  await saveFinanceSettings(trip.owner, trip.id, 0, { currency: 'TWD', budgetMinor: 10000 })
  const a = crypto.randomUUID(),
    b = crypto.randomUUID(),
    viewer = crypto.randomUUID()
  const admin = asUser(undefined, true)
  await Promise.all(
    [
      [a, 'editor', '甲'],
      [b, 'editor', '乙'],
      [viewer, 'viewer', '觀察旅伴'],
    ].map(([uid, role, displayName]) =>
      setDoc(doc(admin, 'trips', trip.id, 'tripMembers', uid), {
        uid,
        role,
        status: 'active',
        displayName,
        photoUrl: '',
        joinedAt: serverTimestamp(),
      }),
    ),
  )
  const expenseId = crypto.randomUUID()
  const values = {
    title: '共同午餐',
    category: 'food' as const,
    amountMinor: 100,
    payerId: a,
    participantIds: [trip.uid, a],
    spentDay: 20791,
  }
  await saveExpense(asUser(a), trip.id, a, expenseId, 0, values, 'TWD')
  const original = (await readExpense(trip.owner, trip.id, expenseId))!
  return { ...trip, a, b, viewer, expenseId, values, original }
}

describe('私人旅程的財務設定及支出', () => {
  it('匿名和非成員無法讀取、修改或刪除私人旅程及附屬文件', async () => {
    const { id, uid, expenseId, owner } = await accountingFixture()
    for (const db of [asUser(), asUser(crypto.randomUUID())]) {
      const root = doc(db, 'trips', id)
      for (const ref of [
        root, doc(root, 'tripMembers', uid), doc(root, 'places', 'park'),
        doc(root, 'days', '20791'), doc(root, 'expenses', expenseId),
        doc(root, 'finance', 'settings'), doc(root, 'votes', 'vote'),
        doc(root, 'personalBudgets', uid), doc(root, 'rescueHistory', 'entry'),
      ]) {
        await expect(getDocFromServer(ref)).rejects.toMatchObject({ code: 'permission-denied' })
        await expect(setDoc(ref, { role: 'owner' }, { merge: true }))
          .rejects.toMatchObject({ code: 'permission-denied' })
        await expect(deleteDoc(ref)).rejects.toMatchObject({ code: 'permission-denied' })
      }
    }
    expect(await readExpense(owner, id, expenseId)).toMatchObject({ title: '共同午餐' })
  }, 30000)

  it('Rules 拒絕未配對帳本版本的支出更正', async () => {
    const { id, owner, expenseId } = await accountingFixture()
    await expect(
      updateDoc(doc(owner, 'trips', id, 'expenses', expenseId), {
        amountMinor: 150,
        revision: 2,
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  }, 30000)

  it('每次更正支出均須原子增加帳本版本，不能只改個別支出', async () => {
    const { id, uid, owner, expenseId, values } = await accountingFixture()
    await saveExpense(owner, id, uid, expenseId, 1, { ...values, amountMinor: 150 }, 'TWD')
    expect(await readFinanceSettings(owner, id)).toMatchObject({ revision: 3, expenseCount: 1 })
    await expect(
      updateDoc(doc(owner, 'trips', id, 'expenses', expenseId), {
        amountMinor: 200,
        revision: 3,
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  }, 30000)

  it.each(['editor', 'viewer'])(
    '列入支出名冊的 %s 可自行退出，歷史保留且不可自行恢復資格',
    async (role) => {
      const { id, uid, owner, complete } = privateTripFixture()
      await complete()
      await saveFinanceSettings(owner, id, 0, { currency: 'TWD', budgetMinor: null })
      const traveler = crypto.randomUUID()
      await setDoc(doc(asUser(undefined, true), 'trips', id, 'tripMembers', traveler), {
        uid: traveler,
        role,
        status: 'active',
        displayName: '自行退出旅伴',
        photoUrl: '',
        joinedAt: serverTimestamp(),
      })
      const expenseId = crypto.randomUUID()
      const value = {
        title: '離團前費用',
        amountMinor: 100,
        category: 'food' as const,
        payerId: uid,
        participantIds: [traveler],
        spentDay: 20791,
      }
      await saveExpense(owner, id, uid, expenseId, 0, value, 'TWD')
      await changeMember(asUser(traveler), id, traveler, { operation: 'leave' })
      expect(await readExpense(owner, id, expenseId)).toMatchObject({
        memberNames: { [traveler]: '自行退出旅伴' },
      })
      await expect(
        saveExpense(owner, id, uid, crypto.randomUUID(), 0, value, 'TWD'),
      ).rejects.toThrow('有效旅伴')
      await expect(
        updateDoc(doc(asUser(traveler), 'trips', id, 'meta', 'financeRoster'), {
          sourceId: traveler,
          updatedAt: serverTimestamp(),
        }),
      ).rejects.toMatchObject({ code: 'permission-denied' })
    },
    30000,
  )

  it('編輯者僅能更正自己登記的支出，擁有者可更正且檢視者不能讀帳', async () => {
    const { id, uid, owner, a, b, viewer, expenseId, values } = await accountingFixture()
    await expect(
      saveExpense(asUser(b), id, b, expenseId, 1, { ...values, amountMinor: 150 }, 'TWD'),
    ).rejects.toThrow('無權')
    await saveExpense(asUser(a), id, a, expenseId, 1, { ...values, amountMinor: 150 }, 'TWD')
    await saveExpense(owner, id, uid, expenseId, 2, { ...values, amountMinor: 200 }, 'TWD')
    expect(await readExpense(owner, id, expenseId)).toMatchObject({
      createdBy: a,
      revision: 3,
      amountMinor: 200,
    })
    for (const reader of [asUser(viewer), asUser(), asUser(crypto.randomUUID())])
      await expect(readExpense(reader, id, expenseId)).rejects.toMatchObject({
        code: 'permission-denied',
      })
    await archiveTrip(owner, id)
    await expect(
      saveExpense(owner, id, uid, expenseId, 3, { ...values, amountMinor: 250 }, 'TWD'),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  }, 30000)

  it('Rules 拒絕半筆支出、虛構計數、非整數及偽造旅伴快照', async () => {
    const { id, owner, uid, expenseId, original, a } = await accountingFixture()
    const { id: recordId, ...body } = original
    void recordId
    const newId = crypto.randomUUID()
    const settings = doc(owner, 'trips', id, 'finance', 'settings')
    const expense = doc(owner, 'trips', id, 'expenses', newId)
    const raw = {
      ...body,
      createdBy: uid,
      revision: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
    const count = {
      expenseCount: 2,
      revision: 3,
      lastExpenseId: newId,
      updatedAt: serverTimestamp(),
    }
    await expect(setDoc(expense, raw)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(updateDoc(settings, count)).rejects.toMatchObject({ code: 'permission-denied' })
    for (const altered of [
      { amountMinor: 1.5 },
      { amountMinor: Number.NaN },
      { amountMinor: Infinity },
      { amountMinor: -1 },
      { memberNames: { ...body.memberNames, [a]: '偽造旅伴' } },
      { participantIds: ['missing'], memberNames: { missing: '偽造旅伴', [a]: '甲' } },
    ])
      await expect(
        writeBatch(owner)
          .set(expense, { ...raw, ...altered })
          .update(settings, count)
          .commit(),
      ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(doc(owner, 'trips', id, 'expenses', expenseId), {
        createdBy: uid,
        revision: 2,
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    expect(await readFinanceSettings(owner, id)).toMatchObject({ expenseCount: 1, revision: 2 })
  }, 30000)

  it('退出須原子撤銷名冊資格，舊消費可保留暱稱但不能新增已離團者的支出', async () => {
    const { id, owner, uid, a, expenseId, values } = await accountingFixture()
    const now = serverTimestamp()
    await expect(
      writeBatch(owner)
        .update(doc(owner, 'trips', id, 'tripMembers', a), { status: 'removed', updatedAt: now })
        .update(doc(owner, 'trips', id, 'meta', 'scheduleInputs'), {
          revision: increment(1),
          updatedAt: now,
          mutation: { kind: 'membership', sourceId: a, operation: 'remove' },
        })
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await changeMember(owner, id, a, { operation: 'remove' })
    await saveExpense(owner, id, uid, expenseId, 1, { ...values, amountMinor: 125 }, 'TWD')
    expect(await readExpense(owner, id, expenseId)).toMatchObject({
      memberNames: { [a]: '甲' },
      amountMinor: 125,
    })
    await expect(
      saveExpense(owner, id, uid, crypto.randomUUID(), 0, values, 'TWD'),
    ).rejects.toThrow('有效旅伴')
    await expect(
      saveExpense(asUser(a), id, a, expenseId, 2, { ...values, amountMinor: 150 }, 'TWD'),
    ).rejects.toBeDefined()
  }, 30000)

  it('名冊不得竄改暱稱或有效資格，超過十位參與者仍能合法記帳', async () => {
    const { id, owner, uid, complete } = privateTripFixture()
    await complete()
    await saveFinanceSettings(owner, id, 0, { currency: 'TWD', budgetMinor: null })
    const ids = Array.from({ length: 12 }, () => crypto.randomUUID())
    const admin = asUser(undefined, true)
    await Promise.all(
      ids.map((memberId, index) =>
        setDoc(doc(admin, 'trips', id, 'tripMembers', memberId), {
          uid: memberId,
          role: 'editor',
          status: 'active',
          displayName: '旅伴' + index,
          photoUrl: '',
          joinedAt: serverTimestamp(),
        }),
      ),
    )
    await saveExpense(
      owner,
      id,
      uid,
      crypto.randomUUID(),
      0,
      {
        title: '團體費用',
        amountMinor: 100,
        category: 'activity',
        payerId: uid,
        participantIds: ids,
        spentDay: 20791,
      },
      'TWD',
    )
    const roster = doc(owner, 'trips', id, 'meta', 'financeRoster')
    await expect(
      updateDoc(roster, {
        ['names.' + uid]: '偽造暱稱',
        sourceId: uid,
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(roster, { activeIds: [uid], sourceId: uid, updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    expect(await readFinanceSettings(owner, id)).toMatchObject({ expenseCount: 1 })
  }, 60000)

  it('可原子保存純代墊支出，重送只計一次且已有支出不得換幣別', async () => {
    const { id, uid, owner, complete } = privateTripFixture()
    await complete()
    await saveFinanceSettings(owner, id, 0, { currency: 'TWD', budgetMinor: 10000 })
    const a = crypto.randomUUID(),
      b = crypto.randomUUID()
    for (const [memberId, name] of [
      [a, '甲'],
      [b, '乙'],
    ])
      await setDoc(doc(asUser(undefined, true), 'trips', id, 'tripMembers', memberId), {
        uid: memberId,
        role: 'editor',
        status: 'active',
        displayName: name,
        photoUrl: '',
        joinedAt: serverTimestamp(),
      })
    const expenseId = crypto.randomUUID()
    const values = {
      title: '午餐',
      amountMinor: 100,
      category: 'food' as const,
      payerId: uid,
      participantIds: [b, a],
      spentDay: 20791,
    }
    await saveExpense(owner, id, uid, expenseId, 0, values, 'TWD')
    await saveExpense(owner, id, uid, expenseId, 0, values, 'TWD')
    const expense = await readExpense(owner, id, expenseId)
    expect(expense).toMatchObject({
      title: '午餐',
      amountMinor: 100,
      payerId: uid,
      revision: 1,
      memberNames: { [uid]: '旅程擁有者', [a]: '甲', [b]: '乙' },
    })
    expect(expense?.participantIds).toEqual([a, b].sort())
    expect(await readFinanceSettings(owner, id)).toMatchObject({
      currency: 'TWD',
      expenseCount: 1,
    })
    await expect(
      saveFinanceSettings(owner, id, 2, { currency: 'USD', budgetMinor: 100 }),
    ).rejects.toThrow('已有支出')
  }, 30000)

  it('只有擁有者可設定幣別與預算，檢視者不能讀取帳務', async () => {
    const { id, owner, complete } = privateTripFixture()
    await complete()
    await saveFinanceSettings(owner, id, 0, { currency: 'TWD', budgetMinor: 10000 })
    expect(await readFinanceSettings(owner, id)).toMatchObject({
      currency: 'TWD',
      budgetMinor: 10000,
      revision: 1,
      expenseCount: 0,
    })
    const editorId = crypto.randomUUID(),
      viewerId = crypto.randomUUID()
    for (const [uid, role] of [
      [editorId, 'editor'],
      [viewerId, 'viewer'],
    ])
      await setDoc(doc(asUser(undefined, true), 'trips', id, 'tripMembers', uid), {
        uid,
        role,
        status: 'active',
        displayName: '旅伴',
        photoUrl: '',
        joinedAt: serverTimestamp(),
      })
    await expect(
      saveFinanceSettings(asUser(editorId), id, 1, { currency: 'USD', budgetMinor: 500 }),
    ).rejects.toBeDefined()
    await expect(readFinanceSettings(asUser(viewerId), id)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(readFinanceSettings(asUser(), id)).rejects.toMatchObject({
      code: 'permission-denied',
    })
  })
})
