'use strict';
const SHELL_CACHE = 'nihongo-shell-v10';
const MEDIA_CACHE = 'nihongo-media-v1';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './data/course-data.json',
  './data/readings-data.json',
  './data/audio-manifest.json',
  './data/conjugation-data.json',
  './data/strokes-offline.json',
  './data/roleplay-data.json',
  './js/app.js',
  './js/utils.js',
  './js/ime.js',
  './js/srs.js',
  './js/conjugation.js',
  './js/coach.js',
  './js/exercises.js',
  './js/validator.js',
  './js/state.js',
  './js/audio.js',
  './js/stroke-eval.js',
  './js/roleplay.js',
  './js/jlpt-mock.js',
  './js/reference-data.js',
  './js/views/home.js',
  './js/views/lessons.js',
  './js/views/practice.js',
  './js/views/progress.js',
  './js/views/trace.js',
  './js/views/roleplay.js',
  './js/views/jlpt-mock.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(APP_SHELL.map((url) => cache.add(url)))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== MEDIA_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Persistent cache-first for MP3s, KanjiVG SVGs, and Google Fonts
  const isMedia =
    url.pathname.includes('/assets/audio/') ||
    url.hostname === 'raw.githubusercontent.com' ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com';

  if (isMedia) {
    event.respondWith(
      caches.open(MEDIA_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req)
            .then((resp) => {
              if (resp && resp.ok) {
                cache.put(req, resp.clone());
              }
              return resp;
            })
            .catch(() => new Response('', { status: 503, statusText: 'Offline' }));
        })
      )
    );
    return;
  }

  // Navigation requests: network-first with index.html offline fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(SHELL_CACHE).then((c) => c.put('./index.html', copy));
          }
          return resp;
        })
        .catch(() =>
          caches.match('./index.html').then((hit) => hit || new Response('Offline', { status: 503 }))
        )
    );
    return;
  }

  // Same-origin static modules, styles, JSON data, manifest, icons: stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const network = fetch(req)
            .then((resp) => {
              if (resp && resp.ok) cache.put(req, resp.clone());
              return resp;
            })
            .catch(() => cached || new Response('', { status: 503, statusText: 'Offline' }));
          return cached || network;
        })
      )
    );
  }
});
