import { CONFIG } from './config.mjs';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

const VALID_MODES = new Set(['chat', 'help', 'word']);
const VALID_ROLES = new Set(['user', 'assistant']);
export const VALID_CEFR_LEVELS = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
export const VALID_SUPPORT_LEVELS = new Set(['extra', 'medium', 'minimal']);

const MAX_PROFILE_NAME_LEN = 60;
const MAX_PROFILE_GOAL_LEN = 160;
const MAX_PROFILE_INTEREST_LEN = 40;
const MAX_PROFILE_INTERESTS_COUNT = 8;

function cleanText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/\0/g, '').trim().slice(0, maxLen);
}

/**
 * Sanitizes single-line profile metadata fields so newlines/control characters
 * cannot break prompt boundaries or inject fake system directives.
 */
function cleanSingleLineMetadata(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function validateProfile(rawProfileInput) {
  if (rawProfileInput === undefined) {
    return {
      name: '',
      level: 'A2',
      interests: [],
      goal: '',
      support: '',
    };
  }

  if (!rawProfileInput || typeof rawProfileInput !== 'object' || Array.isArray(rawProfileInput)) {
    throw new HttpError(400, 'Field "profile" harus berupa objek JSON.');
  }

  // Validate CEFR level enum strictly
  let level = 'A2';
  if (rawProfileInput.level !== undefined && rawProfileInput.level !== null) {
    if (typeof rawProfileInput.level !== 'string') {
      throw new HttpError(400, 'Field "profile.level" harus berupa kode CEFR (A1-C2).');
    }
    const normalizedLevel = rawProfileInput.level.trim().toUpperCase();
    if (normalizedLevel !== '') {
      if (!VALID_CEFR_LEVELS.has(normalizedLevel)) {
        throw new HttpError(
          400,
          'Level CEFR tidak valid. Gunakan salah satu dari: A1, A2, B1, B2, C1, atau C2.'
        );
      }
      level = normalizedLevel;
    }
  }

  // Validate optional support / helpLevel enum
  let support = '';
  const rawSupport =
    rawProfileInput.support !== undefined ? rawProfileInput.support : rawProfileInput.helpLevel;
  if (rawSupport !== undefined && rawSupport !== null) {
    if (typeof rawSupport !== 'string') {
      throw new HttpError(
        400,
        'Field "profile.support" harus berupa teks ("extra", "medium", atau "minimal").'
      );
    }
    const normalizedSupport = rawSupport.trim().toLowerCase();
    if (normalizedSupport !== '') {
      if (!VALID_SUPPORT_LEVELS.has(normalizedSupport)) {
        throw new HttpError(
          400,
          'Tingkat bantuan profil tidak valid. Gunakan "extra", "medium", atau "minimal".'
        );
      }
      support = normalizedSupport;
    }
  }

  // Validate name
  let name = '';
  if (rawProfileInput.name !== undefined && rawProfileInput.name !== null) {
    if (typeof rawProfileInput.name !== 'string') {
      throw new HttpError(400, 'Field "profile.name" harus berupa teks.');
    }
    if (rawProfileInput.name.trim().length > MAX_PROFILE_NAME_LEN) {
      throw new HttpError(
        400,
        `Nama profil terlalu panjang (maksimal ${MAX_PROFILE_NAME_LEN} karakter).`
      );
    }
    name = cleanSingleLineMetadata(rawProfileInput.name, MAX_PROFILE_NAME_LEN);
  }

  // Validate goal
  let goal = '';
  if (rawProfileInput.goal !== undefined && rawProfileInput.goal !== null) {
    if (typeof rawProfileInput.goal !== 'string') {
      throw new HttpError(400, 'Field "profile.goal" harus berupa teks.');
    }
    if (rawProfileInput.goal.trim().length > MAX_PROFILE_GOAL_LEN) {
      throw new HttpError(
        400,
        `Tujuan belajar pada profil terlalu panjang (maksimal ${MAX_PROFILE_GOAL_LEN} karakter).`
      );
    }
    goal = cleanSingleLineMetadata(rawProfileInput.goal, MAX_PROFILE_GOAL_LEN);
  }

  // Validate interests array
  const interests = [];
  if (rawProfileInput.interests !== undefined && rawProfileInput.interests !== null) {
    if (!Array.isArray(rawProfileInput.interests)) {
      throw new HttpError(400, 'Field "profile.interests" harus berupa daftar teks.');
    }
    if (rawProfileInput.interests.length > MAX_PROFILE_INTERESTS_COUNT) {
      throw new HttpError(
        400,
        `Daftar minat profil maksimal ${MAX_PROFILE_INTERESTS_COUNT} item.`
      );
    }
    const seen = new Set();
    for (const item of rawProfileInput.interests) {
      if (typeof item !== 'string') {
        throw new HttpError(400, 'Setiap item dalam "profile.interests" harus berupa teks.');
      }
      if (item.trim().length > MAX_PROFILE_INTEREST_LEN) {
        throw new HttpError(
          400,
          `Item minat profil terlalu panjang (maksimal ${MAX_PROFILE_INTEREST_LEN} karakter).`
        );
      }
      const cleaned = cleanSingleLineMetadata(item, MAX_PROFILE_INTEREST_LEN);
      if (cleaned) {
        const key = cleaned.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          interests.push(cleaned);
        }
      }
    }
  }

  return { name, level, interests, goal, support };
}

