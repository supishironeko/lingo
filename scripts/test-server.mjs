import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/src/app.mjs';
import { LlmService } from '../server/src/llm.mjs';
import { SttService } from '../server/src/stt.mjs';
import { ensureLanTlsCredentials } from '../server/src/tls.mjs';

function makeSilentWav16kMono(seconds = 1) {
  const sampleRate = 16000;
  const numSamples = Math.floor(sampleRate * seconds);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

function generateWindowsSpeechWav(phrase) {
  if (process.platform !== 'win32') return null;
  const tmpFile = path.join(os.tmpdir(), `lingo-stt-test-${Date.now()}.wav`);
  const safePhrase = phrase.replace(/'/g, "''");
  const psScript = [
    'Add-Type -AssemblyName System.Speech;',
    '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
    '$enVoice = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like "en-*" } | Select-Object -First 1;',
    'if ($enVoice) { $synth.SelectVoice($enVoice.VoiceInfo.Name) }',
    '$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono);',
    `$synth.SetOutputToWaveFile('${tmpFile.replace(/'/g, "''")}', $fmt);`,
    `$synth.Speak('${safePhrase}');`,
    '$synth.Dispose();',
  ].join(' ');

  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      stdio: 'pipe',
      timeout: 20_000,
    });
    const wavBuf = fs.readFileSync(tmpFile);
    return wavBuf;
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
  }
}

