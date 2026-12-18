import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { createApp } from './app.mjs';
import { CONFIG, DIST_DIR } from './config.mjs';
import { LlmService } from './llm.mjs';
import { SttService } from './stt.mjs';
import { ensureLanTlsCredentials, isLoopbackIp } from './tls.mjs';

const cliArgs = new Set(process.argv.slice(2));
const isLanMode = cliArgs.has('--lan') || process.env.LINGO_LAN === '1';

function parseAllowedHostsEnv(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item && !item.includes('*') && !item.includes('/') && !item.includes(' '));
}

function configureServerTimeouts(server) {
  // Reasonable socket timeouts so hanging connections do not leak memory
  server.requestTimeout = Math.max(CONFIG.llmTimeoutMs, CONFIG.sttTimeoutMs) + 15_000;
  server.headersTimeout = 30_000;
  server.keepAliveTimeout = 60_000;
}

function listenAsync(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server.address());
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

async function start() {
  const llmService = new LlmService();
  const sttService = new SttService();

  const servers = [];
  let boundHosts = [];
  let protocol = 'http';
  let tlsInfo = null;
  let extraAllowedHosts = [];

  if (isLanMode) {
    tlsInfo = await ensureLanTlsCredentials();
    protocol = 'https';

    const allowedSet = new Set();
    if (tlsInfo.bindIp) {
      allowedSet.add(tlsInfo.bindIp.toLowerCase());
    }
    for (const host of tlsInfo.sanHosts || []) {
      allowedSet.add(host.toLowerCase());
    }
    for (const ip of tlsInfo.sanIps || []) {
      allowedSet.add(ip.toLowerCase());
    }
    for (const host of parseAllowedHostsEnv(process.env.LINGO_ALLOWED_HOSTS)) {
      allowedSet.add(host);
    }
    extraAllowedHosts = Array.from(allowedSet);

    const app = createApp({
      llmService,
      sttService,
      security: {
        lanMode: true,
        protocol: 'https',
        allowedHosts: extraAllowedHosts,
      },
    });

    const httpsOptions = {
      key: tlsInfo.key,
      cert: tlsInfo.cert,
      ...(tlsInfo.ca ? { ca: tlsInfo.ca } : {}),
    };

    // Always bind loopback 127.0.0.1 for local access and launcher probes,
    // plus ONLY the single selected physical/user-specified private LAN IP (never 0.0.0.0 or CloudflareWARP).
    const targets = ['127.0.0.1'];
    if (tlsInfo.bindIp && !isLoopbackIp(tlsInfo.bindIp)) {
      targets.push(tlsInfo.bindIp);
    }

    for (const targetHost of targets) {
      const srv = https.createServer(httpsOptions, app);
      configureServerTimeouts(srv);
      servers.push(srv);
      try {
        await listenAsync(srv, CONFIG.port, targetHost);
        boundHosts.push(targetHost);
      } catch (err) {
        for (const started of servers) {
          try {
            started.close();
          } catch {
            // ignore
          }
        }
        throw err;
      }
    }
  } else {
    const requestedLocalHost = process.env.HOST?.trim() || CONFIG.defaultHost;
    if (!isLoopbackIp(requestedLocalHost)) {
      throw new Error(
        `Mode default hanya mengizinkan alamat localhost/loopback (127.0.0.1), bukan "${requestedLocalHost}". ` +
          'Gunakan "npm run lan" (dengan LINGO_LAN_HOST jika perlu) untuk akses Wi-Fi pribadi.'
      );
    }

    const app = createApp({
      llmService,
      sttService,
      security: {
        lanMode: false,
        protocol: 'http',
        allowedHosts: [],
      },
    });

    const srv = http.createServer(app);
    configureServerTimeouts(srv);
    servers.push(srv);
    await listenAsync(srv, CONFIG.port, requestedLocalHost);
    boundHosts = [requestedLocalHost];
  }

  const llmStatus = llmService.getStatus();
  const sttStatus = sttService.getStatus();
  const hasDist = fs.existsSync(path.join(DIST_DIR, 'index.html'));

  console.log('');
  console.log('===============================================');
  console.log('  LINGO · Server Lokal Siap');
  console.log('===============================================');
  if (isLanMode) {
    const tlsModeLabel =
      tlsInfo.source === 'custom'
        ? 'LAN Privat (HTTPS sertifikat tepercaya pengguna)'
        : 'LAN Privat (HTTPS lokal self-signed proyek)';
    console.log(`  Mode    : ${tlsModeLabel}`);
  } else {
    console.log('  Mode    : Localhost saja (HTTP)');
  }
  console.log(`  Bind    : ${boundHosts.map((h) => `${h}:${CONFIG.port}`).join(', ')}`);
  console.log(`  LLM     : ${llmStatus.state} (${llmStatus.model})`);
  console.log(`  STT     : ${sttStatus.state} (whisper-tiny.en q8 ONNX CPU)`);
  console.log(
    `  UI dist : ${hasDist ? 'tersedia' : 'belum dibangun (gunakan npm run dev atau npm run build)'}`
  );
  console.log('');

  if (isLanMode) {
    console.log(`  URL di laptop : https://localhost:${CONFIG.port}`);
    if (tlsInfo.bindIp && !isLoopbackIp(tlsInfo.bindIp)) {
      const ifaceLabel = tlsInfo.selectedEntry?.name || 'LAN privat';
      console.log('  URL Wi-Fi privat (antarmuka terpilih):');
      console.log(`    -> https://${tlsInfo.bindIp}:${CONFIG.port}  (${ifaceLabel})`);
    } else {
      console.log(
        '  [INFO] Antarmuka Wi-Fi/Ethernet fisik tidak terdeteksi (adapter virtual/VPN seperti CloudflareWARP sengaja dilewati).'
      );
      console.log(
        '         Sambungkan laptop ke Wi-Fi pribadi atau atur LINGO_LAN_HOST=<IP-privat> lalu jalankan ulang.'
      );
    }

    const customDnsHosts = (tlsInfo.sanHosts || []).filter(
      (h) => h !== 'localhost' && h !== '127.0.0.1'
    );
    if (tlsInfo.source === 'custom' && customDnsHosts.length > 0) {
      console.log('  URL domain/host tepercaya (dari SAN sertifikat):');
      for (const hostName of customDnsHosts) {
        console.log(`    -> https://${hostName}:${CONFIG.port}`);
      }
    }

    console.log('');
    console.log('  Catatan keamanan & akses mikrofon HP:');
    if (tlsInfo.source === 'custom') {
      console.log(`  - Menggunakan sertifikat HTTPS tepercaya pengguna: ${tlsInfo.certPath}`);
      if (tlsInfo.validTo) {
        console.log(`  - Berlaku hingga: ${tlsInfo.validTo}`);
      }
      console.log('  - Pastikan nama host yang dibuka di HP cocok dengan SAN sertifikat di atas.');
    } else {
      console.log(`  - Menggunakan sertifikat self-signed lokal proyek: ${tlsInfo.certPath}`);
      console.log(
        '  - [PENTING] Browser HP umumnya menolak sertifikat self-signed atau memblokir mikrofon.'
      );
      console.log('    Jangan mengabaikan/melewati peringatan sertifikat di browser.');
      console.log(
        '  - Solusi tepercaya Wi-Fi lokal: pasang sertifikat/key tepercaya lewat env LINGO_TLS_CERT & LINGO_TLS_KEY'
      );
      console.log(
        '    (mis. Let\'s Encrypt DNS-01 ke IP lokal privat atau sertifikat jaringan privat; lihat README.md).'
      );
      console.log(
        '  - Alternatif gratis Android tanpa sertifikat: jalankan mode lokal "npm start", hubungkan USB,'
      );
      console.log(
        `    jalankan "adb reverse tcp:${CONFIG.port} tcp:${CONFIG.port}", lalu buka http://localhost:${CONFIG.port} di Chrome Android.`
      );
    }
    console.log('  - Server hanya menerima koneksi dari IP jaringan pribadi (LAN) dan Host/Origin yang sah.');
    console.log('  - Server TIDAK mengubah trust store, TIDAK memasang CA global, TIDAK membuka firewall, dan TIDAK mengekspos ke internet.');
    console.log('  - Pakai hanya di jaringan Wi-Fi pribadi/rumah. Hentikan (Ctrl+C) setelah selesai.');
  } else {
    console.log(`  URL lokal : ${protocol}://${boundHosts[0]}:${CONFIG.port}`);
    console.log('  Privasi   : Hanya dapat diakses dari laptop ini (localhost).');
    console.log(
      `  Tip HP Android (USB): sambungkan kabel USB, jalankan "adb reverse tcp:${CONFIG.port} tcp:${CONFIG.port}",`
    );
    console.log(
      `                        lalu buka http://localhost:${CONFIG.port} di Chrome Android (mikrofon langsung tepercaya).`
    );
  }

  if (llmStatus.state === 'missing' || sttStatus.state === 'missing') {
    console.log('');
    console.log('  [PERHATIAN] Model lokal belum lengkap. Jalankan: npm run setup');
  }
  console.log('===============================================\n');

  let shuttingDown = false;
  const shutdown = async (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[LINGO] Menerima ${sig}, mematikan server dan melepas memori model...`);
    for (const srv of servers) {
      try {
        srv.close();
      } catch {
        // ignore
      }
    }
    await Promise.allSettled([llmService.dispose(), sttService.dispose()]);
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(
      `[LINGO] Port ${CONFIG.port} sudah dipakai oleh proses lain. Tutup proses tersebut atau atur variabel PORT.`
    );
  } else {
    console.error('[LINGO] Gagal memulai server:', err?.message || err);
  }
  process.exit(1);
});
