import { computeRms, encodePcm16Mono16kWav, mergeFloat32Chunks } from './wavEncoder';

/* -------------------------------------------------------------------------- */
/* Web Speech Synthesis (TTS)                                                 */
/* -------------------------------------------------------------------------- */

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

let activeSpeechToken = 0;

export function getAvailableEnglishVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  const all = window.speechSynthesis.getVoices() || [];
  const english = all.filter((v) => v.lang.toLowerCase().startsWith('en'));

  return english.sort((a, b) => {
    if (a.localService !== b.localService) return a.localService ? -1 : 1;
    const aPref = /en-us|en-gb/i.test(a.lang) ? 0 : 1;
    const bPref = /en-us|en-gb/i.test(b.lang) ? 0 : 1;
    if (aPref !== bPref) return aPref - bPref;
    return a.name.localeCompare(b.name);
  });
}

export function stopSpeaking(): void {
  activeSpeechToken += 1;
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore browser speech cancel errors
  }
}

export interface SpeakOptions {
  rate?: number;
  voiceURI?: string;
  preferLocalOnly?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onCancel?: () => void;
  onError?: (reason: string) => void;
}

export function speakEnglish(text: string, options: SpeakOptions = {}): boolean {
  if (!isSpeechSynthesisSupported()) {
    options.onError?.(
      'Browser ini belum mendukung pembacaan suara otomatis (Web Speech Synthesis). Kamu tetap bisa membaca balasan Lino di layar.',
    );
    return false;
  }

  const cleaned = text.trim();
  if (!cleaned) {
    options.onEnd?.();
    return false;
  }

  activeSpeechToken += 1;
  const myToken = activeSpeechToken;

  try {
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(cleaned);
    utterance.lang = 'en-US';
    utterance.rate = Math.max(0.55, Math.min(1.4, options.rate ?? 0.92));
    utterance.pitch = 1.02;

    const voices = getAvailableEnglishVoices();
    if (options.preferLocalOnly) {
      const localVoice = voices.find((v) => v.localService);
      if (localVoice) {
        utterance.voice = localVoice;
        utterance.lang = localVoice.lang;
      }
    } else if (options.voiceURI) {
      const selected = voices.find((v) => v.voiceURI === options.voiceURI) ?? voices[0];
      if (selected) {
        utterance.voice = selected;
        utterance.lang = selected.lang;
      }
    } else if (voices.length > 0) {
      utterance.voice = voices[0];
      utterance.lang = voices[0].lang;
    }

    let settled = false;
    utterance.onstart = () => {
      if (myToken !== activeSpeechToken) return;
      options.onStart?.();
    };
    utterance.onend = () => {
      if (settled || myToken !== activeSpeechToken) return;
      settled = true;
      options.onEnd?.();
    };
    utterance.onerror = (ev) => {
      if (settled || myToken !== activeSpeechToken) return;
      settled = true;
      // Interrupted/canceled is expected during user interruption or replay
      if (ev.error === 'interrupted' || ev.error === 'canceled') {
        if (options.onCancel) {
          options.onCancel();
        } else {
          options.onEnd?.();
        }
        return;
      }
      options.onError?.(`Pembacaan suara terhenti (${ev.error || 'tidak diketahui'}).`);
    };

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    options.onError?.('Gagal memutar suara di browser ini.');
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* Microphone Capture -> PCM16 Mono 16 kHz WAV (In-Memory Only)               */
/* -------------------------------------------------------------------------- */

export interface MicSupportCheck {
  supported: boolean;
  reason?: string;
}

export function checkMicrophoneSupport(): MicSupportCheck {
  if (typeof window === 'undefined') {
    return { supported: false, reason: 'Lingkungan browser tidak tersedia.' };
  }
  if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return {
      supported: false,
      reason:
        'Akses mikrofon di HP/LAN memerlukan HTTPS yang dipercaya browser. Buka Pengaturan untuk panduan HTTPS tepercaya, atau lanjutkan lewat mode teks.',
    };
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      supported: false,
      reason:
        'Browser ini tidak mendukung akses mikrofon (MediaDevices API). Kamu tetap bisa berlatih penuh lewat teks.',
    };
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return {
      supported: false,
      reason: 'Browser ini tidak mendukung Web Audio API untuk merekam suara.',
    };
  }
  return { supported: true };
}

export function mapMicErrorToIndonesian(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Izin mikrofon ditolak. Aktifkan izin mikrofon di ikon gembok alamat browser, lalu coba lagi—atau lanjutkan lewat teks.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'Mikrofon tidak ditemukan di perangkat ini. Pastikan mikrofon terpasang atau lanjutkan latihan lewat teks.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Mikrofon sedang dipakai aplikasi lain atau tidak bisa dibaca. Tutup aplikasi lain lalu coba lagi.';
    case 'OverconstrainedError':
      return 'Pengaturan mikrofon tidak didukung perangkat ini.';
    case 'SecurityError':
      return 'Akses mikrofon diblokir oleh kebijakan keamanan browser (perlu localhost atau HTTPS yang dipercaya browser).';
    default:
      return 'Gagal mengakses mikrofon. Kamu tetap bisa menggunakan obrolan teks kapan saja.';
  }
}

