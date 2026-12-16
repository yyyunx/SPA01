import { sameScheduleValue } from '../scheduling/rebase-day'
import type { TripValues } from '../trips/trip-calendar'
import { createGuestTrip, guestPreferenceOwner, guestScheduleInput } from './guest-trip'
import type { GuestTrip } from './guest-trip'
import { decodeGuestTrip } from './guest-validation'
import { preservesRescuePrefix, rescuePrefixIds } from '../scheduling/rescue-anchors'
import { evaluateDay } from '../scheduling/manual-day'
import type { DayDraft } from '../scheduling/manual-day'
import { rescuePlan } from '../scheduling/rescue-plan'
import type { RescueEvent } from '../scheduling/rescue-plan'
import { composeRescueDay } from '../scheduling/rescue-day'

const key = 'tripsync-custom-guest-v1'
export class GuestChangedError extends Error {
  constructor() {
    super('本機旅程已有新版，這份草稿尚未套用，請重新讀取後再核對。')
  }
}

export function readGuestTrip(): GuestTrip | null {
  let stored: string | null
  try {
    stored = sessionStorage.getItem(key)
  } catch {
    throw new Error('此分頁無法使用本機儲存空間，請確認瀏覽器權限後重試。')
  }
  if (stored === null) return null
  try {
    return decodeGuestTrip(JSON.parse(stored))
  } catch {
    throw new Error('本機自訂旅程資料格式無法辨識，原資料尚未覆寫或刪除。')
  }
}

function writeGuestTrip(value: GuestTrip) {
  const checked = decodeGuestTrip(value)
  try {
    sessionStorage.setItem(key, JSON.stringify(checked))
  } catch {
    throw new Error('本機旅程尚未儲存，請確認此分頁的儲存空間與權限。原資料仍保留。')
  }
  return checked
}

export function storeNewGuestTrip(settings: TripValues) {
  if (readGuestTrip() !== null) throw new Error('此分頁已有自訂旅程，請先回到原旅程。')
  return writeGuestTrip(createGuestTrip(settings))
}

export function saveGuestTrip(localId: string, expectedRevision: number, value: GuestTrip) {
  return writeGuestTrip(nextGuestTripRevision(readGuestTrip(), localId, expectedRevision, value))
}

export function nextGuestTripRevision(
  current: GuestTrip | null,
  localId: string,
  expectedRevision: number,
  value: GuestTrip,
) {
  if (
    !current ||
    current.localId !== localId ||
    current.revision !== expectedRevision ||
    value.localId !== localId
  )
    throw new GuestChangedError()
  for (const day of current.days) {
    const next = value.days.find((entry) => entry.day === day.day)
    if (
      !next ||
      next.revision !== day.revision + (sameScheduleValue(day.draft, next.draft) ? 0 : 1)
    )
      throw new Error('本機每日行程版本未正確配對，尚未儲存。')
    protectPast(day.draft, next.draft)
  }
  if (!sameScheduleValue(current.rescueHistory, value.rescueHistory))
    throw new Error('救援歷史只能與救援行程一起保存。')
  return { ...value, revision: current.revision + 1 }
}

function protectPast(original: DayDraft, next: DayDraft) {
  const prefix = rescuePrefixIds(original)
  const protectedItems = original.items.filter((item) => item.completed || prefix.has(item.id))
  if (
    !preservesRescuePrefix(original, next.items) ||
    !sameScheduleValue(original.resume, next.resume)
  )
    throw new Error('已過活動與救援錨點不可重新編排。')
  if (!protectedItems.length) return
  const before = evaluateDay(original)
  const after = evaluateDay(next)
  if (
    !sameScheduleValue(original.origin, next.origin) ||
    original.start !== next.start ||
    original.mode !== next.mode ||
    protectedItems.some((item) => {
      const row = before.rows.find(({ id }) => id === item.id)
      const changed = after.rows.find(({ id }) => id === item.id)
      return (
        !sameScheduleValue(
          item,
          next.items.find(({ id }) => id === item.id),
        ) || !sameScheduleValue(row, changed)
      )
    })
  )
    throw new Error('已完成活動及其原始交通與時刻不可修改。')
}

type RescueContext = Parameters<typeof rescuePlan>[4]
interface GuestRescueRequest {
  id: string
  localId: string
  revision: number
  dayRevision: number
  event: RescueEvent
  context: RescueContext
  selected: string[]
}
const previewKey = (localId: string, day: number) => `tripsync-custom-rescue-v1:${localId}:${day}`

