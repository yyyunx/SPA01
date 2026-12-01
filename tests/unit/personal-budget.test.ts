import { expect, it } from 'vitest'
import { personalBudgetProgress } from '../../src/finance/personal-budget'
import { summarizeExpenses } from '../../src/finance/settlement'

it('個人預算以本人應負擔計算，代墊不等於使用額，分攤餘數保持整數', () => {
  const base = {
    title: '測試消費',
    currency: 'TWD' as const,
    category: 'food' as const,
    spentDay: 20791,
    memberNames: { me: '本人', friend: '旅伴' },
  }
  const summary = summarizeExpenses(
    [
      { ...base, amountMinor: 30000, payerId: 'me', participantIds: ['friend'] },
      { ...base, amountMinor: 10001, payerId: 'friend', participantIds: ['me', 'friend'] },
    ],
    'TWD',
  )
  const me = summary.members.find(({ uid }) => uid === 'me')!
  expect(me.paid).toBe(30000n)
  expect(personalBudgetProgress(4000, me.owed)).toEqual({
    used: 5000n,
    remaining: -1000n,
    over: true,
    percentage: 125,
  })
  expect(personalBudgetProgress(null, 5000n).remaining).toBeNull()
  expect(personalBudgetProgress(0, 1n)).toMatchObject({
    remaining: -1n,
    over: true,
    percentage: null,
  })
  expect(() => personalBudgetProgress(0.1, 1n)).toThrow()
})