export function validateChatRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Format permintaan tidak valid. Kirim objek JSON.');
  }

  const mode = typeof body.mode === 'string' ? body.mode.trim() : '';
  if (!VALID_MODES.has(mode)) {
    throw new HttpError(400, 'Mode tidak dikenal. Gunakan "chat", "help", atau "word".');
  }

  if (typeof body.text !== 'string') {
    throw new HttpError(400, 'Field "text" harus berupa teks.');
  }
  const text = cleanText(body.text, 2000);
  if (!text) {
    throw new HttpError(400, 'Teks masukan tidak boleh kosong.');
  }

  if (mode === 'word' && text.length > 80) {
    throw new HttpError(400, 'Kata yang dipilih terlalu panjang.');
  }

  let history = [];
  if (body.history !== undefined) {
    if (!Array.isArray(body.history)) {
      throw new HttpError(400, 'Field "history" harus berupa daftar pesan.');
    }
    const sanitized = [];
    for (const item of body.history) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new HttpError(400, 'Setiap item dalam "history" harus berupa objek {role, content}.');
      }
      if (!VALID_ROLES.has(item.role)) {
        throw new HttpError(400, 'Peran dalam "history" harus "user" atau "assistant".');
      }
      if (typeof item.content !== 'string') {
        throw new HttpError(400, 'Konten pesan dalam "history" harus berupa teks.');
      }
      const content = cleanText(item.content, 1200);
      if (!content) continue;
      sanitized.push({ role: item.role, content });
    }
    history = sanitized.slice(-CONFIG.maxHistoryTurns);
  }

  const profile = validateProfile(body.profile);

  let scenario = '';
  if (body.scenario !== undefined && body.scenario !== null) {
    if (typeof body.scenario !== 'string') {
      throw new HttpError(400, 'Field "scenario" harus berupa teks.');
    }
    scenario = cleanSingleLineMetadata(body.scenario, 600);
  }

  return { mode, text, history, profile, scenario };
}

/**
 * Parses a WAV buffer (PCM 16-bit LE, expected 16 kHz mono; tolerates stereo/other rates via
 * deterministic mono mix + linear resample) and returns 16 kHz mono Float32Array + stats.
 */
