import { LngLatBounds, Marker } from 'maplibre-gl'
import type { Map as MapView } from 'maplibre-gl'
import { useEffect, useEffectEvent, useRef } from 'react'
import type { RefObject } from 'react'
import type { PlaceLocation } from './place'

export interface PlaceRouteStop {
  id: string
  label: string
  number: number
  location: PlaceLocation | null
}

export interface PlaceRouteSelection {
  id: string
  from: 'timeline' | 'map'
}

const routeId = 'tripsync-day-order'

export const mapPosition = ({ lat, lng }: PlaceLocation): [number, number] => [
  lng,
  Math.max(-85.051129, Math.min(85.051129, lat)),
]

export function usePlaceRoute(
  map: RefObject<MapView | null>,
  stops: readonly PlaceRouteStop[] | undefined,
  selection: PlaceRouteSelection | null | undefined,
  ready: boolean,
  select: ((id: string) => void) | undefined,
  connect = true,
) {
  const markers = useRef(new Map<string, Marker>())
  const focused = useRef<PlaceRouteSelection | null>(null)
  const choose = useEffectEvent((id: string) => select?.(id))

  useEffect(() => {
    const view = map.current
    if (!view || !ready || !stops) return
    const active = new Map<string, Marker>()
    markers.current = active
    const bounds = new LngLatBounds()
    const lines: [number, number][][] = []
    let segment: [number, number][] = []
    const offsets = new Map<string, number>()

    for (const stop of stops) {
      if (!stop.location) {
        if (segment.length > 1) lines.push(segment)
        segment = []
        continue
      }
      const position = mapPosition(stop.location)
      segment.push(position)
      bounds.extend(position)
      const key = position.join(',')
      const offset = offsets.get(key) ?? 0
      offsets.set(key, offset + 1)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'itinerary-map-stop'
      button.textContent = connect ? String(stop.number) : '•'
      button.title = stop.label
      button.setAttribute('aria-label', stop.label)
      button.addEventListener('click', (event) => {
        event.stopPropagation()
        choose(stop.id)
      })
      active.set(
        stop.id,
        new Marker({ element: button, offset: [offset * 46, 0] }).setLngLat(position).addTo(view),
      )
    }
    if (segment.length > 1) lines.push(segment)
    if (connect && lines.length) {
      view.addSource(routeId, {
        type: 'geojson',
        data: { type: 'MultiLineString', coordinates: lines },
      })
      view.addLayer({
        id: routeId,
        type: 'line',
        source: routeId,
        paint: {
          'line-color': '#086055',
          'line-width': 3,
          'line-dasharray': [2, 1.5],
        },
      })
    }
    function fit() {
      if (view && !bounds.isEmpty() && view.getContainer().clientWidth > 0) {
        view.fitBounds(bounds, { padding: 62, maxZoom: 15, duration: 0 })
      }
    }
    fit()
    view.once('resize', fit)
    return () => {
      view.off('resize', fit)
      for (const marker of active.values()) marker.remove()
      active.clear()
      if (view.getLayer(routeId)) view.removeLayer(routeId)
      if (view.getSource(routeId)) view.removeSource(routeId)
    }
  }, [map, ready, stops, connect])

  useEffect(() => {
    const view = map.current
    if (!view || !ready) return
    for (const [id, marker] of markers.current) {
      marker.getElement().setAttribute('aria-pressed', String(id === selection?.id))
    }
    if (selection?.from !== 'timeline' || focused.current === selection) return
    const target = markers.current.get(selection.id)
    if (!target || !target.getElement().getClientRects().length) return
    view.resize()
    if (!connect || !view.getBounds().contains(target.getLngLat()))
      view.jumpTo({ center: target.getLngLat() })
    focused.current = selection
    target.getElement().focus({ preventScroll: true })
    view.getContainer().scrollIntoView({ block: 'nearest' })
  }, [map, ready, selection, stops, connect])
}
