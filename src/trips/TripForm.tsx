import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Save } from 'lucide-react'
import { validateTripDraft } from './trip-calendar'
import type { TripDraft, TripValues } from './trip-calendar'
import { TripCalendarLockedError, TripChangedError } from './trip-store'

export const emptyTripDraft: TripDraft = {
  name: '',
  destination: '',
  startDate: '',
  endDate: '',
  timeZone: 'Asia/Taipei',
  coverUrl: '',
  description: '',
}

export function TripForm({
  initial,
  title,
  onSave,
  onCancel,
  onReload,
  canSave = true,
  local = false,
}: {
  initial: TripDraft
  title: string
  onSave: (value: TripValues) => Promise<void>
  onCancel: () => void
  onReload?: () => Promise<TripDraft>
  canSave?: boolean
  local?: boolean
}) {
  const [draft, setDraft] = useState(initial)
  const [base, setBase] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [needsReload, setNeedsReload] = useState(false)
  const [reloaded, setReloaded] = useState(false)
  const [invalid, setInvalid] = useState<keyof TripDraft | null>(null)
  const [confirmedTimeZone, setConfirmedTimeZone] = useState('')
  const needsTimeZoneConfirmation = Boolean(onReload) && draft.timeZone.trim() !== base.timeZone
  useEffect(() => {
    document.getElementById('trip-name')?.focus()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || needsReload || !canSave) return
    if (needsTimeZoneConfirmation && confirmedTimeZone !== draft.timeZone.trim()) return
    if (!local && !navigator.onLine) {
      setError('目前離線，草稿已保留。請在恢復連線後重試。')
      return
    }
    const checked = validateTripDraft(draft)
    if (!checked.ok) {
      setInvalid(checked.field)
      setError(checked.message)
      document.getElementById('trip-' + checked.field)?.focus()
      return
    }

    setInvalid(null)
    setError(null)
    setBusy(true)
    try {
      await onSave(checked.value)
    } catch (cause) {
      if (cause instanceof TripChangedError && onReload) setNeedsReload(true)
      setError(
        (local && cause instanceof Error) ||
          cause instanceof TripChangedError ||
          cause instanceof TripCalendarLockedError
          ? cause.message
          : '旅程尚未儲存，請確認網路後重試。',
      )
    } finally {
      setBusy(false)
    }
  }

  async function reloadKeepingDraft() {
    if (!onReload) return
    setBusy(true)
    try {
      const latest = await onReload()
      const merged = { ...latest }
      for (const key of Object.keys(draft) as Array<keyof TripDraft>) {
        if (draft[key] !== base[key]) merged[key] = draft[key]
      }
      setDraft(merged)
      setBase(latest)
      setNeedsReload(false)
      setReloaded(true)
      setError(null)
    } catch {
      setError('無法載入新版，草稿已保留。請檢查連線後重試。')
    } finally {
      setBusy(false)
    }
  }

  function field(
    key: keyof TripDraft,
    label: string,
    options: { type?: string; required?: boolean; list?: string } = {},
  ) {
    const id = 'trip-' + key
    return (
      <label className="form-field" htmlFor={id}>
        {label}
        <input
          id={id}
          {...options}
          aria-invalid={invalid === key}
          aria-describedby={invalid === key ? 'trip-form-error' : undefined}
          value={draft[key]}
          onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
        />
      </label>
    )
  }

  return (
    <section className="trip-form-panel" aria-labelledby="trip-form-title">
      <h2 id="trip-form-title">{title}</h2>
      <form className="form-stack" noValidate onSubmit={(event) => void submit(event)}>
        <fieldset disabled={busy} className="trip-form-fields">
          <div className="trip-form-row">
            {field('name', '旅程名稱', { required: true })}
            {field('destination', '目的地', { required: true })}
          </div>
          <div className="trip-form-row">
            {field('startDate', '開始日期', { type: 'date', required: true })}
            {field('endDate', '結束日期', { type: 'date', required: true })}
          </div>
          {field('timeZone', '旅程時區', { required: true, list: 'trip-timezones' })}
          {needsTimeZoneConfirmation && (
            <label className="trip-timezone-confirm">
              <input
                type="checkbox"
                checked={confirmedTimeZone === draft.timeZone.trim()}
                onChange={(event) =>
                  setConfirmedTimeZone(event.target.checked ? draft.timeZone.trim() : '')
                }
              />
              確認變更時區並重新驗證已排行程
            </label>
          )}
          <datalist id="trip-timezones">
            <option value="Asia/Taipei" />
            <option value="Asia/Tokyo" />
            <option value="Asia/Seoul" />
            <option value="Asia/Hong_Kong" />
            <option value="Asia/Singapore" />
            <option value="Europe/Paris" />
            <option value="America/Los_Angeles" />
            <option value="UTC" />
          </datalist>
          {field('coverUrl', '封面網址（選填）', { type: 'url' })}
          <label className="form-field" htmlFor="trip-description">
            旅程說明（選填）
            <textarea
              id="trip-description"
              rows={3}
              value={draft.description}
              aria-invalid={invalid === 'description'}
              aria-describedby={invalid === 'description' ? 'trip-form-error' : undefined}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>
        </fieldset>
        {error && (
          <p id="trip-form-error" className="notice notice-error" role="alert">
            {error}
          </p>
        )}
        {reloaded && !needsReload && (
          <p className="notice notice-success" role="status">
            已載入新版並保留你的修改，請核對後再儲存。
          </p>
        )}
        <div className="trip-actions">
          {needsReload && (
            <button
              className="button button-outlined"
              type="button"
              disabled={busy || !canSave}
              onClick={() => void reloadKeepingDraft()}
            >
              載入新版並保留草稿
            </button>
          )}
          <button
            className="button button-primary"
            type="submit"
            disabled={
              busy ||
              needsReload ||
              !canSave ||
              (needsTimeZoneConfirmation && confirmedTimeZone !== draft.timeZone.trim())
            }
          >
            <Save size={17} aria-hidden="true" /> {busy ? '正在儲存…' : '儲存旅程'}
          </button>
          <button
            className="button button-outlined"
            type="button"
            onClick={onCancel}
            disabled={busy}
          >
            取消
          </button>
        </div>
      </form>
    </section>
  )
}
