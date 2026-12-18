import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsView } from '../src/components/SettingsView';
import {
  CHAT_TIMEOUT_MS,
  HELP_TIMEOUT_MS,
  MAX_HISTORY_CONTENT_CHARS,
  MAX_HISTORY_TURNS,
  MAX_WAV_BYTES,
  STT_TIMEOUT_MS,
  WORD_TIMEOUT_MS,
  ApiError,
  sendChatMessage,
  transcribeAudioWav,
} from '../src/services/api';
import {
  CORRUPT_BACKUP_KEY,
  LINGO_STORAGE_EVENT,
  STORAGE_KEY,
  clearAllLingoData,
  clearLastStorageIssue,
  createDefaultAppState,
  getCorruptStorageBackup,
  getLastStorageIssue,
  loadAppState,
  saveAppState,
  type StorageIssueDetail,
} from '../src/services/storage';
import type { ChatTurnApi, EngineStatus } from '../src/types/lingo';

const READY_ENGINE: EngineStatus = {
  llm: 'ready',
  stt: 'ready',
  model: 'Qwen3-1.7B-Q4_K_M',
  reachable: true,
  checkedAt: '2026-12-18T00:00:00.000Z',
};

describe('Storage corruption protection, quota alerts & trusted HTTPS guidance', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearLastStorageIssue();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    clearLastStorageIssue();
    vi.restoreAllMocks();
  });

  it('preserves corrupted raw storage in a separate backup without overwriting, and wipes both on clearAllLingoData', () => {
    const rawCorrupt = '{"version":1,"profile":{"name":"Dina"}, BROKEN_JSON';
    window.localStorage.setItem(STORAGE_KEY, rawCorrupt);

    const events: Array<StorageIssueDetail | null> = [];
    const onIssue = (ev: Event) => {
      events.push((ev as CustomEvent<StorageIssueDetail | null>).detail);
    };
    window.addEventListener(LINGO_STORAGE_EVENT, onIssue);

    const loaded = loadAppState();
    expect(loaded.version).toBe(1);
    expect(loaded.sessions.length).toBeGreaterThan(0);

    // Separate raw backup created AND original corrupt key NOT overwritten
    expect(window.localStorage.getItem(CORRUPT_BACKUP_KEY)).toBe(rawCorrupt);
    expect(getCorruptStorageBackup()).toBe(rawCorrupt);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawCorrupt);
    expect(events.some((e) => e?.kind === 'corrupt' && e.hasCorruptBackup)).toBe(true);

    // Simulating App mount useEffect(() => saveAppState(state), [state]) must NOT overwrite corrupt storage
    const mountSave = saveAppState(loaded);
    expect(mountSave.ok).toBe(false);
    expect(mountSave.skipped).toBe(true);
    expect(mountSave.reason).toBe('corrupt_preserved');
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(rawCorrupt);
    expect(window.localStorage.getItem(CORRUPT_BACKUP_KEY)).toBe(rawCorrupt);

    // Real user update writes to STORAGE_KEY while keeping raw backup intact in CORRUPT_BACKUP_KEY
    const updated = { ...loaded, profile: { ...loaded.profile, name: 'Budi' } };
    const realSave = saveAppState(updated);
    expect(realSave.ok).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).profile.name).toBe('Budi');
    expect(window.localStorage.getItem(CORRUPT_BACKUP_KEY)).toBe(rawCorrupt);

    // Wipe all deletes BOTH main state AND separate raw backup
    clearAllLingoData();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(CORRUPT_BACKUP_KEY)).toBeNull();
    expect(getCorruptStorageBackup()).toBeNull();
    expect(getLastStorageIssue()).toBeNull();

    window.removeEventListener(LINGO_STORAGE_EVENT, onIssue);
  });

  it('emits quota failure event and renders readable notification in SettingsView alongside trusted HTTPS docs', () => {
    const events: Array<StorageIssueDetail | null> = [];
    const onIssue = (ev: Event) => {
      events.push((ev as CustomEvent<StorageIssueDetail | null>).detail);
    };
    window.addEventListener(LINGO_STORAGE_EVENT, onIssue);

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    const state = createDefaultAppState();
    const res = saveAppState(state);
    expect(res).toEqual({ ok: false, reason: 'quota' });
    expect(events).toHaveLength(1);
    expect(events[0]?.kind).toBe('quota');
    expect(events[0]?.message).toMatch(/kuota|penuh/i);

    setItemSpy.mockRestore();

    render(
      React.createElement(SettingsView, {
        state,
        engineStatus: READY_ENGINE,
        checkingStatus: false,
        usingGuidedMode: false,
        canInstallPwa: false,
        onRefreshStatus: () => {},
        onUpdateProfile: () => {},
        onToggleForceGuided: () => {},
        onResetAllData: () => {},
        onTriggerInstallPwa: () => {},
      }),
    );

    // User-readable quota alert rendered directly in SettingsView
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/Penyimpanan Browser Penuh/i);
    expect(alert).toHaveTextContent(/kuota localStorage terlampaui/i);

    // Phone access explains trusted HTTPS and does NOT tell user to accept/bypass certificate warnings
    expect(screen.getByText(/HTTPS dengan sertifikat yang dipercaya/i)).toBeInTheDocument();
    expect(screen.getByText(/Jangan melewati peringatan keamanan sertifikat/i)).toBeInTheDocument();
    expect(screen.queryByText(/terima peringatan sertifikat lokal sekali/i)).not.toBeInTheDocument();

    window.removeEventListener(LINGO_STORAGE_EVENT, onIssue);
  });
});

