/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { clientsClaim } from 'workbox-core'

declare let self: ServiceWorkerGlobalScope

const ASSET_CACHE_NAME = 'hamsterstash-assets-v1'

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
})

clientsClaim()

precacheAndRoute(self.__WB_MANIFEST)

cleanupOutdatedCaches()

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('hamsterstash-assets-') && key !== ASSET_CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  )
})

const appShellHandler = createHandlerBoundToURL('/')

// WebKit rejects navigation responses flagged as redirected; rebuild a clean response if needed.
const safeAppShellHandler: typeof appShellHandler = async (options) => {
  const response = await appShellHandler(options)
  if (!response.redirected) {
    return response
  }
  const headers = new Headers(response.headers)
  headers.delete('content-encoding')
  headers.delete('content-length')
  const body = await response.arrayBuffer()
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const allowlist = import.meta.env.DEV ? [/^\/$/] : undefined

registerRoute(
  new NavigationRoute(safeAppShellHandler, {
    allowlist,
    denylist: [/^\/api\//, /^\/decrypt(\.html)?$/],
  })
)

registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.origin === self.location.origin &&
    url.pathname.startsWith('/assets/'),
  async ({ request }) => {
    const cache = await caches.open(ASSET_CACHE_NAME)
    const cached = await cache.match(request)
    if (cached) {
      return cached
    }
    const response = await fetch(request)
    if (response.ok && response.type === 'basic') {
      void cache.put(request, response.clone())
    }
    return response
  }
)
