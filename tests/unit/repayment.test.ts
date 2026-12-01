import { expect, it } from 'vitest'
import { summarizeExpenses } from '../../src/finance/settlement'

const expense = {
  title: '代墊',
  amountMinor: 10000,
  currency: 'TWD' as const,
  category: 'food' as const,
  payerId: 'a',
  participantIds: ['b'],
  spentDay: 20791,
  memberNames: { a: '甲', b: '乙' },
}
const payment = {
  id: 'p1',
  fromId: 'b',
  toId: 'a',
  amountMinor: 4000,
  currency: 'TWD' as const,
  status: 'confirmed',
  reversesId: null,
  memberNames: expense.memberNames,
}
it('只有確認還款才沖抵一次，部分／完整／超額保持零和且不改原始消費負擔', () => {
  const net = (payments: (typeof payment)[]) =>
    summarizeExpenses([expense], 'TWD', null, payments)
  expect(net([{ ...payment, status: 'pending' }]).members.map((m) => m.balance)).toEqual([
    10000n,
    -10000n,
  ])
  expect(net([payment]).members.map((m) => m.balance)).toEqual([6000n, -6000n])
  expect(
    net([payment, { ...payment, id: 'p2', amountMinor: 6000 }]).members.map((m) => m.balance),
  ).toEqual([0n, 0n])
  expect(
    net([payment, { ...payment, id: 'p2', amountMinor: 7000 }]).members.map((m) => m.balance),
  ).toEqual([-1000n, 1000n])
  expect(net([payment]).members.find((m) => m.uid === 'b')?.owed).toBe(10000n)
  expect(
    summarizeExpenses([{ ...expense, amountMinor: 12000 }], 'TWD', null, [payment]).members.map(
      (m) => m.balance,
    ),
  ).toEqual([8000n, -8000n])
  expect(() => net([payment, payment])).toThrow('重複')
})
it('反向紀錄抵消原確認款，保留原始記錄且拒絕錯誤更正與非整數', () => {
  const reversed = { ...payment, id: 'reverse-p1', fromId: 'a', toId: 'b', reversesId: 'p1' }
  expect(
    summarizeExpenses([expense], 'TWD', null, [payment, reversed]).members.map((m) => m.balance),
  ).toEqual([10000n, -10000n])
  expect(() =>
    summarizeExpenses([expense], 'TWD', null, [payment, { ...reversed, amountMinor: 1 }]),
  ).toThrow()
  expect(() =>
    summarizeExpenses([expense], 'TWD', null, [{ ...payment, amountMinor: 0.1 }]),
  ).toThrow()
})
