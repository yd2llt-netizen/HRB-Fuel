/* HRB FAST service worker — v0.16.1
 * - Halaman (navigasi): network-first → selalu versi terbaru saat online, cadangan cache saat offline.
 * - /assets/* (file hash Vite): cache-first (aman karena nama file berubah tiap build).
 * - Peta (Leaflet unpkg + tile OSM) & font Google: stale-while-revalidate, dibatasi jumlahnya.
 * - Supabase (data, login, foto) TIDAK pernah di-cache.
 */
const VERSION = 'hrb-fast-v0.16.1'
const SHELL = VERSION + '-shell'
const ASSETS = VERSION + '-assets'
const EXTRA = 'hrb-fast-extra'
const PRECACHE = ['/', '/manifest.webmanifest', '/icon.svg', '/fast-logo.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/favicon-32.png', '/hrb-logo.png']
const OFFLINE_HTML = '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>HRB FAST · Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f4f6fb;color:#0f1e3a}' +
  'div{max-width:340px;padding:28px;text-align:center}b{display:block;font-size:20px;margin:14px 0 8px}p{color:#647b7c;line-height:1.6;font-size:14px}' +
  'button{margin-top:16px;border:0;border-radius:12px;background:#1d4ed8;color:#fff;font-weight:800;padding:13px 20px;font-size:14px}</style></head>' +
  '<body><div><img src="/hrb-logo.png" width="72" height="72" alt=""><b>Tidak ada koneksi</b><p>HRB FAST butuh internet untuk menyimpan pengajuan, pengisian dan nota. Periksa sinyal lalu coba lagi.</p>' +
  '<button onclick="location.reload()">Coba lagi</button></div></body></html>'

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(c => c.addAll(PRECACHE)).catch(() => undefined).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(k => (k.startsWith('hrb-fuel-') || k.startsWith('hrb-fast-v') || k === 'hrb-fast-assets') && k !== SHELL && k !== ASSETS).map(k => caches.delete(k)))
    await trim(ASSETS, 80)
    await trim(EXTRA, 400)
    await self.clients.claim()
  })())
})

async function trim(name, max) {
  const cache = await caches.open(name)
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i])
}

async function networkFirstPage(request) {
  const cache = await caches.open(SHELL)
  try {
    const res = await fetch(request)
    if (res.ok && res.type === 'basic') cache.put('/', res.clone())
    return res
  } catch {
    return (await cache.match('/')) || new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
}

async function cacheFirst(request, name) {
  const cache = await caches.open(name)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  // Jangan simpan halaman HTML pengganti (fallback SPA) sebagai file aset: itu membuat aplikasi putih kosong.
  if (res.ok && !/text\/html/i.test(res.headers.get('content-type') || '')) cache.put(request, res.clone())
  return res
}

async function staleWhileRevalidate(request, name) {
  const cache = await caches.open(name)
  const hit = await cache.match(request)
  const net = fetch(request).then(res => {
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone())
    return res
  }).catch(() => hit || Response.error())
  return hit || net
}

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  if (url.origin === self.location.origin) {
    if (url.pathname === '/hrb-deploy-check.json' || url.pathname === '/sw.js') return
    if (req.mode === 'navigate') { event.respondWith(networkFirstPage(req)); return }
    if (url.pathname.startsWith('/assets/')) { event.respondWith(cacheFirst(req, ASSETS)); return }
    event.respondWith(staleWhileRevalidate(req, SHELL))
    return
  }
  // Peta & font: boleh dari cache. Domain lain (Supabase dll.) selalu langsung ke jaringan.
  if (url.hostname === 'unpkg.com' || url.hostname.endsWith('tile.openstreetmap.org') ||
      url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(req, EXTRA))
  }
})

// Ketuk notifikasi pengingat perjalanan: fokuskan jendela aplikasi, atau buka baru.
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) { if ('focus' in c) return c.focus() }
    return self.clients.openWindow('/')
  })())
})
