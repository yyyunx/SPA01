import { Map, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { PlaceLocation } from './place'
import { mapPosition, usePlaceRoute } from './place-route'
import type { PlaceRouteSelection, PlaceRouteStop } from './place-route'
import 'maplibre-gl/dist/maplibre-gl.css'
import './places.css'

setWorkerUrl(workerUrl)
const tainan = { lat: 22.99722, lng: 120.20242 }
const style = 'https://tiles.openfreemap.org/styles/positron'

export interface PlacesMapProps {
  location?: PlaceLocation | null
  fallbackCenter?: PlaceLocation
  choose?: (point: PlaceLocation) => void
  route?: {
    stops: readonly PlaceRouteStop[]
    selection: PlaceRouteSelection | null
    select: (id: string) => void
    fallback: (focus: boolean) => ReactNode
    connect?: boolean
  }
}

export function PlacesMap({ location, choose, route, fallbackCenter }: PlacesMapProps) {
  const surface = useRef<HTMLDivElement>(null)
  const map = useRef<Map | null>(null)
  const marker = useRef<Marker | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'degraded'>('loading')
  const [attempt, setAttempt] = useState(0)
  const initialPoint = useEffectEvent(
    () =>
      location ??
      route?.stops.find((stop) => stop.location)?.location ??
      fallbackCenter ??
      tainan,
  )
  const pick = useEffectEvent((point: PlaceLocation) => choose?.(point))
  const ready = status === 'ready' || status === 'degraded'
  const latitude = location?.lat
  const longitude = location?.lng
  const itinerary = route && route.connect !== false

  useEffect(() => {
    if (!surface.current) return
    let view: Map | undefined
    let loaded = false
    let failed = false
    const timer = window.setTimeout(() => {
      if (!loaded) setStatus('error')
    }, 12000)
    try {
      const center = initialPoint()
      view = new Map({
        container: surface.current,
        style,
        center: [center.lng, center.lat],
        zoom: 12,
        cooperativeGestures: true,
        locale: {
          'Map.Title': '地圖',
          'NavigationControl.ZoomIn': '放大地圖',
          'NavigationControl.ZoomOut': '縮小地圖',
          'AttributionControl.ToggleAttribution': '顯示圖資來源',
          'CooperativeGesturesHandler.WindowsHelpText': '按住 Ctrl 並捲動可縮放地圖',
          'CooperativeGesturesHandler.MacHelpText': '按住 ⌘ 並捲動可縮放地圖',
          'CooperativeGesturesHandler.MobileHelpText': '用兩根手指移動地圖',
        },
      })
      map.current = view
      view.addControl(new NavigationControl({ showCompass: false }), 'top-right')
      view.on('load', () => {
        loaded = true
        window.clearTimeout(timer)
        setStatus(failed ? 'degraded' : 'ready')
      })
      view.on('error', () => {
        if (loaded) setStatus('degraded')
        else {
          failed = true
          window.clearTimeout(timer)
          setStatus('error')
        }
      })
      view.on('click', ({ lngLat }) => {
        const { lng, lat } = lngLat.wrap()
        pick({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) })
      })
    } catch {
      window.clearTimeout(timer)
      setStatus('error')
    }
    return () => {
      window.clearTimeout(timer)
      marker.current?.remove()
      marker.current = null
      view?.remove()
      map.current = null
    }
  }, [attempt])

  useEffect(() => {
    const view = map.current
    if (!view || latitude === undefined || longitude === undefined || !ready) {
      marker.current?.remove()
      marker.current = null
      return
    }
    const position = mapPosition({ lat: latitude, lng: longitude })
    if (!marker.current)
      marker.current = new Marker({ color: '#086055' }).setLngLat(position).addTo(view)
    else marker.current.setLngLat(position)
    view.jumpTo({ center: position, zoom: Math.max(view.getZoom(), 12) })
  }, [latitude, longitude, ready, attempt])

  usePlaceRoute(map, route?.stops, route?.selection, ready, route?.select, route?.connect)

  return (
    <div
      className="places-map"
      id={itinerary ? undefined : 'places-browse-map'}
      role={itinerary ? undefined : 'region'}
      aria-label={itinerary ? undefined : '景點地圖'}
    >
      <div className="places-map-surface">
        <div
          ref={surface}
          className="places-map-canvas"
          data-map-ready={ready}
          aria-hidden={!ready}
          inert={!ready}
          role={route ? 'group' : undefined}
          aria-label={route ? '地圖標記' : undefined}
        />
        {status === 'loading' && (
          <p className="places-map-state" role="status">
            正在載入底圖…
          </p>
        )}
        {status === 'error' && (
          <div className="places-map-state">
            <p role="status">
              {route && route.connect !== false
                ? '底圖暫時無法顯示，仍可查看當日位置清單。'
                : '底圖暫時無法顯示，仍可搜尋或手動輸入座標。'}
            </p>
            <button
              className="button button-outlined"
              type="button"
              onClick={() => {
                setStatus('loading')
                setAttempt((number) => number + 1)
              }}
            >
              重新載入地圖
            </button>
          </div>
        )}
      </div>
      <p className="places-attribution">
        底圖由 <a href="https://openfreemap.org/">OpenFreeMap</a> 提供，圖資來自{' '}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>。
      </p>
      {status === 'degraded' && (
        <p className="places-attribution" role="status">
          部分地圖資料載入失敗。
          <button
            className="text-button"
            type="button"
            onClick={() => {
              setStatus('loading')
              setAttempt((number) => number + 1)
            }}
          >
            重新載入地圖
          </button>
        </p>
      )}
      {(status === 'error' || status === 'degraded') && route?.fallback(status === 'error')}
    </div>
  )
}
