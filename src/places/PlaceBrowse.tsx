import { lazy, Suspense, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { List, Map as MapIcon } from 'lucide-react'
import { sameScheduleValue } from '../scheduling/rebase-day'
import { PlaceCategoryLabel, PlaceFacts } from './PlaceFacts'
import type { PlaceLocation, PlaceValues } from './place'
import type { PlaceRouteSelection } from './place-route'
import './places.css'

const PlacesMap = lazy(() =>
  import('./PlacesMap')
    .then(({ PlacesMap }) => ({ default: PlacesMap }))
    .catch(() => ({
      default: () => <p role="status">底圖暫時無法載入，仍可使用景點清單或搜尋地址。</p>,
    })),
)

const compact = '(max-width: 48rem)'
const isCompact = () => window.matchMedia(compact).matches
function listenLayout(callback: () => void) {
  const media = window.matchMedia(compact)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

export function usePlaceBrowse() {
  const [view, setView] = useState<'list' | 'map'>('list')
  const [selection, setSelection] = useState<PlaceRouteSelection | null>(null)
  const [point, setPoint] = useState<PlaceLocation | null>(null)
  function locate(id: string) {
    setPoint(null)
    setSelection({ id, from: 'timeline' })
    setView('map')
  }
  function preview(location: PlaceLocation) {
    setPoint({ ...location })
    setSelection(null)
    setView('map')
  }
  return {
    view,
    setView,
    selection,
    setSelection,
    point,
    locate,
    preview,
    clearPreview: () => setPoint(null),
  }
}

export function PlaceBrowse({
  places,
  destination,
  browse,
  children,
  choose,
  cancelPicking,
  picking = false,
  draftLocation,
  editingId,
  fallbackCenter,
  listLabel = '景點清單',
}: {
  places: readonly (PlaceValues & { id: string })[]
  destination: string
  browse: ReturnType<typeof usePlaceBrowse>
  children: ReactNode
  choose?: (location: PlaceLocation) => void
  cancelPicking?: () => void
  picking?: boolean
  draftLocation?: PlaceLocation | null
  editingId?: string
  fallbackCenter?: PlaceLocation
  listLabel?: string
}) {
  const isNarrow = useSyncExternalStore(listenLayout, isCompact)
  const pins = places.filter(({ id }) => id !== editingId).map(({ id, name, location }, index) => ({
    id,
    location,
    label: name,
    number: index + 1,
  }))
  const [stops, setStops] = useState(pins)
  if (!sameScheduleValue(stops, pins)) setStops(pins)
  const selected = places.find(({ id }) => id !== editingId && id === browse.selection?.id)
  const showMap = !isNarrow || browse.view === 'map'
  return (
    <>
      <div className="place-view-switch" aria-label="切換景點檢視">
        <button
          className="button button-outlined"
          type="button"
          aria-pressed={browse.view === 'list'}
          onClick={() => picking && cancelPicking ? cancelPicking() : browse.setView('list')}
        >
          <List size={16} aria-hidden="true" /> {listLabel}
        </button>
        <button
          className="button button-outlined"
          type="button"
          aria-pressed={browse.view === 'map'}
          onClick={() => browse.setView('map')}
        >
          <MapIcon size={16} aria-hidden="true" /> 景點地圖
        </button>
      </div>
      <div className="places-layout place-browse" data-view={browse.view}>
        <div className="places-sidebar">{children}</div>
        {showMap && (
          <section className="places-main" aria-label="景點地圖與詳情">
            {picking && <div className="place-card-actions">
              <p role="status">點選地圖上的位置，回到表單確認。</p>
              {cancelPicking && <button className="button button-outlined" type="button" onClick={cancelPicking}>返回表單</button>}
            </div>}
            {!picking && browse.point && <p className="place-muted">景點位置預覽</p>}
            <Suspense fallback={<p role="status">正在開啟地圖…</p>}>
              <PlacesMap
                location={picking ? draftLocation : browse.point ?? draftLocation}
                fallbackCenter={fallbackCenter}
                choose={picking ? choose : undefined}
                route={{
                  stops,
                  selection: browse.selection,
                  connect: false,
                  select: (id) => browse.setSelection({ id, from: 'map' }),
                  fallback: () => (
                    <p className="place-muted">請從景點清單查看地址或開啟 Google Maps。</p>
                  ),
                }}
              />
            </Suspense>
            {selected && !picking && (
              <article className="demo-place-card place-map-detail" aria-label="地圖景點詳情">
                <p className="demo-place-category">
                  <PlaceCategoryLabel category={selected.category} />
                </p>
                <h3>{selected.name}</h3>
                <PlaceFacts place={selected} destination={destination} />
              </article>
            )}
          </section>
        )}
      </div>
    </>
  )
}
