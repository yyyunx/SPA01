import { describe, expect, it } from 'vitest'
import { evaluateDay, resolveTravel } from '../../src/scheduling/manual-day'
import type { DayDraft, DayItem, ItineraryPoint } from '../../src/scheduling/manual-day'
import { rebaseDayDraft } from '../../src/scheduling/rebase-day'

const plaza: ItineraryPoint = { name: '廣場', location: { lat: 23, lng: 120 } }
const museum: ItineraryPoint = { name: '博物館', location: { lat: 23.01, lng: 120 } }
const fixed: DayItem = {
  ...plaza,
  id: 'first',
  placeId: null,
  kind: 'fixed',
  minutes: 30,
  start: 570,
  opening: null,
}
const visit: DayItem = {
  ...museum,
  id: 'second',
  placeId: 'museum',
  kind: 'visit',
  minutes: 15,
  start: null,
  opening: [[630, 660]],
}
const draft: DayDraft = {
  start: 540,
  end: 780,
  mode: 'walking',
  origin: plaza,
  destination: null,
  items: [fixed, visit],
  overrides: [],
}

describe('單日手動行程共用驗證', () => {
  it('未設定起點時，第一站前的空檔不算抵達後等待', () => {
    const result = evaluateDay({ ...draft, origin: null })
    expect(result.rows[0]).toMatchObject({ starts: 570, waitMinutes: 0 })
    expect(result.rows[1].waitMinutes).toBe(8)
    expect(result.totalWait).toBe(8)
  })
  it('重疊提示指向實際占用時段的活動', () => {
    const result = evaluateDay({
      ...draft,
      items: [
        { ...fixed, id: 'long', start: 540, minutes: 180 },
        { ...fixed, id: 'short', start: 600, minutes: 30 },
        { ...fixed, id: 'next', start: 660, minutes: 30 },
      ],
    })
    expect(result.issues).toContainEqual({
      code: 'overlap',
      hard: true,
      itemId: 'next',
      from: 'long',
    })
  })

  it('同一天的獨立新增與有向路段覆寫合併，已有衝突時保留兩方資訊', () => {
    const base = { ...draft, items: [fixed] }
    const added = { ...visit, id: 'third', name: '另一站' }
    const local = {
      ...base,
      items: [fixed, visit],
      overrides: [{ from: 'first', to: 'second', minutes: 0 }],
    }
    const remote = {
      ...base,
      items: [fixed, added],
      overrides: [{ from: 'first', to: 'third', minutes: 9 }],
    }
    const merged = rebaseDayDraft(base, local, remote)
    expect(merged.draft.items.map((item) => item.id)).toEqual(['first', 'third', 'second'])
    expect(merged.draft.overrides).toEqual([...remote.overrides, ...local.overrides])
    expect(merged.conflicts).toEqual([])
    const competing = rebaseDayDraft(base, { ...base, end: 900 }, { ...base, end: 1000 })
    expect(competing.draft.end).toBe(900)
    expect(competing.conflicts).toContain('可用時間結束')
  })

  it('球面距離依核准速度與緩衝估算，方向覆寫只影響指定路段', () => {
    const override = [{ from: 'first', to: 'second', minutes: 7 }]
    expect(resolveTravel(fixed, visit, 'walking', [], 'first', 'second')).toMatchObject({
      minutes: 22,
      source: 'estimate',
    })
    expect(resolveTravel(fixed, visit, 'driving', [], 'first', 'second')).toMatchObject({
      minutes: 13,
      source: 'estimate',
    })
    expect(resolveTravel(fixed, visit, 'walking', override, 'first', 'second')).toMatchObject({
      minutes: 7,
      source: 'override',
    })
    expect(resolveTravel(visit, fixed, 'walking', override, 'second', 'first')).toMatchObject({
      minutes: 22,
      source: 'estimate',
    })
  })

  it('合併移出再移回的項目時，保留草稿欄位及共用路段版本', () => {
    const base = { ...draft, overrides: [{ from: fixed.id, to: visit.id, minutes: 9 }] }
    const local = { ...base, items: [fixed, { ...visit, minutes: 20 }] }
    const remote = { ...base, items: [fixed, { ...visit, routeRevision: 2 }] }
    const merged = rebaseDayDraft(base, local, remote).draft
    expect(merged.items[1]).toMatchObject({ minutes: 20, routeRevision: 2 })
    expect(evaluateDay(merged).rows[1].transit).toMatchObject({ source: 'estimate', minutes: 22 })
  })

  it('固定活動保留原時間，早到營業窗口時等待，日終空閒不列等待', () => {
    const result = evaluateDay(draft)
    expect(result.issues).toEqual([])
    expect(result.rows).toMatchObject([
      {
        itemId: 'first',
        arrives: 540,
        starts: 570,
        ends: 600,
        travelMinutes: 0,
        waitMinutes: 30,
      },
      {
        itemId: 'second',
        arrives: 622,
        starts: 630,
        ends: 645,
        travelMinutes: 22,
        waitMinutes: 8,
      },
    ])
    expect(result).toMatchObject({ totalTravel: 22, totalWait: 38, finish: 645, canSave: true })
  })

  it('只靠畫面時間相接不足以提交，除非預留交通為零且營業窗口容納停留', () => {
    const next = { ...visit, start: 600, opening: [[600, 630] as [number, number]] }
    const result = evaluateDay({ ...draft, items: [fixed, next] })
    expect(result.canSave).toBe(false)
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: 'travel-short', from: 'first', itemId: 'second' }),
    )
    expect(
      evaluateDay({
        ...draft,
        items: [fixed, next],
        overrides: [{ from: 'first', to: 'second', minutes: 0 }],
      }).canSave,
    ).toBe(true)
  })

  it('區分已知休館、未知營業與待補齊移動資料，終點也必須落在可用時間內', () => {
    const closed = evaluateDay({ ...draft, items: [fixed, { ...visit, opening: [] }] })
    expect(closed.issues).toContainEqual(
      expect.objectContaining({ code: 'closed', itemId: 'second', hard: true }),
    )
    const unknown = evaluateDay({ ...draft, items: [fixed, { ...visit, opening: null }] })
    expect(unknown.issues).toContainEqual(
      expect.objectContaining({ code: 'hours-unknown', itemId: 'second', hard: false }),
    )
    expect(unknown.canSave).toBe(true)
    expect(
      evaluateDay({ ...draft, items: [fixed, { ...visit, location: null }] }).issues,
    ).toContainEqual(
      expect.objectContaining({ code: 'travel-missing', itemId: 'second', hard: true }),
    )
    expect(evaluateDay({ ...draft, destination: plaza, end: 650 }).issues).toContainEqual(
      expect.objectContaining({ code: 'day-overflow', itemId: 'destination', hard: true }),
    )
  })
})
