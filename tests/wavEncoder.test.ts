import { describe, expect, it } from 'vitest';
import {
  computeRms,
  encodePcm16Mono16kWav,
  resampleTo16kHz,
  TARGET_SAMPLE_RATE,
} from '../src/services/wavEncoder';

function readAscii(view: DataView, start: number, len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(view.getUint8(start + i));
  }
  return out;
}

describe('wavEncoder (PCM16 mono 16 kHz)', () => {
  it('encodes valid RIFF WAV PCM16 mono 16kHz header from 48kHz input', () => {
    // 0.5 seconds at 48 kHz = 24,000 samples -> should resample to 8,000 samples at 16 kHz
    const input = new Float32Array(24000);
    for (let i = 0; i < input.length; i++) {
      input[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5;
    }

    const buffer = encodePcm16Mono16kWav(input, 48000);
    const view = new DataView(buffer);

    expect(readAscii(view, 0, 4)).toBe('RIFF');
    expect(readAscii(view, 8, 4)).toBe('WAVE');
    expect(readAscii(view, 12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16); // PCM fmt chunk
    expect(view.getUint16(20, true)).toBe(1); // PCM format
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(TARGET_SAMPLE_RATE); // 16000 Hz
    expect(view.getUint32(28, true)).toBe(32000); // ByteRate = 16000 * 1 * 2
    expect(view.getUint16(32, true)).toBe(2); // BlockAlign = 2
    expect(view.getUint16(34, true)).toBe(16); // BitsPerSample = 16
    expect(readAscii(view, 36, 4)).toBe('data');

    const dataBytes = view.getUint32(40, true);
    expect(dataBytes).toBe(8000 * 2);
    expect(buffer.byteLength).toBe(44 + dataBytes);
  });

  it('clamps out-of-range float samples safely to signed 16-bit bounds', () => {
    const samples = new Float32Array([-2.5, 0, 2.5]);
    const buffer = encodePcm16Mono16kWav(samples, 16000);
    const view = new DataView(buffer);

    expect(view.getInt16(44, true)).toBe(-32768);
    expect(view.getInt16(46, true)).toBe(0);
    expect(view.getInt16(48, true)).toBe(32767);
  });

  it('computes RMS accurately and preserves length when already 16kHz', () => {
    const silence = new Float32Array(160);
    expect(computeRms(silence)).toBe(0);

    const constant = new Float32Array(160).fill(0.5);
    expect(computeRms(constant)).toBeCloseTo(0.5, 4);
    expect(resampleTo16kHz(constant, 16000).length).toBe(160);
  });
});