export function parseWavPcm16(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
    throw new HttpError(400, 'Berkas audio WAV tidak valid atau terlalu pendek.');
  }

  const riff = buffer.toString('ascii', 0, 4);
  const wave = buffer.toString('ascii', 8, 12);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new HttpError(400, 'Format audio harus berupa WAV (RIFF/WAVE).');
  }

  let offset = 12;
  let fmt = null;
  let dataStart = -1;
  let dataLength = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkDataStart = offset + 8;

    if (chunkDataStart > buffer.length) break;
    const availableSize = Math.min(chunkSize, buffer.length - chunkDataStart);

    if (chunkId === 'fmt ' && availableSize >= 16) {
      fmt = {
        audioFormat: buffer.readUInt16LE(chunkDataStart),
        numChannels: buffer.readUInt16LE(chunkDataStart + 2),
        sampleRate: buffer.readUInt32LE(chunkDataStart + 4),
        bitsPerSample: buffer.readUInt16LE(chunkDataStart + 14),
      };
    } else if (chunkId === 'data') {
      dataStart = chunkDataStart;
      dataLength = availableSize;
      break;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    if (paddedSize <= 0 && chunkSize !== 0) break;
    offset = chunkDataStart + paddedSize;
  }

  if (!fmt) {
    throw new HttpError(400, 'Header format WAV tidak ditemukan.');
  }
  if (fmt.audioFormat !== 1) {
    throw new HttpError(400, 'Audio WAV harus menggunakan encoding PCM tidak terkompresi.');
  }
  if (fmt.bitsPerSample !== 16) {
    throw new HttpError(400, 'Audio WAV harus 16-bit PCM (PCM16).');
  }
  if (fmt.numChannels < 1 || fmt.numChannels > 2) {
    throw new HttpError(400, 'Audio WAV harus mono (1 saluran) atau stereo (2 saluran).');
  }
  if (fmt.sampleRate < 8000 || fmt.sampleRate > 48000) {
    throw new HttpError(400, 'Sample rate audio tidak didukung. Gunakan 16 kHz.');
  }
  if (dataStart < 0 || dataLength < 2) {
    throw new HttpError(400, 'Data audio WAV kosong.');
  }

  const bytesPerFrame = fmt.numChannels * 2;
  const totalFrames = Math.floor(dataLength / bytesPerFrame);
  const durationSeconds = totalFrames / fmt.sampleRate;

  if (durationSeconds < CONFIG.minSttDurationSeconds) {
    throw new HttpError(400, 'Rekaman terlalu singkat. Coba ucapkan sedikit lebih lama.');
  }
  if (durationSeconds > CONFIG.maxSttDurationSeconds) {
    throw new HttpError(
      400,
      `Rekaman terlalu panjang (maksimal ${CONFIG.maxSttDurationSeconds} detik per giliran).`
    );
  }

  const mono = new Float32Array(totalFrames);

  if (fmt.numChannels === 1) {
    for (let i = 0; i < totalFrames; i++) {
      mono[i] = buffer.readInt16LE(dataStart + i * 2) / 32768;
    }
  } else {
    for (let i = 0; i < totalFrames; i++) {
      const base = dataStart + i * 4;
      const left = buffer.readInt16LE(base) / 32768;
      const right = buffer.readInt16LE(base + 2) / 32768;
      mono[i] = (left + right) * 0.5;
    }
  }

  const targetRate = 16000;
  let pcm16k = mono;

  if (fmt.sampleRate !== targetRate) {
    const outLength = Math.max(1, Math.round((totalFrames * targetRate) / fmt.sampleRate));
    pcm16k = new Float32Array(outLength);
    const ratio = fmt.sampleRate / targetRate;
    for (let i = 0; i < outLength; i++) {
      const srcPos = i * ratio;
      const idx = Math.floor(srcPos);
      const frac = srcPos - idx;
      const s0 = mono[idx] ?? 0;
      const s1 = mono[Math.min(idx + 1, totalFrames - 1)] ?? s0;
      pcm16k[i] = s0 + (s1 - s0) * frac;
    }
  }

  const activity = analyzeSpeechActivity(pcm16k, targetRate, durationSeconds);

  return {
    samples: pcm16k,
    sampleRate: targetRate,
    sourceSampleRate: fmt.sampleRate,
    channels: fmt.numChannels,
    durationSeconds,
    rms: activity.rms,
    peak: activity.peak,
    maxFrameRms: activity.maxFrameRms,
    activeDurationMs: activity.activeDurationMs,
    isSilent: activity.isSilent,
    silenceReason: activity.reason,
  };
}

