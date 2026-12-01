import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { expect, it } from 'vitest'
import { privateTripFixture, asUser } from './trip-fixture'
import { saveFinanceSettings } from '../../src/finance/finance-store'
import { saveExpense } from '../../src/finance/expense-store'
import { writeRepayment } from '../../src/finance/repayment-store'
import { readTransferShare, confirmTransferShare } from '../../src/sharing/transfer-share-store'

it('只分享當事人的最新剩餘建議，拒絕第三人、偽造文字、舊預覽與檢視者', async () => {
  const f = privateTripFixture()
  await f.complete()
  const payer = crypto.randomUUID(),
    third = crypto.randomUUID(),
    viewer = crypto.randomUUID(),
    admin = asUser(undefined, true)
  for (const [uid, role] of [
    [payer, 'editor'],
    [third, 'editor'],
    [viewer, 'viewer'],
  ])
    await setDoc(doc(admin, 'trips', f.id, 'tripMembers', uid), {
      uid,
      role,
      status: 'active',
      displayName: uid === payer ? '付款旅伴' : '其他旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
  await saveFinanceSettings(f.owner, f.id, 0, { currency: 'TWD', budgetMinor: null })
  await saveExpense(
    f.owner,
    f.id,
    f.uid,
    crypto.randomUUID(),
    0,
    {
      title: '私人午餐備註',
      payerId: f.uid,
      participantIds: [payer],
      amountMinor: 10000,
      category: 'food',
      spentDay: 20791,
    },
    'TWD',
  )
  const preview = await readTransferShare(f.owner, f.id, f.uid, payer, f.uid)
  expect(preview.text).toBe('TripSync 建議轉帳（非付款證明）\n付款旅伴 → 旅程擁有者\nTWD 100.00')
  await expect(readTransferShare(asUser(third), f.id, third, payer, f.uid)).rejects.toThrow(
    '當事人',
  )
  await expect(readTransferShare(asUser(viewer), f.id, viewer, payer, f.uid)).rejects.toThrow()
  await expect(confirmTransferShare(f.owner, { ...preview, text: 'fake' })).rejects.toThrow(
    '重新預覽',
  )
  const id = crypto.randomUUID()
  await writeRepayment(asUser(payer), f.id, payer, crypto.randomUUID(), {
    action: 'register',
    id,
    toId: f.uid,
    currency: 'TWD',
    amountMinor: 4000,
    paidDay: 20791,
  })
  await writeRepayment(f.owner, f.id, f.uid, crypto.randomUUID(), {
    action: 'confirm',
    id,
    revision: 1,
  })
  await expect(confirmTransferShare(f.owner, preview)).rejects.toThrow('重新預覽')
  const latest = await readTransferShare(f.owner, f.id, f.uid, payer, f.uid)
  expect(latest.text).toContain('TWD 60.00')
  expect(await confirmTransferShare(f.owner, latest)).toBe(latest.text)
  expect(latest.text).not.toMatch(/私人午餐|@|預算|[a-f0-9]{8}-/u)
})
