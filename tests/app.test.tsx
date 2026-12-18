import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { STORAGE_KEY } from '../src/services/storage';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function findParagraphMatching(pattern: RegExp) {
  return screen.findByText(
    (_, el) => el?.tagName === 'P' && pattern.test(el.textContent ?? ''),
  );
}

describe('LINGO App end-to-end UI flows', () => {
  beforeEach(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it(
    'enters chat immediately without blocking onboarding modal and handles AI chat + correction + Bantu Susun',
    async () => {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/status')) {
          return mockJsonResponse({
            llm: 'ready',
            stt: 'ready',
            model: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
          });
        }
        if (url.endsWith('/api/chat')) {
          const body = JSON.parse(String(init?.body ?? '{}'));
          if (body.mode === 'help') {
            return mockJsonResponse({
              options: [
                'Sorry I am late because of heavy rain.',
                'I apologize for being late; it rained heavily.',
              ],
              pattern: 'Sorry I am late + because of + [alasan].',
            });
          }
          if (body.mode === 'chat') {
            // Verify API contract: history should NOT duplicate latest text
            expect(body.text).toBe('Yesterday I go to office late');
            expect(body.history.length).toBeGreaterThanOrEqual(1);
            expect(body.history.some((h: { content: string }) => h.content === body.text)).toBe(
              false,
            );
            return mockJsonResponse({
              reply: 'Oh no, traffic must have been tough! What happened on your way?',
              hint: 'Ceritakan penyebab telatnya pakai "because..."',
              correction: {
                wrong: 'Yesterday I go to office late',
                right: 'Yesterday I went to the office late',
                why: 'Gunakan bentuk lampau "went" untuk kejadian kemarin (yesterday).',
              },
            });
          }
        }
        return mockJsonResponse({ error: 'Not found' }, 404);
      });

      const user = userEvent.setup({ delay: null });
      render(<App />);

      // Chat greeting is immediately visible (no blocking modal)
      expect(await findParagraphMatching(/How is your day going so far/i)).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/Tulis balasanmu di sini/i)).toBeInTheDocument();

      // Wait for AI status pill to report ready
      await waitFor(() => {
        expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0);
      });

      // Test Bantu Susun inserting into draft (without auto-sending)
      await user.click(screen.getByRole('button', { name: /Bantu Susun/i }));
      const ideaInput = screen.getByPlaceholderText(/Saya mau bilang besok/i);
      await user.type(ideaInput, 'Maaf saya telat karena hujan deras');
      await user.click(screen.getByRole('button', { name: /Buat 2 Opsi/i }));

      const optionBtn = await screen.findByText(/Sorry I am late because of heavy rain/i);
      await user.click(optionBtn);

      const draftBox = screen.getByPlaceholderText(
        /Tulis balasanmu di sini/i,
      ) as HTMLTextAreaElement;
      expect(draftBox.value).toBe('Sorry I am late because of heavy rain.');

      // Replace draft and send a real message to test Correction card + API history contract
      await user.clear(draftBox);
      await user.type(draftBox, 'Yesterday I go to office late');
      await user.click(screen.getByRole('button', { name: /Kirim pesan/i }));

      expect(
        await findParagraphMatching(/Oh no, traffic must have been tough/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/Koreksi Ringkas/i)).toBeInTheDocument();
      expect(screen.getByText(/Yesterday I went to the office late/i)).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalled();
    },
    15000,
  );

  it('uses the sentence that was tapped even if the same word appears later', async () => {
    const replies = ['Your bag is light.', 'Please turn on the light.'];
    const contexts: string[][] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/status')) {
        return mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'local-test' });
      }
      const body = JSON.parse(String(init?.body));
      if (body.mode === 'word') {
        contexts.push(body.history.map((turn: { content: string }) => turn.content));
        return mockJsonResponse({ word: body.text, meaning: 'ringan', example: 'My bag is light.' });
      }
      return mockJsonResponse({ reply: replies.shift(), correction: null });
    });
    const user = userEvent.setup({ delay: null });
    render(<App />);
    await waitFor(() => expect(screen.getAllByText(/AI Lokal Siap|AI Siap/i).length).toBeGreaterThan(0));
    const draft = screen.getByPlaceholderText(/Tulis balasanmu di sini/i);
    for (const text of ['Here is my bag.', 'It is dark here.']) {
      await user.type(draft, text);
      await user.click(screen.getByRole('button', { name: /Kirim pesan/i }));
      await findParagraphMatching(replies.length ? /bag is light/i : /turn on the light/i);
    }
    await user.click(screen.getAllByTitle(/Lihat arti "light"/i)[0]);
    await waitFor(() => expect(contexts[0]?.at(-1)).toBe('Your bag is light.'));
    expect(contexts[0]).not.toContain('Please turn on the light.');
  }, 15000);

  it(
    'activates honest Mode Latihan Terpandu when server is offline, saves tapped words, and runs Vocab Review',
    async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
      const user = userEvent.setup({ delay: null });

      render(<App />);

      // Honest Guided Mode banner appears
      expect(await screen.findByText(/Mode Latihan Terpandu aktif/i)).toBeInTheDocument();

      // Tap a starter chip -> fills draft -> send -> receives guided step 2
      await user.click(screen.getByRole('button', { name: /My day is pretty good/i }));
      await user.click(screen.getByRole('button', { name: /Kirim pesan/i }));

      expect(
        await findParagraphMatching(/What did you do earlier today/i),
      ).toBeInTheDocument();

      // Tap English word "practice" in greeting to open WordPopover & save to Kosakata
      const practiceWordBtn = screen.getAllByRole('button', { name: /practice/i })[0];
      await user.click(practiceWordBtn);

      expect(
        await screen.findByRole('dialog', { name: /Arti kata practice/i }),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Simpan ke Kosakata/i }));
      await user.click(screen.getByRole('button', { name: /^Tutup$/i }));

      // Navigate to Kosakata tab and confirm word is saved + run Flashcard Review
      await user.click(screen.getAllByRole('button', { name: /Kosakata|Kata/i })[0]);
      expect(await screen.findByText('practice')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Latihan Ulang/i }));
      await user.click(screen.getByRole('button', { name: /Tampilkan Arti & Contoh/i }));
      await user.click(screen.getByRole('button', { name: /Sudah Ingat/i }));
      expect(await screen.findByText(/Latihan ulang selesai/i)).toBeInTheDocument();
    },
    15000,
  );

  it(
    'lists all 8 required roleplay scenarios, isolates new chat history, and handles Voice Call permission denial gracefully',
    async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/status')) {
          return mockJsonResponse({ llm: 'ready', stt: 'ready', model: 'local-test' });
        }
        return mockJsonResponse({ error: 'unexpected' }, 500);
      });

      const getUserMediaMock = vi.fn().mockRejectedValue(
        new DOMException('Permission denied', 'NotAllowedError'),
      );
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: getUserMediaMock },
      });
      Object.defineProperty(window, 'AudioContext', {
        configurable: true,
        value: vi.fn(),
      });

      const user = userEvent.setup({ delay: null });
      render(<App />);

      // Open Scenarios tab and verify all 8 roleplay scenarios exist
      await user.click(screen.getAllByRole('button', { name: /Skenario/i })[0]);
      const requiredTitles = [
        'Memesan di Kafe',
        'Wawancara Kerja',
        'Di Bandara',
        'Periksa ke Dokter',
        'Perkenalan Teman Baru',
        'Menelepon & Buat Janji',
        'Berbelanja di Toko',
        'Update Kerja di Kantor',
      ];
      for (const title of requiredTitles) {
        expect(screen.getByText(title)).toBeInTheDocument();
      }

      // Start Kafe scenario (fresh session)
      await user.click(screen.getByRole('button', { name: /Mulai Sesi Kafe/i }));
      expect(await findParagraphMatching(/Welcome to Lino Coffee/i)).toBeInTheDocument();

      // Open Voice Call modal (mic must NOT be requested before user clicks record)
      await user.click(screen.getByRole('button', { name: /^Suara$/i }));
      expect(getUserMediaMock).not.toHaveBeenCalled();

      // Trigger recording -> permission denied -> honest Indonesian message + text fallback
      await user.click(screen.getByRole('button', { name: /Tekan & Bicara/i }));
      expect(await screen.findByText(/Izin mikrofon ditolak/i)).toBeInTheDocument();

      // End call cleanly
      await user.click(screen.getByRole('button', { name: /Selesai/i }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Check History preserves both sessions and Settings can wipe all data cleanly
      await user.click(screen.getAllByRole('button', { name: /Riwayat/i })[0]);
      expect(screen.getByText('Memesan di Kafe')).toBeInTheDocument();
      expect(screen.getByText('Obrolan Bebas')).toBeInTheDocument();

      await user.click(screen.getAllByRole('button', { name: /Pengaturan|Atur/i })[0]);
      await user.click(screen.getByRole('button', { name: /Hapus Semua Data/i }));
      await user.click(screen.getByRole('button', { name: /Ya, Hapus Semua/i }));
      expect(await findParagraphMatching(/How is your day going so far/i)).toBeInTheDocument();
    },
    15000,
  );
});
