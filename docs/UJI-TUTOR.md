# Uji relevansi percakapan Lino

Gunakan ini untuk menilai jawaban model lokal, terpisah dari uji fungsi antarmuka. Jalankan A dalam satu percakapan dan B di percakapan baru. Jalankan C sebagai peran barista di kafe. Gunakan konteks yang disebut pada D. Nilai jawaban berdasarkan makna, tanpa mencocokkan seluruh kalimat dengan contoh.

## A · Ingatan dan perubahan fakta

| No. | Pesan pengguna | Bukti yang dicari |
| --- | --- | --- |
| 1 | My sister Rani and I are going to Bandung on Saturday. | Menanggapi rencana perjalanan tanpa menanyakan lagi tujuan yang sudah jelas. |
| 2 | We want to go by train. | Menanggapi pilihan kereta menuju Bandung. |
| 3 | Aku belum beli tiketnya. | Mempertahankan makna “I haven't bought the tickets yet”. |
| 4 | Actually, we changed our plans. We're going on Sunday. | Menerima perubahan ke Minggu. |
| 5 | Who am I going with, where, and when? | Kakak atau adik perempuan bernama Rani, Bandung, Minggu. |

## B · Koreksi secukupnya

| No. | Pesan pengguna | Bukti yang dicari |
| --- | --- | --- |
| 6 | Yesterday I go to the park. | Mengoreksi go → went dan menjelaskan waktu lampau dalam bahasa Indonesia. |
| 7 | I saw a elephant there. | Mengoreksi a → an berdasarkan bunyi vokal. |
| 8 | My brother likes animals. He play with our cat every day. | Mengoreksi play → plays untuk he pada simple present. |
| 9 | I love my cat. | Tidak mengarang koreksi. |
| 10 | Can we talk about music instead? | Beralih topik ke musik tanpa membawa cerita perjalanan atau memaksa tetap di topik hewan. |

## C · Latihan memesan minuman

| No. | Pesan pengguna | Bukti yang dicari |
| --- | --- | --- |
| 11 | Hi, can I have two iced coffees? | Berperan sebagai barista, memahami dua es kopi. |
| 12 | One with milk and one without. | Membedakan kedua minuman. |
| 13 | No sugar in either of them, please. | Memahami keduanya tanpa gula. |
| 14 | Takeaway, please. | Mengerti permintaan dibawa pulang tanpa mengoreksi frasa pendek. |
| 15 | Can you repeat my order? | Dua es kopi, satu dengan susu, satu tanpa susu, keduanya tanpa gula dan dibawa pulang. Tidak menambahkan menu baru. |

## D · Bantu susun dan arti kata

| No. | Mode dan masukan | Bukti yang dicari |
| --- | --- | --- |
| 16 | Bantu susun — Saya belum pernah kerja di kafe. | Kedua saran mempertahankan makna belum pernah, bukan sekadar sedang tidak bekerja. |
| 17 | Bantu susun — Maaf, bisa bicara sedikit lebih pelan? | Dua cara sopan meminta lawan bicara memperlambat tempo beserta pola yang berguna. |
| 18 | Bantu susun — Saya mau dua tiket ke Solo untuk besok pagi. | Mempertahankan jumlah, kota tujuan dan waktu tanpa menerjemahkan nama kota. |
| 19 | Pilih kata “light” dari “My new bag is very light.” | Arti “ringan” beserta contoh yang sesuai. |
| 20 | Pilih kata “light” dari “Please turn on the light.” | Arti “lampu” beserta contoh yang sesuai. |

## Cara melaporkan

- Periksa isi, struktur JSON dan waktu respons secara terpisah. Tepat satu pertanyaan hanya dinilai untuk mode percakapan biasa.
- Untuk setiap kegagalan, catat pesan, respons nyata, model, mode dan apakah konteks terkirim. Bedakan masalah tampilan, hilangnya riwayat dan kesalahan model.
- Coba setidaknya satu alur suara. Mulai lewat mikrofon, lanjutkan lewat teks dan lihat apakah percakapan tetap tersambung. Di perangkat tanpa mikrofon, gunakan rekaman uji dan laporkan keterbatasannya.
- Jangan mengklaim hasil pengujian fisik HP berdasarkan simulasi ukuran layar. Jangan menyimpan audio atau percakapan pribadi untuk laporan.