describe('api.ts client limits aligned with server', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses timeouts strictly greater than server LLM (>90s) and STT (>60s) limits and 6MB WAV cap', async () => {
    expect(CHAT_TIMEOUT_MS).toBeGreaterThan(90_000);
    expect(HELP_TIMEOUT_MS).toBeGreaterThan(90_000);
    expect(WORD_TIMEOUT_MS).toBeGreaterThan(90_000);
    expect(STT_TIMEOUT_MS).toBeGreaterThan(60_000);
    expect(MAX_WAV_BYTES).toBe(6 * 1024 * 1024);
    expect(MAX_HISTORY_TURNS).toBe(10);
    expect(MAX_HISTORY_CONTENT_CHARS).toBe(1200);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const oversizedWav = new ArrayBuffer(MAX_WAV_BYTES + 1);
    await expect(transcribeAudioWav(oversizedWav)).rejects.toThrow(ApiError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('bounds outgoing chat history to latest 10 turns and <= 1200 chars each before sending', async () => {
    let capturedBody: {
      text: string;
      history: ChatTurnApi[];
    } | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(JSON.stringify({ reply: 'Nice job!' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const longHistory: ChatTurnApi[] = Array.from({ length: 25 }, (_, idx) => ({
      role: idx % 2 === 0 ? 'assistant' : 'user',
      content: `Turn ${idx + 1}: ${'a'.repeat(2000)}`,
    }));

    await sendChatMessage({
      text: 'Hello Lino',
      history: longHistory,
      profile: { level: 'A2' },
      scenario: '',
    });

    expect(capturedBody).not.toBeNull();
    expect(capturedBody!.history).toHaveLength(10);
    expect(capturedBody!.history[0].content.startsWith('Turn 16:')).toBe(true);
    expect(capturedBody!.history[9].content.startsWith('Turn 25:')).toBe(true);
    for (const turn of capturedBody!.history) {
      expect(turn.content.length).toBeLessThanOrEqual(1200);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Service Worker (public/sw.js) offline precache, isolation & build updates  */
/* -------------------------------------------------------------------------- */

interface MockCache {
  store: Map<string, Response>;
  match: (req: Request | string) => Promise<Response | undefined>;
  put: (req: Request | string, res: Response) => Promise<void>;
  delete: (req: Request | string) => Promise<boolean>;
  keys: () => Promise<Array<{ url: string }>>;
  addAll: (urls: string[]) => Promise<void>;
}

function createSwHarness(initialFetchImpl: (input: Request | string, init?: RequestInit) => Promise<Response>) {
  const origin = 'https://lingo.local';
  const cacheMap = new Map<string, Map<string, Response>>();
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  let currentFetch = initialFetchImpl;

  const normalizeKey = (req: Request | string): string => {
    const raw = typeof req === 'string' ? req : req.url;
    const u = new URL(raw, origin);
    return u.origin + u.pathname + u.search;
  };

  const makeCacheObj = (name: string): MockCache => {
    if (!cacheMap.has(name)) cacheMap.set(name, new Map());
    const store = cacheMap.get(name)!;
    return {
      store,
      async match(req) {
        const hit = store.get(normalizeKey(req));
        return hit ? hit.clone() : undefined;
      },
      async put(req, res) {
        store.set(normalizeKey(req), res.clone());
      },
      async delete(req) {
        return store.delete(normalizeKey(req));
      },
      async keys() {
        return Array.from(store.keys()).map((url) => ({ url }));
      },
      async addAll(urls) {
        for (const u of urls) {
          const r = await currentFetch(u);
          if (!r.ok) throw new Error(`Failed addAll ${u}`);
          store.set(normalizeKey(u), r.clone());
        }
      },
    };
  };

  const mockCaches = {
    async open(name: string) {
      return makeCacheObj(name);
    },
    async keys() {
      return Array.from(cacheMap.keys());
    },
    async delete(name: string) {
      return cacheMap.delete(name);
    },
    async match(req: Request | string) {
      const key = normalizeKey(req);
      for (const store of cacheMap.values()) {
        const hit = store.get(key);
        if (hit) return hit.clone();
      }
      return undefined;
    },
  };

  const mockSelf = {
    location: { origin },
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
    addEventListener(type: string, fn: (event: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
  };

  const swPath = path.resolve(process.cwd(), 'public', 'sw.js');
  const swSource = fs.readFileSync(swPath, 'utf8');
  const runSw = new Function('self', 'caches', 'fetch', 'URL', 'Response', 'Request', swSource);
  runSw(
    mockSelf,
    mockCaches,
    (input: Request | string, init?: RequestInit) => currentFetch(input, init),
    URL,
    Response,
    Request,
  );

  return {
    origin,
    cacheMap,
    mockSelf,
    mockCaches,
    setFetch(fn: (input: Request | string, init?: RequestInit) => Promise<Response>) {
      currentFetch = fn;
    },
    async dispatchLifecycle(type: 'install' | 'activate') {
      const waits: Promise<unknown>[] = [];
      for (const fn of listeners.get(type) ?? []) {
        fn({
          waitUntil(p: Promise<unknown>) {
            waits.push(p);
          },
        });
      }
      await Promise.all(waits);
    },
    async dispatchFetch(
      pathname: string,
      opts?: { method?: string; mode?: string },
    ): Promise<Response | null> {
      const req = {
        url: `${origin}${pathname}`,
        method: opts?.method ?? 'GET',
        mode: opts?.mode ?? 'cors',
      };
      let responded = null as Promise<Response> | null;
      const waits: Promise<unknown>[] = [];
      for (const fn of listeners.get('fetch') ?? []) {
        fn({
          request: req,
          respondWith(p: Promise<Response> | Response) {
            responded = Promise.resolve(p);
          },
          waitUntil(p: Promise<unknown>) {
            waits.push(p);
          },
        });
      }
      const response = responded ? await responded : null;
      await Promise.all(waits);
      return response;
    },
  };
}

describe('public/sw.js offline precache, API exclusion, scoped cleanup & build updates', () => {
  it('precaches JS, CSS, and local fonts from index.html on install and serves full app offline without HTTP cache', async () => {
    const v1Assets: Record<string, { body: string; type: string }> = {
      '/index.html': {
        body:
          '<!doctype html><html><head>' +
          '<link rel="manifest" href="/manifest.webmanifest">' +
          '<link rel="icon" href="/icons/lino-icon.svg">' +
          '<script type="module" crossorigin src="/assets/index-AAA111.js"></script>' +
          '<link rel="stylesheet" crossorigin href="/assets/index-AAA111.css">' +
          '</head><body><div id="root"></div></body></html>',
        type: 'text/html; charset=utf-8',
      },
      '/assets/index-AAA111.js': {
        body: 'console.log("LINGO v1");',
        type: 'text/javascript',
      },
      '/assets/index-AAA111.css': {
        body:
          '@font-face{src:url(/assets/fredoka-latin-700-AAA.woff2) format("woff2"),' +
          'url(/assets/fredoka-latin-700-AAA.woff) format("woff"),' +
          'url(data:font/woff2;base64,AAAA) format("woff2");}' +
          'body{font-family:Fredoka;}',
        type: 'text/css',
      },
      '/assets/fredoka-latin-700-AAA.woff2': {
        body: 'WOFF2_BINARY_V1',
        type: 'font/woff2',
      },
      '/manifest.webmanifest': { body: '{"name":"LINGO"}', type: 'application/manifest+json' },
      '/icons/lino-icon.svg': { body: '<svg/>', type: 'image/svg+xml' },
      '/icons/icon-192.png': { body: 'PNG192', type: 'image/png' },
      '/icons/icon-512.png': { body: 'PNG512', type: 'image/png' },
    };

    const sw = createSwHarness(async (input) => {
      const raw = typeof input === 'string' ? input : input.url;
      const u = new URL(raw, 'https://lingo.local');
      const asset = v1Assets[u.pathname];
      if (!asset) return new Response('Not found', { status: 404 });
      return new Response(asset.body, {
        status: 200,
        headers: { 'Content-Type': asset.type },
      });
    });

    // Install SW (discovers JS, CSS, and local .woff2 fonts from index.html + CSS)
    await sw.dispatchLifecycle('install');
    expect(sw.mockSelf.skipWaiting).toHaveBeenCalledTimes(1);

    // Go completely offline (empty HTTP cache, network down)
    sw.setFetch(async () => {
      throw new TypeError('Failed to fetch');
    });

    // Reload navigation + JS + CSS + local font must all succeed offline (NO white page!)
    const navRes = await sw.dispatchFetch('/', { mode: 'navigate' });
    expect(navRes?.status).toBe(200);
    expect(await navRes!.text()).toContain('/assets/index-AAA111.js');

    const jsRes = await sw.dispatchFetch('/assets/index-AAA111.js');
    expect(jsRes?.status).toBe(200);
    expect(await jsRes!.text()).toBe('console.log("LINGO v1");');

    const cssRes = await sw.dispatchFetch('/assets/index-AAA111.css');
    expect(cssRes?.status).toBe(200);
    expect(await cssRes!.text()).toContain('fredoka-latin-700-AAA.woff2');

    const fontRes = await sw.dispatchFetch('/assets/fredoka-latin-700-AAA.woff2');
    expect(fontRes?.status).toBe(200);
    expect(await fontRes!.text()).toBe('WOFF2_BINARY_V1');

    // Never intercepts or caches /api/* calls
    expect(await sw.dispatchFetch('/api/status')).toBeNull();
    expect(await sw.dispatchFetch('/api/chat', { method: 'POST' })).toBeNull();
    expect(await sw.dispatchFetch('/api/stt', { method: 'POST' })).toBeNull();
    for (const store of sw.cacheMap.values()) {
      for (const key of store.keys()) {
        expect(key).not.toContain('/api/');
      }
    }
  });

  it('cleans only LINGO caches on activate and updates/prunes assets when a new build version arrives', async () => {
    let activeVersion: 'v1' | 'v2' = 'v1';

    const bundles = {
      v1: {
        '/index.html':
          '<html><head><script type="module" src="/assets/index-OLD.js"></script>' +
          '<link rel="stylesheet" href="/assets/index-OLD.css"></head></html>',
        '/assets/index-OLD.js': 'console.log("OLD");',
        '/assets/index-OLD.css': '@font-face{src:url(/assets/font-OLD.woff2) format("woff2");}',
        '/assets/font-OLD.woff2': 'OLD_FONT',
      },
      v2: {
        '/index.html':
          '<html><head><script type="module" src="/assets/index-NEW.js"></script>' +
          '<link rel="stylesheet" href="/assets/index-NEW.css"></head></html>',
        '/assets/index-NEW.js': 'console.log("NEW");',
        '/assets/index-NEW.css': '@font-face{src:url(/assets/font-NEW.woff2) format("woff2");}',
        '/assets/font-NEW.woff2': 'NEW_FONT',
      },
    };

    const sw = createSwHarness(async (input) => {
      const raw = typeof input === 'string' ? input : input.url;
      const u = new URL(raw, 'https://lingo.local');
      const table = bundles[activeVersion] as Record<string, string>;
      if (u.pathname === '/' || u.pathname === '/index.html') {
        return new Response(table['/index.html'], {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      if (table[u.pathname]) {
        return new Response(table[u.pathname], { status: 200 });
      }
      return new Response('OK', { status: 200 });
    });

    // Seed an older LINGO cache AND an unrelated app's cache on the same origin
    await sw.mockCaches.open('lingo-static-v1');
    await sw.mockCaches.open('unrelated-third-party-cache');

    await sw.dispatchLifecycle('install');
    await sw.dispatchLifecycle('activate');

    // Only LINGO's old cache is deleted; unrelated cache is preserved!
    expect(sw.cacheMap.has('lingo-static-v1')).toBe(false);
    expect(sw.cacheMap.has('lingo-static-v2')).toBe(true);
    expect(sw.cacheMap.has('unrelated-third-party-cache')).toBe(true);

    // Deploy new build v2 and visit online once
    activeVersion = 'v2';
    const onlineNav = await sw.dispatchFetch('/', { mode: 'navigate' });
    expect(onlineNav?.status).toBe(200);
    expect(await onlineNav!.text()).toContain('/assets/index-NEW.js');

    // Go offline -> new build assets must be cached, and old build assets pruned
    sw.setFetch(async () => {
      throw new TypeError('Offline');
    });

    const offlineNav = await sw.dispatchFetch('/', { mode: 'navigate' });
    expect(await offlineNav!.text()).toContain('/assets/index-NEW.js');
    expect(await (await sw.dispatchFetch('/assets/index-NEW.js'))!.text()).toBe('console.log("NEW");');
    expect(await (await sw.dispatchFetch('/assets/font-NEW.woff2'))!.text()).toBe('NEW_FONT');

    // Obsolete v1 hashed assets were pruned from LINGO cache
    const lingoStore = sw.cacheMap.get('lingo-static-v2')!;
    const cachedKeys = Array.from(lingoStore.keys());
    expect(cachedKeys.some((k) => k.includes('index-OLD.js'))).toBe(false);
    expect(cachedKeys.some((k) => k.includes('index-OLD.css'))).toBe(false);
    expect(cachedKeys.some((k) => k.includes('font-OLD.woff2'))).toBe(false);
  });
});