export type RecorderDiscardReason = 'muted_timeout' | 'empty_timeout';

export interface RecorderCallbacks {
  onLevel?: (level: number) => void;
  onSpeechDetected?: () => void;
  onAutoStop?: (wavBuffer: ArrayBuffer, durationMs: number) => void;
  onAutoDiscard?: (reason: RecorderDiscardReason) => void;
  onError?: (message: string) => void;
}

export interface RecorderOptions {
  handsFree?: boolean;
  silenceThreshold?: number; // RMS threshold for speech
  silenceDurationMs?: number; // Pause duration after speech before auto-stop
  maxDurationMs?: number;
}

function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    const tracks =
      typeof stream.getTracks === 'function'
        ? stream.getTracks()
        : typeof stream.getAudioTracks === 'function'
          ? stream.getAudioTracks()
          : [];
    for (const track of tracks) {
      try {
        track.stop();
      } catch {
        // ignore individual track stop errors
      }
    }
  } catch {
    // ignore track enumeration errors
  }
}

function closeAudioContext(ctx: AudioContext | null | undefined): void {
  if (!ctx) return;
  try {
    if (ctx.state === 'closed') return;
    const maybePromise = ctx.close();
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {
        // ignore audio context close errors
      });
    }
  } catch {
    // ignore synchronous audio context close errors
  }
}

function disconnectAudioNode(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // ignore node disconnect errors
  }
}

/**
 * Captures mono PCM audio from the user's microphone strictly after explicit user action,
 * encodes directly to PCM16 mono 16kHz WAV in memory, and releases all tracks on stop/dispose.
 */
export class VoiceWavRecorder {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private gainNode: GainNode | null = null;

  private chunks: Float32Array[] = [];
  private sampleRate = 48000;
  private isRecording = false;
  private isMuted = false;
  private startedAt = 0;
  private sessionToken = 0;

  private speechDetected = false;
  private lastLoudAt = 0;
  private maxTimer: number | null = null;
  private callbacks: RecorderCallbacks = {};
  private options: Required<RecorderOptions> = {
    handsFree: false,
    silenceThreshold: 0.022,
    silenceDurationMs: 1650,
    maxDurationMs: 35000,
  };

  async start(
    callbacks: RecorderCallbacks = {},
    options: RecorderOptions = {},
  ): Promise<void> {
    this.cleanup(false);
    const token = this.sessionToken;

    const check = checkMicrophoneSupport();
    if (!check.supported) {
      throw new Error(check.reason ?? 'Mikrofon tidak didukung.');
    }

    const sessionCallbacks: RecorderCallbacks = callbacks;
    const sessionOptions: Required<RecorderOptions> = {
      handsFree: options.handsFree ?? false,
      silenceThreshold: options.silenceThreshold ?? 0.022,
      silenceDurationMs: options.silenceDurationMs ?? 1650,
      maxDurationMs: options.maxDurationMs ?? 35000,
    };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      if (token !== this.sessionToken) {
        return;
      }
      throw new Error(mapMicErrorToIndonesian(err));
    }

    if (token !== this.sessionToken) {
      stopMediaStream(stream);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtx) {
      stopMediaStream(stream);
      throw new Error('Web Audio API tidak tersedia di browser ini.');
    }

    let audioContext: AudioContext | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let processorNode: ScriptProcessorNode | null = null;
    let gainNode: GainNode | null = null;
    let contextAttached = false;

    // Attach stream immediately so dispose() or a newer start() during AudioContext setup/resume
    // immediately stops tracks without waiting for resume() to settle.
    this.stream = stream;

