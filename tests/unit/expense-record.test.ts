import { describe, expect, it } from 'vitest'
import { createExpenseRecord } from '../../src/finance/expense'

describe('真實支出及旅伴快照', () => {
  it('代墊者可不參與，僅保存這筆費用當事人的暱稱並穩定排序', () => {
    const members = [
      { uid: 'payer', displayName: '代墊旅伴', status: 'active' },
      { uid: 'b', displayName: '乙', status: 'active' },
      { uid: 'a', displayName: '甲', status: 'active' },
      { uid: 'unused', displayName: '未參與旅伴', status: 'active' },
    ] as const
    expect(
      createExpenseRecord(
        {
          title: '午餐',
          amountMinor: 100,
          category: 'food',
          payerId: 'payer',
          participantIds: ['b', 'a'],
          spentDay: 20791,
        },
        members,
        'TWD',
      ),
    ).toEqual({
      title: '午餐',
      amountMinor: 100,
      category: 'food',
      currency: 'TWD',
      payerId: 'payer',
      participantIds: ['a', 'b'],
      spentDay: 20791,
      memberNames: { payer: '代墊旅伴', a: '甲', b: '乙' },
    })
    expect(() =>
      createExpenseRecord(
        {
          title: '午餐',
          amountMinor: 100,
          category: 'food',
          payerId: 'payer',
          participantIds: ['left'],
          spentDay: 20791,
        },
        [...members, { uid: 'left', displayName: '已退出旅伴', status: 'left' }],
        'TWD',
      ),
    ).toThrow('有效旅伴')
  })
})
