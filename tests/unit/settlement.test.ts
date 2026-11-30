import { describe, expect, it } from 'vitest'
import { summarizeExpenses } from '../../src/finance/settlement'
import type { ExpenseRecord } from '../../src/finance/expense'

describe('支出餘額與建議轉帳', () => {
  it('總額超過安全整數仍保持精確，空帳本與異幣別有明確結果', () => {
    const expense: ExpenseRecord = {
      title: '大型支出',
      amountMinor: 9007199254740991,
      category: 'activity',
      currency: 'TWD',
      payerId: 'a',
      participantIds: ['b'],
      memberNames: { a: '甲', b: '乙' },
      spentDay: 20791,
    }
    const summary = summarizeExpenses([expense, expense], 'TWD', 9007199254740991)
    expect(summary.total).toBe(18014398509481982n)
    expect(summary.remaining).toBe(-9007199254740991n)
    expect(summary.transfers).toEqual([{ from: 'b', to: 'a', amount: 18014398509481982n }])
    expect(summarizeExpenses([], 'TWD', 100)).toMatchObject({
      total: 0n,
      remaining: 100n,
      members: [],
      transfers: [],
    })
    expect(summarizeExpenses([], 'TWD').remaining).toBeNull()
    expect(() => summarizeExpenses([expense], 'USD')).toThrow('幣別')
  })
  it('均分及純代墊保持零和，按建議補款可逐一結清', () => {
    const records: ExpenseRecord[] = [
      {
        title: '午餐',
        amountMinor: 100,
        category: 'food',
        currency: 'TWD',
        payerId: 'a',
        participantIds: ['c', 'b', 'a'],
        memberNames: { a: '甲', b: '乙', c: '丙' },
        spentDay: 20791,
      },
      {
        title: '車資',
        amountMinor: 60,
        category: 'transport',
        currency: 'TWD',
        payerId: 'b',
        participantIds: ['a', 'c'],
        memberNames: { a: '甲', b: '乙', c: '丙' },
        spentDay: 20791,
      },
    ]
    const summary = summarizeExpenses(records, 'TWD', 150)
    expect(summary.total).toBe(160n)
    expect(summary.remaining).toBe(-10n)
    expect(summary.categories).toMatchObject({ food: 100n, transport: 60n })
    expect(
      summary.members.map(({ uid, paid, owed, balance }) => ({ uid, paid, owed, balance })),
    ).toEqual([
      { uid: 'a', paid: 100n, owed: 64n, balance: 36n },
      { uid: 'b', paid: 60n, owed: 33n, balance: 27n },
      { uid: 'c', paid: 0n, owed: 63n, balance: -63n },
    ])
    expect(summary.transfers).toEqual([
      { from: 'c', to: 'a', amount: 36n },
      { from: 'c', to: 'b', amount: 27n },
    ])
    const remaining = new Map(summary.members.map(({ uid, balance }) => [uid, balance]))
    for (const transfer of summary.transfers) {
      remaining.set(transfer.from, remaining.get(transfer.from)! + transfer.amount)
      remaining.set(transfer.to, remaining.get(transfer.to)! - transfer.amount)
    }
    expect([...remaining.values()]).toEqual([0n, 0n, 0n])
  })
})
