import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceWavRecorder } from '../src/services/speech';
import {
  STORAGE_KEY,
  awardXpOnce,
  createDefaultAppState,
  createDefaultProgress,
  loadAppState,
  recordLearningEvent,
  saveAppState,
} from '../src/services/storage';
import type { XpEvent } from '../src/types/lingo';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface MockTrack {
  enabled: boolean;
  readyState: 'live' | 'ended';
  stop: ReturnType<typeof vi.fn>;
}

interface MockStreamHandle {
  stream: MediaStream;
  tracks: MockTrack[];
}

function createMockStream(trackCount = 1): MockStreamHandle {
  const tracks: MockTrack[] = Array.from({ length: trackCount }, () => {
    const track: MockTrack = {
      enabled: true,
      readyState: 'live',
      stop: vi.fn(() => {
        track.readyState = 'ended';
      }),
    };
    return track;
  });

  const stream = {
    getTracks: () => tracks,
    getAudioTracks: () => tracks,
  } as unknown as MediaStream;

  return { stream, tracks };
}

interface MockAudioContextHandle {
  context: AudioContext;
  state: AudioContextState;
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  createMediaStreamSource: ReturnType<typeof vi.fn>;
  createScriptProcessor: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
  sourceNode: { connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> };
  processorNode: {
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onaudioprocess: ((event: AudioProcessingEvent) => void) | null;
  };
  gainNode: {
    gain: { value: number };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  };
  emitAudioFrame: (amplitude: number, length?: number) => void;
}

