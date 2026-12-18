import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

// Keep constants aligned with server/src/config.mjs and server/src/stt.mjs without importing server deps
const DEFAULT_PORT = Number(process.env.PORT || 8787);
const DEFAULT_LLM_FILENAME = 'Qwen3-1.7B-Q4_K_M.gguf';
const DEFAULT_LLM_EXPECTED_BYTES = 1107409472;

const REQUIRED_STT_Q8_FILES = Object.freeze([
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  path.join('onnx', 'encoder_model_quantized.onnx'),
  path.join('onnx', 'decoder_model_merged_quantized.onnx'),
]);

const VIRTUAL_IFACE_KEYWORDS = [
  'vethernet',
  'wsl',
  'docker',
  'vmware',
  'virtualbox',
  'vbox',
  'hyper-v',
  'tailscale',
  'warp',
  'cloudflare',
  'wireguard',
  'zerotier',
  'vpn',
  'hamachi',
  'nord',
  'proton',
  'mullvad',
  'openvpn',
  'anyconnect',
  'loopback',
  'bluetooth',
  'npcap',
  'virtual',
  'pseudo',
  'teredo',
  'isatap',
  'tun',
  'tap',
];

const WIFI_IFACE_KEYWORDS = ['wi-fi', 'wifi', 'wlan', 'wireless', 'airport'];
const ETHERNET_IFACE_KEYWORDS = ['ethernet', 'eth', 'lan'];

function parseArgs(argv) {
  let mode = 'local';
  let dryRun = false;
  let customRoot = null;

  for (const arg of argv) {
    if (arg === '--dry-run' || arg === '--check') {
      dryRun = true;
    } else if (arg.startsWith('--mode=')) {
      const val = arg.slice('--mode='.length).trim().toLowerCase();
      if (val === 'lan' || val === 'hp') {
        mode = 'lan';
      } else if (val === 'local' || val === 'localhost') {
        mode = 'local';
      }
    } else if (arg === '--lan') {
      mode = 'lan';
    } else if (arg.startsWith('--root=')) {
      customRoot = path.resolve(arg.slice('--root='.length).trim());
    }
  }

  return { mode, dryRun, projectRoot: customRoot || PROJECT_ROOT };
}

