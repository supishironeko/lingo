# Hasil uji LINGO versi pribadi

Pengujian pada 18 Desember 2026 memakai Windows, Intel Core i5-1235U, RAM 8 GB, Node.js 22.19, Qwen3 1.7B Q4_K_M di CPU dan Whisper tiny.en q8. [Panduan mulai](../MULAI.md) menjelaskan cara membuka aplikasi di laptop atau HP.

## Percakapan dengan model lokal

Seluruh 20 kasus dalam [Uji Tutor](UJI-TUTOR.md) menghasilkan struktur yang dapat dibaca aplikasi. Pengujian dilakukan per kelompok percakapan, lalu bagian yang terkait diulang setelah penyesuaian prompt. Angka ini mengukur bentuk respons. Makna dan kelancaran dinilai terpisah.

- **Ingatan.** Setelah tanggal diubah, Lino mengingat perjalanan dengan saudara perempuan bernama Rani ke Bandung pada hari Minggu. Pesan Indonesia tentang tiket yang belum dibeli dipahami. Dalam balasannya Lino memakai sudut pandang lawan bicara. Untuk terjemahan dari sudut pandang sendiri gunakan Bantu Susun.
- **Koreksi.** Ketiga contoh menghasilkan koreksi dan alasan bahasa Indonesia. Perubahannya adalah “I go” menjadi “I went”, “a elephant” menjadi “an elephant” dan “He play” menjadi “He plays”. Kalimat “I love my cat” tidak diberi koreksi. Lino mengikuti pergantian topik ke musik.
- **Kafe.** Saat diminta mengulang pesanan, Lino menyebut dua es kopi, satu dengan susu dan satu tanpa susu, keduanya tanpa gula dan dibawa pulang. Sebelumnya ia sempat bertanya soal es meski kata “iced” sudah digunakan.
- **Bantu Susun.** Saran mempertahankan makna belum pernah bekerja di kafe, permintaan agar lawan bicara memperlambat tempo, dan pesanan dua tiket ke Solo besok pagi. Saat mengetuk kata di pesan lama, konteks berakhir pada kalimat yang dipilih. Dalam tes terakhir “light” berarti “ringan” untuk tas dan “lampu” untuk benda yang dinyalakan.
- **Batasan.** Dari 15 balasan chat, 11 berisi tepat satu pertanyaan. Empat lainnya berupa pernyataan. Aplikasi menyaring pertanyaan berulang, tetapi model masih dapat menanyakan hal serupa dengan susunan kata yang berbeda. Arti kata, koreksi dan saran jawaban bisa keliru atau berbeda saat diulang.

Median waktu respons API untuk 15 giliran chat adalah 7,7 detik, dengan rentang 5,5 hingga 15,4 detik. Pengukuran ini tidak mencakup perekaman, transkripsi atau pembacaan suara. Saat laptop sibuk atau model baru dimuat, waktu tunggu dapat mencapai puluhan detik.

## Aplikasi dan suara

- Build produksi berhasil. Seluruh 51 tes antarmuka dan layanan browser, enam kelompok uji tutor dan tujuh kelompok uji server terisolasi lulus. Sepuluh kelompok uji integrasi server juga lulus, termasuk transkripsi ucapan, pergantian fakta, HTTPS dan pembatalan koneksi.
- Di Chrome dengan input mikrofon dari berkas uji, Whisper lokal mengenali “I have a job interview tomorrow. I am a little nervous.” Lino menanggapi rasa gugup lalu menanyakan persiapan wawancara. Proses membuat jawaban membutuhkan 27,4 detik pada pengujian ini. Browser memulai dan menyelesaikan pembacaan, mikrofon dilepas dan balasan tersimpan setelah muat ulang. Awal ucapan pernah terpotong saat sumber audio sudah berputar sebelum perekam siap. Tunggu status mendengarkan dan periksa transkrip mode manual.
- Simulasi dua giliran otomatis dengan layanan tiruan berhasil. Pengujian dengan jam simulasi mencakup kondisi bisu saat batas 35 detik tercapai, pembatalan saat izin tertunda, penekanan tombol berulang, interupsi dan penutupan panggilan.
- Respons gagal mengembalikan draf tanpa menambah XP. Draf tidak terbawa ke sesi baru. Pengujian juga mencakup penyimpanan rusak, kuota penuh, ekspor dan penghapusan data, kosakata, serta delapan skenario.
- Lebar 320, 360, 390, 768, 1024 dan 1440 piksel disimulasikan di Chrome. Tidak ada gulir horizontal. Kedua opsi Bantu Susun tetap terjangkau saat tinggi layar hanya 420 piksel.
- Setelah kunjungan pertama dan pemasangan service worker, Latihan Terpandu bisa dibuka saat server berhenti dengan cache HTTP biasa dikosongkan. Cache aplikasi memuat 34 aset statis dan tidak memuat respons API.
- HP fisik, mikrofon fisik dan speaker HP belum diuji dalam pemeriksaan ini. Pengujian jaringan memeriksa server HTTPS pada laptop dan pemilihan jaringan privat. Izin, sertifikat yang dipercaya HP dan ketersediaan suara Inggris tetap bergantung pada perangkat.

## Mengulang pengujian

Jalankan di folder proyek. Untuk evaluasi 20 kasus, aktifkan server mode laptop dan tunggu sampai kedua mesin siap.

```powershell
npm.cmd run build
npm.cmd test -- --maxWorkers=2 --minWorkers=1
node server/test-tutor.mjs
node scripts/test-unit.mjs
npm.cmd --prefix server test
node scripts/doctor.mjs --live
node tools/evaluasi.mjs --timeout=100000
```

Untuk mengecek satu bagian, gunakan `--group=C` pada evaluasi kafe atau `--cases=19,20` untuk arti kata. Kasus percakapan berurutan memerlukan giliran sebelumnya dalam kelompok yang sama.
