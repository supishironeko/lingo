/**
 * Pure PCM16 Mono 16 kHz RIFF WAV encoder.
 * Used to send local voice recordings to POST /api/stt as `audio/wav`.
 * Audio buffers are kept strictly in memory and never persisted.
 */

export const TARGET_SAMPLE_RATE = 16000;

/**
 * Downsamples or resamples Float32 mono PCM audio to 16 kHz using linear interpolation
 * with a lightweight box-filter average when downsampling to reduce aliasing.
 */
export function resampleTo16kHz(
  input: Float32Array,
  sourceSampleRate: number,
): Float32Array {
  if (input.length === 0) return new Float32Array(0);
  if (sourceSampleRate === TARGET_SAMPLE_RATE) {
    return new Float32Array(input);
  }

  const ratio = sourceSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);

  if (ratio > 1) {
    for (let i = 0; i < outputLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      if (end <= start) {
        output[i] = input[Math.min(start, input.length - 1)] ?? 0;
      } else {
        let sum = 0;
        for (let j = start; j < end; j++) {
          sum += input[j];
        }
        output[i] = sum / (end - start);
      }
    }
  } else {
    for (let i = 0; i < outputLength; i++) {
      const srcIndex = i * ratio;
      const lower = Math.floor(srcIndex);
      const upper = Math.min(input.length - 1, lower + 1);
      const frac = srcIndex - lower;
      output[i] = input[lower] * (1 - frac) + input[upper] * frac;
    }
  }

  return output;
}

/**
 * Mixes multiple Float32 chunks into one contiguous mono Float32Array.
 */
export function mergeFloat32Chunks(chunks: Float32Array[]): Float32Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/**
 * Computes Root Mean Square (RMS) energy of a Float32 audio frame in range [0, 1].
 */
export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}

function writeAsciiString(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encodes Float32 mono samples (at sourceSampleRate) into a standard
 * RIFF WAV PCM 16-bit signed little-endian, mono (1 ch), 16,000 Hz ArrayBuffer.
 */
export function encodePcm16Mono16kWav(
  samples: Float32Array,
  sourceSampleRate: number,
): ArrayBuffer {
  const resampled = resampleTo16kHz(samples, sourceSampleRate);
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataByteLength = resampled.length * bytesPerSample;
  const headerLength = 44;

  const buffer = new ArrayBuffer(headerLength + dataByteLength);
  const view = new DataView(buffer);

  // RIFF chunk descriptor
  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAsciiString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true); // Mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true); // 16000 Hz
  view.setUint32(28, TARGET_SAMPLE_RATE * numChannels * bytesPerSample, true); // ByteRate = 32000
  view.setUint16(32, numChannels * bytesPerSample, true); // BlockAlign = 2
  view.setUint16(34, bitsPerSample, true); // BitsPerSample = 16

  // data sub-chunk
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = headerLength;
  for (let i = 0; i < resampled.length; i++) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return buffer;
}
