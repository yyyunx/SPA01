import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { asUser, privateTripFixture } from './trip-fixture'
import { saveFinanceSettings } from '../../src/finance/finance-store'
import { readExpense, saveExpense } from '../../src/finance/expense-store'
import { readLedger, readLedgerWith } from '../../src/finance/ledger-store'
import { summarizeExpenses } from '../../src/finance/settlement'

describe('完整且版本一致的帳本', () => {
  it('相關資料讀取期間變更財務設定時，不回傳混合版本', async () => {
    const { owner, id, complete } = privateTripFixture()
    await complete()
    await saveFinanceSettings(owner, id, 0, { currency: 'TWD', budgetMinor: 1000 })
    let reads = 0
    const result = await readLedgerWith(owner, id, async () => {
      reads += 1
      if (reads === 1)
        await saveFinanceSettings(owner, id, 1, { currency: 'TWD', budgetMinor: 2000 })
      return reads
    })
    expect(result.ledger.settings).toMatchObject({ revision: 2, budgetMinor: 2000 })
    expect(result.related).toBe(2)
  })

  it('讀完多頁後才回傳帳本，並行更正得到同一版本的完整金額', async () => {
    const { owner, id, uid, complete } = privateTripFixture()
    await complete()
    await saveFinanceSettings(owner, id, 0, { currency: 'TWD', budgetMinor: 20000 })
    const expenseId = crypto.randomUUID()
    const values = {
      title: '第一筆',
      amountMinor: 100,
      category: 'food' as const,
      payerId: uid,
      participantIds: [uid],
      spentDay: 20791,
    }
    await saveExpense(owner, id, uid, expenseId, 0, values, 'TWD')
    const original = (await readExpense(owner, id, expenseId))!
    const { id: recordId, ...body } = original
    void recordId
    const admin = asUser(undefined, true)
    const batch = writeBatch(admin)
    for (let i = 0; i < 100; i++)
      batch.set(doc(admin, 'trips', id, 'expenses', 'fixture-' + String(i).padStart(3, '0')), {
        ...body,
        title: '測試帳本 ' + i,
      })
    batch.update(doc(admin, 'trips', id, 'finance', 'settings'), {
      expenseCount: 101,
      revision: 102,
      lastExpenseId: 'fixture-099',
      updatedAt: serverTimestamp(),
    })
    await batch.commit()
    const [ledger] = await Promise.all([
      readLedger(owner, id),
      saveExpense(owner, id, uid, expenseId, 1, { ...values, amountMinor: 150 }, 'TWD'),
    ])
    expect(ledger.expenses).toHaveLength(101)
    expect(new Set(ledger.expenses.map((expense) => expense.id)).size).toBe(101)
    const total = summarizeExpenses(ledger.expenses, ledger.settings.currency).total
    expect([102, 103]).toContain(ledger.settings.revision)
    expect(total).toBe(ledger.settings.revision === 102 ? 10100n : 10150n)
    const latest = await readLedger(owner, id)
    expect(latest.settings.revision).toBe(103)
    expect(summarizeExpenses(latest.expenses, 'TWD').total).toBe(10150n)
    const viewer = crypto.randomUUID()
    await setDoc(doc(admin, 'trips', id, 'tripMembers', viewer), {
      uid: viewer,
      role: 'viewer',
      status: 'active',
      displayName: '檢視旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
    await expect(readLedger(asUser(viewer), id)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await updateDoc(doc(admin, 'trips', id, 'finance', 'settings'), { expenseCount: 102 })
    await expect(readLedger(owner, id)).rejects.toThrow('完整帳本')
  }, 60000)
})
