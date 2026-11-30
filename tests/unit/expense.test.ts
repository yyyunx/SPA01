import { describe, expect, it } from 'vitest'
import { formatMoney, parseMoney, splitExpense } from '../../src/finance/money'

describe('最小貨幣單位的支出均分', () => {
  it('最大安全整數仍可精確解析及均分，日圓不接受小數', () => {
    expect(parseMoney('90071992547409.91', 'TWD')).toBe(9007199254740991)
    expect(formatMoney(9007199254740991, 'TWD')).toBe('TWD 90,071,992,547,409.91')
    expect(splitExpense(9007199254740991, ['c', 'b', 'a'])).toEqual({
      a: 3002399751580331,
      b: 3002399751580330,
      c: 3002399751580330,
    })
    expect(parseMoney('100', 'JPY')).toBe(100)
    expect(formatMoney(100, 'JPY')).toBe('JPY 100')
    expect(() => parseMoney('100.01', 'JPY')).toThrow()
    expect(() => parseMoney('90071992547409.92', 'TWD')).toThrow()
    expect(() => parseMoney('1e3', 'TWD')).toThrow()
    expect(() => splitExpense(1.5, ['a'])).toThrow()
  })
  it('100 分依穩定成員 ID 分為 34、33、33，付款人可以不參與', () => {
    expect(splitExpense(100, ['c', 'a', 'b'])).toEqual({ a: 34, b: 33, c: 33 })
    expect(splitExpense(1, ['b', 'a'])).toEqual({ a: 1, b: 0 })
    expect(parseMoney('1.00', 'TWD')).toBe(100)
    expect(formatMoney(34, 'TWD')).toContain('0.34')
    expect(() => parseMoney('1.001', 'TWD')).toThrow()
    expect(() => splitExpense(100, ['a', 'a'])).toThrow()
    expect(() => splitExpense(100, [])).toThrow()
  })
})
