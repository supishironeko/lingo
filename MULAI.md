# Mengobrol dengan Lino

Jika baru mengunduh proyek dari GitHub, ikuti [pemasangan awal](README.md#pemasangan-awal) satu kali untuk menyiapkan aplikasi dan model lokal.

## Di laptop Windows

Kalau LINGO sudah berjalan di latar belakang, langsung buka [obrolan dengan Lino](http://127.0.0.1:8787). Untuk mematikannya atau pindah ke mode Wi-Fi, klik dua kali **Hentikan LINGO.cmd**. Setelah laptop dinyalakan ulang, gunakan langkah berikut.

1. Klik dua kali **Mulai LINGO.cmd** di folder ini. Biarkan jendelanya terbuka selama latihan.
2. Buka [LINGO di laptop](http://127.0.0.1:8787). Untuk melihat riwayat yang sama setiap kali berlatih, pakai alamat dan profil browser yang sama.
3. Mulailah dari **Obrolan Bebas**. Kamu bisa mengetik dengan campuran bahasa Indonesia dan Inggris. Saat model mulai bekerja, balasan pertama bisa memerlukan puluhan detik.
4. Saat selesai, tekan **Ctrl+C** di jendela peluncur.

## Latihan pertama

Pilih skenario **Kafe**. Bayangkan kamu ingin memesan es kopi tanpa gula. Klik **Bantu Susun**, tulis “Saya mau es kopi tanpa gula”, lalu pilih satu saran. Coba ubah jumlah pesanan menjadi dua sebelum mengirimnya.

Kamu juga bisa langsung berlatih dengan “Can I have two iced coffees without sugar, please?” Tekan **Pelan** untuk mendengar cara Lino mengucapkan balasan. Ketuk kata yang belum kamu kenal dan simpan untuk latihan ulang.

Untuk latihan suara, buka tombol telepon dan pilih **Manual**. Izinkan mikrofon saat diminta. Tunggu hingga Lino mendengarkan, ucapkan satu kalimat dalam **bahasa Inggris**, lalu selesaikan rekaman. Periksa hasilnya sebelum mengirim. Mode **Otomatis** mengirim setelah mendeteksi jeda bicara. Gunakan headphone jika speaker ikut terekam.

Satu rekaman dibatasi 35 detik. Jika mikrofon masih dibisukan saat waktu habis, aplikasi membuang rekaman, melepas mikrofon, dan menghentikan mode otomatis. Tekan tombol mulai jika ingin bicara lagi.

## Di HP

1. Hentikan mode laptop dengan **Hentikan LINGO.cmd** jika berjalan di latar belakang, atau **Ctrl+C** jika jendela peluncur terbuka. Sambungkan laptop dan HP ke Wi-Fi pribadi yang sama.
2. Di laptop, klik dua kali **Mulai LINGO HP.cmd**. Buka alamat HTTPS untuk adaptor Wi-Fi yang ditampilkan di jendela itu dari HP. Alamat jaringan dapat berubah saat pindah Wi-Fi.
3. Laptop harus tetap menyala. Untuk mikrofon dan pemasangan web sebagai aplikasi, gunakan sambungan HTTPS yang dipercaya HP. Jika browser memperingatkan soal sertifikat, ikuti [panduan akses HP](README.md). Jangan mengabaikan peringatan keamanan.

### Pilihan Android dengan kabel USB

Jika kamu sudah memakai USB debugging bersama komputer pribadimu, jalankan **Mulai LINGO.cmd** dalam mode laptop. Di Chrome laptop, buka `chrome://inspect/#devices` dan ikuti [panduan port forwarding Chrome](https://developer.chrome.com/docs/devtools/remote-debugging/local-server). Hubungkan port perangkat `8787` ke `127.0.0.1:8787` di laptop. Di Chrome Android, buka `http://localhost:8787`. Ini memungkinkan akses lokal tanpa membuka server ke Wi-Fi. Setelah latihan, matikan penerusan port dan USB debugging yang tidak lagi dipakai.

Browser meminta izin sebelum mengakses mikrofon. Lihat [penjelasan MDN tentang akses mikrofon di HTTPS dan localhost](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#privacy_and_security). Pilihan suara untuk membacakan balasan [bergantung pada perangkat dan browser](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/getVoices).

## Ingat saat belajar

- Lino memakai model kecil di laptop. Periksa koreksi yang terasa janggal dan minta contoh lain jika artinya kurang jelas.
- Riwayat, kosakata dan XP tersimpan di browser masing-masing. Belum ada sinkronisasi antara laptop dan HP. Ekspor data lewat **Pengaturan** sebelum membersihkan penyimpanan browser.
- Saat AI lokal tidak tersedia, **Latihan Terpandu** membantu berlatih lewat contoh yang sudah disusun. Percakapan bebas dan transkripsi suara memerlukan mesin lokal.
- Lihat [panduan teknis](README.md) untuk pemasangan ulang, pemeriksaan mesin dan akses melalui jaringan lokal.