function currentGuest(localId: string, revision?: number) {
  const current = readGuestTrip()
  if (
    !current ||
    current.localId !== localId ||
    (revision !== undefined && current.revision !== revision)
  )
    throw new GuestChangedError()
  return current
}

export function readGuestRescueInputs(localId: string, day: number) {
  return guestRescueInputs(currentGuest(localId), day)
}

export function guestRescueInputs(trip: GuestTrip, day: number) {
  const input = guestScheduleInput(trip, day)
  return { ...input, validVotes: trip.votes, scheduleRevision: trip.revision, trip }
}

function planGuestRescue(
  trip: GuestTrip,
  request: Pick<GuestRescueRequest, 'event' | 'context' | 'selected'>,
) {
  const { context, event, selected } = request
  if (context.timeZone !== trip.settings.timeZone) throw new Error('救援時區與本機旅程不符。')
  const input = guestScheduleInput(trip, context.day)
  const chosen = new Set(selected)
  if (
    chosen.size > 20 ||
    input.candidates.some(({ required, item }) => required && !chosen.has(item.id)) ||
    selected.some((id) => !input.candidates.some(({ item }) => item.id === id))
  )
    throw new Error('請選擇 20 個以內的有效候選，並包含全部必去景點。')
  const result = rescuePlan(
    input.original,
    input.candidates.filter(({ item }) => chosen.has(item.id)),
    trip.votes,
    event,
    context,
  )
  if (!result.canApply) throw new Error(result.message)
  return { result, input }
}

export function previewGuestRescue(
  localId: string,
  revision: number,
  event: RescueEvent,
  context: RescueContext,
  selected: ReadonlySet<string>,
) {
  const trip = currentGuest(localId, revision)
  const { request, result } = prepareGuestRescue(trip, event, context, selected)
  try {
    sessionStorage.setItem(previewKey(localId, context.day), JSON.stringify(request))
  } catch {
    throw new Error('救援預覽尚未保存，請確認本機儲存空間與權限。')
  }
  return { id: request.id, result }
}

export function prepareGuestRescue(
  trip: GuestTrip,
  event: RescueEvent,
  context: RescueContext,
  selected: ReadonlySet<string>,
) {
  const request: GuestRescueRequest = {
    id: crypto.randomUUID(),
    localId: trip.localId,
    revision: trip.revision,
    dayRevision: guestScheduleInput(trip, context.day).dayRevision,
    event,
    context,
    selected: [...selected],
  }
  return { request, result: planGuestRescue(trip, request).result }
}

export function applyGuestRescue(localId: string, day: number, id: string) {
  const current = currentGuest(localId)
  if (current.rescueHistory.some((entry) => entry.id === id && entry.day === day)) return current
  let request: GuestRescueRequest
  try {
    request = JSON.parse(
      sessionStorage.getItem(previewKey(localId, day)) ?? 'null',
    ) as GuestRescueRequest
    if (
      !request ||
      request.id !== id ||
      request.localId !== localId ||
      request.context.day !== day
    )
      throw new Error()
  } catch {
    throw new Error('救援草稿無法辨識或已有新版，請重新預覽。')
  }
  return writeGuestTrip(applyGuestRescueDraft(current, request))
}

export function applyGuestRescueDraft(current: GuestTrip, request: GuestRescueRequest): GuestTrip {
  if (current.localId !== request.localId) throw new GuestChangedError()
  if (current.revision !== request.revision) throw new GuestChangedError()
  const { id, context: { day } } = request
  const { input, result } = planGuestRescue(current, request)
  if (input.dayRevision !== request.dayRevision) throw new GuestChangedError()
  const target = composeRescueDay(input.original, result)
  const appliedRevision = current.revision + 1
  // 正式日程與歷史位於同一份資料，一次 setItem 成功後才回報套用完成。
  return {
    ...current,
    revision: appliedRevision,
    days: current.days.map((entry) =>
      entry.day === day ? { ...entry, revision: entry.revision + 1, draft: target } : entry,
    ),
    rescueHistory: [
      ...current.rescueHistory,
      {
        id,
        day,
        event: request.event,
        context: request.context,
        authorId: guestPreferenceOwner,
        inputRevision: current.revision,
        dayRevision: input.dayRevision,
        appliedRevision,
        createdAt: Date.now(),
        cost: result.difference.cost,
        changes: result.difference.changes,
      },
    ],
  }
}
