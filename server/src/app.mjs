import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, DIST_DIR } from './config.mjs';
import {
  isLoopbackIp,
  isPrivateClientIp,
  isPrivateIpv4,
  normalizeIpAddress,
} from './tls.mjs';
import { HttpError, parseWavPcm16, validateChatRequest } from './validation.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const VITE_DEV_PORT = 5173;
const ALLOWED_STT_MEDIA_TYPES = new Set(['audio/wav', 'audio/x-wav', 'audio/wave']);

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function sendJson(res, status, payload) {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(payload);
  setSecurityHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

function sendForbidden(res, isApi, message) {
  if (isApi) {
    sendJson(res, 403, { error: message });
    return;
  }
  if (res.writableEnded || res.destroyed) return;
  setSecurityHeaders(res);
  res.statusCode = 403;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(message);
}

function stripIpv6Brackets(hostname) {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function isLoopbackHostname(hostname) {
  const lower = stripIpv6Brackets(String(hostname || '').toLowerCase());
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1';
}

function parseHostHeader(rawHost, defaultPort) {
  if (typeof rawHost !== 'string') return null;
  const trimmed = rawHost.trim();
  if (!trimmed || /[\s/\\@#?]/.test(trimmed)) return null;

  try {
    const parsed = new URL(`http://${trimmed}`);
    if (
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    const hostname = stripIpv6Brackets(parsed.hostname.toLowerCase());
    if (!hostname) return null;
    const port = parsed.port ? Number(parsed.port) : defaultPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return null;
    }
    return { hostname, port };
  } catch {
    return null;
  }
}

function parseMediaType(contentTypeHeader) {
  if (typeof contentTypeHeader !== 'string') return '';
  return contentTypeHeader.split(';')[0].trim().toLowerCase();
}

function validateRequestSecurity(req, { lanMode, allowedHostSet, allowViteDev }) {
  // 1. Validate remote client IP
  const rawRemoteIp = req.socket?.remoteAddress;
  if (rawRemoteIp) {
    const remoteIp = normalizeIpAddress(rawRemoteIp);
    if (lanMode) {
      if (!isPrivateClientIp(remoteIp)) {
        throw new HttpError(
          403,
          'Akses ditolak: hanya perangkat pada jaringan pribadi lokal (LAN) yang diizinkan.'
        );
      }
    } else if (!isLoopbackIp(remoteIp)) {
      throw new HttpError(
        403,
        'Akses ditolak: server berjalan dalam mode lokal (hanya localhost).'
      );
    }
  }

  const isTls = Boolean(req.socket?.encrypted);
  const expectedProtocol = isTls ? 'https:' : 'http:';
  const defaultPort = isTls ? 443 : 80;
  const actualPort = req.socket?.localPort || CONFIG.port;

  // Build effective allowed hostnames for this socket
  const localAddr = normalizeIpAddress(req.socket?.localAddress || '').toLowerCase();
  const isHostnameAllowed = (hostname) => {
    if (isLoopbackHostname(hostname)) return true;
    if (!lanMode) return false;
    if (allowedHostSet.has(hostname)) return true;
    if (localAddr && hostname === localAddr && isPrivateIpv4(localAddr)) return true;
    return false;
  };

  const isPortAllowed = (hostname, port) => {
    if (port === actualPort) return true;
    if (!lanMode && allowViteDev && isLoopbackHostname(hostname) && port === VITE_DEV_PORT) {
      return true;
    }
    return false;
  };

  // 2. Validate Host header (prevents DNS rebinding and untrusted host access)
  const rawHostHeader = req.headers.host;
  if (typeof rawHostHeader !== 'string' || !rawHostHeader.trim()) {
    throw new HttpError(400, 'Header Host wajib disertakan.');
  }

  const parsedHost = parseHostHeader(rawHostHeader, defaultPort);
  if (!parsedHost) {
    throw new HttpError(400, 'Header Host tidak valid.');
  }

  if (!isHostnameAllowed(parsedHost.hostname) || !isPortAllowed(parsedHost.hostname, parsedHost.port)) {
    throw new HttpError(403, 'Header Host tidak diizinkan oleh kebijakan privasi lokal LINGO.');
  }

  // 3. Reject browser cross-site fetches (Sec-Fetch-Site)
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    throw new HttpError(403, 'Permintaan lintas situs (cross-site) ditolak demi privasi lokal.');
  }

  // 4. Validate Origin header when present
  const rawOrigin = req.headers.origin;
  if (rawOrigin !== undefined) {
    if (typeof rawOrigin !== 'string' || !rawOrigin.trim() || rawOrigin.trim().toLowerCase() === 'null') {
      throw new HttpError(403, 'Header Origin tidak diizinkan.');
    }

    let originUrl;
    try {
      originUrl = new URL(rawOrigin.trim());
    } catch {
      throw new HttpError(403, 'Header Origin tidak valid.');
    }

    if (originUrl.protocol !== expectedProtocol) {
      throw new HttpError(403, 'Skema protokol Origin tidak sesuai dengan server lokal.');
    }

    const originHost = stripIpv6Brackets(originUrl.hostname.toLowerCase());
    const originPort = originUrl.port
      ? Number(originUrl.port)
      : originUrl.protocol === 'https:'
        ? 443
        : 80;

    if (!isHostnameAllowed(originHost) || !isPortAllowed(originHost, originPort)) {
      throw new HttpError(403, 'Origin permintaan tidak diizinkan oleh server lokal LINGO.');
    }
  }
}

function readBodyBuffer(req, maxBytes, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
      signal?.removeEventListener('abort', onSignalAbort);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onSignalAbort = () => {
      fail(new HttpError(499, 'Permintaan dibatalkan oleh pengguna.'));
    };

    const onAborted = () => {
      fail(new HttpError(499, 'Koneksi terputus sebelum permintaan selesai.'));
    };

    const onError = () => {
      fail(new HttpError(400, 'Gagal membaca badan permintaan.'));
    };

    const onData = (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.pause();
        fail(
          new HttpError(
            413,
            `Ukuran permintaan melebihi batas maksimal (${Math.round(maxBytes / 1024)} KB).`
          )
        );
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks, total));
    };

    if (signal?.aborted) {
      onSignalAbort();
      return;
    }

    signal?.addEventListener('abort', onSignalAbort, { once: true });
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

function createRequestAbortController(req, res) {
  const controller = new AbortController();
  const abort = () => {
    if (!controller.signal.aborted) {
      controller.abort(new HttpError(499, 'Koneksi terputus atau permintaan dibatalkan.'));
    }
  };
  req.on('aborted', abort);
  res.on('close', () => {
    if (!res.writableEnded) abort();
  });
  return controller;
}

function serveStaticFile(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    setSecurityHeaders(res);
    res.statusCode = 405;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Method Not Allowed');
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  const distRoot = path.resolve(DIST_DIR);
  let targetPath = path.resolve(distRoot, relativePath || 'index.html');

  // Guard against directory traversal
  if (targetPath !== distRoot && !targetPath.startsWith(distRoot + path.sep)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  let stat = null;
  try {
    stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      targetPath = path.join(targetPath, 'index.html');
      stat = fs.statSync(targetPath);
    }
  } catch {
    stat = null;
  }

  // SPA fallback for routes without a file extension
  if (!stat && !path.extname(relativePath)) {
    const indexPath = path.join(distRoot, 'index.html');
    try {
      stat = fs.statSync(indexPath);
      targetPath = indexPath;
    } catch {
      stat = null;
    }
  }

  if (!stat || !stat.isFile()) {
    const distExists = fs.existsSync(path.join(distRoot, 'index.html'));
    setSecurityHeaders(res);
    if (!distExists) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>LINGO Server</title></head>' +
          '<body style="font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 16px;line-height:1.6">' +
          '<h1>Server lokal LINGO aktif</h1>' +
          '<p>Berkas antarmuka produksi (<code>dist/</code>) belum dibangun. Jalankan <code>npm run build</code> untuk mode produksi, atau jalankan <code>npm run dev</code> dan buka Vite di port 5173.</p>' +
          '<p>Status mesin AI dapat dicek di <a href="/api/status">/api/status</a>.</p>' +
          '</body></html>'
      );
      return;
    }

    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not Found');
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const relFromDist = path.relative(distRoot, targetPath).replace(/\\/g, '/');

  setSecurityHeaders(res);
  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', stat.size);

  if (relFromDist.startsWith('assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (relFromDist === 'index.html' || relFromDist === 'sw.js' || relFromDist === 'manifest.webmanifest') {
    res.setHeader('Cache-Control', 'no-cache');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(targetPath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end('Internal Server Error');
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

export function createApp({ llmService, sttService, security = {} }) {
  const lanMode = Boolean(security.lanMode);
  const allowViteDev = security.allowViteDev !== false;
  const allowedHostSet = new Set(
    (Array.isArray(security.allowedHosts) ? security.allowedHosts : [])
      .map((h) => stripIpv6Brackets(String(h || '').trim().toLowerCase()))
      .filter((h) => h && !h.includes('*'))
  );

  return async function requestHandler(req, res) {
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      sendJson(res, 400, { error: 'URL permintaan tidak valid.' });
      return;
    }

    const { pathname } = url;
    const isApi = pathname.startsWith('/api/');

    // Enforce private-network IP, Host, Sec-Fetch-Site, and Origin checks on every request
    try {
      validateRequestSecurity(req, { lanMode, allowedHostSet, allowViteDev });
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.status === 403) {
          sendForbidden(res, isApi, err.message);
        } else if (isApi) {
          sendJson(res, err.status, { error: err.message });
        } else {
          setSecurityHeaders(res);
          res.statusCode = err.status;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(err.message);
        }
        return;
      }
      sendForbidden(res, isApi, 'Permintaan ditolak oleh kebijakan keamanan lokal.');
      return;
    }

    // Non-API routes serve built frontend static files
    if (!isApi) {
      serveStaticFile(req, res, pathname);
      return;
    }

    const abortController = createRequestAbortController(req, res);

    try {
      if (pathname === '/api/status') {
        if (req.method !== 'GET') {
          throw new HttpError(405, 'Gunakan metode GET untuk /api/status.');
        }

        const llmStatus = llmService.getStatus();
        const sttStatus = sttService.getStatus();

        const details = [];
        if (llmStatus.detail) details.push(`LLM: ${llmStatus.detail}`);
        if (sttStatus.detail) details.push(`STT: ${sttStatus.detail}`);

        const payload = {
          llm: llmStatus.state,
          stt: sttStatus.state,
          model: llmStatus.model,
        };
        if (details.length > 0) {
          payload.detail = details.join(' | ');
        }

        sendJson(res, 200, payload);
        return;
      }

      if (pathname === '/api/chat') {
        if (req.method !== 'POST') {
          throw new HttpError(405, 'Gunakan metode POST untuk /api/chat.');
        }

        const mediaType = parseMediaType(req.headers['content-type']);
        if (mediaType !== 'application/json') {
          throw new HttpError(415, 'Content-Type wajib application/json.');
        }

        const rawBuffer = await readBodyBuffer(
          req,
          CONFIG.maxChatBodyBytes,
          abortController.signal
        );

        let parsedBody;
        try {
          parsedBody = JSON.parse(rawBuffer.toString('utf8'));
        } catch {
          throw new HttpError(400, 'Body permintaan bukan JSON yang valid.');
        }

        const validated = validateChatRequest(parsedBody);
        const result = await llmService.generate(validated, {
          signal: abortController.signal,
        });

        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/stt') {
        if (req.method !== 'POST') {
          throw new HttpError(405, 'Gunakan metode POST untuk /api/stt.');
        }

        const mediaType = parseMediaType(req.headers['content-type']);
        if (!ALLOWED_STT_MEDIA_TYPES.has(mediaType)) {
          throw new HttpError(415, 'Content-Type wajib audio/wav (PCM16 mono 16 kHz).');
        }

        const rawAudio = await readBodyBuffer(
          req,
          CONFIG.maxSttBodyBytes,
          abortController.signal
        );

        const parsedWav = parseWavPcm16(rawAudio);
        if (parsedWav.isSilent) {
          sendJson(res, 200, { text: '' });
          return;
        }

        const result = await sttService.transcribe(parsedWav.samples, {
          signal: abortController.signal,
        });

        sendJson(res, 200, { text: result.text });
        return;
      }

      throw new HttpError(404, 'Endpoint API tidak ditemukan.');
    } catch (err) {
      if (res.writableEnded || res.destroyed || abortController.signal.aborted) {
        return;
      }

      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message });
        return;
      }

      if (err?.name === 'AbortError') {
        return;
      }

      console.error(`[LINGO API Error] ${req.method} ${pathname}:`, err);
      sendJson(res, 500, {
        error: 'Terjadi kesalahan internal pada server lokal LINGO.',
      });
    }
  };
}