    try {
      audioContext = new AudioCtx();
      if (token !== this.sessionToken) {
        closeAudioContext(audioContext);
        return;
      }
      this.audioContext = audioContext;
      contextAttached = true;

      if (audioContext.state === 'suspended') {
        await audioContext.resume();
      }

      if (token !== this.sessionToken) {
        return;
      }

      this.sampleRate = audioContext.sampleRate || 48000;

      sourceNode = audioContext.createMediaStreamSource(stream);
      // ScriptProcessorNode is universally supported on desktop & mobile browsers without external worklet files
      processorNode = audioContext.createScriptProcessor(4096, 1, 1);
      gainNode = audioContext.createGain();
      gainNode.gain.value = 0; // Silent output so microphone never echoes back to speakers

      processorNode.onaudioprocess = (event: AudioProcessingEvent) => {
        if (token !== this.sessionToken || !this.isRecording) {
          return;
        }
        if (this.isMuted) {
          sessionCallbacks.onLevel?.(0);
          return;
        }

        const inputData = event.inputBuffer.getChannelData(0);
        // Copy buffer because browser reuses the backing AudioBuffer
        const copy = new Float32Array(inputData.length);
        copy.set(inputData);
        this.chunks.push(copy);

        const rms = computeRms(copy);
        const normalizedLevel = Math.min(1, rms * 6.5);
        sessionCallbacks.onLevel?.(normalizedLevel);

        if (this.options.handsFree) {
          const now = Date.now();
          if (rms >= this.options.silenceThreshold) {
            if (!this.speechDetected) {
              this.speechDetected = true;
              sessionCallbacks.onSpeechDetected?.();
            }
            this.lastLoudAt = now;
          } else if (
            this.speechDetected &&
            now - this.lastLoudAt >= this.options.silenceDurationMs &&
            now - this.startedAt >= 900
          ) {
            const result = this.stopAndEncode();
            if (result) {
              sessionCallbacks.onAutoStop?.(result.wavBuffer, result.durationMs);
            }
          }
        }
      };

      sourceNode.connect(processorNode);
      processorNode.connect(gainNode);
      gainNode.connect(audioContext.destination);

      if (token !== this.sessionToken) {
        processorNode.onaudioprocess = null;
        disconnectAudioNode(processorNode);
        disconnectAudioNode(sourceNode);
        disconnectAudioNode(gainNode);
        return;
      }

      this.sourceNode = sourceNode;
      this.processorNode = processorNode;
      this.gainNode = gainNode;
      this.callbacks = sessionCallbacks;
      this.options = sessionOptions;
      this.chunks = [];
      this.isRecording = true;
      this.isMuted = false;
      this.speechDetected = false;
      this.startedAt = Date.now();
      this.lastLoudAt = this.startedAt;

      this.maxTimer = window.setTimeout(() => {
        if (token !== this.sessionToken || !this.isRecording) return;
        if (this.isMuted) {
          this.cleanup(false);
          sessionCallbacks.onLevel?.(0);
          sessionCallbacks.onAutoDiscard?.('muted_timeout');
          return;
        }
        const result = this.stopAndEncode();
        if (result) {
          sessionCallbacks.onAutoStop?.(result.wavBuffer, result.durationMs);
        } else {
          sessionCallbacks.onAutoDiscard?.('empty_timeout');
        }
      }, this.options.maxDurationMs);
    } catch (err) {
      if (processorNode) {
        processorNode.onaudioprocess = null;
      }
      disconnectAudioNode(processorNode);
      disconnectAudioNode(sourceNode);
      disconnectAudioNode(gainNode);

      if (token !== this.sessionToken) {
        if (!contextAttached) {
          closeAudioContext(audioContext);
        }
        return;
      }

      if (!contextAttached) {
        closeAudioContext(audioContext);
      }
      this.cleanup(false);
      if (err instanceof Error) {
        throw err;
      }
      throw new Error('Gagal menginisialisasi AudioContext untuk perekaman mikrofon.');
    }
  }

  setMuted(muted: boolean): void {
    if (!this.isRecording) return;
    this.isMuted = muted;
    if (this.stream) {
      const tracks =
        typeof this.stream.getAudioTracks === 'function' ? this.stream.getAudioTracks() : [];
      for (const track of tracks) {
        track.enabled = !muted;
      }
    }
    if (muted) {
      this.callbacks.onLevel?.(0);
    } else {
      this.lastLoudAt = Date.now();
    }
  }

  getMuted(): boolean {
    return this.isMuted;
  }

  getActive(): boolean {
    return this.isRecording;
  }

  stopAndEncode(): { wavBuffer: ArrayBuffer; durationMs: number } | null {
    if (!this.isRecording) return null;
    const wasMuted = this.isMuted;
    this.isRecording = false;
    const durationMs = Math.max(0, Date.now() - this.startedAt);
    const activeCallbacks = this.callbacks;

    if (wasMuted) {
      // Never encode or emit buffered audio while muted; zero and release everything
      this.cleanup(false);
      activeCallbacks.onLevel?.(0);
      return null;
    }

    const merged = mergeFloat32Chunks(this.chunks);
    const sr = this.sampleRate;

    // Immediately clear buffers and hardware handles
    this.cleanup(false);
    activeCallbacks.onLevel?.(0);

    if (merged.length === 0) {
      return null;
    }
    const wavBuffer = encodePcm16Mono16kWav(merged, sr);
    // Zero out in-memory PCM array for privacy
    merged.fill(0);
    return { wavBuffer, durationMs };
  }

  dispose(): void {
    this.cleanup(true);
  }

  private cleanup(notifyLevelReset: boolean): void {
    this.sessionToken += 1;
    const wasRecording = this.isRecording;
    const prevCallbacks = this.callbacks;

    this.isRecording = false;
    this.isMuted = false;
    this.speechDetected = false;
    this.callbacks = {};

    if (this.maxTimer !== null) {
      window.clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }

    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      disconnectAudioNode(this.processorNode);
      this.processorNode = null;
    }

    if (this.sourceNode) {
      disconnectAudioNode(this.sourceNode);
      this.sourceNode = null;
    }

    if (this.gainNode) {
      disconnectAudioNode(this.gainNode);
      this.gainNode = null;
    }

    if (this.stream) {
      const streamToStop = this.stream;
      this.stream = null;
      stopMediaStream(streamToStop);
    }

    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      closeAudioContext(ctx);
    }

    for (const chunk of this.chunks) {
      chunk.fill(0);
    }
    this.chunks = [];

    if (notifyLevelReset && wasRecording) {
      prevCallbacks.onLevel?.(0);
    }
  }
}
