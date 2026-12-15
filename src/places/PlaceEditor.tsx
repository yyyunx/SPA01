import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { PlaceDirections } from './PlaceFacts'
import {
  applyMapsReference,
  applyPlaceCandidate,
  draftLocation,
  movePlaceDraft,
} from './place-draft'
import type { PlaceDraft } from './place-draft'
import { externalOsmSearch, findPlaceCandidates } from './place-catalog'
import type { PlaceCandidate } from './place-catalog'
import { classifyMapsLink, coordinatesFromMapsLink } from './place-links'
import { GoogleHoursEditor } from './GooglePlaceHours'
import {
  distanceMeters,
  parsePlaceCoordinates,
  placeCategories,
  weekdayKeys,
  weekdays,
} from './place'
import type { PlaceCategory, PlaceLocation } from './place'
import { sameScheduleValue } from '../scheduling/rebase-day'
import { useWarnUnsavedChanges } from '../lib/use-warn-unsaved-changes'

export { draftPlace, placeValues } from './place-draft'
export type { PlaceDraft } from './place-draft'

type SearchResult = {
  query: string
  intent: 'replace' | 'locate'
  results: PlaceCandidate[]
  mapsUrl?: string
  pending?: boolean
  failed?: boolean
}

function CoordinateEditor({
  point,
  apply,
}: {
  point: PlaceLocation | null
  apply: (point: PlaceLocation | null) => void
}) {
  const [lat, setLat] = useState(point?.lat.toString() ?? '')
  const [lng, setLng] = useState(point?.lng.toString() ?? '')
  const [error, setError] = useState('')
  return (
    <details>
      <summary>手動輸入座標</summary>
      <div className="trip-form-row">
        <label className="form-field">
          緯度
          <input
            inputMode="decimal"
            value={lat}
            onChange={(event) => setLat(event.target.value)}
          />
        </label>
        <label className="form-field">
          經度
          <input
            inputMode="decimal"
            value={lng}
            onChange={(event) => setLng(event.target.value)}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        className="text-button"
        onClick={() => {
          try {
            const location = parsePlaceCoordinates(lat, lng)
            setError('')
            apply(location)
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : '座標格式有誤。')
          }
        }}
      >
        套用座標
      </button>
    </details>
  )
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
  page = false,
  extraFields,
  extraFieldsChanged = false,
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
  page?: boolean
  extraFields?: ReactNode
  extraFieldsChanged?: boolean
}) {
  const request = useRef(0)
  const [initialDraft] = useState(draft)
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<SearchResult | null>(null)
  const [message, setMessage] = useState('')
  const [details, setDetails] = useState(false)
  const [identified, setIdentified] = useState(existing || Boolean(draft.name))
  const [lookupRequired, setLookupRequired] = useState(false)
  useWarnUnsavedChanges(
    extraFieldsChanged || lookupRequired || !sameScheduleValue(initialDraft, draft),
  )
  const Heading = page ? 'h1' : 'h3'
  const point = draftLocation(draft)
  const review = draft.locationReview
  const hasReview = review && Object.values(review).some(Boolean)

  async function search(input: string, intent: SearchResult['intent'] = 'replace') {
    const text = input.trim()
    if (!text) return
    const id = ++request.current
    const link = intent === 'replace' ? classifyMapsLink(text) : null
    const looksLikeUrl = /^(?:https?:\/\/|www\.|maps\.app\.goo\.gl\/)/iu.test(text)
    setMessage('')
    if (!link && intent === 'replace' && looksLikeUrl) {
      setResult(null)
      setMessage('請貼上有效的 HTTPS Google Maps 分享連結。')
      return
    }
    setLookupRequired(false)
    const pinned = link ? coordinatesFromMapsLink(text) : null
    const hinted =
      link && (!pinned || link.kind === 'provided') && link.query !== '景點' ? link.query : ''
    const nameHint = hinted && (link?.kind === 'provided' || !draft.name) ? hinted : undefined
    const next = link ? applyMapsReference(draft, text, nameHint) : draft
    if (link) {
      update(next)
      setIdentified(true)
    }
    if (link && !hinted) {
      setResult(null)
      setDetails(true)
      setMessage(
        pinned
          ? '已帶入位置，請確認景點名稱。'
          : '已保留分享連結。請填寫景點名稱，或用地址搜尋定位。',
      )
      return
    }
    const lookup = hinted || text
    const state = { query: lookup, intent, mapsUrl: link?.link, results: [] }
    setResult({ ...state, pending: true })
    try {
      const matches = await findPlaceCandidates(lookup, destination, intent === 'locate')
      if (request.current !== id) return
      const candidates = pinned
        ? matches.filter((candidate) => distanceMeters(candidate.location, pinned) <= 150)
        : matches
      setResult({ ...state, results: candidates })
      if (!candidates.length) {
        setIdentified(true)
        setDetails(true)
      }
    } catch {
      if (request.current !== id) return
      setResult({ ...state, failed: true })
      setIdentified(true)
      setDetails(true)
    }
  }

  function choose(candidate: PlaceCandidate, searchResult: SearchResult) {
    const stored = classifyMapsLink(draft.mapsUrl)
    const unresolved = !point && stored?.kind === 'provided' && !stored.query
    const reference = searchResult.mapsUrl ?? (unresolved ? draft.mapsUrl : '')
    update(applyPlaceCandidate(draft, candidate, searchResult.intent, reference))
    setIdentified(true)
    setQuery('')
    setResult(null)
    setLookupRequired(false)
    setMessage('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lookupRequired) {
      void search(query)
      return
    }
    if (canWrite && !busy && !result?.pending) save()
  }

  const mapPlace = { ...draft, location: point }

  return (
    <section className="places-editor trip-form-panel" aria-labelledby="place-editor-heading">
      <Heading id="place-editor-heading" tabIndex={-1}>
        {existing ? '編輯景點' : '新增景點'}
      </Heading>
      <form className="form-stack" onSubmit={submit} noValidate>
        <fieldset className="trip-form-fields" disabled={busy}>
          <div className="place-search-row">
            <label className="form-field">
              搜尋景點名稱、地址或 Google Maps 連結
              <input
                value={query}
                placeholder="景點名稱、地址或 Google Maps 分享連結"
                maxLength={1024}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  if (!result?.pending) void search(query)
                }}
                onChange={(event) => {
                  const value = event.target.value
                  request.current++
                  setQuery(value)
                  setResult(null)
                  setMessage('')
                  const isLink = /^(?:https?:\/\/|www\.|maps\.app\.goo\.gl\/)/iu.test(
                    value.trim(),
                  )
                  setLookupRequired(isLink)
                  if (!identified && !isLink) update({ ...draft, name: value.slice(0, 100) })
                }}
              />
            </label>
            <button
              className="button button-outlined"
              type="button"
              disabled={!query.trim() || result?.pending}
              onClick={() => void search(query)}
            >
              搜尋
            </button>
          </div>
          {message && (
            <p className="place-muted" role="status">
              {message}
            </p>
          )}
          {result && (
            <div className="place-search-results">
              <p role="status">
                {result.pending
                  ? '正在搜尋景點…'
                  : result.failed
                    ? '景點搜尋暫時無法使用，你仍可手動新增。'
                    : result.results.length
                      ? '請核對名稱與地址，再選擇景點。'
                      : '找不到符合的景點，你仍可手動新增。'}
              </p>
              {result.results.length > 0 && (
                <ul aria-label="景點搜尋候選">
                  {result.results.map((candidate) => (
                    <li key={candidate.id}>
                      <div>
                        <strong>{candidate.name}</strong>
                        <p>
                          {candidate.address} · {placeCategories[candidate.category]}
                        </p>
                        <a href={candidate.sourceUrl} target="_blank" rel="noreferrer">
                          資料來源
                        </a>
                      </div>
                      <div className="place-card-actions">
                        {preview && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => preview(candidate.location)}
                          >
                            在地圖預覽
                          </button>
                        )}
                        <button
                          type="button"
                          className="button button-outlined"
                          onClick={() => choose(candidate, result)}
                        >
                          {result.intent === 'locate' ? '使用此位置' : '使用此景點'}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {!result.pending && (
                <div className="place-card-actions">
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setIdentified(true)
                      setDetails(true)
                      setResult(null)
                      requestAnimationFrame(() =>
                        document.getElementById('place-details')?.focus(),
                      )
                    }}
                  >
                    手動填寫
                  </button>
                  {(result.failed || !result.results.length) && (
                    <a
                      href={externalOsmSearch(result.query, destination)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      在 OpenStreetMap 搜尋
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
          {(identified || draft.name || point) && (
            <article className="place-editor-card" aria-label="景點確認">
              <strong>{draft.name || '待命名景點'}</strong>
              {draft.address && <span>{draft.address}</span>}
              <small className="place-muted">{point ? '已定位' : '尚未定位'}</small>
              <PlaceDirections place={mapPlace} destination={destination} />
            </article>
          )}
          {!identified && !point && !result?.pending && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setIdentified(true)
                setDetails(true)
              }}
            >
              建立自訂地點
            </button>
          )}
          <div className="trip-form-row">
            <label className="form-field">
              景點分類
              <select
                value={draft.category}
                onChange={(event) =>
                  update({ ...draft, category: event.target.value as PlaceCategory })
                }
              >
                {Object.entries(placeCategories).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              停留分鐘
              <input
                type="number"
                min={1}
                max={1440}
                value={draft.stayMinutes}
                onChange={(event) => update({ ...draft, stayMinutes: event.target.value })}
              />
            </label>
          </div>
          <label className="form-field">
            備註
            <textarea
              rows={2}
              maxLength={600}
              value={draft.notes}
              onChange={(event) => update({ ...draft, notes: event.target.value })}
            />
          </label>
          {hasReview && (
            <div className="notice" role="status">
              <p>位置已變更。請確認原地址或景點連結是否仍適用。</p>
              {review.address && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    update({
                      ...draft,
                      address: review.address,
                      locationReview: { ...review, address: '' },
                    })
                  }
                >
                  沿用原地址：{review.address}
                </button>
              )}
              {(review.mapsUrl || review.sourceUrl) && (
                <>
                  <a href={review.mapsUrl || review.sourceUrl} target="_blank" rel="noreferrer">
                    核對原景點連結
                  </a>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      update({
                        ...draft,
                        mapsUrl: review.mapsUrl || review.sourceUrl,
                        locationReview: { ...review, mapsUrl: '', sourceUrl: '' },
                      })
                    }
                  >
                    仍是同一景點，沿用連結
                  </button>
                </>
              )}
              <button
                type="button"
                className="text-button"
                onClick={() => update({ ...draft, locationReview: undefined })}
              >
                使用修正後的位置
              </button>
            </div>
          )}
          <details
            className="places-hours"
            open={details}
            onToggle={(event) => setDetails(event.currentTarget.open)}
          >
            <summary id="place-details">修正景點位置與資訊</summary>
            <label className="form-field">
              景點名稱
              <input
                maxLength={100}
                value={draft.name}
                onChange={(event) => update({ ...draft, name: event.target.value })}
              />
            </label>
            <div className="place-search-row">
              <label className="form-field">
                地址
                <input
                  maxLength={240}
                  value={draft.address}
                  onChange={(event) => update({ ...draft, address: event.target.value })}
                />
              </label>
              <button
                className="button button-outlined"
                type="button"
                disabled={!draft.address.trim() || result?.pending}
                onClick={() => void search(draft.address, 'locate')}
              >
                搜尋地址
              </button>
            </div>
            {pickOnMap && (
              <button className="text-button" type="button" onClick={pickOnMap}>
                在地圖選擇位置
              </button>
            )}
            <CoordinateEditor
              key={JSON.stringify(point)}
              point={point}
              apply={(location) => update(movePlaceDraft(draft, location))}
            />
            {draft.mapsUrl && (
              <button
                type="button"
                className="text-button"
                onClick={() => update({ ...draft, mapsUrl: '' })}
              >
                移除已貼上的 Google Maps 連結
              </button>
            )}
            <label className="form-field">
              參考連結
              <input
                maxLength={1024}
                value={draft.sourceUrl}
                onChange={(event) => update({ ...draft, sourceUrl: event.target.value })}
              />
            </label>
          </details>
          <details className="places-hours">
            <summary>營業時間與可造訪時段</summary>
            <GoogleHoursEditor
              name={draft.name}
              address={draft.address}
              mapsUrl={draft.mapsUrl}
              sourceUrl={draft.sourceUrl}
              destination={destination}
              setMapsUrl={(mapsUrl) => update({ ...draft, mapsUrl })}
              manualHours={
                <>
                  <p>只填已知的可造訪時段。休館填「休息」，空白會標為待確認。</p>
                  <div className="place-hour-fields">
                    {weekdayKeys.map((day) => (
                      <label className="form-field" key={day}>
                        {weekdays[day]}
                        <input
                          placeholder="09:00–17:00"
                          value={draft.hours[day]}
                          onChange={(event) =>
                            update({
                              ...draft,
                              hours: { ...draft.hours, [day]: event.target.value },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </>
              }
            />
          </details>
          {extraFields}
        </fieldset>
        {duplicates.length > 0 && (
          <p className="notice" role="status">
            附近已有同名收藏（{duplicates.join('、')}）。請核對後再決定是否儲存。
          </p>
        )}
        <div className="trip-actions">
          <button
            className="button button-primary"
            type="submit"
            disabled={busy || !canWrite || result?.pending || hasReview}
          >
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
