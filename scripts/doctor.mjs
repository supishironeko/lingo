import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CONFIG,
  DIST_DIR,
  LLM_MODEL,
  MODELS_DIR,
  SERVER_DIR,
  STT_MODEL,
  getLlmModelPath,
} from '../server/src/config.mjs';
import {
  loadUserTrustedTlsCredentials,
  selectLanBindTarget,
} from '../server/src/tls.mjs';

const args = new Set(process.argv.slice(2));
const verifyHash = args.has('--verify-hash');
const checkLive = args.has('--live');

const serverRequire = createRequire(path.join(SERVER_DIR, 'package.json'));

/**
 * Exact local files required for `onnx-community/whisper-tiny.en` with `dtype: 'q8'`.
 * Aligned identically with server/src/stt.mjs, scripts/setup.mjs, and tools/launcher-check.mjs.
 */
const REQUIRED_STT_Q8_FILES = Object.freeze([
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  path.join('onnx', 'encoder_model_quantized.onnx'),
  path.join('onnx', 'decoder_model_merged_quantized.onnx'),
]);

function ok(label, detail) {
  console.log(`[OK]   ${label}: ${detail}`);
}
function warn(label, detail) {
  console.log(`[WARN] ${label}: ${detail}`);
}
function fail(label, detail) {
  console.log(`[FAIL] ${label}: ${detail}`);
}

function formatGB(bytes) {
  return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
}

async function computeSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function checkPortAvailable(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', (err) => {
      resolve({ available: false, code: err.code });
    });
    tester.once('listening', () => {
      tester.close(() => resolve({ available: true }));
    });
    tester.listen(port, host);
  });
}

function checkWhisperQ8Files(sttDir) {
  if (!fs.existsSync(sttDir)) {
    return { complete: false, missing: [...REQUIRED_STT_Q8_FILES] };
  }
  const missing = [];
  for (const relFile of REQUIRED_STT_Q8_FILES) {
    const fullPath = path.join(sttDir, relFile);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size <= 0) {
        missing.push(relFile);
      }
    } catch {
      missing.push(relFile);
    }
  }
  return { complete: missing.length === 0, missing };
}

