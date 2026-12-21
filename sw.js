// 오프라인 캐시: 앱 파일을 한 번 받아 두면 신호가 없어도 열린다.
// 앱 파일을 고치면 VERSION 숫자를 올려야 휴대폰에 새 버전이 반영된다.
const VERSION = 'store-check-v1';
const FILES = ['./', './index.html', './style.css', './data.js', './sample.js', './app.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// 캐시 먼저, 없으면 네트워크 (주소 뒤 ?v= 등은 무시)
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
