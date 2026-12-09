import {
  collection,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import { weekdayKeys } from '../places/place'
import type { OpeningInterval } from '../places/place'
import { decodePlace } from '../places/place-store'
import { itineraryFitsTimeZone } from './itinerary-timezone'
import { evaluateDay } from './manual-day'
import type {
  DayDraft,
  DayItem,
  ItineraryPoint,
  ResumeAnchor,
  TravelOverride,
} from './manual-day'
import { sameScheduleValue } from './rebase-day'
import { preservesRescuePrefix, rescuePrefixIds } from './rescue-anchors'

export interface SavedDay {
  day: number
  timeZone: string
  revision: number
  draft: DayDraft
}

export class DayChangedError extends Error {
  constructor() {
    super('旅伴已更新這天的行程。請先核對已存版本。')
  }
}

export class ScheduleInputsChangedError extends Error {
  constructor() {
    super('排程輸入有新版，請重新讀取再產生草稿。')
  }
}

export class DayReviewError extends Error {
  constructor(
    message: string,
    readonly draft?: DayDraft,
  ) {
    super(message)
  }
}

export function scheduledWeekday(day: number) {
  return weekdayKeys[(new Date(day * 86400000).getUTCDay() + 6) % 7]
}

export function newDay(): DayDraft {
  return {
    start: 540,
    end: 1080,
    mode: 'walking',
    origin: null,
    destination: null,
    items: [],
    overrides: [],
  }
}

export function encodeItem(item: DayItem) {
  return {
    name: item.name,
    location: item.location,
    placeId: item.placeId,
    kind: item.kind,
    minutes: item.minutes,
    start: item.start,
    ...(item.routeRevision === undefined ? {} : { routeRevision: item.routeRevision }),
    opening: item.opening?.map(([start, end]) => ({ start, end })) ?? null,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validMinute(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1440
}

function parsePoint(value: unknown): ItineraryPoint {
  if (isRecord(value) && typeof value.name === 'string' && value.name.trim()) {
    const { location, name } = value
    if (location === null) return { name, location }
    if (
      isRecord(location) &&
      typeof location.lat === 'number' &&
      typeof location.lng === 'number' &&
      Math.abs(location.lat) <= 90 &&
      Math.abs(location.lng) <= 180
    ) {
      return { name, location: { lat: location.lat, lng: location.lng } }
    }
  }
  throw new Error('行程位置有誤。')
}

function parseOverrides(value: unknown): TravelOverride[] {
  if (!Array.isArray(value)) throw new Error('交通覆寫資料有誤。')
  return value.map((leg: unknown) => {
    if (
      !isRecord(leg) ||
      typeof leg.from !== 'string' ||
      typeof leg.to !== 'string' ||
      !validMinute(leg.minutes)
    )
      throw new Error('交通覆寫資料有誤。')
    const { fromRouteRevision, toRouteRevision } = leg
    if (
      (fromRouteRevision !== undefined && !validRouteRevision(fromRouteRevision)) ||
      (toRouteRevision !== undefined && !validRouteRevision(toRouteRevision))
    )
      throw new Error('交通覆寫版本有誤。')
    return {
      from: leg.from,
      to: leg.to,
      minutes: leg.minutes,
      ...(fromRouteRevision === undefined ? {} : { fromRouteRevision }),
      ...(toRouteRevision === undefined ? {} : { toRouteRevision }),
    }
  })
}

function validRouteRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseOpening(value: unknown): OpeningInterval[] | null {
  if (value === null) return null
  if (!Array.isArray(value)) throw new Error('營業窗口資料有誤。')
  return value.map((window: unknown) => {
    if (
      !isRecord(window) ||
      !validMinute(window.start) ||
      !validMinute(window.end) ||
      window.start >= window.end
    )
      throw new Error('營業窗口資料有誤。')
    return [window.start, window.end]
  })
}

export function decodeSavedDay(raw: DocumentData, key: string): SavedDay {
  const { day, timeZone, revision, config, visits, fixed, completed, order, updatedAt } = raw
  if (
    !Number.isInteger(day) ||
    String(day) !== key ||
    typeof timeZone !== 'string' ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !isRecord(config) ||
    !isRecord(visits) ||
    !isRecord(fixed) ||
    !isRecord(completed) ||
    !Array.isArray(order) ||
    !(updatedAt instanceof Timestamp)
  )
    throw new Error('每日行程資料格式有誤。')
  if (
    !validMinute(config.start) ||
    !validMinute(config.end) ||
    config.start >= config.end ||
    (config.mode !== 'walking' && config.mode !== 'driving')
  ) {
    throw new Error('每日編排設定有誤。')
  }
  const seen = new Set<string>()
  let resume: DayDraft['resume']
  if (config.resume !== undefined) {
    function parseResume(value: unknown): ResumeAnchor {
      if (
        !isRecord(value) ||
        !validMinute(value.at) ||
        (value.afterId !== null && typeof value.afterId !== 'string') ||
        !isRecord(value.point)
      )
        throw new Error('救援錨點資料格式有誤。')
      return { afterId: value.afterId, at: value.at, point: parsePoint(value.point) }
    }
    const current = parseResume(config.resume)
    if (!isRecord(config.resume)) throw new Error('救援錨點資料格式有誤。')
    if (config.resume.previous !== undefined && !Array.isArray(config.resume.previous))
      throw new Error('救援錨點資料格式有誤。')
    resume = {
      ...current,
      ...(config.resume.previous ? { previous: config.resume.previous.map(parseResume) } : {}),
    }
  }
  const items: DayItem[] = order.map((id: unknown) => {
    if (typeof id !== 'string' || seen.has(id)) throw new Error('行程項目順序有誤。')
    seen.add(id)
    const isCompleted = Object.hasOwn(completed, id)
    const item = isCompleted
      ? completed[id]
      : Object.hasOwn(fixed, id)
        ? fixed[id]
        : Object.hasOwn(visits, id)
          ? visits[id]
          : undefined
    if (
      !isRecord(item) ||
      (item.kind !== 'visit' && item.kind !== 'fixed') ||
      (item.placeId !== null && typeof item.placeId !== 'string') ||
      !validMinute(item.minutes) ||
      item.minutes === 0
    )
      throw new Error('行程項目資料格式有誤。')
    const { start } = item
    if ((start !== null && !validMinute(start)) || (start === null && item.kind === 'fixed')) {
      throw new Error('行程項目開始時間有誤。')
    }
    const { routeRevision } = item
    if (routeRevision !== undefined && !validRouteRevision(routeRevision))
      throw new Error('行程路段版本有誤。')
    return {
      ...parsePoint(item),
      id,
      completed: isCompleted,
      ...(routeRevision === undefined ? {} : { routeRevision }),
      kind: item.kind,
      placeId: item.placeId,
      minutes: item.minutes,
      start,
      opening: parseOpening(item.opening),
    }
  })
  return {
    day,
    timeZone,
    revision,
    draft: {
      start: config.start,
      end: config.end,
      mode: config.mode,
      items,
      origin: config.origin === null ? null : parsePoint(config.origin),
      destination: config.destination === null ? null : parsePoint(config.destination),
      overrides: parseOverrides(config.overrides),
      ...(resume ? { resume } : {}),
    },
  }
}

export function listenDays(
  db: Firestore,
  tripId: string,
  read: (value: Map<number, SavedDay>, malformed: Set<number>) => void,
  fail: () => void,
) {
  return onSnapshot(
    collection(db, 'trips', tripId, 'days'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      const days = new Map<number, SavedDay>()
      const malformed = new Set<number>()
      for (const entry of snapshot.docs) {
        try {
          const day = decodeSavedDay(entry.data(), entry.id)
          days.set(day.day, day)
        } catch {
          malformed.add(Number(entry.id))
        }
      }
      read(days, malformed)
    },
    fail,
  )
}

export async function saveDay(
  db: Firestore,
  tripId: string,
  day: number,
  timeZone: string,
  baseRevision: number,
  draft: DayDraft,
  scheduleRevision?: number,
) {
  if (!evaluateDay(draft).canSave) throw new DayReviewError('請先解決衝突，再儲存共用行程。')
  if (!itineraryFitsTimeZone(day, draft, timeZone))
    throw new DayReviewError('時間遇到時區切換，請調整活動或交通時段後再儲存。')
  const root = doc(db, 'trips', tripId)
  const reference = doc(root, 'days', String(day))
  const { items, ...config } = draft
  const visits = Object.fromEntries(
    items
      .filter((item) => item.kind === 'visit' && !item.completed)
      .map((item) => [item.id, encodeItem(item)]),
  )
  const fixed = Object.fromEntries(
    items
      .filter((item) => item.kind === 'fixed' && !item.completed)
      .map((item) => [item.id, encodeItem(item)]),
  )
  return runTransaction(db, async (transaction) => {
    const [trip, current, inputs] = await Promise.all([
      transaction.get(root),
      transaction.get(reference),
      scheduleRevision === undefined
        ? undefined
        : transaction.get(doc(root, 'meta', 'scheduleInputs')),
    ])
    if (
      (current.data()?.revision ?? 0) !== baseRevision ||
      trip.data()?.timeZone !== timeZone ||
      day < trip.data()?.startDay ||
      day > trip.data()?.endDay
    )
      throw new DayChangedError()
    const prefix = current.exists()
      ? rescuePrefixIds(decodeSavedDay(current.data(), String(day)).draft)
      : new Set<string>()
    if (
      current.exists() &&
      !preservesRescuePrefix(decodeSavedDay(current.data(), String(day)).draft, draft.items)
    )
      throw new DayReviewError('救援保留的已過活動須保留原始資料與順序。')
    if (inputs && inputs.data()?.revision !== scheduleRevision)
      throw new ScheduleInputsChangedError()
    const candidateIds = [
      ...new Set(
        items.flatMap((item) =>
          item.kind === 'visit' && !item.completed && item.placeId && !prefix.has(item.id)
            ? [item.placeId]
            : [],
        ),
      ),
    ]
    const candidates = new Map(
      await Promise.all(
        candidateIds.map(async (id) => {
          const entry = await transaction.get(doc(root, 'places', id))
          return [id, entry.exists() ? decodePlace(id, entry.data()) : null] as const
        }),
      ),
    )
    const changes = new Set<string>()
    const relocated = new Set<string>()
    const refreshed = items.map((item) => {
      if (item.kind !== 'visit' || !item.placeId || item.completed || prefix.has(item.id))
        return item
      const place = candidates.get(item.placeId)
      if (!place)
        throw new DayReviewError('景點「' + item.name + '」已從收藏移除。請先調整該站。')
      const updated = {
        ...item,
        name: place.name,
        location: place.location,
        opening: place.hours[scheduledWeekday(day)],
      }
      if (!sameScheduleValue(updated, item)) changes.add(item.name)
      if (!sameScheduleValue(updated.location, item.location)) relocated.add(item.id)
      return updated
    })
    if (changes.size) {
      throw new DayReviewError(
        '景點資料已更新，請重新核對 ' + [...changes].join('、') + ' 的時間及路段。',
        {
          ...draft,
          items: refreshed,
          overrides: draft.overrides.filter(
            (leg) => !relocated.has(leg.from) && !relocated.has(leg.to),
          ),
        },
      )
    }
    const revision = baseRevision + 1
    const previous = current.data()
    const previousIds = new Set(previous?.order ?? [])
    for (const item of items) {
      const stored = previous?.visits?.[item.id] ?? previous?.fixed?.[item.id]
      if (stored && (stored.routeRevision ?? 0) !== (item.routeRevision ?? 0)) {
        throw new DayChangedError()
      }
    }
    const order = items.map((item) => item.id)
    if (order.some((id) => !previousIds.has(id))) {
      transaction.set(doc(root, 'meta', 'dayAdditions'), { day, updatedAt: serverTimestamp() })
    }
    transaction.set(reference, {
      day,
      timeZone,
      revision,
      config,
      visits,
      fixed,
      completed: current.data()?.completed ?? {},
      order,
      updatedAt: serverTimestamp(),
    })
    return revision
  })
}