async function main() {
  console.log('=== LINGO · Pemeriksaan Kesehatan Mesin Lokal (Doctor) ===\n');
  let failures = 0;
  let warnings = 0;

  // 1. Node version
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor >= 22) {
    ok('Node.js', `v${process.versions.node} (${process.platform} ${process.arch})`);
  } else {
    warn('Node.js', `v${process.versions.node} (disarankan Node.js 22+)`);
    warnings++;
  }

  // 2. RAM & CPU
  const totalRam = os.totalmem();
  const freeRam = os.freemem();
  const cpuCount = os.cpus().length;
  if (totalRam < 6 * 1024 ** 3) {
    warn('Memori (RAM)', `Total ${formatGB(totalRam)}, bebas ${formatGB(freeRam)} (ketat untuk AI lokal)`);
    warnings++;
  } else {
    ok('Perangkat', `${cpuCount} thread CPU, RAM total ${formatGB(totalRam)}, bebas ${formatGB(freeRam)}`);
  }

  // 3. Server dependencies
  const serverNodeModules = path.join(SERVER_DIR, 'node_modules');
  if (fs.existsSync(serverNodeModules)) {
    ok('Dependensi server', 'server/node_modules terpasang');
  } else {
    fail('Dependensi server', 'server/node_modules tidak ditemukan. Jalankan: npm run setup');
    failures++;
  }

  // 4. node-llama-cpp runtime
  try {
    const nlcPath = serverRequire.resolve('node-llama-cpp');
    const nlc = await import(pathToFileURL(nlcPath).href);
    const llama = await nlc.getLlama({ gpu: false });
    const cores = llama.cpuMathCores;
    await llama.dispose();
    ok('Runtime LLM', `node-llama-cpp CPU siap (${cores} core, konfigurasi ${CONFIG.llmThreads} thread)`);
  } catch (err) {
    fail('Runtime LLM', `Gagal memuat node-llama-cpp: ${err?.message || err}`);
    failures++;
  }

  // 5. LLM GGUF model
  const llmPath = getLlmModelPath();
  if (!fs.existsSync(llmPath)) {
    fail('Model LLM', `Belum diunduh (${llmPath}). Jalankan: npm run setup`);
    failures++;
  } else {
    const stat = fs.statSync(llmPath);
    const isDefaultModel = !process.env.LINGO_MODEL_PATH?.trim();
    if (!stat.isFile() || stat.size <= 0) {
      fail('Model LLM', `Berkas model tidak valid (${llmPath}). Jalankan ulang: npm run setup`);
      failures++;
    } else if (isDefaultModel && stat.size !== LLM_MODEL.expectedBytes) {
      fail(
        'Model LLM',
        `Ukuran tidak cocok (${stat.size} vs ${LLM_MODEL.expectedBytes} byte). Jalankan ulang: npm run setup`
      );
      failures++;
    } else if (isDefaultModel && verifyHash) {
      const sha = await computeSha256(llmPath);
      if (sha === LLM_MODEL.expectedSha256) {
        ok('Model LLM', `${LLM_MODEL.id} (${(stat.size / (1024 * 1024)).toFixed(1)} MB, SHA-256 valid)`);
      } else {
        fail('Model LLM', `SHA-256 tidak cocok (${sha}). Jalankan ulang: npm run setup`);
        failures++;
      }
    } else {
      ok(
        'Model LLM',
        `${path.basename(llmPath)} (${(stat.size / (1024 * 1024)).toFixed(1)} MB)` +
          (isDefaultModel ? ' — pakai --verify-hash untuk cek SHA-256 penuh' : '')
      );
    }
  }

  // 6. Whisper ONNX STT q8 model (exact q8 quantized files check)
  const sttDir = STT_MODEL.localDir;
  const sttCheck = checkWhisperQ8Files(sttDir);
  if (sttCheck.complete) {
    ok('Model STT', `${STT_MODEL.id} (${STT_MODEL.dtype} ONNX CPU lokal) lengkap di ${sttDir}`);
  } else {
    fail(
      'Model STT',
      `Berkas ${STT_MODEL.id} (${STT_MODEL.dtype}) belum lengkap di ${MODELS_DIR} (kurang: ${sttCheck.missing.join(', ')}). Jalankan: npm run setup`
    );
    failures++;
  }

  // 7. Frontend dist/ build
  if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    ok('Build antarmuka', 'dist/index.html tersedia untuk mode produksi & LAN');
  } else {
    warn('Build antarmuka', 'dist/ belum ada (normal jika baru pakai npm run dev; jalankan npm run build untuk produksi/LAN)');
    warnings++;
  }

  // 8. Private LAN Wi-Fi detection & optional user TLS env check
  try {
    const lanTarget = selectLanBindTarget({
      requestedHost: process.env.LINGO_LAN_HOST?.trim() || null,
    });
    if (lanTarget.selectedEntry) {
      ok(
        'Antarmuka LAN',
        `Prioritas utama: ${lanTarget.selectedEntry.address} (${lanTarget.selectedEntry.name}) — default server tetap 127.0.0.1`
      );
    } else {
      warn(
        'Antarmuka LAN',
        'Tidak ada Wi-Fi/Ethernet fisik privat terdeteksi (adapter virtual/VPN seperti CloudflareWARP dilewati). Mode lokal 127.0.0.1 tetap siap.'
      );
      warnings++;
    }
  } catch (err) {
    fail('Antarmuka LAN', err?.message || String(err));
    failures++;
  }

  if (process.env.LINGO_TLS_CERT?.trim() || process.env.LINGO_TLS_KEY?.trim()) {
    try {
      const tlsCreds = loadUserTrustedTlsCredentials(process.env);
      ok(
        'Sertifikat TLS',
        `Sertifikat tepercaya pengguna valid (${tlsCreds.certPath}, berlaku hingga ${tlsCreds.validTo})`
      );
    } catch (err) {
      fail('Sertifikat TLS', err?.message || String(err));
      failures++;
    }
  }

  // A live check expects LINGO to own the port. Probe availability only before startup.
  if (checkLive) {
    try {
      const resp = await fetch(`http://127.0.0.1:${CONFIG.port}/api/status`, {
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (!data?.model || !data.llm || !data.stt) throw new Error('Respons status LINGO tidak dikenali');
      if (data.llm !== 'ready' || data.stt !== 'ready') {
        throw new Error(`mesin belum siap, llm=${data.llm}, stt=${data.stt}`);
      }
      ok('Server aktif', `/api/status -> llm=${data.llm}, stt=${data.stt}, model=${data.model}`);
    } catch (err) {
      fail('Server aktif', `Pemeriksaan http://127.0.0.1:${CONFIG.port}/api/status gagal (${err?.message || err})`);
      failures++;
    }
  } else {
    const portCheck = await checkPortAvailable(CONFIG.port, CONFIG.defaultHost);
    if (portCheck.available) {
      ok('Port server', `127.0.0.1:${CONFIG.port} tersedia`);
    } else {
      warn('Port server', `127.0.0.1:${CONFIG.port} sedang digunakan (${portCheck.code}). Jika LINGO sudah aktif, gunakan --live.`);
      warnings++;
    }
  }

  console.log('\n--- Ringkasan ---');
  if (failures === 0) {
    console.log(`Siap dipakai! (${warnings} peringatan)`);
    process.exit(0);
  } else {
    console.log(`Ditemukan ${failures} masalah utama dan ${warnings} peringatan.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[FAIL] Error doctor:', err?.message || err);
  process.exit(1);
});
