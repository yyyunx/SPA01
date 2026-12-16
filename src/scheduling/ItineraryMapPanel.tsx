import { ChevronDown, ChevronUp, MapPin } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { PlacesMapProps } from '../places/PlacesMap'
import type { PlaceRouteSelection, PlaceRouteStop } from '../places/place-route'
import { sameScheduleValue } from './rebase-day'
import { PlaceDirections } from '../places/PlaceFacts'
import type { PlaceValues } from '../places/place'

type ItineraryStop = PlaceRouteStop & {
  place: Parameters<typeof PlaceDirections>[0]['place']
}

export function itineraryPlace(
  item: { name: string; location: PlaceValues['location'] },
  collectionPlace?: PlaceValues,
) {
  const current = sameScheduleValue(item.location, collectionPlace?.location) ? collectionPlace : undefined
  return {
    name: item.name,
    location: item.location,
    sourceUrl: current?.sourceUrl ?? '',
    address: current?.address,
    mapsUrl: current?.mapsUrl,
  }
}

const PlacesMap = lazy(() =>
  import('../places/PlacesMap')
    .then((module) => ({ default: module.PlacesMap }))
    .catch(() => ({
      default: ({ route }: PlacesMapProps) => (
        <>
          <p role="status" className="notice">
            底圖元件暫時無法載入，仍可查看當日位置清單。
          </p>
          {route?.fallback(true)}
        </>
      ),
    })),
)

function LocationList({ stops, selection, select, focus }: MapProps & { focus: boolean }) {
  const active = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (focus && selection?.from === 'timeline') active.current?.focus()
  }, [focus, selection])

  return (
    <ol className="itinerary-location-list" role="list" aria-label="當日位置清單">
      {stops.map((stop) => (
        <li key={stop.id}>
          <button
            className="text-button"
            ref={stop.id === selection?.id ? active : undefined}
            type="button"
            aria-pressed={stop.id === selection?.id}
            onClick={() => select(stop.id)}
          >
            <span>{stop.label}</span>
            {!stop.location && <small>位置待補</small>}
          </button>
        </li>
      ))}
    </ol>
  )
}

interface MapProps {
  stops: readonly ItineraryStop[]
  selection: PlaceRouteSelection | null
  select: (id: string) => void
}

export function ItineraryMapPanel({
  stops,
  selection,
  select,
  load,
  destination,
  onToggle,
}: MapProps & { load: boolean; destination: string; onToggle?: () => void }) {
  const [mappedStops, setMappedStops] = useState(stops)
  if (!sameScheduleValue(stops, mappedStops)) setMappedStops(stops)
  const mappable = stops.some((stop) => stop.location)
  const selected = stops.find(({ id }) => id === selection?.id)
  const fallback = (focus: boolean) => (
    <LocationList stops={stops} selection={selection} select={select} focus={focus} />
  )
  return (
    <section className="itinerary-map" aria-label="當日行程地圖" id="itinerary-map">
      <h3 className="itinerary-map-heading">
        {onToggle ? (
          <button
            className="itinerary-map-toggle"
            type="button"
            aria-expanded={load}
            aria-controls="itinerary-map-content"
            onClick={onToggle}
          >
            <MapPin size={20} aria-hidden="true" />
            {load ? '收合行程地圖' : '查看行程地圖'}
            {load ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
          </button>
        ) : <><MapPin size={20} aria-hidden="true" />當日行程地圖</>}
      </h3>
      <div id="itinerary-map-content" hidden={Boolean(onToggle) && !load}>
        {mappable ? (
          <>
            <p className="itinerary-map-legend">
              <strong>順序示意</strong> · 直線連接相鄰站點
            </p>
            {load && (
              <Suspense
                fallback={
                  <p className="notice" role="status">
                    正在載入地圖…
                  </p>
                }
              >
                <PlacesMap route={{ stops: mappedStops, selection, select, fallback }} />
              </Suspense>
            )}
          </>
        ) : (
          <>
            <p className="itinerary-map-legend">當日項目的位置待補。</p>
            {fallback(false)}
          </>
        )}
        {selected && (
          <div className="place-map-detail" aria-label="行程景點詳情">
            <strong>{selected.place.name}</strong>
            {selected.place.address && <p>{selected.place.address}</p>}
            <PlaceDirections place={selected.place} destination={destination} />
          </div>
        )}
      </div>
    </section>
  )
}
