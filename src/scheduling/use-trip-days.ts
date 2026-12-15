import type { Firestore } from 'firebase/firestore'
import { useEffect, useMemo, useState } from 'react'
import { DayChangedError, DayReviewError, listenDays, newDay, saveDay } from './day-store'
import type { SavedDay } from './day-store'
import type { DayDraft } from './manual-day'
import { rebaseDayDraft, sameScheduleValue } from './rebase-day'
import { useWarnUnsavedChanges } from '../lib/use-warn-unsaved-changes'

interface EditorState {
  baseRevision: number
  base: DayDraft
  draft: DayDraft
  error: string
  stale: boolean
  conflicts: string[]
}

export function useTripDays(db: Firestore, tripId: string, timeZone: string) {
  const [saved, setSaved] = useState<Map<number, SavedDay> | null>(null)
  const [invalidDays, setInvalidDays] = useState<Set<number>>(new Set())
  const [editors, setEditors] = useState(new Map<number, EditorState>())
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [busyDay, setBusyDay] = useState<number | null>(null)
  const [justSaved, setJustSaved] = useState<number | null>(null)
  const changed = useMemo(() => [...editors.values()].some(({ base, draft }) =>
    !sameScheduleValue(base, draft)), [editors])
  useWarnUnsavedChanges(changed)

  useEffect(
    () =>
      listenDays(
        db,
        tripId,
        (days, invalid) => {
          setSaved(days)
          setInvalidDays(invalid)
          setFailed(false)
        },
        () => {
          setSaved(null)
          setFailed(true)
        },
      ),
    [db, tripId, retry],
  )

  const scheduledIds = useMemo(
    () =>
      saved === null
        ? undefined
        : new Set(
            [...saved.values()].flatMap((record) =>
              record.draft.items.flatMap((item) => item.placeId ?? []),
            ),
          ),
    [saved],
  )

  function writeEditor(
    day: number,
    updater: (current: EditorState | undefined) => EditorState | undefined,
  ) {
    setEditors((previous) => {
      const editor = updater(previous.get(day))
      const next = new Map(previous)
      if (editor) next.set(day, editor)
      else next.delete(day)
      return next
    })
  }

  function open(day: number, keepDraft = false, refreshPlaces?: (draft: DayDraft) => DayDraft) {
    if (!saved || invalidDays.has(day)) return
    const existing = saved.get(day)
    const base = existing?.draft ?? newDay()
    setJustSaved(null)
    writeEditor(day, (previous) => {
      const reconciled =
        keepDraft && previous
          ? rebaseDayDraft(previous.base, previous.draft, base)
          : { draft: base, conflicts: [] }
      return {
        baseRevision: existing?.revision ?? 0,
        base,
        ...reconciled,
        draft: refreshPlaces?.(reconciled.draft) ?? reconciled.draft,
        error: '',
        stale: false,
      }
    })
  }

  async function submit(day: number) {
    const editor = editors.get(day)
    if (!editor || busyDay !== null || invalidDays.has(day) || editor.conflicts.length > 0) return
    setBusyDay(day)
    try {
      const revision = await saveDay(db, tripId, day, timeZone, editor.baseRevision, editor.draft)
      setSaved((current) => {
        if (!current || (current.get(day)?.revision ?? 0) >= revision) return current
        return new Map(current).set(day, { day, revision, timeZone, draft: editor.draft })
      })
      writeEditor(day, () => undefined)
      setJustSaved(day)
    } catch (error) {
      writeEditor(
        day,
        (current) =>
          current && {
            ...current,
            stale: error instanceof DayChangedError,
            draft: error instanceof DayReviewError && error.draft ? error.draft : current.draft,
            error:
              error instanceof DayChangedError || error instanceof DayReviewError
                ? error.message
                : '共用行程尚未儲存，草稿已保留。請確認旅程權限與連線。',
          },
      )
    } finally {
      setBusyDay(null)
    }
  }

  return {
    saved,
    editors,
    invalidDays,
    scheduledIds,
    failed,
    justSaved,
    busyDay,
    open,
    submit,
    refresh: () => {
      setFailed(false)
      setRetry((value) => value + 1)
    },
    cancel: (day: number) => writeEditor(day, () => undefined),
    resolveConflicts: (day: number) =>
      writeEditor(day, (current) => current && { ...current, conflicts: [] }),
    change: (day: number, draft: DayDraft) =>
      writeEditor(day, (current) => current && { ...current, draft, error: '' }),
  }
}
