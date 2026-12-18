import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// Mock scrollIntoView for jsdom
if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = vi.fn();
}

// Mock speechSynthesis cleanly for unit/integration tests
class MockUtterance {
  text: string;
  lang = 'en-US';
  rate = 1;
  pitch = 1;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((ev: { error: string }) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

Object.defineProperty(window, 'SpeechSynthesisUtterance', {
  writable: true,
  value: MockUtterance,
});

Object.defineProperty(window, 'speechSynthesis', {
  writable: true,
  value: {
    speak: vi.fn((u: MockUtterance) => {
      u.onstart?.();
      setTimeout(() => u.onend?.(), 10);
    }),
    cancel: vi.fn(),
    getVoices: vi.fn(() => [
      {
        name: 'Google US English',
        lang: 'en-US',
        voiceURI: 'Google US English',
        localService: true,
        default: true,
      },
    ]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  },
});
