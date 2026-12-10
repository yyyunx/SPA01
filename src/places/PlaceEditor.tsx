import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  displayOpeningDay,
  parseOpeningIntervals,
  parsePlaceCoordinates,
  placeCategories,
  weekdayKeys,
  weekdays,
} from './place'
import type { PlaceCategory, PlaceLocation, PlaceValues, Weekday } from './place'
import { externalOsmSearch, findPlaceCandidates } from './place-catalog'
import type { PlaceCandidate } from './place-catalog'
import { googleMapsLink, placeSourceLink } from './place-links'
import { sameScheduleValue } from '../scheduling/rebase-day'
import { useWarnUnsavedChanges } from '../lib/use-warn-unsaved-changes'

export type PlaceDraft = {
  name: string
  category: PlaceCategory
  latitude: string
  longitude: string
  sourceUrl: string
  address: string
  mapsUrl: string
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
    address: value?.address ?? '',
    mapsUrl: value?.mapsUrl ?? '',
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
  const sourceUrl = placeSourceLink(enteredSource)
  if (enteredSource && !sourceUrl) throw new Error('請輸入有效的 HTTP 或 HTTPS 來源連結。')
  const address = draft.address.trim()
  if (address.length > 240) throw new Error('地址最多 240 個字元。')
  const enteredMaps = draft.mapsUrl.trim()
  const mapsUrl = googleMapsLink(enteredMaps)
  if (enteredMaps && !mapsUrl) throw new Error('請輸入有效的 HTTPS Google Maps 連結。')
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
  return {
    name, category, location, sourceUrl, notes, stayMinutes, hours,
    ...(address ? { address } : {}),
    ...(mapsUrl ? { mapsUrl } : {}),
  }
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
  destination = '',
  preview,
  pickOnMap,
}: {
  draft: PlaceDraft
  existing: boolean
  busy: boolean
  canWrite: boolean
  duplicates: string[]
  update: (value: PlaceDraft) => void
  save: () => void
  cancel: () => void
  destination?: string
  preview?: (point: PlaceLocation) => void
  pickOnMap?: () => void
}) {
  const request = useRef(0)
  const [search, setSearch] = useState<{
    query: string
    status: 'loading' | 'ready' | 'error'
    results: PlaceCandidate[]
  } | null>(null)
  const [manual, setManual] = useState(existing || Boolean(draft.latitude || draft.longitude))
  const [initialDraft] = useState(draft)
  useWarnUnsavedChanges(!sameScheduleValue(initialDraft, draft))
  const [picked, setPicked] = useState<PlaceCandidate | null>(null)

  async function lookup() {
    const query = draft.name.trim()
    if (!query) return
    const id = ++request.current
    setSearch({ query, status: 'loading', results: [] })
    try {
      const results = await findPlaceCandidates(query, destination)
      if (request.current === id) setSearch({ query, status: 'ready', results })
    } catch {
      if (request.current === id) setSearch({ query, status: 'error', results: [] })
    }
  }

  function applyCandidate(candidate: PlaceCandidate) {
    setPicked(candidate)
    setSearch(null)
    setManual(true)
    update({
      ...draft,
      name: candidate.name,
      category: candidate.category,
      address: candidate.address,
      latitude: String(candidate.location.lat),
      longitude: String(candidate.location.lng),
      sourceUrl: candidate.sourceUrl,
      mapsUrl: '',
      hours: draftPlace().hours,
    })
  }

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
          onKeyDown={key === 'name' && !existing ? (event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              if (search?.status !== 'loading') void lookup()
            }
          } : undefined}
          onChange={(event) => {
            if (key === 'name') {
              request.current++
              setSearch(null)
              setPicked(null)
            }
            update({ ...draft, [key]: event.target.value })
          }}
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
          <div className="place-search-row">
            {field('name', '景點名稱', { maxLength: 100 })}
            <button
              className="button button-outlined"
              type="button"
              disabled={!draft.name.trim() || search?.status === 'loading'}
              onClick={() => void lookup()}
            >
              搜尋
            </button>
          </div>
          {picked && <p className="place-muted" role="status">已帶入 {picked.name}，確認後儲存。</p>}
          {search && (
            <div className="place-search-results">
              {search.status === 'loading' ? (
                <p role="status">正在搜尋景點…</p>
              ) : (
                <>
                  <p role="status">
                    {search.status === 'error'
                      ? '景點搜尋暫時無法使用，你仍可手動新增。'
                      : search.results.length
                        ? `找到 ${search.results.length} 個候選，請核對地址後選擇。`
                        : '找不到符合的景點，你仍可手動新增。'}
                  </p>
                  {search.results.length > 0 && (
                    <ul aria-label="景點搜尋候選">
                      {search.results.map((candidate) => (
                        <li key={candidate.id}>
                          <div>
                            <strong>{candidate.name}</strong>
                            <p>{candidate.address} · {placeCategories[candidate.category]}</p>
                            <a href={candidate.sourceUrl} target="_blank" rel="noreferrer">資料來源</a>
                          </div>
                          <div className="place-card-actions">
                            {preview && <button type="button" className="text-button"
                              onClick={() => preview(candidate.location)}>在地圖預覽</button>}
                            <button type="button" className="button button-outlined"
                              onClick={() => applyCandidate(candidate)}>使用此景點</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="place-card-actions">
                    <button type="button" className="text-button" onClick={() => {
                      setManual(true)
                      setSearch(null)
                      requestAnimationFrame(() => document.getElementById('place-details')?.focus())
                    }}>手動填寫</button>
                    <a href={externalOsmSearch(search.query, destination)}
                      target="_blank" rel="noreferrer">在 OpenStreetMap 搜尋</a>
                  </div>
                </>
              )}
            </div>
          )}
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
          <details className="places-hours" open={manual}
            onToggle={(event) => setManual(event.currentTarget.open)}>
            <summary id="place-details">位置與連結（選填）</summary>
            {field('address', '地址（選填）', { maxLength: 240 })}
            <div className="trip-form-row">
              {field('latitude', '緯度', { inputMode: 'decimal' })}
              {field('longitude', '經度', { inputMode: 'decimal' })}
            </div>
            {pickOnMap && <button className="button button-outlined" type="button"
              onClick={pickOnMap}>在地圖選擇位置</button>}
            {field('mapsUrl', 'Google Maps 連結（選填）', { maxLength: 1024 })}
            <small className="place-muted">可貼上從 Google Maps 景點資訊複製的分享連結。</small>
            {field('sourceUrl', '來源連結（選填）', { maxLength: 1024 })}
          </details>
          <details className="places-hours">
            <summary>備註與營業時間（選填）</summary>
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