/**
 * Analyzes 16 kHz mono PCM for silence, DC offset, short mic clicks, and light stationary room noise
 * so Whisper does not hallucinate on empty/noisy recordings while preserving real soft speech.
 */
export function analyzeSpeechActivity(samples, sampleRate = 16000, durationSeconds = samples.length / sampleRate) {
  const n = samples.length;
  if (n === 0) {
    return {
      rms: 0,
      peak: 0,
      maxFrameRms: 0,
      activeDurationMs: 0,
      isSilent: true,
      reason: 'empty',
    };
  }

  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += samples[i];
  }
  const mean = sum / n;

  // Center waveform if there is noticeable DC bias from microphone hardware
  if (Math.abs(mean) > 1e-4) {
    for (let i = 0; i < n; i++) {
      samples[i] -= mean;
    }
  }

  const frameMs = 20;
  const frameSize = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
  const frameRmsList = [];
  let sumSqTotal = 0;
  let peak = 0;
  let maxFrameRms = 0;
  let activeFrames = 0;

  const ACTIVE_FRAME_RMS_THRESHOLD = 0.008;
  const ACTIVE_FRAME_PEAK_THRESHOLD = 0.015;

  for (let start = 0; start < n; start += frameSize) {
    const end = Math.min(n, start + frameSize);
    const len = end - start;
    let frameSumSq = 0;
    let framePeak = 0;

    for (let i = start; i < end; i++) {
      const s = samples[i];
      const abs = Math.abs(s);
      if (abs > framePeak) framePeak = abs;
      if (abs > peak) peak = abs;
      frameSumSq += s * s;
    }

    sumSqTotal += frameSumSq;
    const frameRms = Math.sqrt(frameSumSq / len);
    if (frameRms > maxFrameRms) maxFrameRms = frameRms;
    frameRmsList.push(frameRms);

    if (frameRms >= ACTIVE_FRAME_RMS_THRESHOLD && framePeak >= ACTIVE_FRAME_PEAK_THRESHOLD) {
      activeFrames++;
    }
  }

  const rms = Math.sqrt(sumSqTotal / n);
  const activeDurationMs = activeFrames * frameMs;

  if (peak < ACTIVE_FRAME_PEAK_THRESHOLD || maxFrameRms < ACTIVE_FRAME_RMS_THRESHOLD) {
    return {
      rms,
      peak,
      maxFrameRms,
      activeDurationMs,
      isSilent: true,
      reason: 'silence-or-too-quiet',
    };
  }

  const minRequiredActiveMs = durationSeconds < 0.25 ? 40 : 60;
  if (activeDurationMs < minRequiredActiveMs) {
    return {
      rms,
      peak,
      maxFrameRms,
      activeDurationMs,
      isSilent: true,
      reason: 'transient-click-only',
    };
  }

  if (frameRmsList.length >= 10) {
    const sorted = [...frameRmsList].sort((a, b) => a - b);
    const medianFrameRms = sorted[Math.floor(sorted.length * 0.5)];
    const p90FrameRms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
    const modulationRatio = medianFrameRms > 0 ? p90FrameRms / medianFrameRms : Infinity;

    // Stationary low-level background noise (fan, mic hiss, room hum) has flat energy envelope
    if (maxFrameRms < 0.022 && peak < 0.06 && modulationRatio < 1.35) {
      return {
        rms,
        peak,
        maxFrameRms,
        activeDurationMs,
        isSilent: true,
        reason: 'light-stationary-noise',
      };
    }
  }

  return {
    rms,
    peak,
    maxFrameRms,
    activeDurationMs,
    isSilent: false,
    reason: null,
  };
}
