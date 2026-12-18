import fs from 'node:fs';
import {
  LlamaChatSession,
  QwenChatWrapper,
  getLlama,
} from 'node-llama-cpp';
import {
  CONFIG,
  LLM_MODEL,
  getLlmModelDisplayName,
  getLlmModelPath,
} from './config.mjs';
import {
  CHAT_JSON_SCHEMA,
  HELP_JSON_SCHEMA,
  WORD_JSON_SCHEMA,
  buildChatPrompt,
  buildHelpPrompt,
  buildWordPrompt,
  normalizeLlmOutput,
} from './prompts.mjs';
import {
  fitPromptToTokenBudget,
  parseOrRecoverStructuredOutput,
} from './tutor-rules.mjs';
import { HttpError } from './validation.mjs';

const MODE_CONFIG = {
  chat: {
    buildPrompt: buildChatPrompt,
    maxTokens: 150,
    temperature: 0.2,
  },
  help: {
    buildPrompt: buildHelpPrompt,
    maxTokens: 120,
    temperature: 0.15,
  },
  word: {
    buildPrompt: buildWordPrompt,
    maxTokens: 85,
    temperature: 0.1,
  },
};

function buildSessionChatHistory(messages) {
  const history = [];
  for (let i = 0; i < messages.length - 1; i++) {
    const msg = messages[i];
    if (msg.role === 'system') {
      history.push({ type: 'system', text: msg.content });
    } else if (msg.role === 'user') {
      history.push({ type: 'user', text: msg.content });
    } else if (msg.role === 'assistant') {
      history.push({ type: 'model', response: [msg.content] });
    }
  }
  const lastMsg = messages[messages.length - 1];
  return {
    history,
    lastUserText: lastMsg?.content || '',
  };
}

function raceWithAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason || new HttpError(499, 'Permintaan dibatalkan.'));
  }
  // Prevent unhandled rejection if caller aborts before promise settles
  promise.catch(() => {});
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason || new HttpError(499, 'Permintaan dibatalkan.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export class LlmService {
  constructor(options = {}) {
    this._llama = null;
    this._model = null;
    this._context = null;
    this._sequence = null;
    this._grammars = null;
    this._chatWrapper = null;
    this._loadingPromise = null;
    this._isLoading = false;
    this._lastError = null;
    this._idleTimer = null;

    this._timeoutMs = Number(options.timeoutMs || CONFIG.llmTimeoutMs);
    this._contextSize = Number(options.contextSize || CONFIG.llmContextSize);
    this._maxQueueSize = Number(options.maxQueueSize || CONFIG.llmMaxQueueSize);

    this._queue = [];
    this._running = false;
  }

  _checkModelFileOnDisk() {
    const modelPath = getLlmModelPath();
    if (!fs.existsSync(modelPath)) {
      return {
        exists: false,
        path: modelPath,
        reason: 'Model LLM lokal belum diunduh. Jalankan "npm run setup".',
      };
    }

    const stat = fs.statSync(modelPath);
    const isDefault = !process.env.LINGO_MODEL_PATH?.trim();
    if (isDefault && stat.size !== LLM_MODEL.expectedBytes) {
      return {
        exists: false,
        path: modelPath,
        reason: 'Berkas model LLM lokal belum lengkap atau rusak. Jalankan ulang "npm run setup".',
      };
    }

    return { exists: true, path: modelPath, bytes: stat.size };
  }

  getStatus() {
    const model = getLlmModelDisplayName();
    if (this._isLoading) {
      return {
        state: 'loading',
        model,
        detail: 'Memuat model AI lokal ke memori...',
      };
    }

    const disk = this._checkModelFileOnDisk();
    if (!disk.exists) {
      return {
        state: 'missing',
        model,
        detail: disk.reason,
      };
    }

    if (this._lastError) {
      return {
        state: 'error',
        model,
        detail: this._lastError,
      };
    }

    return {
      state: 'ready',
      model,
    };
  }

  _touchIdleTimer() {
    if (this._idleTimer) {
      clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }
    if (CONFIG.llmIdleUnloadMs > 0 && this._model) {
      this._idleTimer = setTimeout(() => {
        if (!this._running && this._queue.length === 0) {
          this.unload().catch(() => {});
        }
      }, CONFIG.llmIdleUnloadMs);
      this._idleTimer.unref?.();
    }
  }

  async _ensureLoaded() {
    if (this._model && this._context && this._grammars) {
      if (!this._sequence || this._sequence.disposed) {
        this._sequence = this._context.getSequence();
      }
      this._touchIdleTimer();
      return;
    }

    if (this._loadingPromise) {
      return this._loadingPromise;
    }

    const disk = this._checkModelFileOnDisk();
    if (!disk.exists) {
      throw new HttpError(503, disk.reason);
    }

    this._isLoading = true;
    this._lastError = null;

    this._loadingPromise = (async () => {
      try {
        if (!this._llama) {
          this._llama = await getLlama({ gpu: false });
        }

        const model = await this._llama.loadModel({
          modelPath: disk.path,
          gpuLayers: 0,
        });

        const context = await model.createContext({
          contextSize: this._contextSize,
          threads: CONFIG.llmThreads,
          sequences: 1,
        });

        const sequence = context.getSequence();

        const [chatGrammar, helpGrammar, wordGrammar] = await Promise.all([
          this._llama.createGrammarForJsonSchema(CHAT_JSON_SCHEMA),
          this._llama.createGrammarForJsonSchema(HELP_JSON_SCHEMA),
          this._llama.createGrammarForJsonSchema(WORD_JSON_SCHEMA),
        ]);

        const arch = String(model.fileInfo?.metadata?.general?.architecture || '').toLowerCase();
        const isQwen3 = arch.includes('qwen3') || disk.path.toLowerCase().includes('qwen3');
        const chatWrapper = isQwen3
          ? new QwenChatWrapper({ thoughts: 'discourage', variation: '3' })
          : 'auto';

        this._model = model;
        this._context = context;
        this._sequence = sequence;
        this._grammars = {
          chat: chatGrammar,
          help: helpGrammar,
          word: wordGrammar,
        };
        this._chatWrapper = chatWrapper;
        this._lastError = null;
        this._touchIdleTimer();
      } catch (err) {
        const msg = err?.message || String(err);
        this._lastError = `Gagal memuat model AI lokal: ${msg}`;
        await this.unload().catch(() => {});
        throw new HttpError(503, this._lastError);
      } finally {
        this._isLoading = false;
        this._loadingPromise = null;
      }
    })();

    return this._loadingPromise;
  }

  async generate(request, { signal } = {}) {
    if (signal?.aborted) {
      throw new HttpError(499, 'Permintaan dibatalkan sebelum diproses.');
    }

    const disk = this._checkModelFileOnDisk();
    if (!disk.exists) {
      throw new HttpError(503, disk.reason);
    }

    if (this._queue.length >= this._maxQueueSize) {
      throw new HttpError(
        429,
        'Antrean AI lokal penuh. Tunggu sebentar lalu coba kirim ulang.'
      );
    }

    return new Promise((resolve, reject) => {
      // Deadline starts at enqueue time and covers queue wait + model load + generation.
      const timeoutController = new AbortController();
      const combinedSignal = signal
        ? AbortSignal.any([signal, timeoutController.signal])
        : timeoutController.signal;

      let settled = false;
      const job = {
        request,
        externalSignal: signal,
        timeoutController,
        combinedSignal,
        cancelled: false,
        resolve: null,
        reject: null,
        cleanup: null,
      };

      const cleanup = () => {
        clearTimeout(timeoutId);
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        timeoutController.signal.removeEventListener('abort', onAbort);
      };

      const finishResolve = (val) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      };

      const finishReject = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const onAbort = () => {
        job.cancelled = true;
        const idx = this._queue.indexOf(job);
        if (idx !== -1) {
          this._queue.splice(idx, 1);
          if (timeoutController.signal.aborted) {
            finishReject(
              new HttpError(
                504,
                'AI lokal melewati batas waktu saat menunggu antrean. Coba kirim ulang.'
              )
            );
          } else {
            finishReject(new HttpError(499, 'Permintaan dibatalkan saat menunggu antrean.'));
          }
        }
      };

      const timeoutId = setTimeout(() => {
        timeoutController.abort(
          new HttpError(
            504,
            'AI lokal melewati batas waktu respons (termasuk pemuatan model). Coba lagi atau persingkat pesan.'
          )
        );
      }, this._timeoutMs);
      timeoutId.unref?.();

      job.resolve = finishResolve;
      job.reject = finishReject;
      job.cleanup = cleanup;

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      timeoutController.signal.addEventListener('abort', onAbort, { once: true });

      this._queue.push(job);
      this._drainQueue();
    });
  }

  async _drainQueue() {
    if (this._running) return;
    this._running = true;

    try {
      while (this._queue.length > 0) {
        const job = this._queue.shift();
        if (!job) continue;
        if (job.cancelled || job.combinedSignal.aborted) {
          if (job.timeoutController.signal.aborted) {
            job.reject(
              new HttpError(
                504,
                'AI lokal melewati batas waktu saat menunggu antrean. Coba kirim ulang.'
              )
            );
          } else {
            job.reject(new HttpError(499, 'Permintaan dibatalkan.'));
          }
          continue;
        }

        try {
          const result = await this._runSingle(
            job.request,
            job.externalSignal,
            job.timeoutController,
            job.combinedSignal
          );
          job.resolve(result);
        } catch (err) {
          job.reject(err);
        }
      }
    } finally {
      this._running = false;
      this._touchIdleTimer();
    }
  }

  async _runSingle(request, externalSignal, timeoutController, combinedSignal) {
    // Load model within the request's shared deadline budget
    await raceWithAbort(this._ensureLoaded(), combinedSignal);

    if (timeoutController.signal.aborted) {
      throw (
        timeoutController.signal.reason ||
        new HttpError(504, 'AI lokal melewati batas waktu saat memuat model.')
      );
    }
    if (externalSignal?.aborted) {
      throw new HttpError(499, 'Permintaan dibatalkan.');
    }

    const { mode } = request;
    const modeCfg = MODE_CONFIG[mode] || MODE_CONFIG.chat;
    const { buildPrompt, maxTokens, temperature } = modeCfg;

    const contextSize = this._context.contextSize || this._contextSize;
    const budget = fitPromptToTokenBudget({
      buildPrompt,
      request,
      contextSize,
      maxOutputTokens: maxTokens,
      formatSafetyMargin: 48,
      tokenize: (s) => this._model.tokenize(s),
      chatWrapper: this._chatWrapper,
      tokenizer: this._model.tokenizer,
    });

    if (!budget.fits) {
      throw new HttpError(
        400,
        'Pesan terbarumu terlalu panjang untuk kapasitas konteks AI lokal. Coba persingkat menjadi beberapa kalimat agar Lino bisa membalas dengan baik.'
      );
    }

    const grammar = this._grammars[mode];
    const { history, lastUserText } = buildSessionChatHistory(budget.promptBundle.messages);

    if (!this._sequence || this._sequence.disposed) {
      this._sequence = this._context.getSequence();
    }

    let session = null;
    let promptStarted = false;
    let succeeded = false;

    try {
      // Reuse this._sequence across requests: node-llama-cpp's adaptStateToTokens
      // keeps only the exact matching token prefix in KV cache and erases from the
      // first differing token onward, preventing any leakage across sessions/modes.
      session = new LlamaChatSession({
        contextSequence: this._sequence,
        chatWrapper: this._chatWrapper,
        autoDisposeSequence: false,
      });

      if (history.length > 0) {
        session.setChatHistory(history);
      }

      promptStarted = true;
      const rawOutput = await session.prompt(lastUserText, {
        grammar,
        temperature,
        topP: 0.9,
        maxTokens,
        signal: combinedSignal,
        stopOnAbortSignal: true,
      });

      if (timeoutController.signal.aborted) {
        throw timeoutController.signal.reason;
      }
      if (externalSignal?.aborted) {
        throw new HttpError(499, 'Permintaan dibatalkan oleh pengguna.');
      }

      const parsed = parseOrRecoverStructuredOutput(rawOutput, mode, grammar);
      const normalized = normalizeLlmOutput(mode, parsed, request.text, request.history);
      succeeded = true;
      return normalized;
    } catch (err) {
      if (timeoutController.signal.aborted) {
        throw new HttpError(
          504,
          'AI lokal melewati batas waktu respons. Coba lagi atau persingkat pesan.'
        );
      }
      if (externalSignal?.aborted || err?.name === 'AbortError') {
        throw new HttpError(499, 'Permintaan dibatalkan.');
      }
      if (err instanceof HttpError) {
        throw err;
      }
      throw new HttpError(
        502,
        `Gagal menghasilkan jawaban terstruktur dari AI lokal: ${err?.message || 'format tidak valid'}`
      );
    } finally {
      if (session) {
        try {
          session.dispose({ disposeSequence: false });
        } catch {
          // ignore
        }
      }
      // If a prompt failed or aborted mid-generation, clear KV state so the next
      // request starts from a clean sequence without partial state.
      if (promptStarted && !succeeded && this._sequence && !this._sequence.disposed) {
        try {
          await this._sequence.clearHistory();
        } catch {
          // ignore
        }
      }
    }
  }

  async unload() {
    if (this._idleTimer) {
      clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }
    this._grammars = null;
    this._chatWrapper = null;

    if (this._sequence) {
      try {
        await this._sequence.dispose();
      } catch {
        // ignore
      }
      this._sequence = null;
    }
    if (this._context) {
      try {
        await this._context.dispose();
      } catch {
        // ignore
      }
      this._context = null;
    }
    if (this._model) {
      try {
        await this._model.dispose();
      } catch {
        // ignore
      }
      this._model = null;
    }
  }

  async dispose() {
    await this.unload();
    if (this._llama) {
      try {
        await this._llama.dispose();
      } catch {
        // ignore
      }
      this._llama = null;
    }
  }
}
