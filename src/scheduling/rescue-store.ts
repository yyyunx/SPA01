import {
  collection,
  doc,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import {
  DayChangedError,
  ScheduleInputsChangedError,
  decodeSavedDay,
  encodeItem,
} from './day-store'
import { rescuePlan } from './rescue-plan'
import type { RescueEvent } from './rescue-plan'
import { readSmartScheduleInputs } from './smart-schedule-store'
import { evaluateDay } from './manual-day'
import { itineraryFitsTimeZone } from './itinerary-timezone'
import { retainedResumePoints } from './rescue-anchors'

type RescueContext = Parameters<typeof rescuePlan>[4]

function draftReference(db: Firestore, tripId: string, uid: string, day: number) {
  return doc(db, 'trips', tripId, 'rescueDrafts', uid, 'days', String(day))
}

export async function persistRescuePreview(
  db: Firestore,
  tripId: string,
  uid: string,
  event: RescueEvent,
  context: RescueContext,
  selectedIds?: ReadonlySet<string>,
) {
  const inputs = await readSmartScheduleInputs(db, tripId, context.day, context.timeZone)
  if (
    selectedIds &&
    inputs.candidates.some(({ required, item }) => required && !selectedIds.has(item.id))
  )
    throw new Error('救援候選須包含全部必去景點。')
  const candidates = selectedIds
    ? inputs.candidates.filter(({ item }) => selectedIds.has(item.id))
    : inputs.candidates
  const result = rescuePlan(inputs.original, candidates, inputs.validVotes, event, context)
  if (!result.canApply) throw new Error(result.message)
  const root = doc(db, 'trips', tripId)
  const dayRef = doc(root, 'days', String(context.day))
  const inputRef = doc(root, 'meta', 'scheduleInputs')
  const record = draftReference(db, tripId, uid, context.day)
  const id = crypto.randomUUID()
  const rows = new Map(result.plan.evaluation.rows.map((row) => [row.id, row]))
  const items = [
    ...result.prefix,
    ...result.plan.draft.items.map((item) => ({ ...item, start: rows.get(item.id)!.starts })),
  ]
  const { items: remaining, ...config } = result.plan.draft
  void remaining
  const prefixIds = new Set(result.prefix.map(({ id }) => id))
  const prefixOverrides = inputs.original.overrides.filter(
    ({ from, to }) => prefixIds.has(to) && (from === 'origin' || prefixIds.has(from)),
  )
  const fullConfig = result.prefix.length
    ? {
        ...config,
        start: inputs.original.start,
        origin: inputs.original.origin,
        overrides: [
          ...new Map(
            [...config.overrides, ...prefixOverrides].map((leg) => [
              JSON.stringify([leg.from, leg.to]),
              leg,
            ]),
          ).values(),
        ],
        resume: {
          afterId: result.prefix.at(-1)!.id,
          at: result.anchor,
          point: config.origin!,
          previous: retainedResumePoints(
            inputs.original,
            new Set(result.prefix.map(({ id }) => id)),
          ),
        },
      }
    : config
  const target = {
    day: context.day,
    timeZone: context.timeZone,
    revision: inputs.dayRevision + 1,
    config: fullConfig,
    visits: Object.fromEntries(
      items
        .filter((item) => item.kind === 'visit' && !item.completed)
        .map((item) => [item.id, encodeItem(item)]),
    ),
    fixed: Object.fromEntries(
      items
        .filter((item) => item.kind === 'fixed' && !item.completed)
        .map((item) => [item.id, encodeItem(item)]),
    ),
    completed: {},
    order: items.map(({ id }) => id),
  }
  await runTransaction(db, async (transaction) => {
    const [current, epoch, member] = await Promise.all([
      transaction.get(dayRef),
      transaction.get(inputRef),
      transaction.get(doc(root, 'tripMembers', uid)),
    ])
    if (current.data()?.revision !== inputs.dayRevision) throw new DayChangedError()
    if (epoch.data()?.revision !== inputs.scheduleRevision) throw new ScheduleInputsChangedError()
    target.completed = current.data()?.completed ?? {}
    transaction.set(record, {
      id,
      authorId: uid,
      authorName: member.data()?.displayName ?? '旅伴',
      day: context.day,
      timeZone: context.timeZone,
      dayRevision: inputs.dayRevision,
      scheduleRevision: inputs.scheduleRevision,
      baseOrder: current.data()?.order ?? [],
      event,
      context: {
        day: context.day,
        timeZone: context.timeZone,
        now: context.now,
        location: context.location,
        ...(context.activeItemId ? { activeItemId: context.activeItemId } : {}),
      },
      target,
      differences: result.difference.changes,
      cost: result.difference.cost,
      createdAt: serverTimestamp(),
    })
  })
  return { id, result }
}

export async function readRescueHistory(db: Firestore, tripId: string) {
  const snapshot = await getDocsFromServer(
    query(
      collection(db, 'trips', tripId, 'rescueHistory'),
      orderBy('appliedAt', 'desc'),
      limit(20),
    ),
  )
  return snapshot.docs.map((entry) => {
    const data = entry.data()
    if (
      typeof data.authorName !== 'string' ||
      typeof data.day !== 'number' ||
      !data.event ||
      !Array.isArray(data.differences)
    )
      throw new Error('救援歷史格式有誤。')
    return {
      id: entry.id,
      authorName: data.authorName,
      day: data.day,
      event: data.event as RescueEvent,
      differences: data.differences as ReturnType<typeof rescuePlan>['difference']['changes'],
    }
  })
}

export async function applyRescue(
  db: Firestore,
  tripId: string,
  uid: string,
  day: number,
  id: string,
) {
  const root = doc(db, 'trips', tripId)
  const draftRef = draftReference(db, tripId, uid, day)
  const dayRef = doc(root, 'days', String(day))
  const historyRef = doc(root, 'rescueHistory', id)
  return runTransaction(db, async (transaction) => {
    const [draft, current, epoch, history] = await Promise.all([
      transaction.get(draftRef),
      transaction.get(dayRef),
      transaction.get(doc(root, 'meta', 'scheduleInputs')),
      transaction.get(historyRef),
    ])
    if (history.exists()) return
    const data = draft.data()
    if (!data || data.id !== id) throw new Error('救援草稿已有新版，請重新預覽。')
    if (data.dayRevision !== current.data()?.revision) throw new DayChangedError()
    if (data.scheduleRevision !== epoch.data()?.revision) throw new ScheduleInputsChangedError()
    const model = decodeSavedDay(
      { ...data.target, updatedAt: current.data()!.updatedAt },
      String(day),
    )
    if (
      !evaluateDay(model.draft).canSave ||
      !itineraryFitsTimeZone(day, model.draft, data.timeZone)
    )
      throw new Error('救援草稿有衝突，請重新預覽。')
    const now = serverTimestamp()
    if (data.target.order.some((itemId: string) => !data.baseOrder.includes(itemId)))
      transaction.set(doc(root, 'meta', 'dayAdditions'), { day, updatedAt: now })
    transaction.set(dayRef, { ...data.target, updatedAt: now, rescue: { id, authorId: uid } })
    transaction.set(historyRef, { ...data, appliedAt: now })
  })
}
