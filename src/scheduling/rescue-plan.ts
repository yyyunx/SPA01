import type { PlaceVote } from '../places/vote-store'
import { fairSchedule } from './fair-schedule'
import type { ScheduleCandidate, ScheduleDate } from './greedy-schedule'
import { destinationId, evaluateDay, originId, resolveTravel } from './manual-day'
import { sameScheduleValue } from './rebase-day'
import type { DayDraft, DayItem, ItineraryPoint, TravelOverride } from './manual-day'
import { rescueChanges } from './rescue-changes'
import { currentActivity } from './rescue-anchors'

export type RescueEvent =
  | { kind: 'delay'; availableAt: number }
  | { kind: 'early-finish'; finishedAt: number }
  | { kind: 'closure' | 'cancel'; itemIds: string[] }
  | { kind: 'rain'; itemIds: string[]; until: number }
  | { kind: 'traffic'; overrides: TravelOverride[] }

interface RescueContext extends ScheduleDate {
  now: number
  location: ItineraryPoint['location']
  activeItemId?: string
}

export const rescueEventNames = {
  delay: '行程延誤',
  'early-finish': '提前結束',
  closure: '臨時休館',
  cancel: '取消可調整項目',
  rain: '突然下雨',
  traffic: '交通時間增加',
} as const

function validMinute(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 1440
}

