import {
  collection,
  doc,
  getDocsFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore'
import { expect, it } from 'vitest'
import { saveFinanceSettings } from '../../src/finance/finance-store'
import { readPersonalBudget, savePersonalBudget } from '../../src/finance/personal-budget-store'
import { asUser, privateTripFixture } from './trip-fixture'

it('預算只有具帳務權限的本人可讀寫，擁有者也不能讀別人的預算，撤權立即拒絕', async () => {
  const { id, uid, owner, complete } = privateTripFixture()
  await complete()
  await saveFinanceSettings(owner, id, 0, { currency: 'TWD', budgetMinor: null })
  const admin = asUser(undefined, true),
    editorId = crypto.randomUUID(),
    viewerId = crypto.randomUUID()
  for (const [memberId, role] of [
    [editorId, 'editor'],
    [viewerId, 'viewer'],
  ])
    await setDoc(doc(admin, 'trips', id, 'tripMembers', memberId), {
      uid: memberId,
      role,
      status: 'active',
      displayName: role,
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
  const editor = asUser(editorId)
  await savePersonalBudget(owner, id, uid, 0, 'TWD', 10000)
  await savePersonalBudget(editor, id, editorId, 0, 'TWD', 20000)
  expect(await readPersonalBudget(editor, id, editorId)).toMatchObject({
    amountMinor: 20000,
    revision: 1,
  })
  for (const [db, target] of [
    [owner, editorId],
    [editor, uid],
    [asUser(viewerId), viewerId],
    [asUser(), uid],
  ] as const)
    await expect(readPersonalBudget(db, id, target)).rejects.toMatchObject({
      code: 'permission-denied',
    })
  await expect(savePersonalBudget(owner, id, editorId, 1, 'TWD', 1)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(
    updateDoc(doc(owner, 'trips', id, 'personalBudgets', editorId), {
      amountMinor: 1,
      revision: 2,
      updatedAt: serverTimestamp(),
    }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(
    setDoc(doc(asUser(viewerId), 'trips', id, 'personalBudgets', viewerId), {
      currency: 'TWD',
      amountMinor: 100,
      revision: 1,
      updatedAt: serverTimestamp(),
    }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(
    getDocsFromServer(collection(owner, 'trips', id, 'personalBudgets')),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await updateDoc(doc(admin, 'trips', id, 'tripMembers', editorId), { status: 'removed' })
  await expect(readPersonalBudget(editor, id, editorId)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(savePersonalBudget(editor, id, editorId, 1, 'TWD', 1)).rejects.toMatchObject({
    code: 'permission-denied',
  })
})

it('同帳號競爭拒絕舊版本，Rules 拒絕小數、跳版與錯誤幣別，幣別變更不自動換算', async () => {
  const { id, uid, owner, complete } = privateTripFixture()
  await complete()
  await saveFinanceSettings(owner, id, 0, { currency: 'TWD', budgetMinor: null })
  await savePersonalBudget(owner, id, uid, 0, 'TWD', 100)
  const results = await Promise.allSettled([
    savePersonalBudget(owner, id, uid, 1, 'TWD', 200),
    savePersonalBudget(asUser(uid), id, uid, 1, 'TWD', 300),
  ])
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  const reference = doc(owner, 'trips', id, 'personalBudgets', uid)
  for (const change of [{ amountMinor: 1.1 }, { revision: 99 }, { currency: 'USD' }])
    await expect(
      updateDoc(reference, { revision: 3, ...change, updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  await saveFinanceSettings(owner, id, 1, { currency: 'USD', budgetMinor: null })
  await expect(savePersonalBudget(owner, id, uid, 2, 'TWD', 100)).rejects.toThrow('幣別')
  expect(await readPersonalBudget(owner, id, uid)).toMatchObject({ currency: 'TWD', revision: 2 })
  await savePersonalBudget(owner, id, uid, 2, 'USD', null)
  expect(await readPersonalBudget(owner, id, uid)).toMatchObject({
    currency: 'USD',
    amountMinor: null,
    revision: 3,
  })
})
