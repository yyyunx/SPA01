import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

export const googleTravelDemoPath = '/__tripsync/maps-demo'

function coordinate(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit
}

function waypoint(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('無效的路線停靠點。')
  if ('placeId' in value && typeof value.placeId === 'string' && /^[\w-]{1,256}$/u.test(value.placeId))
    return { placeId: value.placeId }
  if ('lat' in value && 'lng' in value && coordinate(value.lat, 90) && coordinate(value.lng, 180))
    return { location: { latLng: { latitude: value.lat, longitude: value.lng } } }
  throw new Error('無效的路線停靠點。')
}

async function readJson(request: IncomingMessage) {
  let length = 0
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    const buffer = Buffer.from(chunk)
    length += buffer.length
    if (length > 16384) throw new Error('路線請求過大。')
    chunks.push(buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
}

async function callGoogle(url: URL, key: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers)
  headers.set('X-Goog-Api-Key', key)
  return fetch(url, { ...options, headers, redirect: 'error', signal: AbortSignal.timeout(10000) })
}

function reply(response: ServerResponse, status: number, body: string) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(body)
}

export function googleTravelDemo(key?: string): Plugin {
  return {
    name: 'tripsync-google-travel-demo',
    apply: 'serve',
    configureServer(server) {
      if (!key) return
      server.middlewares.use(googleTravelDemoPath, async (request, response) => {
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '')
        if (!local || (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin')) {
          reply(response, 403, '{}')
          return
        }
        const query = new URL(request.url ?? '/', 'http://localhost')
        let send: () => Promise<Response>
        try {
          if (query.pathname === '/route' && request.method === 'POST' &&
            request.headers['content-type']?.startsWith('application/json')) {
            const { points, mode, departure } = await readJson(request)
            if (!Array.isArray(points) || points.length < 2 || points.length > 27 ||
              (mode !== 'walking' && mode !== 'driving')) throw new Error()
            const stops = points.map(waypoint)
            const driving = mode === 'driving'
            const timestamp = typeof departure === 'number' && Number.isFinite(departure) &&
              departure > Date.now() && departure < Date.now() + 90 * 86400000 ? departure : undefined
            send = () => callGoogle(new URL('https://routes.googleapis.com/directions/v2:computeRoutes'), key, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Goog-FieldMask': 'routes.legs.duration,routes.legs.distanceMeters' },
              body: JSON.stringify({
                origin: stops[0], intermediates: stops.slice(1, -1), destination: stops.at(-1),
                travelMode: driving ? 'DRIVE' : 'WALK',
                ...(driving && { routingPreference: 'TRAFFIC_AWARE',
                  ...(timestamp !== undefined && { departureTime: new Date(timestamp).toISOString() }) }),
              }),
            })
          } else if (query.pathname === '/weather' && request.method === 'GET') {
            const lat = Number(query.searchParams.get('lat') ?? NaN)
            const lng = Number(query.searchParams.get('lng') ?? NaN)
            if (!coordinate(lat, 90) || !coordinate(lng, 180)) throw new Error()
            const url = new URL('https://weather.googleapis.com/v1/forecast/hours:lookup')
            url.search = new URLSearchParams({ 'location.latitude': String(lat), 'location.longitude': String(lng),
              hours: '24', pageSize: '24', languageCode: 'zh-TW', unitsSystem: 'METRIC' }).toString()
            send = () => callGoogle(url, key)
          } else {
            reply(response, 404, '{}')
            return
          }
        } catch {
          reply(response, 400, '{}')
          return
        }
        try {
          const result = await send()
          if (!result.ok) reply(response, result.status, '{}')
          else reply(response, 200, await result.text())
        } catch {
          reply(response, 502, '{}')
        }
      })
    },
  }
}
