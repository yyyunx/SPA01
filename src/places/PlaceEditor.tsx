import type { FormEvent } from 'react'
import {
  displayOpeningDay,
  parseOpeningIntervals,
  parsePlaceCoordinates,
  placeCategories,
  weekdayKeys,
  weekdays,
} from './place'
import type { PlaceCategory, PlaceValues, Weekday } from './place'

export type PlaceDraft = {
  name: string
  category: PlaceCategory
  latitude: string
  longitude: string
  sourceUrl: string
  notes: string
  stayMinutes: string
  hours: Record<Weekday, string>
}

export function draftPlace(value?: Partial<PlaceValues>): PlaceDraft {
  return {
    name: value?.name ?? '',
    category: value?.category ?? 'other',
    latitude: value?.location?.lat.toString() ?? '',
    longitude: value?.location?.lng.toString() ?? '',
    sourceUrl: value?.sourceUrl ?? '',
    notes: value?.notes ?? '',
    stayMinutes: String(value?.stayMinutes ?? 45),
    hours: Object.fromEntries(
      weekdayKeys.map((day) => [day, displayOpeningDay(value?.hours?.[day] ?? null)]),
    ) as Record<Weekday, string>,
  }
}

export function placeValues(draft: PlaceDraft): PlaceValues {
  const name = draft.name.trim()
  if (name.length === 0 || name.length > 100 || /\p{Cc}/u.test(name))
    throw new Error('景點名稱需為 1 至 100 個字元。')
  const { category } = draft
  const notes = draft.notes.trim()
  if (notes.length > 600) throw new Error('景點備註最多 600 個字元。')
  const enteredSource = draft.sourceUrl.trim()
  let sourceUrl = ''
  if (enteredSource) {
    const url = URL.canParse(enteredSource) ? new URL(enteredSource) : null
    if (
      !url ||
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      url.username ||
      url.password ||
      url.href.length > 1024
    ) {
      throw new Error('請輸入有效的 HTTP 或 HTTPS 來源連結。')
    }
    sourceUrl = url.href
  }
  const stayMinutes = Number(draft.stayMinutes)
  if (!Number.isInteger(stayMinutes) || stayMinutes < 1 || stayMinutes > 1440)
    throw new Error('停留時間須為 1 至 1440 分鐘的整數。')
  const location = parsePlaceCoordinates(draft.latitude, draft.longitude)
  const hours = Object.fromEntries(
    weekdayKeys.map((day) => {
      try {
        return [day, parseOpeningIntervals(draft.hours[day])]
      } catch (error) {
        throw new Error(
          weekdays[day] + '的' + (error instanceof Error ? error.message : '營業時間格式有誤。'),
          { cause: error },
        )
      }
    }),
  ) as PlaceValues['hours']
  return { name, category, location, sourceUrl, notes, stayMinutes, hours }
}

export function PlaceEditor({
  draft,
  existing,
  busy,
  canWrite,
  duplicates,
  update,
  save,
  cancel,
}: {
  draft: PlaceDraft
  existing: boolean
  busy: boolean
  canWrite: boolean
  duplicates: string[]
  update: (value: PlaceDraft) => void
  save: () => void
  cancel: () => void
}) {
  function field(
    key: Exclude<keyof PlaceDraft, 'category' | 'hours' | 'notes'>,
    label: string,
    options: { inputMode?: 'decimal' | 'numeric'; maxLength?: number } = {},
  ) {
    return (
      <label className="form-field">
        {label}
        <input
          value={draft[key]}
          {...options}
          onChange={(event) => update({ ...draft, [key]: event.target.value })}
        />
      </label>
    )
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (canWrite && !busy) save()
  }

  return (
    <section className="places-editor trip-form-panel" aria-labelledby="place-editor-heading">
      <h3 id="place-editor-heading" tabIndex={-1}>
        {existing ? '編輯景點' : '新增景點'}
      </h3>
      <form className="form-stack" onSubmit={submit} noValidate>
        <fieldset className="trip-form-fields" disabled={busy}>
          {field('name', '景點名稱', { maxLength: 100 })}
          <div className="trip-form-row">
            <label className="form-field">
              主要分類
              <select
                value={draft.category}
                onChange={(event) =>
                  update({ ...draft, category: event.target.value as PlaceCategory })
                }
              >
                {Object.entries(placeCategories).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {field('stayMinutes', '停留分鐘', { inputMode: 'numeric' })}
          </div>
          <div className="trip-form-row">
            {field('latitude', '緯度', { inputMode: 'decimal' })}
            {field('longitude', '經度', { inputMode: 'decimal' })}
          </div>
          {field('sourceUrl', '來源連結（選填）', { maxLength: 1024 })}
          <label className="form-field">
            備註（選填）
            <textarea
              rows={2}
              maxLength={600}
              value={draft.notes}
              onChange={(event) => update({ ...draft, notes: event.target.value })}
            />
          </label>
          <details className="places-hours">
            <summary>設定每週營業時間</summary>
            <p>留白表示待確認。休館填「休息」。多段時間可輸入 08:30–12:00, 13:00–17:30。</p>
            {weekdayKeys.map((day) => (
              <label className="form-field" key={day}>
                {weekdays[day]}
                <input
                  value={draft.hours[day]}
                  onChange={(event) =>
                    update({ ...draft, hours: { ...draft.hours, [day]: event.target.value } })
                  }
                />
              </label>
            ))}
          </details>
        </fieldset>
        {duplicates.length > 0 && (
          <p className="notice" role="status">
            附近已有同名收藏（{duplicates.join('、')}）。請核對後再決定是否儲存。
          </p>
        )}
        <div className="trip-actions">
          <button className="button button-primary" type="submit" disabled={busy || !canWrite}>
            {busy ? '正在儲存…' : duplicates.length ? '仍要儲存' : '儲存景點'}
          </button>
          <button
            className="button button-outlined"
            type="button"
            disabled={busy}
            onClick={cancel}
          >
            取消
          </button>
        </div>
      </form>
    </section>
  )
}
