import fs from 'node:fs';
import path from 'node:path';
import { env, pipeline } from '@huggingface/transformers';
import { CONFIG, MODELS_DIR, STT_MODEL } from './config.mjs';
import { HttpError } from './validation.mjs';

/**
 * Exact local files required by `@huggingface/transformers` for
 * `onnx-community/whisper-tiny.en` with `dtype: 'q8'` (which resolves to `_quantized.onnx`).
 * Kept identical across stt.mjs, scripts/setup.mjs, scripts/doctor.mjs, and tools/launcher-check.mjs.
 */
export const REQUIRED_STT_Q8_FILES = Object.freeze([
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  path.join('onnx', 'encoder_model_quantized.onnx'),
  path.join('onnx', 'decoder_model_merged_quantized.onnx'),
]);

export function checkSttModelFilesOnDisk(dir = STT_MODEL.localDir) {
  if (!fs.existsSync(dir)) {
    return {
      exists: false,
      missing: [...REQUIRED_STT_Q8_FILES],
      reason: 'Model suara lokal (Whisper tiny.en q8) belum diunduh. Jalankan "npm run setup".',
    };
  }

  const missing = [];
  for (const relFile of REQUIRED_STT_Q8_FILES) {
    const fullPath = path.join(dir, relFile);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size <= 0) {
        missing.push(relFile);
      }
    } catch {
      missing.push(relFile);
    }
  }

  if (missing.length > 0) {
    return {
      exists: false,
      missing,
      reason: `Berkas model STT q8 tidak lengkap (${missing.join(', ')}). Jalankan ulang "npm run setup".`,
    };
  }

  return { exists: true, missing: [] };
}

const NON_SPEECH_MARKER_PATTERN =
  /^\s*(?:blank[_\s-]*audio|silence|no\s+speech|inaudible|unintelligible|music|applause|laughter|laughing|sighs?|coughing|cough|breathing|static|noise|clicking|clicks?|beeping|beep|buzzing|humming|background\s+noise|foreign\s+language|speaking\s+in\s+foreign\s+language)\s*$/i;

/**
 * Cleans Whisper output of non-speech tokens (e.g., [BLANK_AUDIO], (music), punctuation-only)
 * WITHOUT blacklisting genuine English phrases such as "Thank you." or "Bye.".
 */
export function cleanTranscript(raw) {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return '';

  // Remove bracketed/parenthesized/asterisked non-speech Whisper markers anywhere in the transcript
  text = text
    .replace(/\[([^\]]+)\]/g, (match, inner) => (NON_SPEECH_MARKER_PATTERN.test(inner) ? ' ' : match))
    .replace(/\(([^)]+)\)/g, (match, inner) => (NON_SPEECH_MARKER_PATTERN.test(inner) ? ' ' : match))
    .replace(/\*([^*]+)\*/g, (match, inner) => (NON_SPEECH_MARKER_PATTERN.test(inner) ? ' ' : match))
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  // If the entire remaining text is a single bracketed/parenthesized Whisper stage marker, drop it
  if (/^(?:\[[^\]]+\]|\([^)]+\)|\*[^*]+\*)$/.test(text)) {
    return '';
  }

  // Drop outputs that contain no letters or digits (e.g., "...", "---", "?!", ".")
  if (!/[\p{L}\p{N}]/u.test(text)) {
    return '';
  }

  return text;
}

export class SttService {
  constructor(options = {}) {
    this._transcriber = options.transcriber || null;
    this._customTranscriber = Boolean(options.transcriber);
    this._checkModelFilesFn = options.checkModelFiles || (() => checkSttModelFilesOnDisk());
    this._timeoutMs =
      typeof options.timeoutMs === 'number' && options.timeoutMs > 0
        ? options.timeoutMs
        : CONFIG.sttTimeoutMs;
    this._maxQueueSize =
      typeof options.maxQueueSize === 'number' && options.maxQueueSize > 0
        ? options.maxQueueSize
        : CONFIG.sttMaxQueueSize;

    this._loadingPromise = null;
    this._isLoading = false;
    this._lastError = null;
    this._queue = [];
    this._running = false;
    this._inflightInference = null;
    this._disposing = false;
  }

  _checkModelFilesOnDisk() {
    if (this._customTranscriber) {
      return { exists: true, missing: [] };
    }
    return this._checkModelFilesFn();
  }

  getStatus() {
    if (this._isLoading) {
      return {
        state: 'loading',
        detail: 'Memuat model pengenalan suara lokal...',
      };
    }

    const disk = this._checkModelFilesOnDisk();
    if (!disk.exists) {
      return {
        state: 'missing',
        detail: disk.reason,
      };
    }

    if (this._lastError) {
      return {
        state: 'error',
        detail: this._lastError,
      };
    }

    return { state: 'ready' };
  }

  async _ensureLoaded() {
    if (this._transcriber) return;
    if (this._loadingPromise) return this._loadingPromise;

    const disk = this._checkModelFilesOnDisk();
    if (!disk.exists) {
      throw new HttpError(503, disk.reason);
    }

    this._isLoading = true;
    this._lastError = null;

    this._loadingPromise = (async () => {
      try {
        // Strictly offline local-only model loading at runtime
        env.allowRemoteModels = false;
        env.allowLocalModels = true;
        env.localModelPath = MODELS_DIR;
        env.cacheDir = MODELS_DIR;
        env.useFSCache = true;

        this._transcriber = await pipeline('automatic-speech-recognition', STT_MODEL.id, {
          dtype: STT_MODEL.dtype,
          device: 'cpu',
          local_files_only: true,
        });
        this._lastError = null;
      } catch (err) {
        const msg = err?.message || String(err);
        this._lastError = `Gagal memuat model suara lokal: ${msg}`;
        this._transcriber = null;
        throw new HttpError(503, this._lastError);
      } finally {
        this._isLoading = false;
        this._loadingPromise = null;
      }
    })();

    return this._loadingPromise;
  }

