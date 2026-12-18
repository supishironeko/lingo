import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { BantuSusunPanel } from '../src/components/BantuSusunPanel';
import { VoiceWavRecorder } from '../src/services/speech';
import { STORAGE_KEY } from '../src/services/storage';
import type { LingoAppState } from '../src/types/lingo';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function readStoredState(): LingoAppState | null {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw ? (JSON.parse(raw) as LingoAppState) : null;
}

function setDocumentVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

function findParagraphMatching(pattern: RegExp) {
  return screen.findByText(
    (_, el) => el?.tagName === 'P' && pattern.test(el.textContent ?? ''),
  );
}

describe('LINGO chat & voice recovery, rollback, status polling, and toast integrity', () => {
  beforeEach(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    vi.restoreAllMocks();
    setDocumentVisibility('visible');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    setDocumentVisibility('visible');
  });

  it('rolls back userMsg, avoids XP/mission/history pollution, restores draft, and emits no unhandled rejection on POST /api/chat failure', async () => {
    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    const firstChat = createDeferred<Response>();
    const chatBodies: Array<{ text: string; history: Array<{ role: string; content: string }> }> =
      [];

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/status')) {
        return Promise.resolve(
          mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'qwen-local' }),
        );
      }
      if (url.endsWith('/api/chat')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        chatBodies.push({ text: body.text, history: body.history });
        if (chatBodies.length === 1) {
          return firstChat.promise;
        }
        return Promise.resolve(
          mockJsonResponse({
            reply: 'Great retry! Your English looks clear.',
            hint: 'Lanjutkan dengan contoh kegiatan hari ini.',
          }),
        );
      }
      return Promise.resolve(mockJsonResponse({ error: 'Not found' }, 404));
    });

    try {
      render(<App />);

      await waitFor(() => {
        expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);
      });

      const draftBox = screen.getByPlaceholderText(
        /Tulis balasanmu di sini/i,
      ) as HTMLTextAreaElement;
      fireEvent.change(draftBox, { target: { value: 'My failed draft' } });
      fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));

      // Optimistic UX: user message bubble visible while request is in-flight & draft cleared
      expect(await screen.findByText('My failed draft', { selector: 'p' })).toBeInTheDocument();
      expect(draftBox.value).toBe('');
      expect(screen.getByText(/Lino sedang menyusun balasan/i)).toBeInTheDocument();

      // Simulate server 500 failure
      await act(async () => {
        firstChat.resolve(mockJsonResponse({ error: 'Server lokal sibuk' }, 500));
        await Promise.resolve();
      });

      // Error banner appears, optimistic message bubble rolled back, draft restored, zero XP/missions
      expect(await screen.findByRole('alert')).toHaveTextContent(/Server lokal sibuk/i);
      await waitFor(() => {
        expect(draftBox.value).toBe('My failed draft');
      });
      expect(screen.queryByText('My failed draft', { selector: 'p' })).not.toBeInTheDocument();

      const storedAfterFail = readStoredState();
      expect(storedAfterFail?.progress.totalXp).toBe(0);
      expect(storedAfterFail?.progress.totalMessagesSent).toBe(0);
      expect(storedAfterFail?.progress.xpEvents).toHaveLength(0);
      expect(
        storedAfterFail?.sessions[0].messages.some((m) => m.content === 'My failed draft'),
      ).toBe(false);

      // Retry sending the restored draft -> verify failed turn did NOT pollute history & XP toast appears
      fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));

      expect(
        await findParagraphMatching(/Great retry! Your English looks clear/i),
      ).toBeInTheDocument();

      expect(chatBodies).toHaveLength(2);
      expect(chatBodies[1].history.some((h) => h.content === 'My failed draft')).toBe(false);

      const storedAfterSuccess = readStoredState();
      expect(storedAfterSuccess?.progress.totalXp).toBe(10);
      expect(storedAfterSuccess?.progress.totalMessagesSent).toBe(1);

      // XP toast actually displays (previously lost because assigned inside setState updater)
      expect(await screen.findByRole('status')).toHaveTextContent(/\+10 XP tercatat/i);

      await new Promise((r) => setTimeout(r, 30));
      expect(unhandledRejections).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  }, 15000);

  it('does not overwrite newly typed draft on failure and does not leak draft across new session', async () => {
    const req1 = createDeferred<Response>();
    const req2 = createDeferred<Response>();
    const capturedSignals: AbortSignal[] = [];
    let chatCall = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/status')) {
        return Promise.resolve(
          mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'qwen-local' }),
        );
      }
      if (url.endsWith('/api/chat')) {
        chatCall += 1;
        if (init?.signal) capturedSignals.push(init.signal);
        return chatCall === 1 ? req1.promise : req2.promise;
      }
      return Promise.resolve(mockJsonResponse({}, 404));
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);
    });

    const draftBox = screen.getByPlaceholderText(
      /Tulis balasanmu di sini/i,
    ) as HTMLTextAreaElement;

    // 1) User types new message while first request is still in-flight -> failure must not overwrite it
    fireEvent.change(draftBox, { target: { value: 'First failing text' } });
    fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));
    expect(await screen.findByText('First failing text', { selector: 'p' })).toBeInTheDocument();

    fireEvent.change(draftBox, { target: { value: 'Fresh replacement draft' } });
    expect(draftBox.value).toBe('Fresh replacement draft');

    await act(async () => {
      req1.resolve(mockJsonResponse({ error: 'Timeout AI' }, 500));
      await Promise.resolve();
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/Timeout AI/i);
    expect(draftBox.value).toBe('Fresh replacement draft');
    expect(screen.queryByText('First failing text', { selector: 'p' })).not.toBeInTheDocument();

    // 2) Send second request, then start a New Chat before it finishes -> must abort & not leak draft
    fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));
    expect(
      await screen.findByText('Fresh replacement draft', { selector: 'p' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mulai obrolan baru/i }));
    expect(capturedSignals[1]?.aborted).toBe(true);

    await act(async () => {
      req2.reject(new DOMException('Aborted', 'AbortError'));
      await Promise.resolve();
    });

    expect(draftBox.value).toBe('');
    const stored = readStoredState();
    for (const ses of stored?.sessions ?? []) {
      expect(ses.messages.some((m) => m.role === 'user')).toBe(false);
    }
  }, 15000);

  it('clears old draft and closes BantuSusunPanel on new session and full data reset, and shows XP toast for Bantu Susun & saved word', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/status')) {
        return Promise.resolve(
          mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'qwen-local' }),
        );
      }
      if (url.endsWith('/api/chat')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.mode === 'help') {
          return Promise.resolve(
            mockJsonResponse({
              options: ['Could I have an iced latte?', 'I would like an iced latte, please.'],
              pattern: 'Could I have + [minuman]?',
            }),
          );
        }
      }
      return Promise.resolve(mockJsonResponse({}, 404));
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);
    });

    const draftBox = screen.getByPlaceholderText(
      /Tulis balasanmu di sini/i,
    ) as HTMLTextAreaElement;
    fireEvent.change(draftBox, { target: { value: 'Unsent draft before new chat' } });

    // Open Bantu Susun and generate options -> verify XP toast displays
    fireEvent.click(screen.getByRole('button', { name: /Bantu Susun/i }));
    expect(
      screen.getByRole('region', { name: /Bantu susun kalimat bahasa Inggris/i }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Saya mau bilang besok/i), {
      target: { value: 'Saya mau pesan kopi susu dingin' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Buat 2 Opsi/i }));
    expect(await screen.findByText(/Could I have an iced latte/i)).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Bantu Susun siap dipakai|Misi selesai/i,
    );

    // Click New Chat -> draft must be cleared AND BantuSusunPanel closed
    fireEvent.click(screen.getByRole('button', { name: /Mulai obrolan baru/i }));
    expect(draftBox.value).toBe('');
    expect(
      screen.queryByRole('region', { name: /Bantu susun kalimat bahasa Inggris/i }),
    ).not.toBeInTheDocument();

    // Tap word "practice" and save -> verify Save Word XP toast displays
    const practiceWordBtn = screen.getAllByRole('button', { name: /practice/i })[0];
    fireEvent.click(practiceWordBtn);
    expect(await screen.findByRole('dialog', { name: /Arti kata practice/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Simpan ke Kosakata/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Kata "practice" disimpan \(\+5 XP\)/i);
    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/i }));

    // Re-open Bantu Susun -> must start clean without previous result
    fireEvent.click(screen.getByRole('button', { name: /Bantu Susun/i }));
    expect(screen.queryByText(/Could I have an iced latte/i)).not.toBeInTheDocument();
    fireEvent.change(draftBox, { target: { value: 'Draft before reset' } });

    // Reset all data via Settings -> returns to clean chat with empty draft & closed BantuSusunPanel
    fireEvent.click(screen.getAllByRole('button', { name: /Pengaturan|Atur/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Hapus Semua Data/i }));
    fireEvent.click(screen.getByRole('button', { name: /Ya, Hapus Semua/i }));

    const resetDraftBox = (await screen.findByPlaceholderText(
      /Tulis balasanmu di sini/i,
    )) as HTMLTextAreaElement;
    expect(resetDraftBox.value).toBe('');
    expect(
      screen.queryByRole('region', { name: /Bantu susun kalimat bahasa Inggris/i }),
    ).not.toBeInTheDocument();
  }, 15000);

  it('aborts in-flight voice send when voice modal closes without cancelling a valid in-flight text send', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      value: vi.fn(),
    });

    vi.spyOn(VoiceWavRecorder.prototype, 'start').mockResolvedValue(undefined);
    vi.spyOn(VoiceWavRecorder.prototype, 'getActive').mockReturnValue(true);
    vi.spyOn(VoiceWavRecorder.prototype, 'stopAndEncode').mockReturnValue({
      wavBuffer: new ArrayBuffer(128),
      durationMs: 1200,
    });
    vi.spyOn(VoiceWavRecorder.prototype, 'dispose').mockImplementation(() => {});

    const voiceChat = createDeferred<Response>();
    const textChat = createDeferred<Response>();
    let voiceSignal: AbortSignal | undefined;
    let textSignal: AbortSignal | undefined;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/status')) {
        return Promise.resolve(
          mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'qwen-local' }),
        );
      }
      if (url.endsWith('/api/stt')) {
        return Promise.resolve(mockJsonResponse({ text: 'Hello from voice modal' }));
      }
      if (url.endsWith('/api/chat')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.text === 'Hello from voice modal') {
          voiceSignal = init?.signal ?? undefined;
          return voiceChat.promise;
        }
        if (body.text === 'Valid in-flight text message') {
          textSignal = init?.signal ?? undefined;
          return textChat.promise;
        }
      }
      return Promise.resolve(mockJsonResponse({}, 404));
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);
    });

    // Part A: Voice send aborted when voice modal closes -> rolled back, zero XP
    fireEvent.click(screen.getByRole('button', { name: /^Suara$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Tekan & Bicara/i }));
    await screen.findByRole('button', { name: /Selesai Rekam/i });
    fireEvent.click(screen.getByRole('button', { name: /Selesai Rekam/i }));
    await screen.findByDisplayValue('Hello from voice modal');
    fireEvent.click(screen.getByRole('button', { name: /Kirim ke Lino/i }));

    await waitFor(() => {
      expect(voiceSignal).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Selesai$/i }));
    expect(voiceSignal?.aborted).toBe(true);

    await act(async () => {
      voiceChat.reject(new DOMException('Aborted', 'AbortError'));
      await Promise.resolve();
    });

    expect(
      screen.queryByText('Hello from voice modal', { selector: 'p' }),
    ).not.toBeInTheDocument();
    expect(readStoredState()?.progress.totalXp).toBe(0);

    // Part B: Valid text send must NOT be cancelled when voice modal is opened & closed
    const draftBox = screen.getByPlaceholderText(/Tulis balasanmu di sini/i);
    fireEvent.change(draftBox, { target: { value: 'Valid in-flight text message' } });
    fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));

    await waitFor(() => {
      expect(textSignal).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Suara$/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Selesai$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    expect(textSignal?.aborted).toBe(false);

    await act(async () => {
      textChat.resolve(
        mockJsonResponse({
          reply: 'Your text message arrived safely!',
          hint: 'Mantap!',
        }),
      );
      await Promise.resolve();
    });

    expect(
      await findParagraphMatching(/Your text message arrived safely/i),
    ).toBeInTheDocument();
    expect(readStoredState()?.progress.totalXp).toBe(10);
  }, 15000);

  it('prevents stale finally from an older aborted request from clearing sending state of a newer request', async () => {
    const req1 = createDeferred<Response>();
    const req2 = createDeferred<Response>();
    let chatCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/status')) {
        return Promise.resolve(
          mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'qwen-local' }),
        );
      }
      if (url.endsWith('/api/chat')) {
        chatCalls += 1;
        // Intentionally ignore signal so req1 settles AFTER req2 has started
        return chatCalls === 1 ? req1.promise : req2.promise;
      }
      return Promise.resolve(mockJsonResponse({}, 404));
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);
    });

    const draftBox = screen.getByPlaceholderText(/Tulis balasanmu di sini/i);
    fireEvent.change(draftBox, { target: { value: 'Request one' } });
    fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));
    expect(await screen.findByText('Request one', { selector: 'p' })).toBeInTheDocument();

    // Start new session (aborts req1 synchronously) and immediately send req2 before req1 settles
    fireEvent.click(screen.getByRole('button', { name: /Mulai obrolan baru/i }));
    fireEvent.change(draftBox, { target: { value: 'Request two' } });
    fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));
    expect(await screen.findByText('Request two', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText(/Lino sedang menyusun balasan/i)).toBeInTheDocument();

    // Now settle req1 late -> its finally MUST NOT clear req2's sending indicator
    await act(async () => {
      req1.reject(new DOMException('Aborted late', 'AbortError'));
      await Promise.resolve();
    });

    expect(screen.getByText(/Lino sedang menyusun balasan/i)).toBeInTheDocument();

    // Now resolve req2 -> finishes cleanly
    await act(async () => {
      req2.resolve(mockJsonResponse({ reply: 'Reply for request two!' }));
      await Promise.resolve();
    });

    expect(await findParagraphMatching(/Reply for request two/i)).toBeInTheDocument();
    expect(screen.queryByText(/Lino sedang menyusun balasan/i)).not.toBeInTheDocument();
  }, 15000);

  it('blocks /api/chat and refuses silent guided fallback before initial engine status check finishes', async () => {
    const initialStatus = createDeferred<Response>();
    let chatCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/status')) {
        return initialStatus.promise;
      }
      if (url.endsWith('/api/chat')) {
        chatCalls += 1;
        return Promise.resolve(mockJsonResponse({ reply: 'Live AI reply after check!' }));
      }
      return Promise.resolve(mockJsonResponse({}, 404));
    });

    render(<App />);

    // Guided banner must NOT falsely appear while initial check is still pending
    expect(screen.queryByText(/Mode Latihan Terpandu aktif/i)).not.toBeInTheDocument();

    const draftBox = screen.getByPlaceholderText(
      /Tulis balasanmu di sini/i,
    ) as HTMLTextAreaElement;
    fireEvent.change(draftBox, { target: { value: 'Message while checking engine' } });
    fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));

    // Must not call /api/chat AND must not run guided script; draft preserved with clear notice
    expect(chatCalls).toBe(0);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Sedang memeriksa status mesin AI lokal/i,
    );
    expect(draftBox.value).toBe('Message while checking engine');
    expect(screen.queryByText(/What did you do earlier today/i)).not.toBeInTheDocument();
    expect(readStoredState()?.sessions[0].messages).toHaveLength(1);
    expect(readStoredState()?.progress.totalXp).toBe(0);

    // Resolve initial /api/status as ready -> waiting alert clears and user can send to live AI
    await act(async () => {
      initialStatus.resolve(
        mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'qwen-local' }),
      );
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Kirim pesan/i }));
    expect(chatCalls).toBe(1);
    expect(await findParagraphMatching(/Live AI reply after check/i)).toBeInTheDocument();
  }, 15000);

  it('auto-recovers engine status every 10s when visible, pauses when hidden, re-checks when active, avoids fetch races, and cleans up on unmount', async () => {
    vi.useFakeTimers();

    let statusCallCount = 0;
    const statusQueue: Array<() => Promise<Response>> = [
      () => Promise.resolve(mockJsonResponse({ llm: 'loading', stt: 'missing', model: '' })),
      () => Promise.resolve(mockJsonResponse({ llm: 'error', stt: 'missing', model: '' })),
    ];
    const slowPoll = createDeferred<Response>();

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/status')) {
        statusCallCount += 1;
        if (statusCallCount <= 2) {
          return statusQueue[statusCallCount - 1]();
        }
        if (statusCallCount === 3) {
          return slowPoll.promise;
        }
        return Promise.resolve(
          mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'qwen-recovered' }),
        );
      }
      return Promise.resolve(mockJsonResponse({}, 404));
    });

    const { unmount } = render(<App />);

    // Flush initial status check
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(statusCallCount).toBe(1);
    expect(screen.getByText(/Mode Latihan Terpandu aktif/i)).toBeInTheDocument();

    // Hide document -> advancing 25s must NOT poll while hidden
    act(() => {
      setDocumentVisibility('hidden');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(25_000);
    });
    expect(statusCallCount).toBe(1);

    // Return to visible -> immediate check fires (#2)
    await act(async () => {
      setDocumentVisibility('visible');
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(statusCallCount).toBe(2);

    // Advance 10s while visible -> poll #3 starts (slow)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(statusCallCount).toBe(3);

    // Trigger online event -> starts newer check #4 (ready) and aborts slow #3
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(statusCallCount).toBe(4);
    expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);

    // Even if slow #3 resolves late with 'missing', it must NOT overwrite newer 'ready'
    await act(async () => {
      slowPoll.resolve(mockJsonResponse({ llm: 'missing', stt: 'missing', model: '' }));
      await Promise.resolve();
    });
    expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Mode Latihan Terpandu aktif/i)).not.toBeInTheDocument();

    // Once fully ready, further timer ticks must NOT poll
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(statusCallCount).toBe(4);

    unmount();

    // Also verify unmount while still missing cleans up polling timer cleanly
    let offlinePolls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/status')) {
        offlinePolls += 1;
        return Promise.resolve(mockJsonResponse({ llm: 'missing', stt: 'missing', model: '' }));
      }
      return Promise.resolve(mockJsonResponse({}, 404));
    });

    const secondMount = render(<App />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(offlinePolls).toBe(1);
    secondMount.unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(25_000);
    });
    expect(offlinePolls).toBe(1);
  });

  it('aborts in-flight BantuSusunPanel request on unmount and does not fire onHelpSuccess', async () => {
    const pendingHelp = createDeferred<Response>();
    let helpSignal: AbortSignal | undefined;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/chat')) {
        helpSignal = init?.signal ?? undefined;
        return pendingHelp.promise;
      }
      return Promise.resolve(mockJsonResponse({}, 404));
    });

    const onHelpSuccess = vi.fn();
    const onInsertDraft = vi.fn();
    const onClose = vi.fn();

    const { unmount } = render(
      <BantuSusunPanel
        scenarioId="bebas"
        scenarioPrompt=""
        history={[]}
        profile={{ level: 'A2' }}
        usingGuidedMode={false}
        onInsertDraft={onInsertDraft}
        onHelpSuccess={onHelpSuccess}
        onClose={onClose}
      />,
    );

    const input = screen.getByPlaceholderText(/Saya mau bilang besok/i);
    fireEvent.change(input, { target: { value: 'Saya mau tanya jadwal rapat' } });
    fireEvent.click(screen.getByRole('button', { name: /Buat 2 Opsi/i }));

    await waitFor(() => {
      expect(helpSignal).toBeDefined();
    });
    expect(helpSignal?.aborted).toBe(false);

    // Unmount while request is still in-flight -> must abort and ignore late response
    unmount();
    expect(helpSignal?.aborted).toBe(true);

    await act(async () => {
      pendingHelp.resolve(
        mockJsonResponse({
          options: ['When is our meeting?', 'Could you confirm the meeting schedule?'],
          pattern: 'When is + [acara]?',
        }),
      );
      await Promise.resolve();
    });

    expect(onHelpSuccess).not.toHaveBeenCalled();
  });
});
