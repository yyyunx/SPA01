interface ScheduledStop {
  id: string
  name: string
  starts: number
}

export interface RescueChange {
  id: string
  name: string
  kind: 'retained' | 'shifted' | 'removed' | 'added'
  before: number | null
  after: number | null
  reason?: string
}

export const rescueCostWeights = {
  removed: 55,
  added: 15,
  shifted: 15,
  minutes: 15,
  penalty: 40,
  scale: 100,
} as const

export function rescueChanges(
  before: readonly ScheduledStop[],
  after: readonly ScheduledStop[],
  excluded: ReadonlyMap<string, string>,
  remainingMinutes: number,
) {
  const remaining = new Map(after.map((stop) => [stop.id, stop]))
  const changes: RescueChange[] = []
  let removed = 0
  let shifted = 0
  let minutes = 0
  for (const stop of before) {
    const next = remaining.get(stop.id)
    if (!next) {
      const reason = excluded.get(stop.id)
      if (!reason) removed++
      changes.push({
        id: stop.id,
        name: stop.name,
        kind: 'removed',
        before: stop.starts,
        after: null,
        reason: reason ?? '本次搜尋未保留，請核對限制與變動成本。',
      })
      continue
    }
    const difference = Math.abs(next.starts - stop.starts)
    if (difference > 0) shifted++
    minutes += difference
    changes.push({
      id: stop.id,
      name: stop.name,
      kind: difference > 0 ? 'shifted' : 'retained',
      before: stop.starts,
      after: next.starts,
    })
    remaining.delete(stop.id)
  }
  for (const stop of remaining.values())
    changes.push({
      id: stop.id,
      name: stop.name,
      kind: 'added',
      before: null,
      after: stop.starts,
    })
  const count = Math.max(before.length, 1)
  const rates = {
    removed: Math.min(1, removed / count),
    added: Math.min(1, remaining.size / count),
    shifted: Math.min(1, shifted / count),
    minutes: Math.min(1, minutes / Math.max(remainingMinutes, 1)),
  }
  const cost =
    (rates.removed * rescueCostWeights.removed +
      rates.added * rescueCostWeights.added +
      rates.shifted * rescueCostWeights.shifted +
      rates.minutes * rescueCostWeights.minutes) /
    rescueCostWeights.scale
  const span = Math.max(remainingMinutes, 1)
  const penaltyNumerator =
    BigInt(
      rescueCostWeights.removed * Math.min(removed, count) +
        rescueCostWeights.added * Math.min(remaining.size, count) +
        rescueCostWeights.shifted * Math.min(shifted, count),
    ) *
      BigInt(span) +
    BigInt(rescueCostWeights.minutes) * BigInt(Math.min(minutes, span)) * BigInt(count)
  return {
    changes,
    rates,
    cost,
    penaltyNumerator: penaltyNumerator * BigInt(rescueCostWeights.penalty),
    penaltyDenominator: BigInt(rescueCostWeights.scale ** 2) * BigInt(count) * BigInt(span),
  }
}