export function rescuePlan(
  original: DayDraft,
  candidates: readonly ScheduleCandidate[],
  votes: readonly PlaceVote[],
  event: RescueEvent,
  context: RescueContext,
) {
  const before = evaluateDay(original)
  if (!before.canSave) throw new Error('請先核對已存行程的衝突。')
  if (!validMinute(context.now) || context.now < original.start || context.now >= original.end)
    throw new Error('請輸入當日可用時間內的目前時間。')
  const rows = new Map(before.rows.map((row) => [row.id, row]))
  const prefix = original.items.filter(
    (item) =>
      item.completed ||
      item.id === context.activeItemId ||
      rows.get(item.id)!.starts <= context.now,
  )
  const current = currentActivity(original, before, context.now)
  if (current && current.id !== context.activeItemId) throw new Error('請確認目前進行中的活動。')
  const active = context.activeItemId && current?.id === context.activeItemId ? current : undefined
  if (
    context.activeItemId &&
    (!active || active.starts > context.now || active.ends <= context.now)
  )
    throw new Error('目前活動與行程時間不一致。')
  if (event.kind === 'early-finish' && !active) throw new Error('請選擇提前結束的目前活動。')
  let anchor = Math.max(context.now, active?.ends ?? context.now)
  if (event.kind === 'early-finish') {
    if (
      !validMinute(event.finishedAt) ||
      event.finishedAt < active!.starts ||
      event.finishedAt > context.now
    )
      throw new Error('實際結束時間須介於活動開始及目前時間。')
    anchor = event.finishedAt
  }
  if (event.kind === 'delay') {
    if (!validMinute(event.availableAt) || event.availableAt < anchor)
      throw new Error('延誤後的可用時間須晚於目前錨點。')
    anchor = event.availableAt
  }
  if (anchor >= original.end) throw new Error('目前錨點已超出當日可用時間。')
  const prefixIds = new Set(prefix.map(({ id }) => id))
  const remaining = original.items.filter(({ id }) => !prefixIds.has(id))
  const fixed = remaining.filter((item) => item.kind === 'fixed')
  const selectable = new Map(candidates.map((candidate) => [candidate.item.id, candidate]))
  const affected = 'itemIds' in event ? new Set(event.itemIds) : new Set<string>()
  if ('itemIds' in event && affected.size === 0) throw new Error('請選擇事件影響的景點。')
  for (const id of affected) {
    if (prefixIds.has(id) || fixed.some((item) => item.id === id))
      throw new Error('事件不能移除固定或已開始的活動。')
    if (!selectable.has(id)) throw new Error('事件包含不在候選中的景點。')
  }
  if (event.kind === 'rain' && (!validMinute(event.until) || event.until <= anchor))
    throw new Error('請輸入晚於重排錨點的雨勢影響結束時間。')
  const exclusions = new Map<string, string>()
  const choices = candidates
    .filter(({ item }) => !prefixIds.has(item.id) && !fixed.some((fixed) => fixed.id === item.id))
    .map((candidate) => {
      const item = { ...candidate.item, start: null }
      if (affected.has(item.id)) {
        if (event.kind === 'cancel' || event.kind === 'closure') {
          exclusions.set(item.id, rescueEventNames[event.kind])
          item.opening = []
        } else if (event.kind === 'rain') {
          item.opening = (item.opening ?? [[0, 1440]])
            .map(([start, end]) => [Math.max(start, event.until), end] as [number, number])
            .filter(([start, end]) => end > start)
          if (!item.opening.length) exclusions.set(item.id, rescueEventNames.rain)
        }
      }
      return { ...candidate, item }
    })
  const overrides = original.overrides.filter(
    (leg) =>
      (leg.from !== originId && leg.to !== originId) ||
      sameScheduleValue(original.origin?.location, context.location),
  )
  if (event.kind === 'traffic') {
    if (event.overrides.length === 0) throw new Error('請輸入增加的交通時間。')
    const points = new Map<string, ItineraryPoint>([
      ...choices.map(({ item }) => [item.id, item] as const),
      ...fixed.map((item) => [item.id, item] as const),
    ])
    points.set(originId, { name: '救援錨點', location: context.location })
    if (original.destination) points.set(destinationId, original.destination)
    const updated = new Set<string>()
    for (const leg of event.overrides) {
      if (!validMinute(leg.minutes) || leg.from === leg.to) throw new Error('交通覆寫格式有誤。')
      const from = points.get(leg.from)
      const to = points.get(leg.to)
      const key = JSON.stringify([leg.from, leg.to])
      if (!from || !to || updated.has(key)) throw new Error('請選擇有效且不重複的剩餘路段。')
      const prior = resolveTravel(from, to, original.mode, overrides, leg.from, leg.to)
      if (prior.minutes !== null && leg.minutes <= prior.minutes)
        throw new Error('交通增加須大於該路段原本的分鐘數。')
      updated.add(key)
      const position = overrides.findIndex((old) => old.from === leg.from && old.to === leg.to)
      if (position >= 0) overrides.splice(position, 1)
      overrides.push({
        ...leg,
        fromRouteRevision: from.routeRevision ?? 0,
        toRouteRevision: to.routeRevision ?? 0,
      })
    }
  }
  const { resume: previousResume, ...daySettings } = original
  void previousResume
  const base: DayDraft = {
    ...daySettings,
    start: anchor,
    origin: { name: '救援錨點', location: context.location },
    items: fixed,
    overrides,
  }
  const beforeAdjustable = remaining
    .filter((item) => item.kind === 'visit')
    .map((item) => rows.get(item.id)!)
  const span = original.end - anchor
  const initialDifference = rescueChanges(beforeAdjustable, [], exclusions, span)
  const difference = (items: readonly DayItem[], evaluation: ReturnType<typeof evaluateDay>) => {
    const included = new Set(items.filter((item) => item.kind === 'visit').map(({ id }) => id))
    return rescueChanges(
      beforeAdjustable,
      evaluation.rows.filter(({ id }) => included.has(id)),
      exclusions,
      span,
    )
  }
  const plan = fairSchedule(base, choices, votes, {
    date: context,
    penalty: {
      denominator: initialDifference.penaltyDenominator,
      numerator: (items, evaluation) => difference(items, evaluation).penaltyNumerator,
    },
  })
  const remainingIds = new Set(remaining.map(({ id }) => id))
  const previousRows = before.rows.filter(({ id }) => remainingIds.has(id))
  const beforeMetrics = {
    travel:
      previousRows.reduce((total, row) => total + row.travelMinutes, 0) +
      (before.finalLeg.minutes ?? 0),
    wait: previousRows.reduce((total, row) => total + row.waitMinutes, 0),
    visits: beforeAdjustable.length,
  }
  const afterMetrics = {
    travel: plan.evaluation.totalTravel,
    wait: plan.evaluation.totalWait,
    visits: plan.draft.items.filter(({ kind }) => kind === 'visit').length,
  }
  return {
    prefix,
    anchor,
    plan,
    difference: difference(plan.draft.items, plan.evaluation),
    metrics: { before: beforeMetrics, after: afterMetrics },
    canApply: plan.canApply,
    message: plan.canApply ? '已產生剩餘行程草稿。' : '尚未找到符合限制的可行安排。',
  }
}
