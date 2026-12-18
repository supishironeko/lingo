import type {
  ChatModeResponse,
  ChatRequestPayload,
  ChatTurnApi,
  EngineComponentState,
  EngineStatus,
  HelpModeResponse,
  SttResponse,
  WordModeResponse,
} from '../types/lingo';

// Client limits aligned with server/src/config.mjs & server/src/validation.mjs
export const CHAT_TIMEOUT_MS = 95_000;
export const HELP_TIMEOUT_MS = 95_000;
export const WORD_TIMEOUT_MS = 95_000;
export const STT_TIMEOUT_MS = 65_000;

export const MAX_CHAT_BODY_BYTES = 64 * 1024;
export const MAX_WAV_BYTES = 6 * 1024 * 1024; // 6 MB (matches server CONFIG.maxSttBodyBytes)
export const MAX_HISTORY_TURNS = 10;
export const MAX_HISTORY_CONTENT_CHARS = 1200;
export const MAX_TEXT_CHARS = 2000;
export const MAX_WORD_CHARS = 80;
export const MAX_SCENARIO_CHARS = 600;

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\0/g, '').trim().slice(0, maxLen);
}

export function sanitizeChatHistory(history: readonly ChatTurnApi[] | undefined): ChatTurnApi[] {
  if (!Array.isArray(history)) return [];
  const sanitized: ChatTurnApi[] = [];
  for (const item of history) {
    if (!item || typeof item !== 'object') continue;
    if (item.role !== 'user' && item.role !== 'assistant') continue;
    const content = cleanText(item.content, MAX_HISTORY_CONTENT_CHARS);
    if (!content) continue;
    sanitized.push({ role: item.role, content });
  }
  return sanitized.slice(-MAX_HISTORY_TURNS);
}

export function sanitizeChatPayload(payload: ChatRequestPayload): ChatRequestPayload {
  const maxTextLen = payload.mode === 'word' ? MAX_WORD_CHARS : MAX_TEXT_CHARS;
  const text = cleanText(payload.text, maxTextLen);
  const history = sanitizeChatHistory(payload.history);
  const rawProfile = payload.profile ?? {};
  const interests = Array.isArray(rawProfile.interests)
    ? rawProfile.interests
        .map((item) => cleanText(item, 40))
        .filter(Boolean)
        .slice(0, 8)
    : undefined;

  const profile: ChatRequestPayload['profile'] = {
    ...(rawProfile.name ? { name: cleanText(rawProfile.name, 60) || undefined } : {}),
    ...(rawProfile.level ? { level: cleanText(rawProfile.level, 30) || undefined } : {}),
    ...(interests && interests.length > 0 ? { interests } : {}),
    ...(rawProfile.goal ? { goal: cleanText(rawProfile.goal, 160) || undefined } : {}),
  };

  const scenario = cleanText(payload.scenario, MAX_SCENARIO_CHARS);
  const result: ChatRequestPayload = {
    mode: payload.mode,
    text,
    history,
    profile,
    scenario,
  };

  // Ensure serialized payload never exceeds server's 64 KB limit even with multi-byte Unicode
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const byteLength = (str: string) => (encoder ? encoder.encode(str).byteLength : str.length * 2);
  while (result.history.length > 0 && byteLength(JSON.stringify(result)) > MAX_CHAT_BODY_BYTES) {
    result.history = result.history.slice(1);
  }

  return result;
}

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;
  isTimeout: boolean;
  isAborted: boolean;

  constructor(
    message: string,
    opts?: {
      status?: number;
      isNetworkError?: boolean;
      isTimeout?: boolean;
      isAborted?: boolean;
    },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = opts?.status ?? 0;
    this.isNetworkError = opts?.isNetworkError ?? false;
    this.isTimeout = opts?.isTimeout ?? false;
    this.isAborted = opts?.isAborted ?? false;
  }
}

const VALID_STATES = new Set<EngineComponentState>(['ready', 'missing', 'loading', 'error']);

function normalizeState(val: unknown): EngineComponentState {
  if (typeof val === 'string' && VALID_STATES.has(val as EngineComponentState)) {
    return val as EngineComponentState;
  }
  return 'missing';
}

function combineSignals(
  externalSignal?: AbortSignal,
  timeoutMs = 30000,
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
    didTimeout: () => timedOut,
  };
}

async function parseJsonError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown; message?: unknown };
    if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
    if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
  } catch {
    // Response was not JSON
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    return 'Server lokal LINGO belum siap atau sedang memuat model.';
  }
  return `Permintaan gagal (kode ${response.status}).`;
}

export async function fetchEngineStatus(signal?: AbortSignal): Promise<EngineStatus> {
  const { signal: combined, cleanup, didTimeout } = combineSignals(signal, 6000);
  const now = new Date().toISOString();

  try {
    const response = await fetch('/api/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: combined,
    });

    if (!response.ok) {
      const errMsg = await parseJsonError(response);
      return {
        llm: 'error',
        stt: 'error',
        model: '',
        detail: errMsg,
        reachable: response.status < 500,
        checkedAt: now,
      };
    }

    const data = (await response.json()) as Record<string, unknown>;
    return {
      llm: normalizeState(data.llm),
      stt: normalizeState(data.stt),
      model: typeof data.model === 'string' ? data.model : '',
      detail: typeof data.detail === 'string' ? data.detail : undefined,
      reachable: true,
      checkedAt: now,
    };
  } catch (err) {
    if (didTimeout()) {
      return {
        llm: 'missing',
        stt: 'missing',
        model: '',
        detail: 'Server lokal tidak merespons dalam 6 detik. Pastikan npm start berjalan.',
        reachable: false,
        checkedAt: now,
      };
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Pengecekan dibatalkan.', { isAborted: true });
    }
    return {
      llm: 'missing',
      stt: 'missing',
      model: '',
      detail: 'Server lokal belum berjalan di komputer ini. Kamu tetap bisa memakai Mode Latihan Terpandu.',
      reachable: false,
      checkedAt: now,
    };
  } finally {
    cleanup();
  }
}