async function runTests() {
  console.log('=== LINGO · Pengujian Nyata Server, AI Lokal & STT ===\n');

  const llmService = new LlmService();
  const sttService = new SttService();
  const app = createApp({ llmService, sttService });
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Server uji sementara berjalan di ${baseUrl}`);

  const results = [];

  try {
    // 1. GET /api/status
    {
      const res = await fetch(`${baseUrl}/api/status`);
      assert.equal(res.status, 200);
      const data = await res.json();
      console.log('\n[1] GET /api/status ->', JSON.stringify(data));
      assert.equal(data.llm, 'ready', `Expected llm=ready, got ${JSON.stringify(data)}`);
      assert.equal(data.stt, 'ready', `Expected stt=ready, got ${JSON.stringify(data)}`);
      assert.equal(typeof data.model, 'string');
      assert.ok(data.model.length > 0);
      results.push('GET /api/status (ready)');
    }

    // 2. Validation & error contract checks
    {
      const badJson = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid',
      });
      assert.equal(badJson.status, 400);
      const badJsonBody = await badJson.json();
      assert.equal(typeof badJsonBody.error, 'string');

      const emptyText = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'chat', text: '   ', history: [], profile: {}, scenario: '' }),
      });
      assert.equal(emptyText.status, 400);
      assert.equal(typeof (await emptyText.json()).error, 'string');

      const badMode = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'invalid', text: 'hi', history: [], profile: {}, scenario: '' }),
      });
      assert.equal(badMode.status, 400);

      const notFound = await fetch(`${baseUrl}/api/does-not-exist`);
      assert.equal(notFound.status, 404);
      assert.equal(typeof (await notFound.json()).error, 'string');

      const badMethod = await fetch(`${baseUrl}/api/chat`, { method: 'GET' });
      assert.equal(badMethod.status, 405);
      assert.equal(typeof (await badMethod.json()).error, 'string');

      const badWav = await fetch(`${baseUrl}/api/stt`, {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: Buffer.from('not-a-wav-file'),
      });
      assert.equal(badWav.status, 400);
      assert.equal(typeof (await badWav.json()).error, 'string');

      console.log('[2] Validasi error API (400/404/405 & WAV rusak) -> LOLOS');
      results.push('API validation & error contracts');
    }

    // 3. Missing-model state check (isolated service with non-existent path)
    {
      const prevEnv = process.env.LINGO_MODEL_PATH;
      process.env.LINGO_MODEL_PATH = path.join(os.tmpdir(), 'lingo-missing-model-xyz.gguf');
      try {
        const missingLlm = new LlmService();
        const st = missingLlm.getStatus();
        assert.equal(st.state, 'missing');
        assert.ok(st.detail);
        console.log('[3] Deteksi status model missing -> LOLOS:', JSON.stringify(st));
        results.push('Missing model status detection');
      } finally {
        if (prevEnv === undefined) delete process.env.LINGO_MODEL_PATH;
        else process.env.LINGO_MODEL_PATH = prevEnv;
      }
    }

    // 4. Silent WAV STT check
    {
      const silentWav = makeSilentWav16kMono(1);
      const res = await fetch(`${baseUrl}/api/stt`, {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: silentWav,
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.text, '');
      console.log('[4] POST /api/stt (audio hening 1 detik) ->', JSON.stringify(data));
      results.push('STT silence guard');
    }

    // 5. Real English speech WAV -> Whisper tiny.en ONNX CPU
    {
      const phrase = 'Hello Lino, yesterday I went to the coffee shop.';
      const speechWav = generateWindowsSpeechWav(phrase);
      assert.ok(speechWav && speechWav.length > 1000, 'Gagal membuat contoh audio ucapan WAV');

      const t0 = Date.now();
      const res = await fetch(`${baseUrl}/api/stt`, {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: speechWav,
      });
      const elapsedMs = Date.now() - t0;
      assert.equal(res.status, 200);
      const data = await res.json();
      console.log(
        `[5] POST /api/stt (ucapan nyata "${phrase}", ${speechWav.length} byte, ${elapsedMs} ms) ->`,
        JSON.stringify(data)
      );
      assert.equal(typeof data.text, 'string');
      assert.ok(data.text.length > 0, 'Transkripsi ucapan nyata kosong');
      const lower = data.text.toLowerCase();
      assert.ok(
        lower.includes('coffee') || lower.includes('yesterday') || lower.includes('hello'),
        `Transkripsi tidak mengenali kata kunci: "${data.text}"`
      );
      results.push(`Real STT Whisper tiny.en (${elapsedMs} ms): "${data.text}"`);
    }

    // 6. Real LLM Qwen3 1.7B: multi-turn chat (grammar error + ID/EN mix + fact update)
    const profile = {
      name: 'Rina',
      level: 'A2',
      interests: ['coffee', 'music'],
      goal: 'Speak more smoothly in daily situations',
    };
    const scenario = 'Friendly everyday chat with Lino.';
    const history = [];

    // Turn 1: English grammar mistake
    {
      const text = 'Yesterday I go to the mall with my sister.';
      const t0 = Date.now();
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'chat', text, history, profile, scenario }),
      });
      const elapsedMs = Date.now() - t0;
      assert.equal(res.status, 200);
      const data = await res.json();
      console.log(`\n[6a] POST /api/chat Turn 1 (${elapsedMs} ms) ->`, JSON.stringify(data, null, 2));
      assert.equal(typeof data.reply, 'string');
      assert.ok(data.reply.length > 5);
      assert.ok(!data.reply.includes('<think>'), 'Output bocor tag <think>');
      assert.ok(
        data.correction === null ||
          (typeof data.correction.wrong === 'string' &&
            typeof data.correction.right === 'string' &&
            typeof data.correction.why === 'string'),
        'Format correction tidak sesuai kontrak'
      );
      history.push({ role: 'user', content: text });
      history.push({ role: 'assistant', content: data.reply });
      results.push(`Real LLM chat Turn 1 (${elapsedMs} ms, first load included)`);
    }

    // Turn 2: Mixed ID/EN
    {
      const text = 'A gift for my mom. Gimana bilangnya kalau dia suka berkebun?';
      const t0 = Date.now();
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'chat', text, history, profile, scenario }),
      });
      const elapsedMs = Date.now() - t0;
      assert.equal(res.status, 200);
      const data = await res.json();
      console.log(`\n[6b] POST /api/chat Turn 2 ID/EN (${elapsedMs} ms) ->`, JSON.stringify(data, null, 2));
      assert.equal(typeof data.reply, 'string');
      assert.ok(data.reply.length > 5);
      assert.ok(!data.reply.includes('<think>'));
      history.push({ role: 'user', content: text });
      history.push({ role: 'assistant', content: data.reply });
      results.push(`Real LLM chat Turn 2 mixed ID/EN (${elapsedMs} ms)`);
    }

    // Turn 3: Fact update
    {
      const text = "Actually, we didn't buy anything. It was too expensive.";
      const t0 = Date.now();
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'chat', text, history, profile, scenario }),
      });
      const elapsedMs = Date.now() - t0;
      assert.equal(res.status, 200);
      const data = await res.json();
      console.log(`\n[6c] POST /api/chat Turn 3 fact update (${elapsedMs} ms) ->`, JSON.stringify(data, null, 2));
      assert.equal(typeof data.reply, 'string');
      assert.ok(data.reply.length > 5);
      results.push(`Real LLM chat Turn 3 fact update (${elapsedMs} ms)`);
    }

    // 7. Real LLM mode: help ("Bantu susun")
    {
      const t0 = Date.now();
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'help',
          text: 'Aku ingin pesan es kopi tanpa gula.',
          history: [{ role: 'assistant', content: 'Hi! What can I get for you today?' }],
          profile,
          scenario: 'Ordering a drink at a cafe. Learner is the customer.',
        }),
      });
      const elapsedMs = Date.now() - t0;
      assert.equal(res.status, 200);
      const data = await res.json();
      console.log(`\n[7] POST /api/chat mode=help (${elapsedMs} ms) ->`, JSON.stringify(data, null, 2));
      assert.ok(Array.isArray(data.options) && data.options.length === 2);
      assert.ok(data.options[0].length > 3 && data.options[1].length > 3);
      assert.equal(typeof data.pattern, 'string');
      assert.ok(data.pattern.length > 3);
      results.push(`Real LLM mode=help (${elapsedMs} ms)`);
    }

    // 8. Real LLM mode: word ("Kata dalam konteks")
    {
      const t0 = Date.now();
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'word',
          text: 'bill',
          history: [{ role: 'user', content: 'Can I get the bill, please?' }],
          profile,
          scenario: 'Finishing a meal at a cafe.',
        }),
      });
      const elapsedMs = Date.now() - t0;
      assert.equal(res.status, 200);
      const data = await res.json();
      console.log(`\n[8] POST /api/chat mode=word (${elapsedMs} ms) ->`, JSON.stringify(data, null, 2));
      assert.equal(typeof data.word, 'string');
      assert.equal(typeof data.meaning, 'string');
      assert.equal(typeof data.example, 'string');
      assert.ok(data.meaning.length > 1 && data.example.length > 3);
      results.push(`Real LLM mode=word (${elapsedMs} ms)`);
    }

    // 9. LAN HTTPS self-signed TLS check
    {
      const tls = await ensureLanTlsCredentials();
      const httpsServer = https.createServer({ key: tls.key, cert: tls.cert }, app);
      await new Promise((resolve) => httpsServer.listen(0, '127.0.0.1', resolve));
      const httpsPort = httpsServer.address().port;

      const statusPayload = await new Promise((resolve, reject) => {
        const req = https.request(
          {
            hostname: '127.0.0.1',
            port: httpsPort,
            path: '/api/status',
            method: 'GET',
            rejectUnauthorized: false,
          },
          (res) => {
            let body = '';
            res.on('data', (chunk) => {
              body += chunk;
            });
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
          }
        );
        req.on('error', reject);
        req.end();
      });

      await new Promise((resolve) => httpsServer.close(resolve));
      assert.equal(statusPayload.status, 200);
      assert.equal(statusPayload.body.llm, 'ready');
      console.log(
        `\n[9] HTTPS LAN self-signed TLS -> LOLOS (cert: ${tls.certPath}, LAN IPs: ${tls.lanEntries.map((e) => e.address).join(', ') || 'none'})`
      );
      results.push('LAN HTTPS self-signed TLS handshake');
    }

    // 10. Client disconnect / abort resilience
    {
      const ac = new AbortController();
      const abortPromise = fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'chat',
          text: 'Tell me about your favorite weekend hobby.',
          history: [],
          profile,
          scenario: '',
        }),
        signal: ac.signal,
      }).catch((err) => err);

      setTimeout(() => ac.abort(), 150);
      await abortPromise;

      const afterRes = await fetch(`${baseUrl}/api/status`);
      assert.equal(afterRes.status, 200);
      console.log('[10] Pembatalan koneksi klien (AbortSignal) -> Server tetap sehat');
      results.push('Client abort resilience');
    }

    const mem = process.memoryUsage();
    console.log('\n=== SEMUA PENGUJIAN LOLOS ===');
    for (const r of results) {
      console.log(`  - ${r}`);
    }
    console.log(
      `\nPenggunaan memori proses uji: RSS ${(mem.rss / (1024 * 1024)).toFixed(0)} MB, Heap ${(mem.heapUsed / (1024 * 1024)).toFixed(0)} MB`
    );
  } finally {
    server.close();
    await Promise.allSettled([llmService.dispose(), sttService.dispose()]);
  }
}

runTests().catch((err) => {
  console.error('\n[GAGAL] Pengujian gagal:', err);
  process.exit(1);
});
