/// <reference lib="webworker" />
import { clientsClaim, setCacheNameDetails } from 'workbox-core'
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching'
import type { PrecacheEntry } from 'workbox-precaching'
import { registerRoute } from 'workbox-routing'
import { isAvailableOffline } from './public-routes'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<PrecacheEntry | string> }

setCacheNameDetails({ prefix: 'tripsync' })

// 導覽優先取線上版本，任何動態網址與私人回應都不寫入 Cache Storage。
registerRoute(({ request, sameOrigin }) => sameOrigin && request.mode === 'navigate',
  async ({ request, url }) => {
    try {
      return await fetch(request, { cache: 'no-store' })
    } catch {
      const fallback = isAvailableOffline(url.pathname) ? '/index.html' : '/offline.html'
      return (await matchPrecache(fallback)) ?? Response.error()
    }
  },
)

precacheAndRoute(self.__WB_MANIFEST, { cleanURLs: false, directoryIndex: '' })
cleanupOutdatedCaches()
clientsClaim()

self.addEventListener('message', event => {
  if (event.data?.type !== 'TRIPSYNC_PREPARE_UPDATE' || !event.source || !('id' in event.source)) return
  const { id } = event.source
  const port = event.ports[0]
  if (!port) return
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (windows.some(client => client.id !== id)) {
      port.postMessage('other-windows')
      return
    }
    await self.skipWaiting()
    port.postMessage('activating')
  })().catch(() => port.postMessage('error')))
})
