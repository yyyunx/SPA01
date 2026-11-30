import type { DayDraft, DayItem, TravelOverride } from './manual-day'

export function sameScheduleValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameScheduleValue(value, right[index]))
    )
  }
  const entries = Object.entries(left)
  return (
    entries.length === Object.keys(right).length &&
    entries.every(
      ([key, value]) =>
        Object.hasOwn(right, key) &&
        sameScheduleValue(value, (right as Record<string, unknown>)[key]),
    )
  )
}

export function rebaseDayDraft(base: DayDraft, local: DayDraft, remote: DayDraft) {
  const conflicts: string[] = []
  function merge<T>(before: T, ours: T, theirs: T, label: string): T {
    if (sameScheduleValue(before, ours)) return theirs
    if (!sameScheduleValue(before, theirs) && !sameScheduleValue(ours, theirs))
      conflicts.push(label)
    return ours
  }

  function mergeByKey<T>(
    before: T[],
    ours: T[],
    theirs: T[],
    key: (value: T) => string,
    label: (value: T) => string,
  ) {
    const index = (entries: T[]) => new Map(entries.map((entry) => [key(entry), entry]))
    const beforeById = index(before)
    const ourById = index(ours)
    const theirById = index(theirs)
    const result = new Map<string, T>()
    for (const id of new Set([...theirById.keys(), ...ourById.keys()])) {
      const original = beforeById.get(id)
      const local = ourById.get(id)
      const remote = theirById.get(id)
      const title = local ?? remote
      if (title === undefined) continue
      const merged = merge(original, local, remote, label(title))
      if (merged !== undefined) result.set(id, merged)
    }
    return result
  }

  const items = mergeByKey(
    base.items,
    local.items,
    remote.items,
    (item) => item.id,
    (item) => item.name,
  )
  for (const { id, routeRevision } of remote.items) {
    const item = items.get(id)
    if (item && item.routeRevision !== routeRevision) items.set(id, { ...item, routeRevision })
  }
  const compareOrder = (items: DayItem[]) => {
    const present = new Set(items.map((item) => item.id))
    const before = base.items.map((item) => item.id).filter((id) => present.has(id))
    const existing = new Set(before)
    const after = items.map((item) => item.id).filter((id) => existing.has(id))
    return !sameScheduleValue(before, after)
  }
  const localOrderChanged = compareOrder(local.items)
  const remoteOrderChanged = compareOrder(remote.items)
  const sharedIds = new Set(
    local.items
      .map((item) => item.id)
      .filter((id) => remote.items.some((item) => item.id === id)),
  )
  if (
    localOrderChanged &&
    remoteOrderChanged &&
    !sameScheduleValue(
      local.items.map((item) => item.id).filter((id) => sharedIds.has(id)),
      remote.items.map((item) => item.id).filter((id) => sharedIds.has(id)),
    )
  )
    conflicts.push('項目順序')
  const preferred = localOrderChanged
    ? [...local.items, ...remote.items]
    : [...remote.items, ...local.items]
  const order = new Set(preferred.map((item) => item.id))
  const orderItems = [...order].flatMap((id) => items.get(id) ?? [])
  const legKey = (leg: TravelOverride) => JSON.stringify([leg.from, leg.to])
  const legs = mergeByKey(
    base.overrides,
    local.overrides,
    remote.overrides,
    legKey,
    () => '交通覆寫',
  )
  const draft: DayDraft = {
    ...(local.resume || remote.resume
      ? { resume: merge(base.resume, local.resume, remote.resume, '救援錨點') }
      : {}),
    start: merge(base.start, local.start, remote.start, '可用時間開始'),
    end: merge(base.end, local.end, remote.end, '可用時間結束'),
    mode: merge(base.mode, local.mode, remote.mode, '交通模式'),
    origin: merge(base.origin, local.origin, remote.origin, '起點'),
    destination: merge(base.destination, local.destination, remote.destination, '終點'),
    items: orderItems,
    overrides: [...legs.values()],
  }
  return { draft, conflicts: [...new Set(conflicts)] }
}