function isPrivateIpv4(address) {
  const parts = String(address || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  return false;
}

function isLoopbackIp(address) {
  const ip = String(address || '').trim().toLowerCase();
  if (ip === '::1' || ip === 'localhost') return true;
  const parts = ip.split('.').map(Number);
  return (
    parts.length === 4 &&
    parts[0] === 127 &&
    parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  );
}

function getPrivateRangeRank(address) {
  if (address.startsWith('192.168.')) return 0;
  if (address.startsWith('10.')) return 1;
  return 2;
}

function classifyInterface(ifaceName, entry = {}) {
  const lower = String(ifaceName || '').toLowerCase();
  const tokens = lower.split(/[^a-z0-9-]+/).filter(Boolean);
  const mac = String(entry.mac || '').toLowerCase();
  const netmask = String(entry.netmask || '');

  const nameLooksVirtual = VIRTUAL_IFACE_KEYWORDS.some((kw) => {
    if (kw === 'tun' || kw === 'tap') {
      return tokens.includes(kw) || /^tun\d+$|^tap\d+$/.test(lower);
    }
    return lower.includes(kw);
  });

  const isTunnelLike = mac === '00:00:00:00:00:00' || netmask === '255.255.255.255';
  const virtual = nameLooksVirtual || isTunnelLike;

  let priority = 10;
  if (!virtual) {
    if (WIFI_IFACE_KEYWORDS.some((kw) => lower.includes(kw))) {
      priority = 0;
    } else if (ETHERNET_IFACE_KEYWORDS.some((kw) => lower.includes(kw))) {
      priority = 1;
    } else {
      priority = 2;
    }
  }

  return { virtual, priority };
}

function getPrivateLanIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const seen = new Set();
  const list = [];

  for (const [ifaceName, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && isPrivateIpv4(entry.address)) {
        const key = `${entry.address}|${ifaceName}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const { virtual, priority } = classifyInterface(ifaceName, entry);
        list.push({
          address: entry.address,
          name: ifaceName,
          virtual,
          priority,
        });
      }
    }
  }

  return list.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const rankDiff = getPrivateRangeRank(a.address) - getPrivateRangeRank(b.address);
    if (rankDiff !== 0) return rankDiff;
    return a.address.localeCompare(b.address);
  });
}

function canConnectPort(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (connected) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(connected);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function canBindExclusive(host, port) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', (err) => {
      resolve({ available: false, code: err?.code || 'ERR' });
    });
    tester.once('listening', () => {
      tester.close(() => resolve({ available: true }));
    });
    tester.listen({ port, host, exclusive: true });
  });
}

function probeLingoStatus(protocol, port, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const mod = protocol === 'https' ? https : http;
    const options = {
      hostname: '127.0.0.1',
      port,
      path: '/api/status',
      method: 'GET',
      timeout: timeoutMs,
      headers: { Accept: 'application/json' },
    };
    if (protocol === 'https') {
      // Localhost-only probe to detect if LINGO LAN mode is already active
      options.rejectUnauthorized = false;
    }

    const req = mod.request(options, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          const data = JSON.parse(text);
          if (
            res.statusCode === 200 &&
            typeof data?.llm === 'string' &&
            typeof data?.stt === 'string'
          ) {
            resolve({ isLingo: true, protocol, data });
            return;
          }
        } catch {
          // Not LINGO JSON
        }
        resolve({ isLingo: false, protocol });
      });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ isLingo: false, protocol });
    });
    req.on('error', () => {
      resolve({ isLingo: false, protocol });
    });
    req.end();
  });
}

async function detectPortCollision(port, mode, selectedLanIp) {
  const [connectV4, connectV6] = await Promise.all([
    canConnectPort('127.0.0.1', port),
    canConnectPort('::1', port),
  ]);

  let bindCheck = { available: true };
  if (!connectV4 && !connectV6) {
    bindCheck = await canBindExclusive('127.0.0.1', port);
    if (bindCheck.available && mode === 'lan' && selectedLanIp && !isLoopbackIp(selectedLanIp)) {
      bindCheck = await canBindExclusive(selectedLanIp, port);
    }
  }

  if (!connectV4 && !connectV6 && bindCheck.available) {
    return { busy: false };
  }

  const httpProbe = await probeLingoStatus('http', port);
  if (httpProbe.isLingo) {
    return { busy: true, kind: 'lingo-http', status: httpProbe.data };
  }

  const httpsProbe = await probeLingoStatus('https', port);
  if (httpsProbe.isLingo) {
    return { busy: true, kind: 'lingo-https', status: httpsProbe.data };
  }

  return { busy: true, kind: 'other', code: bindCheck.code || 'EADDRINUSE' };
}

function checkModels(projectRoot) {
  const modelsDir = path.join(projectRoot, 'server', 'models');
  const customPath = process.env.LINGO_MODEL_PATH?.trim();
  const llmPath = customPath
    ? path.resolve(customPath)
    : path.join(modelsDir, DEFAULT_LLM_FILENAME);

  let llmState = 'ready';
  let llmMessage = path.basename(llmPath);
  if (!fs.existsSync(llmPath)) {
    llmState = 'missing';
    llmMessage = `Berkas model LLM belum ditemukan (${llmPath}).`;
  } else {
    const stat = fs.statSync(llmPath);
    if (!stat.isFile() || stat.size <= 0) {
      llmState = 'incomplete';
      llmMessage = `Berkas model LLM tidak valid (${llmPath}).`;
    } else if (!customPath && stat.size !== DEFAULT_LLM_EXPECTED_BYTES) {
      llmState = 'incomplete';
      llmMessage = `Ukuran model LLM tidak sesuai (${stat.size} vs ${DEFAULT_LLM_EXPECTED_BYTES} byte).`;
    }
  }

  const sttDir = path.join(modelsDir, 'onnx-community', 'whisper-tiny.en');
  const missingSttFiles = [];
  for (const relFile of REQUIRED_STT_Q8_FILES) {
    const fullPath = path.join(sttDir, relFile);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size <= 0) {
        missingSttFiles.push(relFile);
      }
    } catch {
      missingSttFiles.push(relFile);
    }
  }

  const sttState = missingSttFiles.length === 0 ? 'ready' : 'missing';
  const sttMessage =
    sttState === 'ready'
      ? 'whisper-tiny.en q8 ONNX'
      : `Berkas model suara (STT q8) belum lengkap di ${sttDir} (kurang: ${missingSttFiles.join(', ')}).`;

  return { llmState, llmMessage, sttState, sttMessage };
}

async function main() {
  const { mode, dryRun, projectRoot } = parseArgs(process.argv.slice(2));
  const port = Number.isFinite(DEFAULT_PORT) && DEFAULT_PORT > 0 ? DEFAULT_PORT : 8787;
  const npmCommand = mode === 'lan' ? 'npm run lan' : 'npm start';

  const blockers = [];
  const warnings = [];

  // 1. Cek versi Node.js
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (Number.isNaN(nodeMajor) || nodeMajor < 20) {
    blockers.push({
      title: `Versi Node.js terlalu lama (v${process.versions.node})`,
      detail:
        'LINGO membutuhkan Node.js versi 22 atau lebih baru. Unduh versi 22 LTS dari https://nodejs.org lalu coba lagi.',
    });
  } else if (nodeMajor < 22) {
    warnings.push(
      `Node.js yang terpasang adalah v${process.versions.node}. Disarankan Node.js 22+ agar mesin lokal berjalan optimal.`
    );
  }

  // 2. Cek berkas proyek utama
  const rootPkgPath = path.join(projectRoot, 'package.json');
  const serverPkgPath = path.join(projectRoot, 'server', 'package.json');
  if (!fs.existsSync(rootPkgPath) || !fs.existsSync(serverPkgPath)) {
    blockers.push({
      title: 'Struktur folder proyek LINGO tidak lengkap',
      detail: `Pastikan file peluncur tetap berada di folder proyek LINGO (${projectRoot}).`,
    });
  }

  // 3. Cek dependensi server
  const serverNodeModules = path.join(projectRoot, 'server', 'node_modules');
  const requiredServerPkgs = ['node-llama-cpp', '@huggingface/transformers'];
  if (mode === 'lan') {
    requiredServerPkgs.push('selfsigned');
  }
  const missingServerPkgs = requiredServerPkgs.filter(
    (pkg) => !fs.existsSync(path.join(serverNodeModules, ...pkg.split('/')))
  );
  if (!fs.existsSync(serverNodeModules) || missingServerPkgs.length > 0) {
    blockers.push({
      title: 'Dependensi server belum terpasang lengkap',
      detail:
        'Folder server\\node_modules belum lengkap' +
        (missingServerPkgs.length > 0 ? ` (kurang: ${missingServerPkgs.join(', ')})` : '') +
        '. Jalankan "npm run setup" di folder proyek ini terlebih dahulu (memerlukan koneksi internet satu kali).',
    });
  }

  // 4. Cek build antarmuka produksi (dist/index.html)
  const distIndexPath = path.join(projectRoot, 'dist', 'index.html');
  const hasRootModules = fs.existsSync(path.join(projectRoot, 'node_modules'));
  if (!fs.existsSync(distIndexPath)) {
    const buildSteps = hasRootModules
      ? 'Jalankan "npm run build" di folder proyek ini terlebih dahulu.'
      : 'Jalankan "npm install" lalu "npm run build" di folder proyek ini terlebih dahulu.';
    blockers.push({
      title: 'Build hasil akhir aplikasi (folder dist) belum ada',
      detail:
        `Berkas dist\\index.html belum ditemukan, sehingga tampilan web LINGO belum siap disajikan oleh "${npmCommand}". ` +
        buildSteps +
        ' Peluncur ini sengaja tidak mengubah build atau mengunduh dependensi secara otomatis.',
    });
  }

  // 5. Cek konfigurasi LAN & TLS pengguna jika mode LAN
  const lanEntries = getPrivateLanIpv4Addresses();
  const physicalEntries = lanEntries.filter((e) => !e.virtual);
  const requestedLanHost = process.env.LINGO_LAN_HOST?.trim() || (mode === 'lan' ? process.env.HOST?.trim() : '');
  let selectedLanEntry = physicalEntries[0] || null;
  let selectedLanIp = selectedLanEntry ? selectedLanEntry.address : null;

  const tlsCertEnv = process.env.LINGO_TLS_CERT?.trim();
  const tlsKeyEnv = process.env.LINGO_TLS_KEY?.trim();
  const hasUserTls = Boolean(tlsCertEnv && tlsKeyEnv);

  if (mode === 'lan') {
    if (requestedLanHost) {
      if (requestedLanHost === '0.0.0.0' || requestedLanHost === '::') {
        blockers.push({
          title: 'LINGO_LAN_HOST/HOST tidak boleh 0.0.0.0',
          detail:
            'Demi privasi, pilih IP LAN privat spesifik (mis. 192.168.50.20) atau kosongkan agar LINGO otomatis memilih Wi-Fi lokal.',
        });
      } else if (!isPrivateIpv4(requestedLanHost) && !isLoopbackIp(requestedLanHost)) {
        blockers.push({
          title: `Alamat "${requestedLanHost}" bukan IP jaringan pribadi (LAN)`,
          detail: 'LINGO hanya mengizinkan IP LAN privat (RFC 1918) atau localhost.',
        });
      } else {
        selectedLanIp = requestedLanHost;
        selectedLanEntry =
          lanEntries.find((e) => e.address === requestedLanHost) || {
            address: requestedLanHost,
            name: 'pilihan pengguna',
            virtual: false,
          };
      }
    }

    if ((tlsCertEnv && !tlsKeyEnv) || (!tlsCertEnv && tlsKeyEnv)) {
      blockers.push({
        title: 'Konfigurasi LINGO_TLS_CERT / LINGO_TLS_KEY tidak lengkap',
        detail: 'Atur kedua variabel LINGO_TLS_CERT dan LINGO_TLS_KEY secara bersamaan.',
      });
    } else if (hasUserTls) {
      if (!fs.existsSync(path.resolve(tlsCertEnv))) {
        blockers.push({
          title: 'Berkas LINGO_TLS_CERT tidak ditemukan',
          detail: `Periksa jalur sertifikat: ${path.resolve(tlsCertEnv)}`,
        });
      }
      if (!fs.existsSync(path.resolve(tlsKeyEnv))) {
        blockers.push({
          title: 'Berkas LINGO_TLS_KEY tidak ditemukan',
          detail: `Periksa jalur kunci privat: ${path.resolve(tlsKeyEnv)}`,
        });
      }
    }
  }

  // 6. Cek model AI lokal & STT (tidak memblokir karena LINGO punya Mode Latihan Terpandu)
  const models = checkModels(projectRoot);
  if (models.llmState !== 'ready' || models.sttState !== 'ready') {
    const missingList = [];
    if (models.llmState !== 'ready') missingList.push(`AI lokal (LLM): ${models.llmMessage}`);
    if (models.sttState !== 'ready') missingList.push(`Pengenal suara (STT): ${models.sttMessage}`);
    warnings.push(
      'Model lokal belum lengkap (' +
        missingList.join(' | ') +
        '). LINGO tetap bisa dibuka dalam Mode Latihan Terpandu. Untuk mengaktifkan AI bebas dan suara lokal, jalankan "npm run setup" di terminal.'
    );
  }

  // 7. Cegah dua proses bertabrakan pada port yang sama
  const collision = await detectPortCollision(port, mode, selectedLanIp);
  if (collision.busy) {
    if (collision.kind === 'lingo-http') {
      const switchHint =
        mode === 'lan'
          ? `Untuk pindah ke mode HP (HTTPS/Wi-Fi), tutup dulu jendela LINGO lokal yang sedang berjalan (tekan Ctrl+C), lalu buka lagi "Mulai LINGO HP.cmd".`
          : `Kamu tidak perlu membuka dua jendela sekaligus. Langsung buka http://127.0.0.1:${port} di browser.`;
      blockers.push({
        title: `LINGO (mode laptop/localhost) sudah aktif di port ${port}`,
        detail: switchHint,
      });
    } else if (collision.kind === 'lingo-https') {
      const switchHint =
        mode === 'local'
          ? `Untuk pindah ke mode laptop (localhost HTTP), tutup dulu jendela LINGO HP yang sedang berjalan (tekan Ctrl+C), lalu buka lagi "Mulai LINGO.cmd".`
          : `Kamu tidak perlu membuka dua jendela sekaligus. Gunakan alamat HTTPS yang tampil di jendela LINGO HP yang sudah aktif (atau https://localhost:${port} di laptop).`;
      blockers.push({
        title: `LINGO (mode HP/HTTPS) sudah aktif di port ${port}`,
        detail: switchHint,
      });
    } else {
      blockers.push({
        title: `Port ${port} sedang dipakai oleh proses lain`,
        detail:
          `Server LINGO tidak dapat berjalan bersamaan pada port ${port}. ` +
          'Tutup jendela LINGO atau aplikasi lain yang memakai port tersebut, lalu coba buka lagi.',
      });
    }
  }

  // Tampilkan hasil pemeriksaan dalam bahasa Indonesia yang jelas
  console.log('');
  console.log('============================================================');
  console.log(
    mode === 'lan'
      ? '  LINGO - Pemeriksaan Sebelum Menjalankan Mode HP (Wi-Fi)'
      : '  LINGO - Pemeriksaan Sebelum Menjalankan Mode Laptop'
  );
  console.log('============================================================');
  console.log(`  Folder proyek : ${projectRoot}`);
  console.log(`  Perintah      : ${npmCommand}`);
  console.log(`  Node.js       : v${process.versions.node}`);
  console.log(
    `  Model LLM     : ${models.llmState === 'ready' ? 'siap (' + models.llmMessage + ')' : 'belum lengkap (Mode Latihan Terpandu)'}`
  );
  console.log(
    `  Model STT     : ${models.sttState === 'ready' ? 'siap (' + models.sttMessage + ')' : 'belum lengkap (teks tetap bisa dipakai)'}`
  );
  console.log(`  Build UI dist : ${fs.existsSync(distIndexPath) ? 'tersedia' : 'BELUM ADA'}`);
  console.log(`  Port ${port}     : ${collision.busy ? 'SEDANG DIPAKAI' : 'tersedia'}`);
  if (mode === 'lan') {
    console.log(
      `  Sertifikat TLS: ${hasUserTls ? 'sertifikat tepercaya pengguna (LINGO_TLS_CERT/KEY)' : 'self-signed lokal proyek (lihat panduan HTTPS di README.md)'}`
    );
  }
  console.log('------------------------------------------------------------');

  if (warnings.length > 0) {
    console.log('');
    for (const warn of warnings) {
      console.log(`  [PERINGATAN] ${warn}`);
    }
  }

  if (blockers.length > 0) {
    console.log('');
    console.log('  LINGO belum dapat dijalankan karena:');
    for (let i = 0; i < blockers.length; i++) {
      console.log(`  ${i + 1}. ${blockers[i].title}`);
      console.log(`     -> ${blockers[i].detail}`);
    }
    console.log('');
    console.log('  Catatan: Peluncur ini tidak mengubah pengaturan Windows,');
    console.log('  tidak membuka firewall, tidak memasang sertifikat, dan');
    console.log('  tidak mengunduh berkas secara otomatis.');
    console.log('============================================================');
    console.log('');
    process.exit(collision.busy ? 2 : 1);
  }

  console.log('');
  if (mode === 'lan') {
    console.log('  Antarmuka Wi-Fi privat terpilih untuk HP (Wi-Fi yang sama):');
    if (selectedLanEntry) {
      console.log(`    -> https://${selectedLanEntry.address}:${port}   (${selectedLanEntry.name})`);
    } else {
      console.log(
        '    (Alamat IP Wi-Fi/Ethernet fisik belum terdeteksi; adapter VPN/CloudflareWARP sengaja dilewati.)'
      );
      console.log('    Sambungkan laptop ke Wi-Fi pribadi atau atur LINGO_LAN_HOST=<IP-privat>.');
    }
    console.log(`  Atau di laptop ini: https://localhost:${port}`);
    console.log('');
    console.log('  Panduan singkat:');
    console.log('  - Browser TIDAK dibuka otomatis. Buka alamat HTTPS di browser HP.');
    if (hasUserTls) {
      console.log('  - Sertifikat tepercaya pengguna (LINGO_TLS_CERT/KEY) aktif untuk mikrofon HTTPS.');
    } else {
      console.log(
        '  - Mikrofon HP membutuhkan HTTPS yang dipercaya perangkat. Jangan melewati peringatan sertifikat.'
      );
      console.log(
        '    Untuk HTTPS Wi-Fi tepercaya, pasang LINGO_TLS_CERT & LINGO_TLS_KEY (lihat README.md).'
      );
      console.log(
        `    Alternatif gratis Android: jalankan "Mulai LINGO.cmd", hubungkan USB, jalankan "adb reverse tcp:${port} tcp:${port}", lalu buka http://localhost:${port} di Chrome Android.`
      );
    }
    console.log('  - Peluncur ini TIDAK membuka Windows Firewall, TIDAK mengubah trust store, dan TIDAK memasang CA global.');
    console.log('  - Gunakan hanya di jaringan Wi-Fi pribadi/rumah.');
  } else {
    console.log('  Cara membuka LINGO di laptop ini:');
    console.log(`    -> http://127.0.0.1:${port}`);
    console.log(`    (atau http://localhost:${port})`);
    console.log('');
    console.log('  Panduan singkat:');
    console.log('  - Browser TIDAK dibuka otomatis. Salin/ketik alamat di atas di browser.');
    console.log('  - Hanya dapat diakses dari laptop ini (localhost, privat).');
    console.log(
      `  - Untuk HP Android lewat kabel USB (mikrofon langsung tepercaya tanpa sertifikat):`
    );
    console.log(
      `    jalankan "adb reverse tcp:${port} tcp:${port}" lalu buka http://localhost:${port} di Chrome Android.`
    );
    console.log('  - Tidak mengubah firewall, sertifikat, atau pengaturan sistem.');
  }

  console.log('');
  console.log('  Cara berhenti:');
  console.log('  - Biarkan jendela ini tetap terbuka selama memakai LINGO.');
  console.log('  - Untuk mematikan server, tekan Ctrl+C (ketik Y lalu Enter jika diminta)');
  console.log('    atau tutup jendela ini.');
  console.log('============================================================');
  console.log('');

  if (dryRun) {
    console.log(`  [DRY-RUN] Pemeriksaan selesai. Perintah yang akan dijalankan: ${npmCommand}`);
    console.log('');
  }

  process.exit(0);
}

main().catch((err) => {
  console.error('');
  console.error('[GAGAL] Pemeriksaan awal peluncur mengalami kendala:', err?.message || err);
  console.error('');
  process.exit(1);
});
