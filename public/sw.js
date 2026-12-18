const CACHE_PREFIX = 'lingo-static-';
const CACHE_VERSION = 'v2';
const STATIC_CACHE = `${CACHE_PREFIX}${CACHE_VERSION}`;

const APP_SHELL_STATIC = [
  '/manifest.webmanifest',
  '/icons/lino-icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

function toSameOriginStaticPath(rawUrl, baseUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('#')
  ) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.origin !== self.location.origin) return null;
    if (resolved.pathname.startsWith('/api/')) return null;
    if (resolved.pathname === '/sw.js') return null;
    return resolved.pathname + resolved.search;
  } catch {
    return null;
  }
}

function extractAssetsFromIndexHtml(htmlText, baseUrl) {
  const assetPaths = new Set();
  const cssPaths = new Set();

  // Discover <script ... src="...">
  const scriptRe = /<script\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi;
  let match;
  while ((match = scriptRe.exec(htmlText)) !== null) {
    const raw = match[1] || match[2] || match[3];
    const normalized = toSameOriginStaticPath(raw, baseUrl);
    if (normalized) assetPaths.add(normalized);
  }

  // Discover <link ... href="..."> (CSS, modulepreload, preload, icons, manifest)
  const linkRe = /<link\b[^>]*>/gi;
  while ((match = linkRe.exec(htmlText)) !== null) {
    const tag = match[0];
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(tag);
    if (!hrefMatch) continue;
    const raw = hrefMatch[1] || hrefMatch[2] || hrefMatch[3];
    const normalized = toSameOriginStaticPath(raw, baseUrl);
    if (!normalized) continue;

    const relMatch = /\brel\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(tag);
    const relTokens = (relMatch ? relMatch[1] || relMatch[2] || relMatch[3] : '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const isStylesheet =
      relTokens.includes('stylesheet') || /\.css(?:$|\?)/i.test(normalized);
    const isCacheableLink =
      isStylesheet ||
      relTokens.includes('modulepreload') ||
      relTokens.includes('preload') ||
      relTokens.includes('manifest') ||
      relTokens.includes('icon') ||
      relTokens.includes('apple-touch-icon') ||
      normalized.startsWith('/assets/');

    if (isCacheableLink) {
      assetPaths.add(normalized);
    }
    if (isStylesheet) {
      cssPaths.add(normalized);
    }
  }

  return {
    assetPaths: Array.from(assetPaths),
    cssPaths: Array.from(cssPaths),
  };
}

function extractLocalFontUrlsFromCss(cssText, cssBaseUrl) {
  const woff2Urls = new Set();
  const fallbackFontUrls = new Set();
  const urlRe = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"\s]+))\s*\)/gi;
  let match;
  while ((match = urlRe.exec(cssText)) !== null) {
    const raw = match[1] || match[2] || match[3];
    const normalized = toSameOriginStaticPath(raw, cssBaseUrl);
    if (!normalized) continue;
    const pathOnly = normalized.split('?')[0].toLowerCase();
    if (pathOnly.endsWith('.woff2')) {
      woff2Urls.add(normalized);
    } else if (
      pathOnly.endsWith('.woff') ||
      pathOnly.endsWith('.ttf') ||
      pathOnly.endsWith('.otf')
    ) {
      fallbackFontUrls.add(normalized);
    }
  }
  // All browsers that support Service Workers support WOFF2; cache WOFF2 when available
  // and fall back to other local font formats otherwise.
  return woff2Urls.size > 0 ? Array.from(woff2Urls) : Array.from(fallbackFontUrls);
}

async function fetchAndCacheAsset(cache, assetPath, { forceReload = false, required = false } = {}) {
  if (!forceReload) {
    const existing = await cache.match(assetPath);
    if (existing) return existing;
  }
  try {
    const response = await fetch(assetPath, forceReload ? { cache: 'reload' } : undefined);
    if (!response || !response.ok) {
      if (required) {
        throw new Error(`Failed to precache required asset: ${assetPath}`);
      }
      return null;
    }
    await cache.put(assetPath, response.clone());
    return response;
  } catch (err) {
    if (required) throw err;
    return null;
  }
}

async function pruneObsoleteBuildAssets(cache, activePaths) {
  const cachedRequests = await cache.keys();
  await Promise.all(
    cachedRequests.map((req) => {
      try {
        const reqUrl = new URL(req.url);
        const keyPath = reqUrl.pathname + reqUrl.search;
        if (reqUrl.pathname.startsWith('/assets/') && !activePaths.has(keyPath)) {
          return cache.delete(req);
        }
      } catch {
        // ignore malformed cached request URLs
      }
      return Promise.resolve(false);
    }),
  );
}

async function syncBuildAssets(cache, htmlText, indexResponse, { forceReload = false } = {}) {
  const originBase = `${self.location.origin}/`;
  const { assetPaths, cssPaths } = extractAssetsFromIndexHtml(htmlText, originBase);
  const cssSet = new Set(cssPaths);
  const activePaths = new Set(['/', '/index.html', ...APP_SHELL_STATIC, ...assetPaths]);

  // 1. Precache JS, CSS, and linked shell assets referenced in index.html
  const cssEntries = [];
  await Promise.all(
    assetPaths.map(async (assetPath) => {
      const isBuildBundle =
        assetPath.startsWith('/assets/') ||
        /\.js(?:$|\?)/i.test(assetPath) ||
        /\.css(?:$|\?)/i.test(assetPath);
      const resp = await fetchAndCacheAsset(cache, assetPath, {
        forceReload,
        required: isBuildBundle,
      });
      if (resp && cssSet.has(assetPath)) {
        cssEntries.push({ assetPath, response: resp });
      }
    }),
  );

  // 2. Parse discovered CSS bundles and precache referenced local fonts
  const fontPaths = new Set();
  for (const { assetPath, response } of cssEntries) {
    try {
      const cssText = await response.clone().text();
      const cssBaseUrl = new URL(assetPath, originBase).href;
      for (const fontPath of extractLocalFontUrlsFromCss(cssText, cssBaseUrl)) {
        fontPaths.add(fontPath);
        activePaths.add(fontPath);
      }
    } catch {
      // ignore CSS parse errors
    }
  }

  await Promise.all(
    Array.from(fontPaths).map((fontPath) =>
      fetchAndCacheAsset(cache, fontPath, { forceReload, required: false }),
    ),
  );

  // 3. Ensure static manifest & icons are cached
  await Promise.all(
    APP_SHELL_STATIC.map((shellPath) =>
      fetchAndCacheAsset(cache, shellPath, { forceReload, required: false }),
    ),
  );

  // 4. Commit index.html only after build assets are cached so HTML and bundles stay in sync
  if (indexResponse && indexResponse.ok) {
    await cache.put('/index.html', indexResponse.clone());
    await cache.put('/', indexResponse.clone());
  }

  // 5. Remove obsolete hashed /assets/* files from older builds
  await pruneObsoleteBuildAssets(cache, activePaths);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      const indexResponse = await fetch('/index.html', { cache: 'reload' });
      if (!indexResponse || !indexResponse.ok) {
        throw new Error('Failed to fetch /index.html during service worker install');
      }
      const htmlText = await indexResponse.clone().text();
      await syncBuildAssets(cache, htmlText, indexResponse, { forceReload: true });
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            // Only clean up LINGO's own older caches; never delete unrelated caches on the same origin
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== STATIC_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Privacy & correctness contract: NEVER cache /api/* calls, sw.js, or cross-origin requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/sw.js') return;

  // Navigation requests: network-first, sync new build assets on version update, fallback to cached index.html offline
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const contentType = response.headers.get('content-type') || '';
            if (!contentType || contentType.includes('text/html')) {
              const htmlClone = response.clone();
              const cacheClone = response.clone();
              event.waitUntil(
                (async () => {
                  try {
                    const htmlText = await htmlClone.text();
                    const cache = await caches.open(STATIC_CACHE);
                    await syncBuildAssets(cache, htmlText, cacheClone, { forceReload: false });
                  } catch {
                    // Best-effort background cache refresh on navigation
                  }
                })(),
              );
            }
          }
          return response;
        } catch {
          const cache = await caches.open(STATIC_CACHE);
          const cached =
            (await cache.match('/index.html')) ||
            (await cache.match('/')) ||
            (await caches.match('/index.html'));
          return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })(),
    );
    return;
  }

  const assetKey = url.pathname + url.search;

  // Hashed build assets (JS, CSS, local fonts): cache-first with network fallback + cache on miss
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = (await cache.match(request)) || (await cache.match(assetKey));
        if (cached) return cached;

        try {
          const response = await fetch(request);
          if (response && response.ok) {
            await cache.put(assetKey, response.clone());
          }
          return response;
        } catch {
          return new Response('Offline asset unavailable', {
            status: 503,
            statusText: 'Offline',
          });
        }
      })(),
    );
    return;
  }

  // Other static app shell assets (icons, manifest): cache-first with background refresh
  const isShellStatic =
    url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest';

  if (isShellStatic) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = (await cache.match(request)) || (await cache.match(assetKey));
        const networkPromise = fetch(request)
          .then(async (response) => {
            if (response && response.ok) {
              await cache.put(assetKey, response.clone());
            }
            return response;
          })
          .catch(() => cached || new Response('Offline', { status: 503, statusText: 'Offline' }));

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        return networkPromise;
      })(),
    );
  }
});
