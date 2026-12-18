# LINGO · Teman Belajar Bahasa Inggris Lokal

LINGO adalah teman latihan percakapan bahasa Inggris untuk penutur Indonesia. AI dan pengenal ucapan berjalan di laptop tanpa akun, kartu kredit, API berbayar atau kuota percobaan. Untuk mulai belajar di laptop atau HP, buka [panduan singkat](MULAI.md).

[Hasil uji versi pribadi](docs/HASIL-UJI.md) merangkum percakapan yang diuji dengan model lokal, pengujian suara di Chrome, dan hal yang masih perlu dicoba di HP fisik.

Seluruh pemrosesan AI percakapan (LLM) dan pengenalan suara (STT) dijalankan langsung di laptop Anda menggunakan model sumber terbuka berukuran kecil yang disimpan lokal di dalam folder proyek (`server/models/`, diabaikan oleh Git).

---

## Ringkasan Mesin Lokal & Keamanan Privat

- **Runtime server**: Node.js 22+ (`server/` dengan `package.json` terpisah)
- **Model percakapan (LLM)**: `Qwen3-1.7B-Q4_K_M` (`unsloth/Qwen3-1.7B-GGUF`, ~1,05 GB, SHA-256 terverifikasi) lewat `node-llama-cpp` mode **CPU**, tanpa *thinking* (`QwenChatWrapper({ thoughts: 'discourage' })`), dan keluaran JSON terstruktur berbasis grammar.
- **Model pengenalan suara (STT)**: `onnx-community/whisper-tiny.en` (kuantisasi `q8`: `onnx/encoder_model_quantized.onnx` & `onnx/decoder_model_merged_quantized.onnx`) lewat `@huggingface/transformers` ONNX **CPU**, dimuat sepenuhnya secara offline saat server berjalan dengan antrean inferensi **serial ketat** (maksimal satu proses ONNX aktif meski permintaan sebelumnya timeout/dibatalkan) serta filter hening/derau ringan sebelum transkripsi.
- **Privasi jaringan**:
  - Secara default server hanya berjalan di **`http://127.0.0.1:8787`** (hanya dapat diakses dari laptop sendiri).
  - Mode LAN opsional (`npm run lan`) hanya mengikat ke **satu antarmuka Wi-Fi/Ethernet fisik privat terpilih** (melewati adapter virtual/VPN seperti `CloudflareWARP`, WSL, Docker secara otomatis) ditambah `127.0.0.1` — **tidak pernah** mengikat ke `0.0.0.0` atau IP publik.
  - Server memeriksa IP klien privat, header `Host`, `Origin`, `Sec-Fetch-Site`, serta `Content-Type` ketat (`application/json` untuk `/api/chat`, `audio/wav` untuk `/api/stt`) sambil tetap mendukung `localhost`, proxy Vite port `5173`, dan port uji dinamis.
  - LINGO **tidak pernah** mengubah trust store OS, **tidak** memasang Certificate Authority (CA) global, **tidak** membuka aturan Windows Firewall secara otomatis, dan **tidak** mengekspos server ke internet publik.
  - Server memproses audio `POST /api/stt` di memori laptop tanpa menyimpan rekaman. Untuk pembacaan balasan, pilih suara lokal. Browser juga bisa menyediakan [suara yang diproses melalui layanan jaringan](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService).

---

## Persyaratan Perangkat

Teruji langsung pada perangkat:
- **OS**: Windows x64
- **Node.js**: v22.19.0
- **CPU** Intel Core i5-1235U dengan 10 inti dan 12 thread. Konfigurasi standar menggunakan CPU meskipun laptop uji juga memiliki NVIDIA GeForce MX550.
- **RAM**: 8 GB (proses server uji dengan LLM + STT aktif menggunakan ~1,2 GB RSS)
- **Ruang disk kosong**: minimal ~2,5 GB untuk dependensi dan kedua model lokal

> **Catatan Windows PowerShell**: Jika PowerShell menolak perintah `npm` dengan pesan `running scripts is disabled on this system`, gunakan **`npm.cmd`** (contoh: `npm.cmd run setup`) atau jalankan perintah lewat **Command Prompt (CMD)**.

---

## Pemasangan awal

Unduh kode atau jalankan `git clone https://github.com/supishironeko/lingo.git`. Buka folder `lingo` di PowerShell dan jalankan perintah berikut. Koneksi internet diperlukan saat instalasi untuk mengunduh dependensi dan model.