  async transcribe(float32Audio, { signal, timeoutMs } = {}) {
    if (this._disposing) {
      throw new HttpError(503, 'Server suara lokal sedang dimatikan.');
    }

    if (signal?.aborted) {
      throw new HttpError(499, 'Transkripsi dibatalkan sebelum diproses.');
    }

    const disk = this._checkModelFilesOnDisk();
    if (!disk.exists) {
      throw new HttpError(503, disk.reason);
    }

    if (this._queue.length >= this._maxQueueSize) {
      throw new HttpError(
        429,
        'Mesin transkripsi sedang memproses audio lain. Coba lagi sebentar.'
      );
    }

    const effectiveTimeoutMs =
      typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : this._timeoutMs;
    const deadlineAt = Date.now() + effectiveTimeoutMs;

    return new Promise((resolve, reject) => {
      const job = {
        audio: float32Audio,
        signal,
        deadlineAt,
        settled: false,
        timer: null,
        cleanupAbort: null,
        succeed: null,
        fail: null,
      };

      const finish = (cb, value) => {
        if (job.settled) return;
        job.settled = true;
        if (job.timer) {
          clearTimeout(job.timer);
          job.timer = null;
        }
        job.cleanupAbort?.();
        job.cleanupAbort = null;
        const idx = this._queue.indexOf(job);
        if (idx !== -1) {
          this._queue.splice(idx, 1);
        }
        cb(value);
      };

      job.succeed = (value) => finish(resolve, value);
      job.fail = (err) => finish(reject, err);

      // Timeout starts immediately upon entering the queue
      job.timer = setTimeout(() => {
        job.fail(
          new HttpError(504, 'Transkripsi suara melewati batas waktu. Coba rekaman lebih singkat.')
        );
      }, effectiveTimeoutMs);
      job.timer.unref?.();

      const onAbort = () => {
        job.fail(new HttpError(499, 'Transkripsi dibatalkan.'));
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
        job.cleanupAbort = () => signal.removeEventListener('abort', onAbort);
      }

      this._queue.push(job);
      this._drainQueue();
    });
  }

  async _drainQueue() {
    if (this._running) return;
    this._running = true;

    try {
      while (this._queue.length > 0) {
        // Strictly serialize ONNX execution: never start a new inference while a previous one
        // is still running, even if the previous job already timed out or was cancelled.
        if (this._inflightInference) {
          await this._inflightInference;
        }

        const job = this._queue.shift();
        if (!job || job.settled || job.signal?.aborted) {
          continue;
        }

        if (Date.now() >= job.deadlineAt) {
          job.fail(
            new HttpError(504, 'Transkripsi suara melewati batas waktu. Coba rekaman lebih singkat.')
          );
          continue;
        }

        try {
          await this._ensureLoaded();
        } catch (err) {
          job.fail(err);
          continue;
        }

        if (job.settled || job.signal?.aborted) {
          continue;
        }
        if (Date.now() >= job.deadlineAt) {
          job.fail(
            new HttpError(504, 'Transkripsi suara melewati batas waktu. Coba rekaman lebih singkat.')
          );
          continue;
        }

        let releaseInflight;
        this._inflightInference = new Promise((resolve) => {
          releaseInflight = resolve;
        });

        const inferenceOutcome = await Promise.resolve()
          .then(() =>
            this._transcriber(job.audio, {
              chunk_length_s: 30,
              stride_length_s: 5,
            })
          )
          .then(
            (output) => ({ ok: true, output }),
            (err) => ({ ok: false, err })
          )
          .finally(() => {
            this._inflightInference = null;
            releaseInflight();
          });

        // If caller already timed out (504) or aborted (499), discard stale result safely
        if (job.settled || job.signal?.aborted) {
          continue;
        }

        if (!inferenceOutcome.ok) {
          const err = inferenceOutcome.err;
          job.fail(
            err instanceof HttpError
              ? err
              : new HttpError(
                  500,
                  `Gagal mengenali ucapan secara lokal: ${err?.message || 'kesalahan ONNX'}`
                )
          );
          continue;
        }

        const output = inferenceOutcome.output;
        const rawText = Array.isArray(output)
          ? output.map((o) => o?.text || '').join(' ')
          : output?.text || '';
        job.succeed({ text: cleanTranscript(rawText) });
      }
    } finally {
      this._running = false;
      if (this._queue.length > 0 && !this._disposing) {
        this._drainQueue();
      }
    }
  }

  async dispose() {
    this._disposing = true;
    while (this._queue.length > 0) {
      const job = this._queue.shift();
      job?.fail(new HttpError(503, 'Server suara lokal sedang dimatikan.'));
    }

    if (this._inflightInference) {
      await this._inflightInference;
    }

    if (this._transcriber && typeof this._transcriber.dispose === 'function') {
      try {
        await this._transcriber.dispose();
      } catch {
        // ignore
      }
    }
    this._transcriber = null;
  }
}
