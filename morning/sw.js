/**
 * 지음당 사주 아침 브리핑 — Service Worker (PWA 오프라인 셸 + Web Push 수신)
 *
 *  - 설치: 앱 셸(HTML·CSS·JS·폰트·아이콘)을 캐시
 *  - 조회: 페이지(navigate)는 네트워크 우선 + 실패 시 캐시, 정적 자산은 캐시 우선
 *  - push: 서버(Vercel /api/morning?action=dispatch + web-push)가 보낸 payload를 알림으로 표시
 *  - notificationclick: 이미 열린 탭이 있으면 포커스, 없으면 ./ 열기
 *  - push payload에는 아침 브리핑(tag: jieumdang-morning-*)과 길시 응원(tag: jieumdang-lucky-*)이 옴
 */
const VERSION = 'jieumdang-morning-v6'

const APP_SHELL = [
  '/morning/',
  '/morning/index.html',
  '/morning/manifest.webmanifest',
  '/morning/assets/css/app.css',
  '/morning/assets/js/app.js',
  '/morning/assets/js/briefing.js',
  '/morning/assets/js/saju-engine.js',
  '/morning/assets/fonts/NotoSansKR.woff2',
  '/morning/assets/mark-emblem.svg',
  '/morning/favicon.svg',
  '/morning/favicon.png',
  '/morning/assets/icons/icon-192.png',
  '/morning/assets/icons/icon-512.png',
  '/morning/assets/icons/icon-maskable-512.png',
  '/morning/assets/icons/apple-touch-icon.png',
]

const abs = (path) => new URL(path, self.registration.scope).href

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    // 페이지: 최신 HTML 우선, 오프라인이면 캐시된 셸
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(VERSION).then((cache) => cache.put(abs('./index.html'), copy))
          return response
        })
        .catch(() => caches.match(abs('./index.html'))),
    )
    return
  }

  // 정적 자산: 캐시 우선 + 뒤에서 갱신(stale-while-revalidate)
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone()
            caches.open(VERSION).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(() => cached)
      return cached || network
    }),
  )
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  const title = data.title || '지음당 아침 브리핑'
  const options = {
    body: data.body || '오늘의 아침 브리핑이 도착했어요.',
    icon: abs('./assets/icons/icon-192.png'),
    badge: abs('./assets/icons/icon-192.png'),
    tag: data.tag || 'jieumdang-morning',
    renotify: true,
    data: { url: data.url || './' },
    vibrate: [40, 60, 40],
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawUrl = (event.notification.data && event.notification.data.url) || './'
  const target = new URL(rawUrl, self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url === target && 'focus' in client) return client.focus()
      }
      for (const client of clientList) {
        if ('focus' in client) return client.focus()
      }
      return self.clients.openWindow(target)
    }),
  )
})
