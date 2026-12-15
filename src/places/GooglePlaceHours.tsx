import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { fetchGooglePlaceHours, googleHoursEnabled, googleOpeningForVisit, isGooglePlaceClosed, searchGooglePlaces } from './google-place-hours'
import { googleMapsPlaceIdFor, googleMapsSearchUrl, placeMapSearch, placeSourceLink } from './place-links'
import type { PlaceValues } from './place'
import { visitWindowConflict } from './place'

type GoogleDetails = Awaited<ReturnType<typeof fetchGooglePlaceHours>>
type SearchResults = Awaited<ReturnType<typeof searchGooglePlaces>>
type MapPlace = Parameters<typeof placeMapSearch>[0]

function useGoogleHours(id: string | undefined, appointment = false) {
  const [result, setResult] = useState<{ id: string; place: GoogleDetails | null }>()
  useEffect(() => {
    if (!id || !googleHoursEnabled) return
    let active = true
    void fetchGooglePlaceHours(id, appointment).then((place) => {
      if (active) setResult({ id, place })
    }, () => {
      if (active) setResult({ id, place: null })
    })
    return () => { active = false }
  }, [id, appointment])
  return id && googleHoursEnabled && result?.id === id ? result.place : undefined
}

function Attribution({ providers }: { providers?: GoogleDetails['attributions'] }) {
  return <small className="place-muted">
    <span translate="no">Google Maps</span>
    {providers?.map(({ provider, providerURI }, index) => {
      const url = placeSourceLink(providerURI)
      return provider && <span key={index}> · {url
        ? <a href={url} target="_blank" rel="noreferrer">{provider}</a>
        : provider}</span>
    })}
  </small>
}

export function GoogleHoursEditor({ name, address, mapsUrl, sourceUrl, destination, setMapsUrl,
  manualHours }: {
  name: string
  address: string
  mapsUrl: string
  sourceUrl: string
  destination: string
  setMapsUrl: (value: string) => void
  manualHours: ReactNode
}) {
  const [selected, setSelected] = useState<{ id: string; query: string }>()
  const query = name.trim() ? [name.trim(), address.trim() || destination.trim()].filter(Boolean).join(', ') : ''
  const canonical = googleMapsPlaceIdFor({ mapsUrl, sourceUrl })
  const id = canonical ?? (selected?.query === query ? selected.id : undefined)
  const details = useGoogleHours(id)
  const loading = googleHoursEnabled && Boolean(id) && details === undefined
  const [search, setSearch] = useState<{ query: string; places?: SearchResults; error?: boolean }>()
  const results = search?.query === query ? search : undefined
  const descriptions = details?.regularOpeningHours?.weekdayDescriptions ?? []
  const closed = details && isGooglePlaceClosed(details)
  const known = details && (closed || details.regularOpeningHours?.periods != null || descriptions.length > 0)

  async function lookup() {
    setSearch({ query })
    try {
      const places = await searchGooglePlaces(query)
      setSearch((current) => current?.query === query ? { query, places } : current)
    } catch {
      setSearch((current) => current?.query === query ? { query, error: true } : current)
    }
  }

  return (
    <section aria-label="營業時間">
      {googleHoursEnabled && !id && <div className="place-card-actions">
        <button type="button" className="button button-outlined" disabled={!query || Boolean(results && !results.error && !results.places)}
          onClick={() => void lookup()}>查詢 Google Maps 營業時間</button>
      </div>}
      {!id && results && (
        <div className="place-search-results">
          <p role="status">{results.error ? 'Google Maps 暫時無法查詢。' : !results.places
            ? '正在搜尋 Google Maps…' : results.places.length ? '請核對景點名稱及地址。' : 'Google Maps 找不到符合的景點。'}</p>
          {Boolean(results.places?.length) && <ul aria-label="Google Maps 景點候選">
            {results.places?.map((place) => (
              <li key={place.id}>
                <div><strong>{place.displayName}</strong><p>{place.formattedAddress}</p><Attribution providers={place.attributions} /></div>
                <button type="button" className="button button-outlined" onClick={() => {
                  setSearch(undefined)
                  const currentLink = placeMapSearch({ name, address, mapsUrl, sourceUrl, location: null }, destination)
                  if (currentLink.kind === 'details') setSelected({ query, id: place.id })
                  else setMapsUrl(googleMapsSearchUrl(name.trim(), place.id))
                }}>使用此景點的營業資訊</button>
              </li>
            ))}
          </ul>}
        </div>
      )}
      {loading && <p role="status">正在查詢 Google Maps 營業時間…</p>}
      {known && <div>
        <Attribution providers={details.attributions} />
        {closed ? <p>Google Maps 標示此景點目前歇業。</p> : descriptions.length > 0
          ? <ul>{descriptions.map((description) => <li key={description}>{description}</li>)}</ul>
          : <p>已取得營業時間，可在行程查看停留時段提醒。</p>}
      </div>}
      {!loading && !known && manualHours}
    </section>
  )
}

export function VisitHoursNotice({ place, day, starts, ends, fallback, alreadyFlagged, liveStarts }: {
  place: MapPlace
  day: number
  starts: number
  ends: number
  liveStarts?: number
  fallback?: PlaceValues['hours'][keyof PlaceValues['hours']]
  alreadyFlagged: boolean
}) {
  const id = googleMapsPlaceIdFor(place)
  const details = useGoogleHours(id, true)
  const googleOpening = details ? googleOpeningForVisit(details, day) : null
  const opening = googleOpening ?? (alreadyFlagged ? null : fallback)
  const arrival = liveStarts ?? starts
  const departure = arrival + ends - starts
  const conflict = visitWindowConflict(opening ?? null, arrival, departure)
  if (!conflict) return null
  return <div className="notice" role="status">
    <p>{liveStarts === undefined ? '' : '依路線試算，'}這個停留時段可能遇到休息或打烊。</p>
    <p>{conflict}</p>
    {googleOpening !== null && details
      ? <Attribution providers={details.attributions} />
      : <small>依景點收藏的營業時間</small>}
  </div>
}
