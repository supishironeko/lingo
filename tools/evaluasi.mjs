#!/usr/bin/env node
/**
 * LINGO · Alat Uji & Evaluasi Tutor Lokal (tanpa dependensi eksternal)
 *
 * - Membaca 20 kasus uji dari docs/UJI-TUTOR.md secara langsung.
 * - Kasus A (1-5), B (6-10), dan C (11-15) dijalankan berurutan dengan riwayat percakapan
 *   masing-masing (A & B obrolan bebas, C skenario barista kafe).
 * - Kasus D (16-20) menjalankan mode help (Bantu susun) dan mode word (kata dalam konteks).
 * - Memisahkan validasi struktur kontrak API (otomatis) dari evaluasi makna tutor (manual).
 * - TIDAK melakukan simulasi AI dan TIDAK meng-hardcode jawaban model.
 */

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const UJI_TUTOR_PATH = path.join(PROJECT_ROOT, 'docs', 'UJI-TUTOR.md');

// Selaras dengan src/data/scenarios.ts (skenario kafe / barista)
const CAFE_BARISTA_SCENARIO =
  'Roleplay at a cozy coffee shop. You are a friendly barista and the user is a customer. Goal: help the customer order a drink and a snack, ask about size/ice/sugar, and complete payment.';

// Profil awal A2 dengan bantuan ekstra, tanpa data pribadi.
const DEFAULT_PROFILE = Object.freeze({
  level: 'A2',
  support: 'extra',
});

const DEFAULT_BASE_URL =
  process.env.LINGO_EVAL_URL?.trim() ||
  `http://127.0.0.1:${Number(process.env.PORT || 8787)}`;

const DEFAULT_TIMEOUT_MS = 95_000;
const VALID_MODES = new Set(['chat', 'help', 'word']);

function printHelp() {
  console.log(`
LINGO · Alat Uji Tutor Lokal (tools/evaluasi.mjs)
Tanpa dependensi eksternal · Membaca 20 kasus dari docs/UJI-TUTOR.md

Penggunaan:
  node tools/evaluasi.mjs --list                 Cek daftar 20 kasus uji tanpa server
  node tools/evaluasi.mjs --dry-run              Alias untuk --list (tanpa memanggil server)
  node tools/evaluasi.mjs                        Jalankan semua 20 kasus ke server aktif
  node tools/evaluasi.mjs --group=A,C            Jalankan grup tertentu (A, B, C, atau D)
  node tools/evaluasi.mjs --cases=16,19,20       Jalankan nomor kasus tertentu (1-20)
  node tools/evaluasi.mjs --url=http://127.0.0.1:8787
  node tools/evaluasi.mjs --timeout=95000        Batas waktu per permintaan (ms)
  node tools/evaluasi.mjs --json=hasil-uji.json  Simpan laporan terstruktur ke berkas JSON
  node tools/evaluasi.mjs --help                 Tampilkan bantuan ini

Catatan:
  - Jalankan server LINGO terlebih dahulu (mis. lewat "Mulai LINGO.cmd" atau "npm start")
    sebelum menjalankan evaluasi langsung.
  - Alat ini memisahkan VALIDASI STRUKTUR (otomatis) dari EVALUASI MAKNA (manual oleh penilai).
  - Tidak ada jawaban AI yang di-hardcode atau disimulasikan.
`.trim());
}

function parseCliArgs(argv) {
  const opts = {
    help: false,
    listOnly: false,
    baseUrl: DEFAULT_BASE_URL,
    groups: null,
    caseIds: null,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    jsonOut: null,
    jsonStdout: false,
  };

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--list' || arg === '--dry-run') {
      opts.listOnly = true;
    } else if (arg === '--json') {
      opts.jsonStdout = true;
    } else if (arg.startsWith('--json=')) {
      opts.jsonOut = arg.slice('--json='.length).trim();
    } else if (arg.startsWith('--url=')) {
      opts.baseUrl = arg.slice('--url='.length).trim().replace(/\/+$/, '');
    } else if (arg.startsWith('--group=')) {
      const vals = arg
        .slice('--group='.length)
        .split(',')
        .map((v) => v.trim().toUpperCase())
        .filter(Boolean);
      opts.groups = new Set(vals);
    } else if (arg.startsWith('--cases=')) {
      const vals = arg
        .slice('--cases='.length)
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      opts.caseIds = new Set(vals);
    } else if (arg.startsWith('--timeout=')) {
      const parsed = Number(arg.slice('--timeout='.length).trim());
      if (Number.isFinite(parsed) && parsed >= 1000) {
        opts.timeoutMs = parsed;
      }
    } else {
      throw new Error(`Argumen tidak dikenal: ${arg}. Gunakan --help untuk melihat opsi.`);
    }
  }

  return opts;
}