```powershell
npm.cmd ci
npm.cmd run setup
npm.cmd run build
npm.cmd start
```

Buka [LINGO di laptop](http://127.0.0.1:8787). Tekan **Ctrl+C** untuk menghentikan server. Setelah instalasi, cukup jalankan `npm.cmd start` atau klik dua kali **Mulai LINGO.cmd**.

Langkah `npm.cmd run setup` melakukan hal berikut.
1. Memasang dependensi khusus server di `server/node_modules/`.
2. Memeriksa binary CPU `node-llama-cpp`.
3. Mengunduh `Qwen3-1.7B-Q4_K_M.gguf` (1.107.409.472 byte) ke `server/models/` dengan dukungan lanjut unduhan (`.part`) serta memverifikasi hash SHA-256. Jika berkas `.part` sementara sudah mencapai ukuran lengkap, `setup` memverifikasi SHA-256 terlebih dahulu sebelum memutuskan mengunduh ulang.
4. Mengunduh berkas ONNX `onnx-community/whisper-tiny.en` (`q8`) ke `server/models/onnx-community/whisper-tiny.en/` (`config.json`, `generation_config.json`, `preprocessor_config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/encoder_model_quantized.onnx`, `onnx/decoder_model_merged_quantized.onnx`) dan memverifikasi muat offline.

Skrip `setup` bersifat **idempoten**: model yang sudah terunduh dan lolos verifikasi dipertahankan tanpa diunduh ulang. Syarat kelengkapan berkas model Q8 disamakan di `setup`, `doctor`, `launcher-check`, dan `/api/status`.

### Memeriksa Kesehatan Instalasi

```powershell
npm.cmd run doctor
```

Opsi tambahan untuk `doctor` (dari folder `server/` atau dengan `--prefix server`):
- Verifikasi ulang SHA-256 penuh berkas GGUF:
  ```powershell
  npm.cmd --prefix server run doctor -- --verify-hash
  ```
- Cek langsung ke server yang sedang berjalan (`http://127.0.0.1:8787/api/status`):
  ```powershell
  npm.cmd --prefix server run doctor -- --live
  ```

---

## Cara Menjalankan LINGO

### 1. Mode Pengembangan (Vite + Server API)

```powershell
npm.cmd run dev
```
- Antarmuka pengembangan Vite aktif di `http://localhost:5173` (otomatis mem-proxy `/api` ke `http://127.0.0.1:8787`).
- Server API lokal aktif di `http://127.0.0.1:8787`.

### 2. Mode Produksi Lokal (Laptop Saja — Default)

```powershell
npm.cmd run build
npm.cmd start
```
(atau klik ganda **`Mulai LINGO.cmd`**)
- Buka `http://127.0.0.1:8787` di browser laptop.
- Server melayani berkas statis `dist/` sekaligus seluruh endpoint `/api/*` dalam satu asal (*same-origin*).

### 3. Akses dari HP & Solusi Mikrofon Tepercaya (Tanpa Membuka Internet)

Browser HP (Chrome Android / Safari iOS) mewajibkan **Secure Context tepercaya** (`https://` dengan sertifikat yang dipercaya perangkat, atau `http://localhost`) agar mikrofon (`getUserMedia`) berfungsi dengan benar.

> **Penting**: **Jangan mengabaikan/melewati peringatan sertifikat di browser.** LINGO juga **tidak** memasang CA global ke sistem, **tidak** mengubah trust store perangkat secara otomatis, **tidak** membuka firewall otomatis, dan **tidak** mengekspos server ke internet publik.

Pilih salah satu jalur tepercaya dan gratis berikut sesuai kebutuhan Anda:

#### Opsi A (Paling Praktis & Gratis untuk HP Android): Kabel USB via `adb reverse` (`http://localhost:8787`)

Cocok jika memakai HP Android di dekat laptop — **tanpa sertifikat HTTPS, tanpa membuka Wi-Fi/firewall, dan mikrofon langsung tepercaya**:

1. Jalankan LINGO mode default lokal (tetap hanya di `127.0.0.1:8787`):
   ```powershell
   npm.cmd run build
   npm.cmd start
   ```
2. Aktifkan **USB Debugging** di HP Android, sambungkan kabel USB ke laptop, lalu jalankan sekali (memerlukan Android Platform Tools / `adb`):
   ```powershell
   adb reverse tcp:8787 tcp:8787
   ```
3. Buka **`http://localhost:8787`** di Chrome Android. Tekan tombol suara lalu berikan izin mikrofon jika diminta. Alternatif tanpa perintah adb tersedia di [panduan penerusan port Chrome](https://developer.chrome.com/docs/devtools/remote-debugging/local-server).
4. Setelah selesai, jalankan `adb reverse --remove tcp:8787`, cabut kabel dan nonaktifkan USB debugging jika tidak digunakan lagi.

#### Opsi B (Gratis, Wi-Fi Lokal Murni): Sertifikat HTTPS Tepercaya Milik Pengguna (`LINGO_TLS_CERT` & `LINGO_TLS_KEY`)

Jika Anda ingin mengakses LINGO lewat **Wi-Fi lokal** (Android maupun iPhone/iPad) tanpa kabel dan tanpa membuka port ke internet:

1. **Jika Anda sudah memiliki nama domain**
   - Jika Anda memiliki domain/subdomain yang mendukung tantangan **DNS-01** (mis. lewat Certbot atau `acme.sh`), terbitkan sertifikat Let's Encrypt resmi memakai verifikasi DNS-01 (tidak perlu membuka port 80/443 ke internet).
   - Arahkan nama host lokal Anda (mis. `lingo.domain-anda.example`) ke IP Wi-Fi privat laptop (mis. `192.168.50.20`) melalui DNS lokal router / DNS privat. Server LINGO tetap hanya hidup di jaringan Wi-Fi lokal.
2. **Jika Anda mengelola sertifikat lokal untuk pengembangan sendiri**
   - Buat sertifikat untuk **alamat IPv4 Wi-Fi laptop** pada jaringan pribadi, misalnya dengan [mkcert](https://github.com/FiloSottile/mkcert#advanced-topics). Contoh perintah setelah mkcert tersedia di komputer pribadi Anda adalah `mkcert -cert-file lingo.pem -key-file lingo-key.pem 192.168.50.20 localhost 127.0.0.1`. Ganti IP dengan alamat Wi-Fi laptop dan simpan kunci di folder privat di luar kode proyek. Alamat IP yang berubah perlu disesuaikan kembali.
   - Cara ini hanya untuk perangkat pribadi yang Anda kelola. Memercayai sertifikat akar memberi wewenang luas kepada pemegang kunci. Ikuti [panduan perangkat seluler mkcert](https://github.com/FiloSottile/mkcert#mobile-devices) hanya bila Anda memahami dampaknya. Gunakan hanya sertifikat publik `rootCA.pem` milik sendiri melalui sambungan tepercaya. Jangan pernah memindahkan atau membagikan `rootCA-key.pem` maupun `lingo-key.pem`. Pada iOS, periksa [pengaturan kepercayaan sertifikat Apple](https://support.apple.com/en-us/102390). Hapus kepercayaan yang tak terpakai setelah pengembangan.
3. **Jalankan server LAN dengan sertifikat tepercaya Anda**:
   ```powershell
   $env:LINGO_TLS_CERT = "C:\path\ke\fullchain.pem"
   $env:LINGO_TLS_KEY  = "C:\path\ke\privkey.pem"
   # Opsional jika ingin mengunci IP LAN tertentu atau nama host tambahan:
   # $env:LINGO_LAN_HOST = "192.168.50.20"
   # $env:LINGO_ALLOWED_HOSTS = "lingo.domain-anda.example"
   npm.cmd run lan
   ```
4. Server otomatis membaca daftar SAN (*Subject Alternative Name*) dari sertifikat Anda agar pemeriksaan header `Host` & `Origin` mengizinkan nama host tersebut, lalu menampilkan URL HTTPS siap buka di HP.
5. Setelah selesai belajar, tekan **`Ctrl+C`** di terminal laptop untuk menghentikan server LAN.

> **Catatan mode `npm run lan` tanpa `LINGO_TLS_CERT`/`LINGO_TLS_KEY`**:
> Tanpa variabel env sertifikat tepercaya, `npm run lan` memakai sertifikat *self-signed* lokal yang disimpan hanya di `server/certs/` (tidak pernah dipasang ke trust store Windows). Browser HP umumnya menolak sertifikat *self-signed* atau memblokir mikrofon. Jika itu terjadi, jangan klik lewati peringatan — gunakan **Opsi A (USB `adb reverse`)** atau **Opsi B (`LINGO_TLS_CERT` & `LINGO_TLS_KEY`)** di atas.

> **Catatan Windows Firewall**:
> LINGO sengaja **tidak** mengubah aturan Windows Firewall secara otomatis. Jika HP di Wi-Fi yang sama tidak dapat menjangkau port `8787`, Anda dapat mengizinkan Node.js secara manual hanya untuk profil jaringan **Private** (jangan **Public**) melalui *Windows Security → Firewall & network protection → Allow an app through firewall*, atau gunakan Opsi A (USB `adb reverse`) yang tidak memerlukan aturan firewall sama sekali.

---

## Kontrak API Lokal

Semua endpoint berada pada asal yang sama (*same-origin*) dengan respons JSON (`Cache-Control: no-store`). Jika terjadi error, server selalu mengembalikan status `4xx`/`5xx` dengan format `{"error": "pesan bahasa Indonesia"}`.

| Endpoint | Metode | Deskripsi |
| --- | --- | --- |
| `/api/status` | `GET` | Mengembalikan `{ llm, stt, model, detail? }` dengan status `'ready' \| 'missing' \| 'loading' \| 'error'`. Model siap panggil bertanda `'ready'` dan dimuat ke RAM saat permintaan pertama (*lazy load*). |
| `/api/chat` | `POST` | Wajib `Content-Type: application/json`. JSON `{ mode: 'chat' \| 'help' \| 'word', text, history, profile, scenario }`. Memvalidasi enum CEFR (`A1`–`C2`), enum bantuan (`extra`/`medium`/`minimal`), serta tipe & batas panjang bidang profil.<br>- `chat` → `{ reply, hint?, correction: { wrong, right, why } \| null }`<br>- `help` → `{ options: [string, string], pattern }`<br>- `word` → `{ word, meaning, example }` |
| `/api/stt` | `POST` | Wajib `Content-Type: audio/wav` (PCM 16-bit mono 16 kHz, maks. 6 MB / 90 detik) di memori dan mengembalikan `{ text }`. Audio hening, klik singkat, atau derau latar ringan langsung mengembalikan `{ text: "" }` tanpa halusinasi. Antrean ONNX berjalan serial ketat meski terjadi timeout/pembatalan. |

### Konfigurasi Opsional (Variabel Lingkungan)

LINGO dapat berjalan tanpa file `.env` atau API key. Server membaca variabel lingkungan dari proses yang menjalankannya. Untuk mengganti port sementara di PowerShell, jalankan `$env:PORT = "8788"` sebelum `npm.cmd start`. Server tidak memuat berkas `.env` secara otomatis. Simpan kunci privat HTTPS, rekaman dan cadangan data belajar di luar repositori.

| Variabel | Default | Fungsi |
| --- | --- | --- |
| `PORT` | `8787` | Port HTTP/HTTPS server lokal |
| `HOST` | `127.0.0.1` | Alamat ikat lokal (mode default hanya menerima loopback; mode LAN gunakan `LINGO_LAN_HOST`) |
| `LINGO_LAN_HOST` | Otomatis (Wi-Fi fisik) | IP LAN privat spesifik untuk mode `npm run lan` (melewati CloudflareWARP/VPN, menolak `0.0.0.0` & IP publik) |
| `LINGO_TLS_CERT` | *(kosong)* | Jalur berkas sertifikat PEM (`fullchain.pem`) tepercaya milik pengguna untuk mode `npm run lan` |
| `LINGO_TLS_KEY` | *(kosong)* | Jalur berkas kunci privat PEM (`privkey.pem`) pasangan `LINGO_TLS_CERT` |
| `LINGO_TLS_CA` | *(kosong)* | Opsional jalur rantai CA PEM tambahan bila terpisah dari `LINGO_TLS_CERT` |
| `LINGO_ALLOWED_HOSTS` | *(kosong)* | Opsional daftar nama host tambahan (dipisah koma) yang diizinkan pada header `Host`/`Origin` mode LAN (SAN sertifikat sudah otomatis diizinkan) |
| `LINGO_MODEL_PATH` | `server/models/Qwen3-1.7B-Q4_K_M.gguf` | Ganti jalur GGUF jika ingin mencoba model lain yang lebih ringan |
| `LINGO_THREADS` | `6` (maks. setengah logical core) | Jumlah thread CPU untuk `node-llama-cpp` |
| `LINGO_CONTEXT_SIZE` | `1536` | Panjang konteks token KV cache |
| `LINGO_LLM_TIMEOUT_MS` | `90000` | Batas waktu inferensi LLM per permintaan (ms) |
| `LINGO_STT_TIMEOUT_MS` | `60000` | Batas waktu total transkripsi Whisper sejak masuk antrean (ms) |
| `LINGO_LLM_IDLE_UNLOAD_MS` | `600000` (10 menit) | Otomatis melepas model LLM dari RAM jika tidak dipakai (`0` untuk menonaktifkan) |

---

## Pengujian & Keterbatasan Terbukti

### Pengujian Unit & Keamanan Terisolasi (Ringan, Tanpa LLM Nyata)

```powershell
node scripts/test-unit.mjs
# Opsional + 1 sampel ucapan nyata Whisper q8 lokal:
node scripts/test-unit.mjs --with-real-stt
```

### Pengujian Integrasi Penuh (Termasuk LLM & STT Nyata)

```powershell
npm.cmd --prefix server test
```

### Hasil Pengujian Terakhir (Perangkat Nyata)

Pengujian menggunakan Node.js v22.19.0 di Windows x64, i5-1235U, RAM 8 GB dengan inferensi CPU.

- **Validasi & keamanan API**: pemeriksaan CEFR enum (`A1`–`C2`), validasi profil & sanitasi satu baris, `Content-Type` wajib (`415`), proteksi `Host`/`Origin`/`Sec-Fetch-Site`/IP privat (`403`), dukungan `localhost`, Vite `5173`, dan port uji dinamis.
- **Prioritas antarmuka & TLS**: pemilihan Wi-Fi fisik (`192.168.x.x`) di atas adapter virtual/tunnel (`CloudflareWARP`), penolakan `0.0.0.0`/IP publik, serta pemuatan sertifikat/key tepercaya lewat `LINGO_TLS_CERT` & `LINGO_TLS_KEY` dengan pembacaan SAN otomatis.
- **Stabilitas STT**: antrean ONNX terbukti tetap serial (maks. 1 inferensi aktif bersamaan) meski permintaan sebelumnya timeout atau dibatalkan; audio hening, klik singkat, dan derau latar ringan mengembalikan `{ text: "" }` tanpa menghapus frasa bahasa Inggris yang sah; satu sampel ucapan nyata bahasa Inggris tertranskripsi akurat oleh `whisper-tiny.en` (`q8`).
- **Konsistensi cek model Q8 & `.part`**: `setup`, `doctor`, `launcher-check`, dan `stt.mjs` memakai daftar berkas Q8 yang sama persis, dan `setup` memverifikasi SHA-256 berkas `.part` yang sudah lengkap sebelum mengunduh ulang.

### Keterbatasan yang Terbukti

1. **Kecepatan respons** bergantung pada panjang percakapan dan beban laptop. Saat model pertama kali dimuat, balasan dapat memerlukan puluhan detik. Panggilan suara berlangsung bergiliran.
2. **Model kecil 1,7B**: `Qwen3-1.7B-Q4_K_M` ringan dan cepat untuk laptop 8 GB, tetapi ketajaman koreksi tata bahasa tidak selalu setara model cloud besar—terkadang kesalahan halus tidak dikoreksi atau ditaruh di `hint`.
3. **Whisper `tiny.en` khusus bahasa Inggris**. Periksa transkrip sebelum mengirim, terutama untuk nama orang. Untuk campuran bahasa Indonesia dan Inggris, pilih mode teks atau Bantu Susun.
4. **Akses mikrofon HP lewat Wi-Fi membutuhkan HTTPS tepercaya**: Tanpa `LINGO_TLS_CERT`/`LINGO_TLS_KEY` tepercaya, browser HP dapat menolak sertifikat *self-signed* atau memblokir mikrofon. Untuk HP Android, jalur paling cepat tanpa sertifikat adalah kabel USB lewat `adb reverse tcp:8787 tcp:8787` (`http://localhost:8787`).
5. **Penyimpanan per perangkat**: Progres belajar dan riwayat percakapan disimpan lokal di browser masing-masing perangkat (belum ada sinkronisasi otomatis antar laptop dan HP).
