const CACHE_NAME = 'kitero-pwa-v10';
const AUDIO_CACHE = 'kitero-audio-v10';
const pendingAudioCaches = new Set();
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './js/main.js',
  './js/state.js',
  './js/ui.js',
  './js/audio.js',
  './js/map.js',
  './js/gps.js',
  './js/tour-catalog.js',
  './js/tracking.js',
  './js/paywall.js',
  './js/auth.js',
  './tours/index.json',
  './tours/m1.json',
  './manifest.json',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/pois/hero_m1.jpg',
  './assets/pois/poi_1.jpg',
  './assets/pois/poi_2.jpg',
  './assets/pois/poi_3.jpg',
  './assets/pois/poi_4.jpg',
  './assets/pois/poi_5.jpg',
  './assets/pois/poi_6.jpg',
  './assets/pois/poi_7.jpg',
  './assets/pois/poi_8.jpg',
  './assets/pois/poi_9.jpg',
  './audio/poi_1_hook.mp3',
  './audio/poi_1_story.mp3',
  'https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap',
  'https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const appCache = await caches.open(CACHE_NAME);
      const audioCache = await caches.open(AUDIO_CACHE);

      for (const url of ASSETS_TO_CACHE) {
        try {
          const targetCache = url.includes('/audio/') ? audioCache : appCache;
          await targetCache.add(url);
        } catch (err) {
          console.warn(`[SW] Pre-caching failed for ${url}:`, err);
        }
      }
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== AUDIO_CACHE)
          .map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1. Audio és Range kérések kezelése (HTTP 206 Partial Content szintézis)
  const isAudio = url.pathname.includes('/audio/') || 
                  /\.(mp3|wav|ogg|m4a)$/i.test(url.pathname) || 
                  request.headers.has('range');
  if (isAudio) {
    event.respondWith(handleAudioRequest(request, event));
    return;
  }

  // 2. App Shell: Network-First (Offline Fallbackkel)
  // tours/*.json, index.html, js/*.js, style.css vagy navigáció
  const isAppShell = request.mode === 'navigate' ||
                     url.pathname.endsWith('/index.html') ||
                     url.pathname.includes('/js/') ||
                     url.pathname.includes('/tours/') ||
                     url.pathname.endsWith('/style.css') ||
                     url.pathname.endsWith('/manifest.json') ||
                     url.pathname.endsWith('/app/') ||
                     url.pathname.endsWith('/app');
  if (isAppShell) {
    event.respondWith(handleAppShell(request));
    return;
  }

  // 3. Statikus képek, Leaflet CDN és Esri térképcsempék (CORS engedélyezve, Cache-First)
  event.respondWith(handleCacheFirst(request));
});

/**
 * App Shell Network-First kezelő:
 * Először a friss hálózati változatot próbálja megszerezni; siker esetén frissíti a cache-t.
 * Ha hálózati hiba lép fel (offline), a cache-ből szolgálja ki.
 */
async function handleAppShell(request) {
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.status === 200) {
      const responseToCache = networkResponse.clone();
      caches.open(CACHE_NAME).then((cache) => {
        cache.put(request, responseToCache);
      }).catch((err) => console.warn('[SW] App Shell cache update failed:', err));
    }
    return networkResponse;
  } catch (error) {
    const cachedResponse = await caches.match(request);
    if (cachedResponse) {
      return cachedResponse;
    }
    if (request.mode === 'navigate') {
      const fallback = await caches.match('./index.html');
      if (fallback) return fallback;
    }
    throw error;
  }
}

/**
 * Audio kérések kezelője:
 * - Ha már cache-ben van: kiszolgálás cache-ből (Range kérésnél 206 Partial Content szintézissel).
 * - Ha még nincs cache-ben: NEM blokkoljuk a Range kérést teljes letöltéssel!
 *   Azonnal átengedjük a natív fetch(request)-et (azonnali streaming), és párhuzamosan
 *   a háttérben (event.waitUntil) egy tiszta, Range header nélküli fetch(url)-lel
 *   elmentjük a teljes 200 OK választ az AUDIO_CACHE-be a későbbi offline lejátszáshoz.
 */
async function handleAudioRequest(request, event) {
  const cache = await caches.open(AUDIO_CACHE);
  const cachedResponse = await cache.match(request.url);

  if (cachedResponse) {
    if (request.headers.has('range')) {
      return createPartialResponse(request, cachedResponse);
    }
    return cachedResponse;
  }

  if (!pendingAudioCaches.has(request.url)) {
    pendingAudioCaches.add(request.url);
    const bgCachePromise = fetch(request.url)
      .then((fullResponse) => {
        if (fullResponse && fullResponse.status === 200) {
          return cache.put(request.url, fullResponse);
        }
      })
      .catch((err) => {
        console.warn('[SW] Background audio caching failed:', err);
      })
      .finally(() => {
        pendingAudioCaches.delete(request.url);
      });

    if (event && typeof event.waitUntil === 'function') {
      event.waitUntil(bgCachePromise);
    }
  }

  return fetch(request);
}

/**
 * HTTP 206 Partial Content válasz generálása ArrayBuffer szeleteléssel
 */
async function createPartialResponse(request, response) {
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader) {
    return response;
  }
  const arrayBuffer = await response.arrayBuffer();
  const total = arrayBuffer.byteLength;
  const matches = /^bytes=(\d+)-(\d+)?$/g.exec(rangeHeader);
  if (!matches) {
    return new Response(arrayBuffer, {
      status: 200,
      headers: response.headers
    });
  }
  const start = parseInt(matches[1], 10);
  const end = matches[2] ? parseInt(matches[2], 10) : total - 1;

  if (start >= total || end >= total || start > end) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: {
        'Content-Range': `bytes */${total}`
      }
    });
  }

  const chunk = arrayBuffer.slice(start, end + 1);
  const headers = new Headers(response.headers);
  headers.set('Content-Type', response.headers.get('Content-Type') || 'audio/mpeg');
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', chunk.byteLength.toString());
  headers.set('Accept-Ranges', 'bytes');

  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers
  });
}

/**
 * Cache-First kezelő statikus eszközökhöz, térképcsempékhez és CDN-ekhez:
 * Engedélyezi a basic, cors és opaque válaszok tárolását.
 */
async function handleCacheFirst(request) {
  const cachedResponse = await caches.match(request);
  if (cachedResponse) {
    return cachedResponse;
  }
  try {
    const networkResponse = await fetch(request);
    const isValidType = networkResponse.type === 'basic' || 
                        networkResponse.type === 'cors' || 
                        networkResponse.type === 'opaque';
    const isValidStatus = networkResponse.status === 200 || networkResponse.status === 0;

    if (networkResponse && isValidStatus && isValidType) {
      const responseToCache = networkResponse.clone();
      caches.open(CACHE_NAME).then((cache) => {
        cache.put(request, responseToCache);
      }).catch((err) => {
        console.warn('[SW] Cache put failed:', err);
      });
    }
    return networkResponse;
  } catch (error) {
    return cachedResponse || new Response('Offline resource unavailable', { 
      status: 503, 
      statusText: 'Service Unavailable' 
    });
  }
}