function createMockAudioContextHandle(options?: {
  initialState?: AudioContextState;
  sampleRate?: number;
  resumeImpl?: () => Promise<void>;
  onCreateSource?: () => void;
  onCreateProcessor?: () => void;
  onGainConnect?: () => void;
}): MockAudioContextHandle {
  const sourceNode = {
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const processorNode: MockAudioContextHandle['processorNode'] = {
    connect: vi.fn(),
    disconnect: vi.fn(),
    onaudioprocess: null,
  };
  const gainNode = {
    gain: { value: 1 },
    connect: vi.fn(() => {
      options?.onGainConnect?.();
    }),
    disconnect: vi.fn(),
  };

  let currentState: AudioContextState = options?.initialState ?? 'running';

  const resume = vi.fn(() => {
    if (options?.resumeImpl) {
      return options.resumeImpl().then(() => {
        if (currentState !== 'closed') {
          currentState = 'running';
        }
      });
    }
    currentState = 'running';
    return Promise.resolve();
  });

  const close = vi.fn(() => {
    currentState = 'closed';
    return Promise.resolve();
  });

  const createMediaStreamSource = vi.fn(() => {
    options?.onCreateSource?.();
    return sourceNode;
  });

  const createScriptProcessor = vi.fn(() => {
    options?.onCreateProcessor?.();
    return processorNode;
  });

  const createGain = vi.fn(() => gainNode);

  const context = {
    get state() {
      return currentState;
    },
    sampleRate: options?.sampleRate ?? 16000,
    destination: {} as AudioDestinationNode,
    resume,
    close,
    createMediaStreamSource,
    createScriptProcessor,
    createGain,
  } as unknown as AudioContext;

  return {
    context,
    get state() {
      return currentState;
    },
    resume,
    close,
    createMediaStreamSource,
    createScriptProcessor,
    createGain,
    sourceNode,
    processorNode,
    gainNode,
    emitAudioFrame(amplitude: number, length = 512) {
      const data = new Float32Array(length);
      data.fill(amplitude);
      const fakeEvent = {
        inputBuffer: {
          getChannelData: () => data,
        },
      } as unknown as AudioProcessingEvent;
      processorNode.onaudioprocess?.(fakeEvent);
    },
  };
}

function sumXp(events: readonly XpEvent[]): number {
  return events.reduce((acc, evt) => acc + evt.amount, 0);
}

describe('VoiceWavRecorder integrity & race handling', () => {
  const originalIsSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const originalAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');

  let getUserMediaMock: ReturnType<typeof vi.fn>;
  let audioContextFactory: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    });

    getUserMediaMock = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
      },
    });

    audioContextFactory = vi.fn(() => createMockAudioContextHandle().context);
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: function MockAudioContext(this: unknown) {
        return audioContextFactory();
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();

    if (originalIsSecureContext) {
      Object.defineProperty(window, 'isSecureContext', originalIsSecureContext);
    }
    if (originalMediaDevices) {
      Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
    }
    if (originalAudioContext) {
      Object.defineProperty(window, 'AudioContext', originalAudioContext);
    } else {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    }
  });

  it('stops tracks and keeps getActive() false when disposed while getUserMedia is pending and granted later', async () => {
    const permission = createDeferred<MediaStream>();
    getUserMediaMock.mockReturnValueOnce(permission.promise);

    const recorder = new VoiceWavRecorder();
    const callbacks = {
      onLevel: vi.fn(),
      onSpeechDetected: vi.fn(),
      onAutoStop: vi.fn(),
      onError: vi.fn(),
    };

    const startPromise = recorder.start(callbacks);
    expect(recorder.getActive()).toBe(false);

    recorder.dispose();
    expect(recorder.getActive()).toBe(false);

    const { stream, tracks } = createMockStream(2);
    permission.resolve(stream);
    await startPromise;

    expect(recorder.getActive()).toBe(false);
    expect(tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(tracks[1].stop).toHaveBeenCalledTimes(1);
    expect(audioContextFactory).not.toHaveBeenCalled();
    expect(callbacks.onLevel).not.toHaveBeenCalled();
    expect(callbacks.onSpeechDetected).not.toHaveBeenCalled();
    expect(callbacks.onAutoStop).not.toHaveBeenCalled();
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it('allows a clean subsequent session after dispose during pending permission, even when the old grant resolves late', async () => {
    const firstPermission = createDeferred<MediaStream>();
    const secondPermission = createDeferred<MediaStream>();
    getUserMediaMock
      .mockReturnValueOnce(firstPermission.promise)
      .mockReturnValueOnce(secondPermission.promise);

    const ctx2 = createMockAudioContextHandle();
    audioContextFactory.mockImplementationOnce(() => ctx2.context);

    const recorder = new VoiceWavRecorder();
    const cb1 = { onLevel: vi.fn(), onSpeechDetected: vi.fn(), onAutoStop: vi.fn() };
    const cb2 = { onLevel: vi.fn(), onSpeechDetected: vi.fn(), onAutoStop: vi.fn() };

    const firstStart = recorder.start(cb1);
    recorder.dispose();

    const secondStart = recorder.start(cb2);
    const stream2Handle = createMockStream(1);
    secondPermission.resolve(stream2Handle.stream);
    await secondStart;

    expect(recorder.getActive()).toBe(true);
    expect(stream2Handle.tracks[0].stop).not.toHaveBeenCalled();

    // Late grant from the first (disposed) session must immediately stop stream1 without harming session 2
    const stream1Handle = createMockStream(1);
    firstPermission.resolve(stream1Handle.stream);
    await firstStart;

    expect(stream1Handle.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(stream2Handle.tracks[0].stop).not.toHaveBeenCalled();
    expect(recorder.getActive()).toBe(true);

    ctx2.emitAudioFrame(0.15, 512);
    expect(cb1.onLevel).not.toHaveBeenCalled();
    expect(cb2.onLevel).toHaveBeenCalledTimes(1);
    expect(cb2.onLevel.mock.calls[0][0]).toBeGreaterThan(0);

    const encoded = recorder.stopAndEncode();
    expect(encoded).not.toBeNull();
    expect(encoded!.wavBuffer.byteLength).toBeGreaterThan(44);
    expect(recorder.getActive()).toBe(false);
    expect(stream2Handle.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(ctx2.close).toHaveBeenCalledTimes(1);
    expect(cb1.onLevel).not.toHaveBeenCalled();
  });

  it('handles race between two overlapping start() calls regardless of getUserMedia resolution order', async () => {
    // Case A: first start resolves BEFORE second start
    {
      const perm1 = createDeferred<MediaStream>();
      const perm2 = createDeferred<MediaStream>();
      getUserMediaMock.mockReturnValueOnce(perm1.promise).mockReturnValueOnce(perm2.promise);

      const ctx2 = createMockAudioContextHandle();
      audioContextFactory.mockImplementationOnce(() => ctx2.context);

      const recorder = new VoiceWavRecorder();
      const cb1 = { onLevel: vi.fn(), onAutoStop: vi.fn() };
      const cb2 = { onLevel: vi.fn(), onAutoStop: vi.fn() };

      const p1 = recorder.start(cb1);
      const p2 = recorder.start(cb2);

      const s1 = createMockStream(1);
      perm1.resolve(s1.stream);
      await p1;

      expect(s1.tracks[0].stop).toHaveBeenCalledTimes(1);
      expect(recorder.getActive()).toBe(false);

      const s2 = createMockStream(1);
      perm2.resolve(s2.stream);
      await p2;

      expect(recorder.getActive()).toBe(true);
      expect(s2.tracks[0].stop).not.toHaveBeenCalled();
      ctx2.emitAudioFrame(0.1, 256);
      expect(cb1.onLevel).not.toHaveBeenCalled();
      expect(cb2.onLevel).toHaveBeenCalledTimes(1);

      recorder.dispose();
      expect(s2.tracks[0].stop).toHaveBeenCalledTimes(1);
    }

    // Case B: second start resolves first, then first start rejects late
    {
      const perm1 = createDeferred<MediaStream>();
      const perm2 = createDeferred<MediaStream>();
      getUserMediaMock.mockReturnValueOnce(perm1.promise).mockReturnValueOnce(perm2.promise);

      const ctx2 = createMockAudioContextHandle();
      audioContextFactory.mockImplementationOnce(() => ctx2.context);

      const recorder = new VoiceWavRecorder();
      const cb1 = { onLevel: vi.fn(), onError: vi.fn() };
      const cb2 = { onLevel: vi.fn(), onError: vi.fn() };

      const p1 = recorder.start(cb1);
      const p2 = recorder.start(cb2);

      const s2 = createMockStream(1);
      perm2.resolve(s2.stream);
      await p2;

      expect(recorder.getActive()).toBe(true);

      perm1.reject(new DOMException('Denied', 'NotAllowedError'));
      await expect(p1).resolves.toBeUndefined();

      expect(recorder.getActive()).toBe(true);
      expect(s2.tracks[0].stop).not.toHaveBeenCalled();
      expect(cb1.onLevel).not.toHaveBeenCalled();
      expect(cb1.onError).not.toHaveBeenCalled();

      recorder.dispose();
      expect(s2.tracks[0].stop).toHaveBeenCalledTimes(1);
    }
  });

  it('releases tracks and closes AudioContext immediately when disposed while AudioContext.resume() is pending', async () => {
    const resumeDeferred = createDeferred<void>();
    const streamHandle = createMockStream(1);
    getUserMediaMock.mockResolvedValueOnce(streamHandle.stream);

    const ctxHandle = createMockAudioContextHandle({
      initialState: 'suspended',
      resumeImpl: () => resumeDeferred.promise,
    });
    audioContextFactory.mockImplementationOnce(() => ctxHandle.context);

    const recorder = new VoiceWavRecorder();
    const callbacks = { onLevel: vi.fn(), onAutoStop: vi.fn() };

    const startPromise = recorder.start(callbacks);
    // Allow getUserMedia microtask to resolve and enter audioContext.resume()
    await Promise.resolve();
    await Promise.resolve();

    expect(ctxHandle.resume).toHaveBeenCalledTimes(1);
    expect(recorder.getActive()).toBe(false);

    // Dispose while resume() is still pending
    recorder.dispose();

    // Tracks and AudioContext must be released immediately without waiting for resume()
    expect(streamHandle.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(ctxHandle.close).toHaveBeenCalledTimes(1);
    expect(recorder.getActive()).toBe(false);

    // Resolving resume() afterwards must not reactivate or create nodes
    resumeDeferred.resolve();
    await startPromise;

    expect(recorder.getActive()).toBe(false);
    expect(ctxHandle.createMediaStreamSource).not.toHaveBeenCalled();
    expect(callbacks.onLevel).not.toHaveBeenCalled();
    expect(callbacks.onAutoStop).not.toHaveBeenCalled();
  });

  it('stops tracks and cleans up on AudioContext constructor, resume, and graph setup failures', async () => {
    // 1. AudioContext constructor throws
    {
      const streamHandle = createMockStream(1);
      getUserMediaMock.mockResolvedValueOnce(streamHandle.stream);
      audioContextFactory.mockImplementationOnce(() => {
        throw new Error('AudioContext init failed');
      });

      const recorder = new VoiceWavRecorder();
      await expect(recorder.start()).rejects.toThrow('AudioContext init failed');
      expect(recorder.getActive()).toBe(false);
      expect(streamHandle.tracks[0].stop).toHaveBeenCalledTimes(1);
    }

    // 2. AudioContext.resume() rejects
    {
      const streamHandle = createMockStream(1);
      getUserMediaMock.mockResolvedValueOnce(streamHandle.stream);
      const ctxHandle = createMockAudioContextHandle({
        initialState: 'suspended',
        resumeImpl: () => Promise.reject(new Error('Resume blocked')),
      });
      audioContextFactory.mockImplementationOnce(() => ctxHandle.context);

      const recorder = new VoiceWavRecorder();
      await expect(recorder.start()).rejects.toThrow('Resume blocked');
      expect(recorder.getActive()).toBe(false);
      expect(streamHandle.tracks[0].stop).toHaveBeenCalledTimes(1);
      expect(ctxHandle.close).toHaveBeenCalledTimes(1);
    }

    // 3. Audio node connection fails partway through setup
    {
      const streamHandle = createMockStream(1);
      getUserMediaMock.mockResolvedValueOnce(streamHandle.stream);
      const ctxHandle = createMockAudioContextHandle({
        onGainConnect: () => {
          throw new Error('Destination connect failed');
        },
      });
      audioContextFactory.mockImplementationOnce(() => ctxHandle.context);

      const recorder = new VoiceWavRecorder();
      await expect(recorder.start()).rejects.toThrow('Destination connect failed');
      expect(recorder.getActive()).toBe(false);
      expect(streamHandle.tracks[0].stop).toHaveBeenCalledTimes(1);
      expect(ctxHandle.close).toHaveBeenCalledTimes(1);
      expect(ctxHandle.sourceNode.disconnect).toHaveBeenCalledTimes(1);
      expect(ctxHandle.processorNode.disconnect).toHaveBeenCalledTimes(1);
      expect(ctxHandle.gainNode.disconnect).toHaveBeenCalledTimes(1);
      expect(ctxHandle.processorNode.onaudioprocess).toBeNull();
    }
  });

  it('never invokes callbacks from an old session after dispose() or a newer start()', async () => {
    vi.useFakeTimers();

    const s1 = createMockStream(1);
    const s2 = createMockStream(1);
    getUserMediaMock.mockResolvedValueOnce(s1.stream).mockResolvedValueOnce(s2.stream);

    const ctx1 = createMockAudioContextHandle();
    const ctx2 = createMockAudioContextHandle();
    audioContextFactory
      .mockImplementationOnce(() => ctx1.context)
      .mockImplementationOnce(() => ctx2.context);

    const recorder = new VoiceWavRecorder();
    const cb1 = {
      onLevel: vi.fn(),
      onSpeechDetected: vi.fn(),
      onAutoStop: vi.fn(),
    };
    const cb2 = {
      onLevel: vi.fn(),
      onSpeechDetected: vi.fn(),
      onAutoStop: vi.fn(),
    };

    await recorder.start(cb1, { handsFree: true, maxDurationMs: 5000 });
    const staleAudioHandler = ctx1.processorNode.onaudioprocess;
    expect(staleAudioHandler).toBeTypeOf('function');

    // Start a second session, superseding the first
    await recorder.start(cb2, { handsFree: true, maxDurationMs: 20000 });
    expect(s1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(ctx1.close).toHaveBeenCalledTimes(1);
    expect(cb1.onLevel).not.toHaveBeenCalled();

    // Even if a stale onaudioprocess reference fires later, cb1 must never be called
    const loud = new Float32Array(256).fill(0.5);
    staleAudioHandler!({
      inputBuffer: { getChannelData: () => loud },
    } as unknown as AudioProcessingEvent);

    // Advancing past session 1's maxDurationMs must not trigger cb1.onAutoStop
    vi.advanceTimersByTime(6000);

    expect(cb1.onLevel).not.toHaveBeenCalled();
    expect(cb1.onSpeechDetected).not.toHaveBeenCalled();
    expect(cb1.onAutoStop).not.toHaveBeenCalled();

    // Session 2 remains healthy and receives its own callbacks
    ctx2.emitAudioFrame(0.4, 256);
    expect(cb2.onLevel).toHaveBeenCalledTimes(1);
    expect(cb2.onSpeechDetected).toHaveBeenCalledTimes(1);
    expect(cb1.onLevel).not.toHaveBeenCalled();

    recorder.dispose();
    expect(s2.tracks[0].stop).toHaveBeenCalledTimes(1);
  });

  it('discards prior audio and releases mic without calling onAutoStop when maxTimer expires while muted', async () => {
    vi.useFakeTimers();

    const s1 = createMockStream(1);
    getUserMediaMock.mockResolvedValueOnce(s1.stream);
    const ctx1 = createMockAudioContextHandle();
    audioContextFactory.mockImplementationOnce(() => ctx1.context);

    const recorder = new VoiceWavRecorder();
    const callbacks = {
      onLevel: vi.fn(),
      onSpeechDetected: vi.fn(),
      onAutoStop: vi.fn(),
      onAutoDiscard: vi.fn(),
    };

    await recorder.start(callbacks, { handsFree: true, maxDurationMs: 35000 });
    const capturedHandler = ctx1.processorNode.onaudioprocess;
    expect(capturedHandler).toBeTypeOf('function');

    // Speak before muting so audio chunks already exist in memory
    ctx1.emitAudioFrame(0.35, 512);
    expect(callbacks.onSpeechDetected).toHaveBeenCalledTimes(1);

    recorder.setMuted(true);
    expect(recorder.getMuted()).toBe(true);
    expect(s1.tracks[0].enabled).toBe(false);

    // Frames emitted while muted are ignored
    ctx1.emitAudioFrame(0.5, 512);
    expect(callbacks.onLevel).toHaveBeenLastCalledWith(0);

    // Advance past maxDurationMs while still muted
    vi.advanceTimersByTime(35000);

    expect(callbacks.onAutoStop).not.toHaveBeenCalled();
    expect(callbacks.onAutoDiscard).toHaveBeenCalledTimes(1);
    expect(callbacks.onAutoDiscard).toHaveBeenCalledWith('muted_timeout');
    expect(recorder.getActive()).toBe(false);
    expect(recorder.getMuted()).toBe(false);
    expect(s1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(ctx1.close).toHaveBeenCalledTimes(1);

    // Stale audio callback invoked after muted timeout must remain a no-op
    const loud = new Float32Array(256).fill(0.5);
    capturedHandler!({
      inputBuffer: { getChannelData: () => loud },
    } as unknown as AudioProcessingEvent);
    expect(callbacks.onAutoStop).not.toHaveBeenCalled();
    expect(callbacks.onAutoDiscard).toHaveBeenCalledTimes(1);
  });

  it('releases mic and notifies onAutoDiscard when maxTimer expires while muted with no prior audio frames', async () => {
    vi.useFakeTimers();

    const s1 = createMockStream(1);
    getUserMediaMock.mockResolvedValueOnce(s1.stream);
    const ctx1 = createMockAudioContextHandle();
    audioContextFactory.mockImplementationOnce(() => ctx1.context);

    const recorder = new VoiceWavRecorder();
    const callbacks = {
      onLevel: vi.fn(),
      onSpeechDetected: vi.fn(),
      onAutoStop: vi.fn(),
      onAutoDiscard: vi.fn(),
    };

    await recorder.start(callbacks, { handsFree: true, maxDurationMs: 35000 });
    recorder.setMuted(true);
    expect(s1.tracks[0].enabled).toBe(false);

    vi.advanceTimersByTime(35000);

    expect(callbacks.onAutoStop).not.toHaveBeenCalled();
    expect(callbacks.onAutoDiscard).toHaveBeenCalledTimes(1);
    expect(callbacks.onAutoDiscard).toHaveBeenCalledWith('muted_timeout');
    expect(recorder.getActive()).toBe(false);
    expect(s1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(ctx1.close).toHaveBeenCalledTimes(1);
  });

  it('resumes normal hands-free auto-stop after unmute before maxDurationMs and notifies empty_timeout when unmuted with no frames', async () => {
    vi.useFakeTimers();

    // Part 1: mute -> unmute before maxDurationMs -> normal silence auto-stop
    {
      const s1 = createMockStream(1);
      getUserMediaMock.mockResolvedValueOnce(s1.stream);
      const ctx1 = createMockAudioContextHandle();
      audioContextFactory.mockImplementationOnce(() => ctx1.context);

      const recorder = new VoiceWavRecorder();
      const callbacks = {
        onLevel: vi.fn(),
        onSpeechDetected: vi.fn(),
        onAutoStop: vi.fn(),
        onAutoDiscard: vi.fn(),
      };

      await recorder.start(callbacks, {
        handsFree: true,
        silenceDurationMs: 1650,
        maxDurationMs: 35000,
      });

      ctx1.emitAudioFrame(0.3, 512);
      recorder.setMuted(true);
      vi.advanceTimersByTime(10000);

      expect(callbacks.onAutoStop).not.toHaveBeenCalled();
      expect(callbacks.onAutoDiscard).not.toHaveBeenCalled();
      expect(recorder.getActive()).toBe(true);

      // Unmute and continue speaking normally
      recorder.setMuted(false);
      expect(recorder.getMuted()).toBe(false);
      expect(s1.tracks[0].enabled).toBe(true);

      vi.advanceTimersByTime(500);
      ctx1.emitAudioFrame(0.35, 512);
      vi.advanceTimersByTime(1800);
      ctx1.emitAudioFrame(0.001, 512);

      expect(callbacks.onAutoStop).toHaveBeenCalledTimes(1);
      expect(callbacks.onAutoStop.mock.calls[0][0].byteLength).toBeGreaterThan(44);
      expect(callbacks.onAutoDiscard).not.toHaveBeenCalled();
      expect(recorder.getActive()).toBe(false);
      expect(s1.tracks[0].stop).toHaveBeenCalledTimes(1);
    }

    // Part 2: unmuted maxDurationMs with zero audio frames triggers empty_timeout discard
    {
      const s2 = createMockStream(1);
      getUserMediaMock.mockResolvedValueOnce(s2.stream);
      const ctx2 = createMockAudioContextHandle();
      audioContextFactory.mockImplementationOnce(() => ctx2.context);

      const recorder = new VoiceWavRecorder();
      const callbacks = {
        onAutoStop: vi.fn(),
        onAutoDiscard: vi.fn(),
      };

      await recorder.start(callbacks, { handsFree: true, maxDurationMs: 35000 });
      vi.advanceTimersByTime(35000);

      expect(callbacks.onAutoStop).not.toHaveBeenCalled();
      expect(callbacks.onAutoDiscard).toHaveBeenCalledTimes(1);
      expect(callbacks.onAutoDiscard).toHaveBeenCalledWith('empty_timeout');
      expect(recorder.getActive()).toBe(false);
      expect(s2.tracks[0].stop).toHaveBeenCalledTimes(1);
    }
  });

  it('refuses to encode buffered audio in stopAndEncode() while muted and releases mic cleanly', async () => {
    const s1 = createMockStream(1);
    getUserMediaMock.mockResolvedValueOnce(s1.stream);
    const ctx1 = createMockAudioContextHandle();
    audioContextFactory.mockImplementationOnce(() => ctx1.context);

    const recorder = new VoiceWavRecorder();
    await recorder.start({ onLevel: vi.fn() }, { handsFree: true });
    ctx1.emitAudioFrame(0.3, 512);
    recorder.setMuted(true);

    const encoded = recorder.stopAndEncode();
    expect(encoded).toBeNull();
    expect(recorder.getActive()).toBe(false);
    expect(s1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(ctx1.close).toHaveBeenCalledTimes(1);
  });
});

describe('Storage XP integrity, >=280 events, deduplication, and legacy load', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('retains all >=280 events without 250-item truncation, keeps totalXp exact, and rejects duplicate replays', () => {
    const dateKey = '2026-05-01';
    let progress = createDefaultProgress();
    let missionTriggerCount = 0;

    for (let i = 1; i <= 280; i++) {
      const res = recordLearningEvent(progress, {
        eventId: `chat_msg_${i}`,
        kind: 'chat_message',
        xpAmount: 5,
        label: `Pesan latihan #${i}`,
        dateKey,
      });
      progress = res.progress;
      if (res.completedMissionTitles.length > 0) {
        missionTriggerCount += 1;
        expect(i).toBe(3);
        expect(res.xpGained).toBe(25);
      } else {
        expect(res.xpGained).toBe(5);
      }
    }

    expect(missionTriggerCount).toBe(1);
    expect(progress.totalXp).toBe(1420);
    expect(progress.xpEvents).toHaveLength(281); // 280 chat_message + 1 send_3_messages mission
    expect(sumXp(progress.xpEvents)).toBe(1420);
    expect(progress.totalMessagesSent).toBe(280);
    expect(progress.daily[dateKey]?.messagesSent).toBe(280);
    expect(progress.daily[dateKey]?.missionsClaimed).toEqual(['send_3_messages']);

    // Replay the very first event ID, the mission trigger ID, middle ID, and latest ID
    for (const replayId of ['chat_msg_1', 'chat_msg_3', 'chat_msg_140', 'chat_msg_280']) {
      const replay = recordLearningEvent(progress, {
        eventId: replayId,
        kind: 'chat_message',
        xpAmount: 5,
        label: `Replay ${replayId}`,
        dateKey,
      });
      expect(replay.xpGained).toBe(0);
      expect(replay.completedMissionTitles).toEqual([]);
      progress = replay.progress;
    }

    // Replay the mission XP event directly
    const missionReplay = awardXpOnce(progress, {
      eventId: `mission:${dateKey}:send_3_messages`,
      amount: 20,
      label: 'Replay mission',
      category: 'mission',
      dateKey,
    });
    expect(missionReplay.awarded).toBe(false);
    progress = missionReplay.progress;

    expect(progress.totalXp).toBe(1420);
    expect(progress.xpEvents).toHaveLength(281);
    expect(sumXp(progress.xpEvents)).toBe(1420);
    expect(progress.totalMessagesSent).toBe(280);
    expect(progress.daily[dateKey]?.messagesSent).toBe(280);
  });

  it('preserves >=280 event history and idempotency across saveAppState and loadAppState', () => {
    const dateKey = '2026-05-02';
    const state = createDefaultAppState();
    let progress = state.progress;

    for (let i = 1; i <= 290; i++) {
      progress = recordLearningEvent(progress, {
        eventId: `persisted_msg_${i}`,
        kind: 'chat_message',
        xpAmount: 5,
        label: `Pesan tersimpan #${i}`,
        dateKey,
      }).progress;
    }

    saveAppState({ ...state, progress });
    const reloaded = loadAppState();

    expect(reloaded.progress.totalXp).toBe(290 * 5 + 20);
    expect(reloaded.progress.xpEvents).toHaveLength(291);
    expect(sumXp(reloaded.progress.xpEvents)).toBe(reloaded.progress.totalXp);

    // Replaying the oldest ID after reload must not add XP or increment counters
    const duplicateAfterReload = recordLearningEvent(reloaded.progress, {
      eventId: 'persisted_msg_1',
      kind: 'chat_message',
      xpAmount: 5,
      label: 'Duplikat pasca muat ulang',
      dateKey,
    });
    expect(duplicateAfterReload.xpGained).toBe(0);
    expect(duplicateAfterReload.progress.totalXp).toBe(1470);
    expect(duplicateAfterReload.progress.xpEvents).toHaveLength(291);
    expect(duplicateAfterReload.progress.totalMessagesSent).toBe(290);

    // Adding a genuinely new event after reload updates totalXp and xpEvents in lockstep
    const freshAfterReload = recordLearningEvent(duplicateAfterReload.progress, {
      eventId: 'persisted_msg_291',
      kind: 'chat_message',
      xpAmount: 5,
      label: 'Pesan baru #291',
      dateKey,
    });
    expect(freshAfterReload.xpGained).toBe(5);
    expect(freshAfterReload.progress.totalXp).toBe(1475);
    expect(freshAfterReload.progress.xpEvents).toHaveLength(292);
    expect(sumXp(freshAfterReload.progress.xpEvents)).toBe(1475);
  });

  it('reconciles legacy persisted data so totalXp matches deduplicated xpEvents without losing valid history', () => {
    const dateKey = '2026-04-10';
    const legacyPayload = {
      version: 1,
      progress: {
        // Simulates drifted totalXp and duplicate eventId from older stored state
        totalXp: 999,
        xpEvents: [
          {
            eventId: 'legacy_msg_2',
            amount: 5,
            label: 'Pesan #2',
            category: 'chat',
            timestamp: '2026-04-10T10:02:00.000Z',
            dateKey,
          },
          {
            eventId: 'legacy_msg_1',
            amount: 5,
            label: 'Pesan #1',
            category: 'chat',
            timestamp: '2026-04-10T10:01:00.000Z',
            dateKey,
          },
          {
            eventId: 'legacy_msg_1',
            amount: 5,
            label: 'Pesan #1 duplikat',
            category: 'chat',
            timestamp: '2026-04-10T10:01:01.000Z',
            dateKey,
          },
          {
            eventId: `mission:${dateKey}:send_3_messages`,
            amount: 20,
            label: 'Misi selesai: Kirim 3 pesan latihan',
            category: 'mission',
            timestamp: '2026-04-10T10:03:00.000Z',
            dateKey,
          },
        ],
        activeDates: [],
        daily: {
          [dateKey]: {
            dateKey,
            messagesSent: 3,
            helpOrWordUsed: 0,
            voiceOrReviewCompleted: 0,
            missionsClaimed: [],
          },
        },
        totalMessagesSent: 3,
        totalVoiceTurns: 0,
        totalReviewsCompleted: 0,
        totalHelpUsed: 0,
      },
    };

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(legacyPayload));
    const loaded = loadAppState();

    expect(loaded.progress.xpEvents).toHaveLength(3);
    expect(sumXp(loaded.progress.xpEvents)).toBe(30);
    expect(loaded.progress.totalXp).toBe(30);
    expect(loaded.progress.activeDates).toEqual([dateKey]);
    expect(loaded.progress.daily[dateKey]?.missionsClaimed).toContain('send_3_messages');

    // Replaying a legacy event ID or triggering mission again must remain idempotent
    const replayLegacy = recordLearningEvent(loaded.progress, {
      eventId: 'legacy_msg_1',
      kind: 'chat_message',
      xpAmount: 5,
      label: 'Replay legacy',
      dateKey,
    });
    expect(replayLegacy.xpGained).toBe(0);
    expect(replayLegacy.progress.totalXp).toBe(30);

    const newMsg = recordLearningEvent(loaded.progress, {
      eventId: 'legacy_msg_4',
      kind: 'chat_message',
      xpAmount: 5,
      label: 'Pesan baru #4',
      dateKey,
    });
    expect(newMsg.xpGained).toBe(5);
    expect(newMsg.completedMissionTitles).toEqual([]);
    expect(newMsg.progress.totalXp).toBe(35);
    expect(sumXp(newMsg.progress.xpEvents)).toBe(35);
  });

  it('handles legacy state previously truncated at 250 events by keeping totalXp equal to recorded xpEvents', () => {
    const dateKey = '2026-04-15';
    const truncatedEvents: XpEvent[] = Array.from({ length: 250 }, (_, idx) => ({
      eventId: `old_msg_${280 - idx}`,
      amount: 5,
      label: `Pesan #${280 - idx}`,
      category: 'chat',
      timestamp: `2026-04-15T12:00:${String(idx % 60).padStart(2, '0')}.000Z`,
      dateKey,
    }));

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        progress: {
          totalXp: 1420,
          xpEvents: truncatedEvents,
          activeDates: [dateKey],
          daily: {
            [dateKey]: {
              dateKey,
              messagesSent: 280,
              helpOrWordUsed: 0,
              voiceOrReviewCompleted: 0,
              missionsClaimed: ['send_3_messages'],
            },
          },
          totalMessagesSent: 280,
          totalVoiceTurns: 0,
          totalReviewsCompleted: 0,
          totalHelpUsed: 0,
        },
      }),
    );

    const loaded = loadAppState();
    expect(loaded.progress.xpEvents).toHaveLength(250);
    expect(sumXp(loaded.progress.xpEvents)).toBe(1250);
    expect(loaded.progress.totalXp).toBe(1250);

    // Event still in history cannot be replayed
    const replay = recordLearningEvent(loaded.progress, {
      eventId: 'old_msg_31',
      kind: 'chat_message',
      xpAmount: 5,
      label: 'Replay #31',
      dateKey,
    });
    expect(replay.xpGained).toBe(0);
    expect(replay.progress.totalXp).toBe(1250);

    // New event appends without slicing off old_msg_31 and keeps totalXp === sum(xpEvents)
    const next = recordLearningEvent(loaded.progress, {
      eventId: 'old_msg_281',
      kind: 'chat_message',
      xpAmount: 5,
      label: 'Pesan #281',
      dateKey,
    });
    expect(next.xpGained).toBe(5);
    expect(next.completedMissionTitles).toEqual([]);
    expect(next.progress.xpEvents).toHaveLength(251);
    expect(next.progress.totalXp).toBe(1255);
    expect(sumXp(next.progress.xpEvents)).toBe(1255);
  });
});