async function postChatRaw<T>(
  payload: ChatRequestPayload,
  signal?: AbortSignal,
  timeoutMs = CHAT_TIMEOUT_MS,
): Promise<T> {
  const sanitizedPayload = sanitizeChatPayload(payload);
  const { signal: combined, cleanup, didTimeout } = combineSignals(signal, timeoutMs);

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(sanitizedPayload),
      cache: 'no-store',
      signal: combined,
    });

    if (!response.ok) {
      const errMsg = await parseJsonError(response);
      throw new ApiError(errMsg, { status: response.status });
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (didTimeout()) {
      throw new ApiError(
        'Model lokal butuh waktu terlalu lama untuk membalas. Coba kirim ulang atau pakai kalimat lebih singkat.',
        { isTimeout: true },
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Permintaan dibatalkan.', { isAborted: true });
    }
    throw new ApiError(
      'Tidak bisa terhubung ke server lokal LINGO. Pastikan server berjalan atau gunakan Mode Latihan Terpandu.',
      { isNetworkError: true },
    );
  } finally {
    cleanup();
  }
}

export async function sendChatMessage(
  payload: Omit<ChatRequestPayload, 'mode'>,
  signal?: AbortSignal,
): Promise<ChatModeResponse> {
  const data = await postChatRaw<Record<string, unknown>>(
    { ...payload, mode: 'chat' },
    signal,
    CHAT_TIMEOUT_MS,
  );

  const reply = typeof data.reply === 'string' && data.reply.trim() ? data.reply.trim() : '';
  if (!reply) {
    throw new ApiError('Respons AI kosong. Coba ulangi pesanmu.');
  }

  let correction: ChatModeResponse['correction'] = null;
  if (data.correction && typeof data.correction === 'object') {
    const c = data.correction as Record<string, unknown>;
    if (
      typeof c.wrong === 'string' &&
      typeof c.right === 'string' &&
      typeof c.why === 'string' &&
      c.right.trim()
    ) {
      correction = {
        wrong: c.wrong.trim(),
        right: c.right.trim(),
        why: c.why.trim(),
      };
    }
  }

  return {
    reply,
    hint: typeof data.hint === 'string' && data.hint.trim() ? data.hint.trim() : undefined,
    correction,
  };
}

export async function requestSentenceHelp(
  payload: Omit<ChatRequestPayload, 'mode'>,
  signal?: AbortSignal,
): Promise<HelpModeResponse> {
  const data = await postChatRaw<Record<string, unknown>>(
    { ...payload, mode: 'help' },
    signal,
    HELP_TIMEOUT_MS,
  );

  const rawOptions = Array.isArray(data.options) ? data.options : [];
  const validOptions = rawOptions
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());

  if (validOptions.length < 2) {
    throw new ApiError('Format saran kalimat dari server tidak lengkap.');
  }

  return {
    options: [validOptions[0], validOptions[1]],
    pattern:
      typeof data.pattern === 'string' && data.pattern.trim()
        ? data.pattern.trim()
        : 'Subjek + kata kerja + keterangan',
  };
}

export async function lookupWordApi(
  payload: Omit<ChatRequestPayload, 'mode'>,
  signal?: AbortSignal,
): Promise<WordModeResponse> {
  const data = await postChatRaw<Record<string, unknown>>(
    { ...payload, mode: 'word' },
    signal,
    WORD_TIMEOUT_MS,
  );

  return {
    word: typeof data.word === 'string' && data.word.trim() ? data.word.trim() : payload.text,
    meaning:
      typeof data.meaning === 'string' && data.meaning.trim()
        ? data.meaning.trim()
        : 'Arti belum tersedia.',
    example: typeof data.example === 'string' ? data.example.trim() : '',
  };
}

export async function transcribeAudioWav(
  wavBuffer: ArrayBuffer,
  signal?: AbortSignal,
): Promise<SttResponse> {
  if (wavBuffer.byteLength <= 44) {
    throw new ApiError('Rekaman audio kosong. Coba bicara lebih dekat ke mikrofon.');
  }
  if (wavBuffer.byteLength > MAX_WAV_BYTES) {
    throw new ApiError(
      'Rekaman terlalu besar (maksimal 6 MB). Coba potong menjadi kalimat lebih pendek.',
    );
  }

  const { signal: combined, cleanup, didTimeout } = combineSignals(signal, STT_TIMEOUT_MS);

  try {
    const response = await fetch('/api/stt', {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        Accept: 'application/json',
      },
      body: wavBuffer,
      cache: 'no-store',
      signal: combined,
    });

    if (!response.ok) {
      const errMsg = await parseJsonError(response);
      throw new ApiError(errMsg, { status: response.status });
    }

    const data = (await response.json()) as Record<string, unknown>;
    return {
      text: typeof data.text === 'string' ? data.text.trim() : '',
    };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (didTimeout()) {
      throw new ApiError('Pengenalan suara terlalu lama merespons. Coba rekam kalimat lebih singkat.', {
        isTimeout: true,
      });
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Transkripsi dibatalkan.', { isAborted: true });
    }
    throw new ApiError(
      'Gagal mengirim suara ke mesin STT lokal. Pastikan server berjalan atau lanjutkan lewat teks.',
      { isNetworkError: true },
    );
  } finally {
    cleanup();
  }
}
