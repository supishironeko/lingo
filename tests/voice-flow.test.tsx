import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceCallModal } from '../src/components/VoiceCallModal';
import { getAvailableEnglishVoices } from '../src/services/speech';
import type { EngineStatus, VoiceSettings } from '../src/types/lingo';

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

function createMockStream(): MockStreamHandle {
  const track: MockTrack = {
    enabled: true,
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
  };
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, tracks: [track] };
}

interface MockAudioCtxHandle {
  context: AudioContext;
  close: ReturnType<typeof vi.fn>;
  emitAudioFrame: (amplitude: number, length?: number) => void;
}

function createMockAudioContextHandle(): MockAudioCtxHandle {
  const sourceNode = { connect: vi.fn(), disconnect: vi.fn() };
  const processorNode = {
    connect: vi.fn(),
    disconnect: vi.fn(),
    onaudioprocess: null as ((event: AudioProcessingEvent) => void) | null,
  };
  const gainNode = {
    gain: { value: 1 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  let state: AudioContextState = 'running';
  const close = vi.fn(() => {
    state = 'closed';
    return Promise.resolve();
  });

  const context = {
    get state() {
      return state;
    },
    sampleRate: 16000,
    destination: {} as AudioDestinationNode,
    resume: vi.fn(() => Promise.resolve()),
    close,
    createMediaStreamSource: vi.fn(() => sourceNode),
    createScriptProcessor: vi.fn(() => processorNode),
    createGain: vi.fn(() => gainNode),
  } as unknown as AudioContext;

  return {
    context,
    close,
    emitAudioFrame(amplitude: number, length = 512) {
      const data = new Float32Array(length);
      data.fill(amplitude);
      processorNode.onaudioprocess?.({
        inputBuffer: { getChannelData: () => data },
      } as unknown as AudioProcessingEvent);
    },
  };
}

interface MockUtteranceInstance {
  text: string;
  lang: string;
  rate: number;
  pitch: number;
  voice: SpeechSynthesisVoice | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
}

const READY_ENGINE: EngineStatus = {
  llm: 'ready',
  stt: 'ready',
  model: 'Qwen3-1.7B-Q4_K_M',
  reachable: true,
  checkedAt: '2026-12-18T00:00:00.000Z',
};

const BASE_VOICE_SETTINGS: VoiceSettings = {
  rate: 0.92,
  voiceURI: '',
  autoSpeakInVoiceCall: true,
  preferredCallMode: 'manual',
};

describe('VoiceCallModal flow, rerender safety, hands-free multi-turn & TTS recovery', () => {
  const originalIsSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const originalAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');
  const originalSpeechSynthesis = window.speechSynthesis;

  let getUserMediaMock: ReturnType<typeof vi.fn>;
  let createdStreams: MockStreamHandle[];
  let createdAudioContexts: MockAudioCtxHandle[];
  let spokenUtterances: MockUtteranceInstance[];
  let speakBehavior: (u: MockUtteranceInstance, callIndex: number) => void;
  let voicesList: SpeechSynthesisVoice[];

  beforeEach(() => {
    createdStreams = [];
    createdAudioContexts = [];
    spokenUtterances = [];
    voicesList = [
      {
        name: 'Cloud US English',
        lang: 'en-US',
        voiceURI: 'cloud-en-us',
        localService: false,
        default: false,
      } as SpeechSynthesisVoice,
      {
        name: 'Local AU English',
        lang: 'en-AU',
        voiceURI: 'local-en-au',
        localService: true,
        default: false,
      } as SpeechSynthesisVoice,
      {
        name: 'Local US English',
        lang: 'en-US',
        voiceURI: 'local-en-us',
        localService: true,
        default: true,
      } as SpeechSynthesisVoice,
    ];

    speakBehavior = (u) => {
      u.onstart?.();
      window.setTimeout(() => u.onend?.(), 15);
    };

    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    });

    getUserMediaMock = vi.fn(async () => {
      const handle = createMockStream();
      createdStreams.push(handle);
      return handle.stream;
    });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: function MockAudioContext(this: unknown) {
        const handle = createMockAudioContextHandle();
        createdAudioContexts.push(handle);
        return handle.context;
      },
    });

    (window as unknown as { speechSynthesis: unknown }).speechSynthesis = {
      speak: vi.fn((u: MockUtteranceInstance) => {
        spokenUtterances.push(u);
        speakBehavior(u, spokenUtterances.length);
      }),
      cancel: vi.fn(),
      getVoices: vi.fn(() => voicesList),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window as unknown as { speechSynthesis: SpeechSynthesis }).speechSynthesis =
      originalSpeechSynthesis;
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

  it('does not kill active microphone recording when parent re-renders with inline onClose/onSendVoiceMessage', async () => {
    const onCloseSpy = vi.fn();

    function ParentHarness() {
      const [tick, setTick] = useState(0);
      return (
        <div>
          <button type="button" onClick={() => setTick((t) => t + 1)}>
            Rerender Parent {tick}
          </button>
          <VoiceCallModal
            scenarioTitle="Obrolan Bebas"
            lastAssistantReply={`Reply ${tick}`}
            engineStatus={READY_ENGINE}
            usingGuidedMode={false}
            voiceSettings={BASE_VOICE_SETTINGS}
            onUpdateVoiceSettings={() => {}}
            onSendVoiceMessage={async (text) => ({ reply: `Echo ${text}` })}
            onClose={() => onCloseSpy()}
          />
        </div>
      );
    }

    render(<ParentHarness />);

    fireEvent.click(screen.getByRole('button', { name: /Tekan & Bicara/i }));
    await waitFor(() => {
      expect(screen.getByText(/Mendengarkan\.\.\. tekan Selesai Rekam/i)).toBeInTheDocument();
    });
    expect(createdStreams).toHaveLength(1);
    expect(createdStreams[0].tracks[0].stop).not.toHaveBeenCalled();

    // Force multiple parent re-renders with fresh inline callback references while recording
    fireEvent.click(screen.getByRole('button', { name: /Rerender Parent 0/i }));
    fireEvent.click(screen.getByRole('button', { name: /Rerender Parent 1/i }));
    fireEvent.click(screen.getByRole('button', { name: /Rerender Parent 2/i }));

    expect(createdStreams[0].tracks[0].stop).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Selesai Rekam/i })).toBeInTheDocument();
    expect(onCloseSpy).not.toHaveBeenCalled();
  });

  it('completes 2 full consecutive hands-free turns even as parent state re-renders on every turn', async () => {
    let sttTurn = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/stt')) {
        sttTurn += 1;
        return new Response(
          JSON.stringify({
            text: sttTurn === 1 ? 'Hello Lino, I would like a coffee' : 'Medium iced latte please',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ error: 'unexpected' }), { status: 404 });
    });

    const sentTurns: string[] = [];
    let currentTime = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => currentTime);

    function AppLikeParent() {
      const [reply, setReply] = useState('Welcome to Lino Coffee! What would you like?');
      const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>({
        ...BASE_VOICE_SETTINGS,
        preferredCallMode: 'handsfree',
      });
      return (
        <VoiceCallModal
          scenarioTitle="Memesan di Kafe"
          lastAssistantReply={reply}
          engineStatus={READY_ENGINE}
          usingGuidedMode={false}
          voiceSettings={voiceSettings}
          onUpdateVoiceSettings={(patch) => setVoiceSettings((prev) => ({ ...prev, ...patch }))}
          onSendVoiceMessage={async (text) => {
            sentTurns.push(text);
            const nextReply =
              sentTurns.length === 1
                ? 'Sure! What size and type of coffee would you like?'
                : 'Great choice! Your medium iced latte is coming right up.';
            // Mimic App.tsx updating state & re-rendering with a new inline onClose prop!
            setReply(nextReply);
            return { reply: nextReply };
          }}
          onClose={() => {}}
        />
      );
    }

    render(<AppLikeParent />);

    // Start hands-free mode
    fireEvent.click(screen.getByRole('button', { name: /Mulai Otomatis/i }));
    await waitFor(() => {
      expect(screen.getByText(/Mendengarkan \(Mode Otomatis\)/i)).toBeInTheDocument();
    });
    expect(createdAudioContexts).toHaveLength(1);

    // --- TURN 1: Speak loudly, then pause >= 1650ms so hands-free auto-stops ---
    act(() => {
      createdAudioContexts[0].emitAudioFrame(0.25);
      currentTime += 1000;
      createdAudioContexts[0].emitAudioFrame(0.22);
      currentTime += 1800;
      createdAudioContexts[0].emitAudioFrame(0.001);
    });

    // Wait for Turn 1 STT -> LLM -> TTS -> automatic Turn 2 listening!
    await waitFor(
      () => {
        expect(sentTurns).toEqual(['Hello Lino, I would like a coffee']);
        expect(createdAudioContexts).toHaveLength(2);
        expect(screen.getByText(/Mendengarkan \(Mode Otomatis\)/i)).toBeInTheDocument();
      },
      { timeout: 3000 },
    );

    // First mic stream must have been stopped cleanly
    expect(createdStreams[0].tracks[0].stop).toHaveBeenCalledTimes(1);

    // --- TURN 2: Speak loudly, then pause >= 1650ms ---
    act(() => {
      currentTime += 200;
      createdAudioContexts[1].emitAudioFrame(0.28);
      currentTime += 1000;
      createdAudioContexts[1].emitAudioFrame(0.24);
      currentTime += 1800;
      createdAudioContexts[1].emitAudioFrame(0.001);
    });

    await waitFor(
      () => {
        expect(sentTurns).toEqual([
          'Hello Lino, I would like a coffee',
          'Medium iced latte please',
        ]);
        expect(spokenUtterances.map((u) => u.text)).toEqual([
          'Sure! What size and type of coffee would you like?',
          'Great choice! Your medium iced latte is coming right up.',
        ]);
      },
      { timeout: 3000 },
    );
    expect(createdStreams[1].tracks[0].stop).toHaveBeenCalledTimes(1);
  });

  it('prevents double-tap from spawning two recorders while microphone permission is pending', async () => {
    const pendingPerm = createDeferred<MediaStream>();
    getUserMediaMock.mockReturnValueOnce(pendingPerm.promise);

    render(
      <VoiceCallModal
        scenarioTitle="Obrolan Bebas"
        lastAssistantReply="Hi there!"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={BASE_VOICE_SETTINGS}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={async () => ({ reply: 'Nice!' })}
        onClose={() => {}}
      />,
    );

    const startBtn = screen.getByRole('button', { name: /Tekan & Bicara/i });
    fireEvent.click(startBtn);
    fireEvent.click(startBtn);

    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    const handle = createMockStream();
    createdStreams.push(handle);
    pendingPerm.resolve(handle.stream);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Selesai Rekam/i })).toBeInTheDocument();
    });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
  });

  it('prevents Interrupt + canceled TTS callback from spawning a second recorder in hands-free mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ text: 'Hello Lino' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    // Control TTS lifecycle manually so we can interrupt mid-speech and fire stale callbacks
    speakBehavior = (u) => {
      u.onstart?.();
    };

    render(
      <VoiceCallModal
        scenarioTitle="Obrolan Bebas"
        lastAssistantReply="Hi!"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={{ ...BASE_VOICE_SETTINGS, preferredCallMode: 'handsfree' }}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={async () => ({ reply: 'Long assistant reply to interrupt.' })}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Mulai Otomatis/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Kirim Sekarang/i })).toBeInTheDocument();
    });

    // Emit audio and manually submit turn 1 so Lino enters speaking phase
    act(() => {
      createdAudioContexts[0].emitAudioFrame(0.2);
    });
    fireEvent.click(screen.getByRole('button', { name: /Kirim Sekarang/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Interupsi Lino/i })).toBeInTheDocument();
    });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    const interruptedUtterance = spokenUtterances[0];

    // User clicks Interrupt -> starts ONE hands-free recorder
    fireEvent.click(screen.getByRole('button', { name: /Interupsi Lino/i }));

    // Simulate browser firing delayed canceled error AND onend on the cancelled utterance
    act(() => {
      interruptedUtterance.onerror?.({ error: 'canceled' });
      interruptedUtterance.onend?.();
    });

    await waitFor(() => {
      expect(screen.getByText(/Mendengarkan \(Mode Otomatis\)/i)).toBeInTheDocument();
    });

    // Wait longer than the 350ms auto-continue timer to prove no second recorder is started
    await new Promise((r) => setTimeout(r, 450));
    expect(getUserMediaMock).toHaveBeenCalledTimes(2); // 1 for turn 1 + 1 for interrupt = 2 total (NOT 3!)
  });

  it('cleans up pending/active tracks on mode switch, Escape, and pagehide without leaving stale state', async () => {
    const pendingPerm = createDeferred<MediaStream>();
    getUserMediaMock.mockReturnValueOnce(pendingPerm.promise);
    const onCloseSpy = vi.fn();

    render(
      <VoiceCallModal
        scenarioTitle="Obrolan Bebas"
        lastAssistantReply="Hi!"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={BASE_VOICE_SETTINGS}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={async () => ({ reply: 'Ok' })}
        onClose={onCloseSpy}
      />,
    );

    // Start recording while permission is pending, then switch mode
    fireEvent.click(screen.getByRole('button', { name: /Tekan & Bicara/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Otomatis \(Hands-Free\)/i }));

    const lateStream = createMockStream();
    pendingPerm.resolve(lateStream.stream);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Late stream from previous mode must be stopped immediately and UI must remain idle
    expect(lateStream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Siap mulai panggilan suara/i)).toBeInTheDocument();

    // Now start active recording and trigger pagehide -> tracks must be released
    fireEvent.click(screen.getByRole('button', { name: /Mulai Otomatis/i }));
    await waitFor(() => {
      expect(screen.getByText(/Mendengarkan \(Mode Otomatis\)/i)).toBeInTheDocument();
    });
    const activeStream = createdStreams[createdStreams.length - 1];
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(activeStream.tracks[0].stop).toHaveBeenCalledTimes(1);

    // Press Escape -> cleans up and calls latest onClose
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
  });

  it('disables Ulang/Pelan during listening, transcribing, and thinking, and does not carry old transcript to next recording', async () => {
    const sttDeferred = createDeferred<Response>();
    const sendDeferred = createDeferred<{ reply: string; hint?: string } | null>();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/stt')) return sttDeferred.promise;
      return new Response('{}', { status: 404 });
    });

    render(
      <VoiceCallModal
        scenarioTitle="Obrolan Bebas"
        lastAssistantReply="How are you doing today?"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={BASE_VOICE_SETTINGS}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={() => sendDeferred.promise}
        onClose={() => {}}
      />,
    );

    const ulangBtn = screen.getByRole('button', { name: /^Ulang$/i });
    const pelanBtn = screen.getByRole('button', { name: /^Pelan$/i });
    expect(ulangBtn).toBeEnabled();
    expect(pelanBtn).toBeEnabled();

    // Listening -> Ulang & Pelan disabled
    fireEvent.click(screen.getByRole('button', { name: /Tekan & Bicara/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Selesai Rekam/i })).toBeInTheDocument();
    });
    expect(ulangBtn).toBeDisabled();
    expect(pelanBtn).toBeDisabled();

    // Emit audio & stop -> Transcribing -> Ulang & Pelan disabled
    act(() => {
      createdAudioContexts[0].emitAudioFrame(0.2);
    });
    fireEvent.click(screen.getByRole('button', { name: /Selesai Rekam/i }));
    await waitFor(() => {
      expect(screen.getByText(/Mengubah suara Inggris menjadi teks/i)).toBeInTheDocument();
    });
    expect(ulangBtn).toBeDisabled();
    expect(pelanBtn).toBeDisabled();

    // Resolve STT -> Review transcript shows draft
    sttDeferred.resolve(
      new Response(JSON.stringify({ text: 'Old draft from first take' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const textarea = (await screen.findByLabelText(/Transkrip Suaramu/i)) as HTMLTextAreaElement;
    expect(textarea.value).toBe('Old draft from first take');
    expect(ulangBtn).toBeEnabled();
    expect(pelanBtn).toBeEnabled();

    // Starting a fresh recording via main button must clear old transcript draft
    fireEvent.click(screen.getByRole('button', { name: /Tekan & Bicara/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Selesai Rekam/i })).toBeInTheDocument();
    });
    expect(screen.queryByDisplayValue('Old draft from first take')).not.toBeInTheDocument();

    // Stop and get second transcript, then submit -> Thinking -> Ulang & Pelan disabled
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ text: 'Fresh second take' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    act(() => {
      createdAudioContexts[1].emitAudioFrame(0.2);
    });
    fireEvent.click(screen.getByRole('button', { name: /Selesai Rekam/i }));
    const textarea2 = (await screen.findByLabelText(/Transkrip Suaramu/i)) as HTMLTextAreaElement;
    expect(textarea2.value).toBe('Fresh second take');

    fireEvent.click(screen.getByRole('button', { name: /Kirim ke Lino/i }));
    await waitFor(() => {
      expect(screen.getByText(/Lino sedang menyiapkan balasan/i)).toBeInTheDocument();
    });
    expect(ulangBtn).toBeDisabled();
    expect(pelanBtn).toBeDisabled();

    sendDeferred.resolve({ reply: 'Awesome!' });
    await waitFor(() => {
      expect(screen.getByText(/Awesome!/i)).toBeInTheDocument();
    });
  });

  it('retries TTS automatically on failure and offers manual retry if TTS fails persistently', async () => {
    // 1st attempt fails, 2nd (auto-retry with local voice) also fails, 3rd (manual click) succeeds
    speakBehavior = (u, callIndex) => {
      if (callIndex <= 2) {
        u.onerror?.({ error: 'synthesis-failed' });
      } else {
        u.onstart?.();
        window.setTimeout(() => u.onend?.(), 10);
      }
    };

    render(
      <VoiceCallModal
        scenarioTitle="Obrolan Bebas"
        lastAssistantReply="Practice makes progress!"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={{ ...BASE_VOICE_SETTINGS, voiceURI: 'cloud-en-us' }}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={async () => null}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Ulang$/i }));

    // Automatic retry happens after 120ms, then persistent error + "Coba Putar Lagi" appears
    const retryBtn = await screen.findByRole('button', { name: /Coba Putar Lagi/i });
    expect(spokenUtterances).toHaveLength(2);
    // Automatic retry falls back to local English voice
    expect(spokenUtterances[1].voice?.localService).toBe(true);

    // Manual retry succeeds and clears alert
    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(spokenUtterances).toHaveLength(3);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('prioritizes local TTS voices over remote en-US voices and discloses Whisper tiny.en English-only voice input', () => {
    // Put a remote en-US voice BEFORE a local en-AU voice to prove localService wins priority
    voicesList = [
      {
        name: 'Google US English',
        lang: 'en-US',
        voiceURI: 'remote-en-us',
        localService: false,
        default: false,
      } as SpeechSynthesisVoice,
      {
        name: 'System AU English',
        lang: 'en-AU',
        voiceURI: 'local-en-au',
        localService: true,
        default: false,
      } as SpeechSynthesisVoice,
    ];

    const sorted = getAvailableEnglishVoices();
    expect(sorted[0].voiceURI).toBe('local-en-au');
    expect(sorted[0].localService).toBe(true);
    expect(sorted[1].voiceURI).toBe('remote-en-us');

    render(
      <VoiceCallModal
        scenarioTitle="Obrolan Bebas"
        lastAssistantReply="Hello!"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={BASE_VOICE_SETTINGS}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={async () => null}
        onClose={() => {}}
      />,
    );

    // Honest disclosure that voice input (Whisper tiny.en) is English-only while typing supports Indonesian
    expect(screen.getByText(/Whisper tiny\.en/i)).toBeInTheDocument();
    expect(screen.getByText(/khusus bahasa Inggris/i)).toBeInTheDocument();
    expect(screen.getByText(/ketik teks mendukung bahasa Indonesia/i)).toBeInTheDocument();

    // Open audio controls to inspect honest voice labels (local vs browser/online)
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan kecepatan dan pilihan suara/i }));
    expect(screen.getByText(/System AU English \(en-AU · Lokal\)/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Google US English \(en-US · Layanan browser\/online\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Tidak semua suara TTS bawaan browser berjalan lokal/i)).toBeInTheDocument();
  });

  it('releases mic, discards prior audio, and stops hands-free without sending or reopening mic when 35s maxTimer expires while muted', async () => {
    vi.useFakeTimers();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ text: 'Should never be called' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const onSendSpy = vi.fn(async () => ({ reply: 'Should never reply' }));

    render(
      <VoiceCallModal
        scenarioTitle="Memesan di Kafe"
        lastAssistantReply="Welcome!"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={{ ...BASE_VOICE_SETTINGS, preferredCallMode: 'handsfree' }}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={onSendSpy}
        onClose={() => {}}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Mulai Otomatis/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText(/Mendengarkan \(Mode Otomatis\)/i)).toBeInTheDocument();
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    // Capture audio BEFORE muting, then mute
    act(() => {
      createdAudioContexts[0].emitAudioFrame(0.3);
    });
    fireEvent.click(screen.getByRole('button', { name: /^Mute$/i }));
    expect(screen.getByText(/Mikrofon sedang di-mute/i)).toBeInTheDocument();
    expect(createdStreams[0].tracks[0].enabled).toBe(false);

    // Advance past 35s maxTimer and any auto-continue delay while muted
    await act(async () => {
      await vi.advanceTimersByTimeAsync(36000);
    });

    // Must never send audio or reopen a new mic
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onSendSpy).not.toHaveBeenCalled();
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(createdStreams[0].tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(createdAudioContexts[0].close).toHaveBeenCalledTimes(1);

    // UI returns cleanly to idle with explicit restart button & privacy status notice
    expect(screen.getByText(/Siap mulai panggilan suara/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mulai Otomatis/i })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/rekaman dibuang tanpa dikirim/i);

    // Stale frames on old AudioContext do nothing
    await act(async () => {
      createdAudioContexts[0].emitAudioFrame(0.4);
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
  });

  it('does not get stuck listening when 35s maxTimer expires while muted with no prior audio frames', async () => {
    vi.useFakeTimers();

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const onSendSpy = vi.fn(async () => ({ reply: 'Should never reply' }));

    render(
      <VoiceCallModal
        scenarioTitle="Obrolan Bebas"
        lastAssistantReply="Hi there!"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={{ ...BASE_VOICE_SETTINGS, preferredCallMode: 'handsfree' }}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={onSendSpy}
        onClose={() => {}}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Mulai Otomatis/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    // Mute immediately before any audio frames arrive
    fireEvent.click(screen.getByRole('button', { name: /^Mute$/i }));
    expect(screen.getByText(/Mikrofon sedang di-mute/i)).toBeInTheDocument();
    expect(createdStreams[0].tracks[0].enabled).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(36000);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onSendSpy).not.toHaveBeenCalled();
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(createdStreams[0].tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(createdAudioContexts[0].close).toHaveBeenCalledTimes(1);

    // UI must NOT be stuck in listening; ready to explicitly start again
    expect(screen.queryByText(/Mikrofon sedang di-mute/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Siap mulai panggilan suara/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mulai Otomatis/i })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Mikrofon dilepaskan/i);
  });

  it('supports normal mute then unmute before 35s and completes hands-free turn without leaking during mute', async () => {
    vi.useFakeTimers();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ text: 'I would like hot tea please' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const onSendSpy = vi.fn(async () => ({ reply: 'Sure, one hot tea coming right up!' }));

    render(
      <VoiceCallModal
        scenarioTitle="Memesan di Kafe"
        lastAssistantReply="What would you like?"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={{ ...BASE_VOICE_SETTINGS, preferredCallMode: 'handsfree' }}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={onSendSpy}
        onClose={() => {}}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Mulai Otomatis/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    // Speak briefly, mute, wait 10s while muted -> must not send or open new mic
    act(() => {
      createdAudioContexts[0].emitAudioFrame(0.25);
    });
    fireEvent.click(screen.getByRole('button', { name: /^Mute$/i }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onSendSpy).not.toHaveBeenCalled();
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Mikrofon sedang di-mute/i)).toBeInTheDocument();

    // Unmute, speak, then pause >= 1650ms -> normal hands-free send & auto-continue to turn 2
    fireEvent.click(screen.getByRole('button', { name: /^Unmute$/i }));
    expect(createdStreams[0].tracks[0].enabled).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
      createdAudioContexts[0].emitAudioFrame(0.3);
      await vi.advanceTimersByTimeAsync(1800);
      createdAudioContexts[0].emitAudioFrame(0.001);
      // Flush STT -> LLM -> TTS (15ms) -> hands-free auto-continue (350ms)
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(onSendSpy).toHaveBeenCalledWith('I would like hot tea please');
    expect(createdStreams[0].tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(getUserMediaMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/Mendengarkan \(Mode Otomatis\)/i)).toBeInTheDocument();
  });

  it('does not send audio or restart hands-free when stopping or clicking Selesai while muted', async () => {
    vi.useFakeTimers();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ text: 'Should never send' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const onSendSpy = vi.fn(async () => ({ reply: 'No reply' }));
    const onCloseSpy = vi.fn();

    render(
      <VoiceCallModal
        scenarioTitle="Obrolan Bebas"
        lastAssistantReply="Ready when you are!"
        engineStatus={READY_ENGINE}
        usingGuidedMode={false}
        voiceSettings={{ ...BASE_VOICE_SETTINGS, preferredCallMode: 'handsfree' }}
        onUpdateVoiceSettings={() => {}}
        onSendVoiceMessage={onSendSpy}
        onClose={onCloseSpy}
      />,
    );

    // 1. Start hands-free, capture audio, mute, then click stop button ("Hentikan Rekam")
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Mulai Otomatis/i }));
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => {
      createdAudioContexts[0].emitAudioFrame(0.3);
    });
    fireEvent.click(screen.getByRole('button', { name: /^Mute$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Hentikan Rekam/i }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(40000);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onSendSpy).not.toHaveBeenCalled();
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(createdStreams[0].tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Siap mulai panggilan suara/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mulai Otomatis/i })).toBeInTheDocument();

    // Replaying Lino's last message after stopping while muted must NOT auto-restart hands-free
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Ulang$/i }));
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    // 2. Explicitly start hands-free again, capture audio, mute, then click "Selesai" (End Call)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Mulai Otomatis/i }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(getUserMediaMock).toHaveBeenCalledTimes(2);
    act(() => {
      createdAudioContexts[1].emitAudioFrame(0.3);
    });
    fireEvent.click(screen.getByRole('button', { name: /^Mute$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Selesai$/i }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(40000);
    });

    expect(onCloseSpy).toHaveBeenCalledTimes(1);
    expect(createdStreams[1].tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onSendSpy).not.toHaveBeenCalled();
    expect(getUserMediaMock).toHaveBeenCalledTimes(2);
  });
});
