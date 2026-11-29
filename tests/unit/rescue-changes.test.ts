import { describe, expect, it } from 'vitest'
import { rescueChanges } from '../../src/scheduling/rescue-changes'

describe('救援變動成本', () => {
  it('事件移除列出原因，成本只計可避免移除，按原剩餘項目和時段正規化', () => {
    const before = [
      { id: 'kept', name: '保留', starts: 600 },
      { id: 'moved', name: '改時', starts: 650 },
      { id: 'closed', name: '休館', starts: 700 },
      { id: 'removed', name: '未排', starts: 750 },
    ]
    const after = [
      { id: 'kept', name: '保留', starts: 600 },
      { id: 'moved', name: '改時', starts: 680 },
      { id: 'added', name: '新增', starts: 730 },
    ]
    const result = rescueChanges(before, after, new Map([['closed', '臨時休館']]), 300)
    expect(result.rates).toEqual({ removed: 0.25, added: 0.25, shifted: 0.25, minutes: 0.1 })
    expect(result.cost).toBeCloseTo(0.2275)
    expect(result.changes).toEqual([
      { id: 'kept', name: '保留', kind: 'retained', before: 600, after: 600 },
      { id: 'moved', name: '改時', kind: 'shifted', before: 650, after: 680 },
      {
        id: 'closed',
        name: '休館',
        kind: 'removed',
        before: 700,
        after: null,
        reason: '臨時休館',
      },
      {
        id: 'removed',
        name: '未排',
        kind: 'removed',
        before: 750,
        after: null,
        reason: '本次搜尋未保留，請核對限制與變動成本。',
      },
      { id: 'added', name: '新增', kind: 'added', before: null, after: 730 },
    ])
  })

  it('空原行程與零分鐘採分母一，所有比率上限一', () => {
    expect(
      rescueChanges(
        [],
        [
          { id: 'one', name: '一站', starts: 600 },
          { id: 'two', name: '兩站', starts: 700 },
        ],
        new Map(),
        0,
      ),
    ).toMatchObject({
      rates: { removed: 0, added: 1, shifted: 0, minutes: 0 },
      cost: 0.15,
    })
    expect(
      rescueChanges(
        [{ id: 'one', name: '一站', starts: 600 }],
        [{ id: 'one', name: '一站', starts: 900 }],
        new Map(),
        0,
      ),
    ).toMatchObject({
      rates: { removed: 0, added: 0, shifted: 1, minutes: 1 },
      cost: 0.3,
    })
  })
})