/**
 * Mem-parse 20 kasus uji langsung dari docs/UJI-TUTOR.md agar selalu selaras dengan dokumen.
 */
function loadTestCasesFromDoc(docPath) {
  if (!fs.existsSync(docPath)) {
    throw new Error(`Berkas panduan uji tidak ditemukan: ${docPath}`);
  }

  const content = fs.readFileSync(docPath, 'utf8');
  const lines = content.split(/\r?\n/);

  let currentGroup = null;
  let currentGroupTitle = '';
  const cases = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();

    const headingMatch = line.match(/^##\s+([A-D])\s*[·\-–—]\s*(.+)$/);
    if (headingMatch) {
      currentGroup = headingMatch[1];
      currentGroupTitle = headingMatch[2].trim();
      continue;
    }

    if (!currentGroup || !line.startsWith('|')) continue;

    // Abaikan header tabel dan garis pemisah
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());

    if (cells.length < 3) continue;
    if (!/^\d+$/.test(cells[0])) continue;

    const id = Number(cells[0]);
    const rawPrompt = cells[1];
    const expectedEvidence = cells[2];

    const parsedCase = buildCaseDefinition({
      id,
      group: currentGroup,
      groupTitle: currentGroupTitle,
      rawPrompt,
      expectedEvidence,
    });

    cases.push(parsedCase);
  }

  if (cases.length !== 20) {
    throw new Error(
      `Diharapkan 20 kasus uji dari docs/UJI-TUTOR.md, tetapi terbaca ${cases.length} kasus.`
    );
  }

  cases.sort((a, b) => a.id - b.id);
  for (let i = 0; i < 20; i++) {
    if (cases[i].id !== i + 1) {
      throw new Error(
        `Nomor kasus pada docs/UJI-TUTOR.md tidak berurutan (diharapkan ${i + 1}, terbaca ${cases[i].id}).`
      );
    }
  }

  return cases;
}

function buildCaseDefinition({ id, group, groupTitle, rawPrompt, expectedEvidence }) {
  if (group === 'A' || group === 'B' || group === 'C') {
    const isCafe = group === 'C';
    return {
      id,
      group,
      groupTitle,
      mode: 'chat',
      conversationId: group,
      sequentialHistory: true,
      scenarioLabel: isCafe ? 'Kafe (peran barista)' : 'Obrolan bebas',
      scenario: isCafe ? CAFE_BARISTA_SCENARIO : '',
      rawPrompt,
      text: rawPrompt,
      initialHistory: [],
      expectedEvidence,
    };
  }

  // Grup D: Bantu susun (help) dan Pilih kata (word)
  const helpMatch = rawPrompt.match(/^Bantu\s+susun\s*[—–\-]\s*(.+)$/i);
  if (helpMatch) {
    return {
      id,
      group,
      groupTitle,
      mode: 'help',
      conversationId: null,
      sequentialHistory: false,
      scenarioLabel: 'Bantu susun (mandiri)',
      scenario: '',
      rawPrompt,
      text: helpMatch[1].trim(),
      initialHistory: [],
      expectedEvidence,
    };
  }

  const wordMatch = rawPrompt.match(
    /^Pilih\s+kata\s+[“"]([^”"]+)[”"]\s+dari\s+[“"]([^”"]+)[”"]$/i
  );
  if (wordMatch) {
    const selectedWord = wordMatch[1].trim();
    const contextSentence = wordMatch[2].trim();
    return {
      id,
      group,
      groupTitle,
      mode: 'word',
      conversationId: null,
      sequentialHistory: false,
      scenarioLabel: 'Arti kata dalam konteks kalimat',
      scenario: '',
      rawPrompt,
      text: selectedWord,
      contextSentence,
      initialHistory: [{ role: 'assistant', content: contextSentence }],
      expectedEvidence,
    };
  }

  throw new Error(
    `Format baris Grup D pada kasus #${id} tidak dikenali: "${rawPrompt}"`
  );
}

