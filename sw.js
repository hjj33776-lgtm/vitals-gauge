/* 건강계기판 서비스 워커 — 앱 껍데기를 기기에 저장해 오프라인에서도 열린다.
   기록은 localStorage에만 있고, 이 워커는 기록을 읽거나 보내지 않는다. */
const CACHE = 'vitals-gauge-20261218v20';
const ASSETS = [
  './',
  './index.html',
  './assets/app.css?v=20261218v20',
  './assets/app.js?v=20261218v20',
  './assets/favicon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './manifest.webmanifest'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(ASSETS).catch(() => c.addAll(ASSETS.filter(a => a !== './'))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(k => k !== CACHE && k.startsWith('vitals-gauge'))
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    // 외부(폰트)는 네트워크 우선, 실패하면 그냥 넘긴다.
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(r => {
        // 200 응답만 오프라인 사본으로 저장한다(오류·리다이렉트 페이지를 앱처럼 저장하지 않도록)
        if (r && r.ok && r.type === 'basic') {
          const copy = r.clone();
          caches.open(CACHE).then(c => c.put('./index.html', copy)).catch(() => {});
        }
        return r;
      }).catch(() => caches.match('./index.html').then(r => r || caches.match('./')))
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(r => {
      if (r && r.status === 200 && r.type === 'basic') {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return r;
    }).catch(() => hit))
  );
});

self.addEventListener('message', e => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});
