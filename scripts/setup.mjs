import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import {
  LLM_MODEL,
  MODELS_DIR,
  SERVER_DIR,
  STT_MODEL,
  getLlmModelPath,
} from '../server/src/config.mjs';

const serverRequire = createRequire(path.join(SERVER_DIR, 'package.json'));

/**
 * Exact local files required for `onnx-community/whisper-tiny.en` with `dtype: 'q8'`.
 * Aligned identically with server/src/stt.mjs, scripts/doctor.mjs, and tools/launcher-check.mjs.
 */
export const REQUIRED_STT_Q8_FILES = Object.freeze([
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  path.join('onnx', 'encoder_model_quantized.onnx'),
  path.join('onnx', 'decoder_model_merged_quantized.onnx'),
]);

async function importFromServer(pkgName) {
  const resolved = serverRequire.resolve(pkgName);
  return import(pathToFileURL(resolved).href);
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function computeSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export function checkLocalWhisperQ8Files(dir = STT_MODEL.localDir) {
  if (!fs.existsSync(dir)) {
    return { complete: false, missing: [...REQUIRED_STT_Q8_FILES] };
  }
  const missing = [];
  for (const relFile of REQUIRED_STT_Q8_FILES) {
    const fullPath = path.join(dir, relFile);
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

export async function downloadFileWithResume({
  url,
  destPath,
  expectedBytes,
  expectedSha256,
  label,
  fetchImpl = fetch,
}) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const partPath = `${destPath}.part`;

  if (fs.existsSync(destPath)) {
    const stat = fs.statSync(destPath);
    if (stat.isFile() && stat.size === expectedBytes) {
      console.log(`[LLM] Model sudah ada (${formatMB(stat.size)}). Memverifikasi SHA-256...`);
      const sha = await computeSha256(destPath);
      if (sha === expectedSha256) {
        console.log(`[LLM] OK: ${label} terverifikasi (SHA-256 cocok). Lewati unduhan.`);
        return { skipped: true, sha256: sha, bytes: stat.size };
      }
      console.warn('[LLM] Hash tidak cocok pada berkas lama. Mengunduh ulang...');
      fs.unlinkSync(destPath);
    } else {
      console.warn(
        `[LLM] Ukuran berkas tidak cocok (${stat.size} vs ${expectedBytes}). Mengunduh ulang...`
      );
      fs.unlinkSync(destPath);
    }
  }

  let existingBytes = 0;
  if (fs.existsSync(partPath)) {
    const partStat = fs.statSync(partPath);
    existingBytes = partStat.isFile() ? partStat.size : 0;

    if (existingBytes === expectedBytes) {
      console.log(
        `[LLM] Berkas sementara (.part) sudah lengkap (${formatMB(existingBytes)}). Memverifikasi SHA-256 sebelum mengunduh ulang...`
      );
      const partSha = await computeSha256(partPath);
      if (partSha === expectedSha256) {
        fs.renameSync(partPath, destPath);
        console.log(
          `[LLM] OK: ${label} dipulihkan dari berkas .part yang sudah lengkap dan terverifikasi (tanpa unduh ulang).`
        );
        return {
          skipped: true,
          recoveredFromPart: true,
          sha256: partSha,
          bytes: existingBytes,
        };
      }
      console.warn('[LLM] SHA-256 berkas .part tidak cocok. Menghapus .part dan mengunduh ulang...');
      fs.unlinkSync(partPath);
      existingBytes = 0;
    } else if (existingBytes > expectedBytes) {
      console.warn(
        `[LLM] Ukuran berkas .part melebihi ukuran yang diharapkan (${existingBytes} > ${expectedBytes}). Memulai ulang unduhan...`
      );
      fs.unlinkSync(partPath);
      existingBytes = 0;
    }
  }

  const headers = { 'User-Agent': 'LINGO-Local-Setup/1.0' };
  if (existingBytes > 0) {
    headers.Range = `bytes=${existingBytes}-`;
    console.log(`[LLM] Melanjutkan unduhan ${label} dari ${formatMB(existingBytes)}...`);
  } else {
    console.log(`[LLM] Mengunduh ${label} (${formatMB(expectedBytes)})...`);
  }

  const response = await fetchImpl(url, { headers, redirect: 'follow' });

  let resumeMode = false;
  if (response.status === 206 && existingBytes > 0) {
    resumeMode = true;
  } else if (response.status === 200) {
    existingBytes = 0;
    resumeMode = false;
  } else {
    throw new Error(`Gagal mengunduh model LLM (HTTP ${response.status} ${response.statusText}).`);
  }

  if (!response.body) {
    throw new Error('Respons unduhan tidak memiliki stream body.');
  }

  const writeStream = fs.createWriteStream(partPath, {
    flags: resumeMode ? 'a' : 'w',
  });

  let downloaded = existingBytes;
  let lastLoggedPercent = -1;
  let lastLogTime = Date.now();

  const nodeReadable = Readable.fromWeb(response.body);

  await new Promise((resolve, reject) => {
    nodeReadable.on('data', (chunk) => {
      downloaded += chunk.length;
      const pct = Math.min(100, Math.floor((downloaded / expectedBytes) * 100));
      const now = Date.now();
      if (pct >= lastLoggedPercent + 5 || now - lastLogTime >= 4000) {
        lastLoggedPercent = pct;
        lastLogTime = now;
        console.log(
          `[LLM] Progres: ${pct}% (${formatMB(downloaded)} / ${formatMB(expectedBytes)})`
        );
      }
    });
    nodeReadable.on('error', reject);
    writeStream.on('error', reject);
    writeStream.on('finish', resolve);
    nodeReadable.pipe(writeStream);
  });

  const finalStat = fs.statSync(partPath);
  if (finalStat.size !== expectedBytes) {
    throw new Error(
      `Ukuran berkas unduhan tidak sesuai: ${finalStat.size} byte (diharapkan ${expectedBytes} byte). Jalankan ulang npm run setup untuk melanjutkan.`
    );
  }

  console.log('[LLM] Unduhan selesai. Memverifikasi SHA-256...');
  const sha = await computeSha256(partPath);
  if (sha !== expectedSha256) {
    fs.unlinkSync(partPath);
    throw new Error(
      `SHA-256 tidak cocok! Diterima ${sha}, diharapkan ${expectedSha256}. Berkas sementara dihapus.`
    );
  }

  fs.renameSync(partPath, destPath);
  console.log(`[LLM] OK: ${label} tersimpan dan terverifikasi.`);
  return { skipped: false, sha256: sha, bytes: finalStat.size };
}

async function setupWhisper() {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  const tf = await importFromServer('@huggingface/transformers');

  const checkBefore = checkLocalWhisperQ8Files();
  const alreadyExists = checkBefore.complete;
  tf.env.allowLocalModels = true;
  tf.env.localModelPath = MODELS_DIR;
  tf.env.cacheDir = MODELS_DIR;
  tf.env.useFSCache = true;
  tf.env.allowRemoteModels = !alreadyExists;

  if (alreadyExists) {
    console.log(
      `[STT] Berkas ${STT_MODEL.id} (${STT_MODEL.dtype}) sudah lengkap secara lokal. Memverifikasi muat offline tanpa unduh ulang...`
    );
  } else {
    console.log(
      `[STT] Mengunduh model suara lokal ${STT_MODEL.id} (${STT_MODEL.dtype}, ONNX CPU)...`
    );
  }

  const lastPct = new Map();
  const transcriber = await tf.pipeline('automatic-speech-recognition', STT_MODEL.id, {
    dtype: STT_MODEL.dtype,
    device: 'cpu',
    cache_dir: MODELS_DIR,
    local_files_only: alreadyExists,
    progress_callback: (info) => {
      if (info?.status === 'progress' && info?.file && typeof info?.progress === 'number') {
        const pct = Math.floor(info.progress);
        const prev = lastPct.get(info.file) ?? -10;
        if (pct >= prev + 20 || pct === 100) {
          lastPct.set(info.file, pct);
          console.log(`[STT] ${info.file}: ${pct}%`);
        }
      }
    },
  });

  if (typeof transcriber.dispose === 'function') {
    await transcriber.dispose();
  }

  const checkAfter = checkLocalWhisperQ8Files();
  if (!checkAfter.complete) {
    throw new Error(
      `Model STT selesai dimuat tetapi berkas q8 lokal belum lengkap di ${STT_MODEL.localDir} (kurang: ${checkAfter.missing.join(', ')}).`
    );
  }

  console.log(`[STT] OK: ${STT_MODEL.id} (${STT_MODEL.dtype}) siap dipakai secara lokal (offline).`);
  return { skipped: alreadyExists };
}

async function verifyLlamaRuntime() {
  console.log('[Runtime] Memeriksa binary CPU node-llama-cpp...');
  const nlc = await importFromServer('node-llama-cpp');
  const llama = await nlc.getLlama({ gpu: false });
  const cores = llama.cpuMathCores;
  await llama.dispose();
  console.log(`[Runtime] OK: node-llama-cpp CPU aktif (${cores} core matematika terdeteksi).`);
}

async function main() {
  console.log('=== LINGO · Pemasangan Mesin AI & Suara Lokal ===');
  console.log(`Direktori model lokal: ${MODELS_DIR}`);
  console.log('Semua berkas disimpan lokal di dalam proyek (tanpa instalasi global).\n');

  await verifyLlamaRuntime();

  const llmPath = getLlmModelPath();
  if (process.env.LINGO_MODEL_PATH?.trim()) {
    if (!fs.existsSync(llmPath)) {
      throw new Error(`LINGO_MODEL_PATH tidak ditemukan: ${llmPath}`);
    }
    console.log(`[LLM] Menggunakan model kustom dari LINGO_MODEL_PATH: ${llmPath}`);
  } else {
    await downloadFileWithResume({
      url: LLM_MODEL.url,
      destPath: llmPath,
      expectedBytes: LLM_MODEL.expectedBytes,
      expectedSha256: LLM_MODEL.expectedSha256,
      label: `${LLM_MODEL.id} (${LLM_MODEL.repo})`,
    });
  }

  await setupWhisper();

  console.log('\n=== Pemasangan LINGO selesai! ===');
  console.log('Langkah berikutnya:');
  console.log('  1. Periksa kesehatan instalasi : npm run doctor  (atau npm.cmd run doctor di PowerShell)');
  console.log('  2. Jalankan mode pengembangan  : npm run dev');
  console.log('  3. Atau bangun & jalankan lokal: npm run build lalu npm start');
  console.log('  4. Akses privat dari HP (LAN)  : npm run lan  (lihat README.md untuk HTTPS tepercaya / USB Android)');
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isMainModule) {
  main().catch((err) => {
    console.error('\n[GAGAL] Pemasangan belum selesai:', err?.message || err);
    process.exit(1);
  });
}