/**
 * Validasi statis muatan permintaan terhadap kontrak POST /api/chat (tanpa server).
 */
function validateStaticRequest(testCase) {
  const issues = [];
  if (!VALID_MODES.has(testCase.mode)) {
    issues.push(`mode tidak valid: ${testCase.mode}`);
  }
  if (typeof testCase.text !== 'string' || !testCase.text.trim()) {
    issues.push('text kosong');
  }
  if (testCase.mode === 'word' && testCase.text.length > 80) {
    issues.push('kata terlalu panjang (>80 karakter)');
  }
  if (testCase.mode === 'word' && (!Array.isArray(testCase.initialHistory) || testCase.initialHistory.length === 0)) {
    issues.push('mode word pada D seharusnya menyertakan kalimat konteks dalam history');
  }
  if (testCase.group === 'C' && !testCase.scenario) {
    issues.push('grup C seharusnya menyertakan skenario barista kafe');
  }
  if (!testCase.expectedEvidence) {
    issues.push('bukti yang dicari kosong');
  }
  return issues;
}

function countQuestionMarks(text) {
  if (typeof text !== 'string') return 0;
  const matches = text.match(/\?/g);
  return matches ? matches.length : 0;
}

function hasDisallowedFormatting(reply) {
  if (typeof reply !== 'string') return false;
  return (
    /(^|\n)\s*([-*•]|\d+\.)\s+/.test(reply) ||
    /\*\*[^*]+\*\*/.test(reply) ||
    /```/.test(reply) ||
    /(^|\n)\s*#{1,6}\s+/.test(reply) ||
    /^\s*(reply|hint|correction|lino)\s*:/i.test(reply)
  );
}

/**
 * Validasi struktur respons API secara objektif (TERPISAH dari evaluasi makna).
 */
function validateResponseStructure(testCase, httpStatus, data, parseError) {
  const errors = [];
  const observations = [];

  if (httpStatus !== 200) {
    errors.push(`HTTP status ${httpStatus} (diharapkan 200)`);
  }
  if (parseError) {
    errors.push(`Respons bukan JSON valid: ${parseError}`);
    return {
      contractPass: false,
      errors,
      observations,
      metrics: {},
    };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push('Body respons bukan objek JSON.');
    return {
      contractPass: false,
      errors,
      observations,
      metrics: {},
    };
  }

  const metrics = {};

  if (testCase.mode === 'chat') {
    if (typeof data.reply !== 'string' || !data.reply.trim()) {
      errors.push('Field "reply" wajib berupa string tidak kosong.');
    } else {
      const qCount = countQuestionMarks(data.reply);
      const plainText = !hasDisallowedFormatting(data.reply);
      metrics.questionCount = qCount;
      metrics.exactOneQuestion = qCount === 1;
      metrics.plainSpokenText = plainText;

      // Sesuai docs/UJI-TUTOR.md: "Tepat satu pertanyaan hanya dinilai untuk mode percakapan biasa."
      if (qCount !== 1) {
        observations.push(
          `Jumlah tanda tanya pada reply = ${qCount} (aturan percakapan biasa: tepat 1 pertanyaan).`
        );
      }
      if (!plainText) {
        observations.push('Reply mengandung format markdown/label (seharusnya teks lisan polos).');
      }
    }

    if (data.hint !== undefined && typeof data.hint !== 'string') {
      errors.push('Field "hint" bila ada harus berupa string.');
    }

    if (data.correction !== undefined && data.correction !== null) {
      if (typeof data.correction !== 'object' || Array.isArray(data.correction)) {
        errors.push('Field "correction" harus null atau objek {wrong, right, why}.');
      } else {
        for (const key of ['wrong', 'right', 'why']) {
          if (typeof data.correction[key] !== 'string' || !data.correction[key].trim()) {
            errors.push(`Field "correction.${key}" harus string tidak kosong.`);
          }
        }
      }
    }
    metrics.hasCorrection = Boolean(data.correction);
  } else if (testCase.mode === 'help') {
    if (!Array.isArray(data.options) || data.options.length !== 2) {
      errors.push('Field "options" wajib berupa array berisi tepat 2 string.');
    } else {
      const [opt1, opt2] = data.options;
      if (typeof opt1 !== 'string' || !opt1.trim() || typeof opt2 !== 'string' || !opt2.trim()) {
        errors.push('Kedua item dalam "options" wajib string tidak kosong.');
      } else if (opt1.trim().toLowerCase() === opt2.trim().toLowerCase()) {
        observations.push('Dua opsi pada "options" identik (seharusnya dua alternatif berbeda).');
      }
    }

    if (typeof data.pattern !== 'string' || !data.pattern.trim()) {
      errors.push('Field "pattern" wajib berupa string tidak kosong.');
    }
  } else if (testCase.mode === 'word') {
    if (typeof data.word !== 'string' || !data.word.trim()) {
      errors.push('Field "word" wajib berupa string tidak kosong.');
    } else if (data.word.trim().toLowerCase() !== testCase.text.trim().toLowerCase()) {
      observations.push(
        `Field "word" ("${data.word}") berbeda dari kata yang dipilih ("${testCase.text}").`
      );
    }

    if (typeof data.meaning !== 'string' || !data.meaning.trim()) {
      errors.push('Field "meaning" wajib berupa string tidak kosong.');
    }
    if (typeof data.example !== 'string' || !data.example.trim()) {
      errors.push('Field "example" wajib berupa string tidak kosong.');
    }
  }

  return {
    contractPass: errors.length === 0,
    errors,
    observations,
    metrics,
  };
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '-';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} dtk (${Math.round(ms)} ms)`;
}

function formatOutputCompact(mode, data) {
  if (!data || typeof data !== 'object') return '(tidak ada output)';
  if (mode === 'chat') {
    const parts = [`reply: "${data.reply || ''}"`];
    if (data.hint) parts.push(`hint: "${data.hint}"`);
    if (data.correction) {
      parts.push(
        `correction: "${data.correction.wrong}" -> "${data.correction.right}" (${data.correction.why})`
      );
    } else {
      parts.push('correction: null');
    }
    return parts.join(' | ');
  }
  if (mode === 'help') {
    const opts = Array.isArray(data.options)
      ? data.options.map((o, i) => `[${i + 1}] "${o}"`).join(' ; ')
      : '(invalid)';
    return `options: ${opts} | pattern: "${data.pattern || ''}"`;
  }
  if (mode === 'word') {
    return `word: "${data.word || ''}" | meaning: "${data.meaning || ''}" | example: "${data.example || ''}"`;
  }
  return JSON.stringify(data);
}

function printCaseList(cases, opts) {
  let staticFailures = 0;
  const staticResults = [];

  for (const c of cases) {
    const issues = validateStaticRequest(c);
    if (issues.length > 0) staticFailures++;
    staticResults.push({
      id: c.id,
      group: c.group,
      groupTitle: c.groupTitle,
      mode: c.mode,
      conversationId: c.conversationId,
      sequentialHistory: c.sequentialHistory,
      scenario: c.scenario,
      text: c.text,
      initialHistory: c.initialHistory,
      expectedEvidence: c.expectedEvidence,
      staticIssues: issues,
    });
  }

  if (opts.jsonStdout) {
    console.log(
      JSON.stringify(
        {
          source: path.relative(PROJECT_ROOT, UJI_TUTOR_PATH).replace(/\\/g, '/'),
          totalCases: cases.length,
          staticValid: staticFailures === 0,
          cases: staticResults,
        },
        null,
        2
      )
    );
    return staticFailures === 0 ? 0 : 1;
  }

  console.log('');
  console.log('========================================================================');
  console.log('  LINGO · Daftar Kasus Uji Tutor (Mode Tanpa Server / Dry-Run)');
  console.log('========================================================================');
  console.log(`  Sumber dokumen : ${UJI_TUTOR_PATH}`);
  console.log(`  Jumlah kasus   : ${cases.length} (dari 20 kasus pada docs/UJI-TUTOR.md)`);
  console.log(`  Profil default : level=${DEFAULT_PROFILE.level}, support=${DEFAULT_PROFILE.support}`);
  console.log(`  Target API     : POST ${opts.baseUrl}/api/chat`);
  console.log('------------------------------------------------------------------------');

  let lastGroup = null;
  for (const item of staticResults) {
    if (item.group !== lastGroup) {
      lastGroup = item.group;
      const modeDesc =
        item.group === 'A'
          ? 'Percakapan berurutan #1 (mode=chat, obrolan bebas)'
          : item.group === 'B'
            ? 'Percakapan baru berurutan #2 (mode=chat, obrolan bebas)'
            : item.group === 'C'
              ? 'Percakapan baru berurutan #3 (mode=chat, skenario barista kafe)'
              : 'Kasus mandiri (mode=help & mode=word dengan kalimat konteks)';
      console.log('');
      console.log(`  [${item.group}] ${item.groupTitle}`);
      console.log(`      Alur: ${modeDesc}`);
      if (item.scenario) {
        console.log(`      Scenario: ${item.scenario}`);
      }
    }

    const statusTag = item.staticIssues.length === 0 ? 'SIAP' : 'MASALAH';
    const historyNote = item.sequentialHistory
      ? `riwayat berurutan grup ${item.conversationId}`
      : item.initialHistory.length > 0
        ? `konteks: "${item.initialHistory[0].content}"`
        : 'tanpa riwayat';

    console.log(`    #${String(item.id).padStart(2, '0')} [${item.mode.toUpperCase()}] (${statusTag}) · ${historyNote}`);
    console.log(`        Masukan : ${item.text}`);
    console.log(`        Bukti   : ${item.expectedEvidence}`);
    if (item.staticIssues.length > 0) {
      console.log(`        [ERR]   : ${item.staticIssues.join('; ')}`);
    }
  }

  console.log('');
  console.log('------------------------------------------------------------------------');
  console.log(
    `  Validasi daftar kasus (tanpa server): ${cases.length - staticFailures}/${cases.length} siap uji.`
  );
  console.log('  Catatan: Tidak ada panggilan server dan tidak ada simulasi AI.');
  console.log('  Untuk menjalankan uji nyata, pastikan server aktif di localhost:8787 lalu jalankan:');
  console.log('    node tools/evaluasi.mjs');
  console.log('========================================================================');
  console.log('');

  if (opts.jsonOut) {
    const outPath = path.resolve(opts.jsonOut);
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          mode: 'list-dry-run',
          generatedAt: new Date().toISOString(),
          source: path.relative(PROJECT_ROOT, UJI_TUTOR_PATH).replace(/\\/g, '/'),
          totalCases: cases.length,
          staticValid: staticFailures === 0,
          cases: staticResults,
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(`Daftar kasus tersimpan ke: ${outPath}`);
  }

  return staticFailures === 0 ? 0 : 1;
}

async function fetchJsonWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    const rawText = await response.text();
    const durationMs = performance.now() - startedAt;

    let data = null;
    let parseError = null;
    try {
      data = JSON.parse(rawText);
    } catch (err) {
      parseError = err?.message || 'JSON tidak valid';
    }

    return {
      ok: response.ok,
      status: response.status,
      data,
      rawText,
      parseError,
      durationMs,
      networkError: null,
    };
  } catch (err) {
    const durationMs = performance.now() - startedAt;
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      data: null,
      rawText: '',
      parseError: null,
      durationMs,
      networkError: isTimeout
        ? `Melewati batas waktu (${timeoutMs} ms)`
        : err?.cause?.code || err?.message || String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runLiveEvaluation(cases, opts) {
  console.log('');
  console.log('========================================================================');
  console.log('  LINGO · Evaluasi Tutor Lokal (Uji Langsung terhadap Server Aktif)');
  console.log('========================================================================');
  console.log(`  Server target  : ${opts.baseUrl}`);
  console.log(`  Sumber prompt  : ${UJI_TUTOR_PATH}`);
  console.log(`  Jumlah kasus   : ${cases.length}`);
  console.log(`  Batas waktu    : ${opts.timeoutMs} ms / kasus`);
  console.log('------------------------------------------------------------------------');

  // 1. Cek GET /api/status
  const statusResp = await fetchJsonWithTimeout(
    `${opts.baseUrl}/api/status`,
    { method: 'GET', headers: { Accept: 'application/json' } },
    5000
  );

  if (statusResp.networkError || statusResp.status !== 200 || !statusResp.data) {
    console.error('');
    console.error(`[GAGAL] Tidak dapat terhubung ke server LINGO di ${opts.baseUrl}/api/status.`);
    if (statusResp.networkError) {
      console.error(`        Detail: ${statusResp.networkError}`);
    } else {
      console.error(`        HTTP status: ${statusResp.status}`);
    }
    console.error('        Pastikan server sudah aktif (mis. jalankan "Mulai LINGO.cmd" atau "npm start").');
    console.error('        Untuk melihat daftar 20 kasus tanpa server, jalankan:');
    console.error('          node tools/evaluasi.mjs --list');
    console.error('');
    return 1;
  }

  const serverStatus = statusResp.data;
  console.log(
    `  Status server  : llm=${serverStatus.llm} | stt=${serverStatus.stt} | model=${serverStatus.model || '(tidak disebut)'}`
  );
  if (serverStatus.detail) {
    console.log(`  Detail server  : ${serverStatus.detail}`);
  }

  if (serverStatus.llm !== 'ready' && serverStatus.llm !== 'loading') {
    console.error('');
    console.error(
      `[BERHENTI] Mesin LLM lokal belum siap (status="${serverStatus.llm}").`
    );
    console.error(
      '           Alat ini tidak mensimulasikan AI. Jalankan "npm run setup" jika model belum lengkap.'
    );
    console.error('');
    return 1;
  }

  // Peringatkan bila subset kasus memotong percakapan berurutan A/B/C
  if (opts.caseIds) {
    const firstTurnIds = { A: 1, B: 6, C: 11 };
    for (const grp of ['A', 'B', 'C']) {
      const grpCases = cases.filter((c) => c.group === grp);
      if (grpCases.length > 0 && grpCases[0].id !== firstTurnIds[grp]) {
        console.log(
          `  [CATATAN] Subset kasus pada grup ${grp} dimulai dari #${grpCases[0].id} tanpa giliran sebelumnya.`
        );
      }
    }
  }

  console.log('------------------------------------------------------------------------');

  // Riwayat percakapan aktif per grup (A, B, C dipisah)
  const histories = {
    A: [],
    B: [],
    C: [],
  };

  const results = [];
  const totalStart = performance.now();

  for (const testCase of cases) {
    const sentHistory = testCase.sequentialHistory
      ? histories[testCase.conversationId].map((turn) => ({ ...turn }))
      : testCase.initialHistory.map((turn) => ({ ...turn }));

    const requestPayload = {
      mode: testCase.mode,
      text: testCase.text,
      history: sentHistory,
      profile: { ...DEFAULT_PROFILE },
      scenario: testCase.scenario,
    };

    console.log('');
    console.log(
      `[Kasus #${String(testCase.id).padStart(2, '0')} | Grup ${testCase.group} | mode=${testCase.mode}]`
    );
    console.log(`  Masukan        : ${testCase.text}`);
    console.log(
      `  Konteks kirim  : history=${sentHistory.length} giliran` +
        (testCase.scenario ? ` | scenario="${testCase.scenarioLabel}"` : ' | scenario=(kosong)') +
        (testCase.contextSentence ? ` | kalimat="${testCase.contextSentence}"` : '')
    );

    const resp = await fetchJsonWithTimeout(
      `${opts.baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(requestPayload),
      },
      opts.timeoutMs
    );

    let structure;
    if (resp.networkError) {
      structure = {
        contractPass: false,
        errors: [`Gagal jaringan/timeout: ${resp.networkError}`],
        observations: [],
        metrics: {},
      };
    } else {
      structure = validateResponseStructure(
        testCase,
        resp.status,
        resp.data,
        resp.parseError
      );
    }

    // Perbarui riwayat percakapan HANYA dengan balasan nyata dari server (tanpa simulasi)
    if (testCase.sequentialHistory) {
      histories[testCase.conversationId].push({
        role: 'user',
        content: testCase.text,
      });
      if (structure.contractPass && typeof resp.data?.reply === 'string' && resp.data.reply.trim()) {
        histories[testCase.conversationId].push({
          role: 'assistant',
          content: resp.data.reply.trim(),
        });
      }
    }

    const record = {
      id: testCase.id,
      group: testCase.group,
      groupTitle: testCase.groupTitle,
      mode: testCase.mode,
      model: serverStatus.model || '',
      inputText: testCase.text,
      rawPrompt: testCase.rawPrompt,
      contextSent: {
        scenario: testCase.scenario,
        historyTurns: sentHistory.length,
        contextSentence: testCase.contextSentence || null,
      },
      durationMs: Math.round(resp.durationMs),
      httpStatus: resp.status,
      output: resp.data,
      rawError: resp.networkError || (resp.status !== 200 ? resp.data?.error || resp.rawText : null),
      structureValidation: structure,
      meaningEvaluation: {
        status: 'MANUAL_REVIEW_REQUIRED',
        expectedEvidence: testCase.expectedEvidence,
      },
    };
    results.push(record);

    console.log(`  Waktu respons  : ${formatDuration(resp.durationMs)}`);
    if (resp.data && resp.status === 200) {
      console.log(`  Output nyata   : ${formatOutputCompact(testCase.mode, resp.data)}`);
    } else {
      console.log(`  Output error   : ${record.rawError || '(kosong)'}`);
    }

    console.log(
      `  Validasi JSON  : ${structure.contractPass ? 'LULUS kontrak API' : 'GAGAL (' + structure.errors.join('; ') + ')'}`
    );
    if (testCase.mode === 'chat' && structure.metrics.questionCount !== undefined) {
      console.log(
        `  Format chat    : tanda_tanya=${structure.metrics.questionCount} (${structure.metrics.exactOneQuestion ? 'tepat 1' : 'bukan 1'}) | teks_polos=${structure.metrics.plainSpokenText ? 'ya' : 'tidak'}`
      );
    }
    if (structure.observations.length > 0) {
      console.log(`  Catatan format : ${structure.observations.join(' ; ')}`);
    }
    console.log(`  Evaluasi makna : [PERLU PENILAIAN MANUAL]`);
    console.log(`  Bukti dicari   : ${testCase.expectedEvidence}`);
  }

  const totalDurationMs = performance.now() - totalStart;
  printSummaryReport({
    results,
    serverStatus,
    baseUrl: opts.baseUrl,
    totalDurationMs,
    jsonOut: opts.jsonOut,
  });

  const allStructurePassed = results.every((r) => r.structureValidation.contractPass);
  return allStructurePassed ? 0 : 1;
}

function printSummaryReport({ results, serverStatus, baseUrl, totalDurationMs, jsonOut }) {
  const durations = results.map((r) => r.durationMs).sort((a, b) => a - b);
  const avgMs =
    durations.length > 0
      ? Math.round(durations.reduce((sum, v) => sum + v, 0) / durations.length)
      : 0;
  const minMs = durations[0] ?? 0;
  const maxMs = durations[durations.length - 1] ?? 0;
  const medianMs =
    durations.length > 0 ? durations[Math.floor(durations.length / 2)] : 0;

  const contractPassed = results.filter((r) => r.structureValidation.contractPass).length;
  const chatResults = results.filter((r) => r.mode === 'chat');
  const chatExactOneQ = chatResults.filter(
    (r) => r.structureValidation.metrics?.exactOneQuestion === true
  ).length;
  const chatPlainText = chatResults.filter(
    (r) => r.structureValidation.metrics?.plainSpokenText === true
  ).length;

  console.log('');
  console.log('========================================================================');
  console.log('  RINGKASAN EVALUASI LINGO');
  console.log('========================================================================');
  console.log(`  Model lokal    : ${serverStatus.model || '(tidak disebut)'}`);
  console.log(`  Endpoint       : ${baseUrl}`);
  console.log('');
  console.log('  1) VALIDASI STRUKTUR & FORMAT (Otomatis)');
  console.log(`     - Kontrak JSON API lulus : ${contractPassed}/${results.length}`);
  if (chatResults.length > 0) {
    console.log(
      `     - Mode chat tepat 1 "?"  : ${chatExactOneQ}/${chatResults.length} (hanya dinilai untuk mode chat)`
    );
    console.log(`     - Mode chat teks polos   : ${chatPlainText}/${chatResults.length}`);
  }
  console.log('');
  console.log('  2) WAKTU RESPONS');
  console.log(`     - Total seluruh uji      : ${formatDuration(totalDurationMs)}`);
  console.log(
    `     - Rata-rata / Median     : ${formatDuration(avgMs)} / ${formatDuration(medianMs)}`
  );
  console.log(`     - Tercepat / Terlama     : ${formatDuration(minMs)} / ${formatDuration(maxMs)}`);
  console.log('       (Catatan: kasus pertama bisa lebih lama karena pemuatan awal model.)');
  console.log('');
  console.log('  3) EVALUASI MAKNA & RELEVANSI (Penilaian manual)');
  console.log('     - Status otomatis        : BELUM DINILAI (perlu tinjauan makna)');
  console.log('     - Acuan penilaian        : Bandingkan "Output" dengan "Bukti dicari" pada tiap kasus di bawah.');
  console.log('');
  console.log('  4) RINGKASAN PER KASUS (TEKS + OUTPUT + WAKTU)');
  console.log('------------------------------------------------------------------------');

  for (const r of results) {
    const structTag = r.structureValidation.contractPass ? 'OK' : 'GAGAL';
    const qNote =
      r.mode === 'chat' && r.structureValidation.metrics?.questionCount !== undefined
        ? ` | ?=${r.structureValidation.metrics.questionCount}`
        : '';
    const outputLine = r.output && r.httpStatus === 200
      ? formatOutputCompact(r.mode, r.output)
      : `ERROR: ${r.rawError || 'HTTP ' + r.httpStatus}`;

    console.log(
      `  #${String(r.id).padStart(2, '0')} [${r.group}/${r.mode}] ${formatDuration(r.durationMs)} | Struktur: ${structTag}${qNote} | Makna: MANUAL`
    );
    console.log(`      Teks   : ${r.inputText}`);
    console.log(`      Output : ${outputLine}`);
    console.log(`      Bukti  : ${r.meaningEvaluation.expectedEvidence}`);
  }

  console.log('========================================================================');
  console.log('');

  if (jsonOut) {
    const outPath = path.resolve(jsonOut);
    const report = {
      generatedAt: new Date().toISOString(),
      source: path.relative(PROJECT_ROOT, UJI_TUTOR_PATH).replace(/\\/g, '/'),
      server: {
        baseUrl,
        status: serverStatus,
      },
      summary: {
        totalCases: results.length,
        structureContractPassed: contractPassed,
        chatCases: chatResults.length,
        chatExactOneQuestion: chatExactOneQ,
        chatPlainSpokenText: chatPlainText,
        meaningEvaluation: 'MANUAL_REVIEW_REQUIRED',
        timingMs: {
          total: Math.round(totalDurationMs),
          average: avgMs,
          median: medianMs,
          min: minMs,
          max: maxMs,
        },
      },
      cases: results,
    };
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`Laporan JSON lengkap disimpan ke: ${outPath}`);
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const allCases = loadTestCasesFromDoc(UJI_TUTOR_PATH);

  let selectedCases = allCases;
  if (opts.groups) {
    selectedCases = selectedCases.filter((c) => opts.groups.has(c.group));
  }
  if (opts.caseIds) {
    selectedCases = selectedCases.filter((c) => opts.caseIds.has(c.id));
  }

  if (selectedCases.length === 0) {
    throw new Error('Filter --group atau --cases tidak cocok dengan kasus mana pun (1-20, A-D).');
  }

  if (opts.listOnly) {
    const code = printCaseList(selectedCases, opts);
    process.exit(code);
  }

  const code = await runLiveEvaluation(selectedCases, opts);
  process.exit(code);
}

main().catch((err) => {
  console.error(`\n[GAGAL] ${err?.message || err}\n`);
  process.exit(1);
});
