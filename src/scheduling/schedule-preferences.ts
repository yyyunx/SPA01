import type { PlaceVote } from '../places/vote-store'

export interface ScheduleWeights {
  value: number
  fairness: number
  travel: number
  wait: number
}

export const scheduleWeightPresets = {
  balanced: {
    label: '偏好均衡',
    weights: { value: 0.25, fairness: 0.55, travel: 0.15, wait: 0.05 },
  },
  lessTravel: {
    label: '少移動',
    weights: { value: 0.3, fairness: 0.15, travel: 0.4, wait: 0.15 },
  },
  moreStops: {
    label: '多安排行程',
    weights: { value: 0.65, fairness: 0.15, travel: 0.15, wait: 0.05 },
  },
} as const

export interface PreferenceMetrics {
  minimum: number | null
  average: number | null
  own: number | null
  candidates: number
  selected: number
  coveredVotes: number
  totalVotes: number
  value: number
}

function commonDivisor(a: bigint, b: bigint): bigint {
  return b === 0n ? a : commonDivisor(b, a % b)
}

export function commonMultiple(a: bigint, b: bigint) {
  return (a / commonDivisor(a, b)) * b
}

export function exactWeightUnits(weights: ScheduleWeights, hasVotes: boolean) {
  const parts = [
    weights.value,
    hasVotes ? weights.fairness : 0,
    weights.travel,
    weights.wait,
  ].map((value) => {
    const [mantissa, exponent = '0'] = value.toString().split('e')
    const [whole, fractional = ''] = mantissa.split('.')
    return { digits: BigInt(whole + fractional), places: fractional.length - Number(exponent) }
  })
  const scale = Math.max(...parts.map(({ places }) => places))
  const [value, fairness, travel, wait] = parts.map(
    ({ digits, places }) => digits * 10n ** BigInt(scale - places),
  )
  return { value, fairness, travel, wait }
}

export function normalizedWeights(weights: ScheduleWeights, hasVotes: boolean): ScheduleWeights {
  if (Object.values(weights).some((weight) => !Number.isFinite(weight) || weight < 0)) {
    throw new Error('排程權重須為非負且有限的數字。')
  }
  const fairness = hasVotes ? weights.fairness : 0
  const sum = weights.value + fairness + weights.travel + weights.wait
  if (!(sum > 0) || !Number.isFinite(sum)) throw new Error('現有資料至少需要一個正權重。')
  return {
    value: weights.value / sum,
    fairness: fairness / sum,
    travel: weights.travel / sum,
    wait: weights.wait / sum,
  }
}

export function createPreferenceModel(candidates: Iterable<string>, votes: readonly PlaceVote[]) {
  const eligible = new Set(candidates)
  const voters = new Map<string, Set<string>>()
  let totalVotes = 0
  for (const { voterId, placeId } of votes) {
    if (!eligible.has(placeId)) continue
    let places = voters.get(voterId)
    if (!places) {
      places = new Set()
      voters.set(voterId, places)
    }
    if (!places.has(placeId)) {
      places.add(placeId)
      totalVotes++
    }
  }
  const orderedVoters = [...voters].sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1))
  const ratioScale = orderedVoters.reduce(
    (scale, [, votes]) => commonMultiple(scale, BigInt(votes.size)),
    1n,
  )

  function measure(selectedPlaces: Iterable<string>, viewerId?: string) {
    const covered = new Set<string>()
    for (const id of selectedPlaces) if (eligible.has(id)) covered.add(id)
    let minimum: number | null = null
    let own: number | null = null
    let combined = 0
    let coveredVotes = 0
    let minimumUnits: bigint | null = null
    let combinedUnits = 0n
    for (const [voterId, choices] of orderedVoters) {
      let count = 0
      for (const id of choices) if (covered.has(id)) count++
      const ratio = count / choices.size
      minimum = minimum === null ? ratio : Math.min(minimum, ratio)
      if (voterId === viewerId) own = ratio
      combined += ratio
      coveredVotes += count
      const units = BigInt(count) * (ratioScale / BigInt(choices.size))
      if (minimumUnits === null || units < minimumUnits) minimumUnits = units
      combinedUnits += units
    }
    const selectedShare = eligible.size > 0 ? covered.size / eligible.size : 0
    const metrics: PreferenceMetrics = {
      minimum,
      average: voters.size > 0 ? combined / voters.size : null,
      own,
      candidates: eligible.size,
      selected: covered.size,
      coveredVotes,
      totalVotes,
      value: totalVotes > 0 ? (selectedShare + coveredVotes / totalVotes) / 2 : selectedShare,
    }
    return { metrics, minimumUnits, combinedUnits }
  }

  return {
    metrics: (selectedPlaces: Iterable<string>, viewerId?: string) =>
      measure(selectedPlaces, viewerId).metrics,
    measure,
    ratioScale,
    hasVotes: totalVotes > 0,
    totalVotes,
    candidateCount: eligible.size,
  }
}
