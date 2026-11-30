# HRB FUEL v0.6.1 — Wajib Scan QR Unit sebelum Pengisian

## Perbaikan alur
- v0.6 sebelumnya memperbolehkan Petugas langsung memilih tangki dan liter. v0.6.1 **mewajibkan scan QR identitas unit terlebih dahulu**.
- Barcode/QR Code yang sudah dicetak Master Kendaraan tetap dapat digunakan. Format existing: `HRBFUEL:UNIT:<UUID unit>`.
- Menu Petugas: **Antrean Pengisian BBM → Scan QR Unit → Verifikasi Database → Pilih Tangki → Catat Liter Aktual → Selesaikan Pengisian**.
- Jika QR tidak cocok dengan unit pada voucher, scan ditolak.
- Database menyimpan catatan verifikasi untuk **akun petugas + pengajuan + unit + versi voucher**, dengan batas berlaku **15 menit**. Ketika tombol Selesaikan ditekan, SQL memastikan verifikasi ini masih valid.
- Persetujuan final `APPROVED`, masa berlaku 24 jam, stasiun tugas, stok tangki, liter ≤ jumlah disetujui, dan larangan realisasi ganda tetap wajib lolos.

## Pemasangan
1. Pastikan SQL `database/HRB_FUEL_v0.6_attendant.sql` telah terpasang pada project Supabase HRB Fuel.
2. **Backup database** dahulu. Jalankan `database/HRB_FUEL_v0.6.1_QR_required.sql` via Supabase SQL Editor. Ini **mengganti** logika fungsi `hrb_fuel_v06.complete` agar memerlukan scan, dan menambah tabel `scan_verifications` di schema privat.
3. Pastikan hasil `tabel_scan_tersedia=true`, `akun_login_bisa_memanggil=true`, `anonim_diblokir=true`.
4. Pastikan deployment Cloudflare sudah menggunakan commit frontend v0.6.1. Reload dan login ulang.
5. Di HP Android / browser kompatibel, login sebagai akun **Petugas Pengisian BBM** sesuai stasiun, buka Antrean, pilih **Scan QR Unit**, izinkan kamera.
6. Arahkan kamera ke QR **unit fisik yang datang**, bukan QR voucher atau QR lain. Setelah sukses, barulah formulir realisasi muncul.

## UAT wajib
- [ ] Voucher belum `APPROVED` tidak tersedia pada antrean.
- [ ] Voucher `APPROVED` pada stasiun petugas terlihat di READY, dengan tombol **Scan QR Unit**.
- [ ] QR label unit yang benar membuka formulir setelah konfirmasi dari server.
- [ ] QR unit lain ditolak dengan pesan kecocokan.
- [ ] Tanpa QR, pemanggilan `hrb_v06_complete` langsung ditolak server (`42501`), tidak mengurangi stok.
- [ ] Petugas dari stasiun lain ditolak memverifikasi.
- [ ] Scan voucher `APPROVED` yang sudah lewat 24 jam ditolak.
- [ ] Setelah 15 menit, realisasi ditolak dan harus scan lagi.
- [ ] Mengubah versi pengajuan membatalkan hasil scan lama.
- [ ] QR dipindai dua kali tidak membuat transaksi pengisian ganda.
- [ ] Isi aktual ≤ persetujuan dan ≤ stok, stok berkurang tepat setelah transaksi berhasil.
- [ ] Periksa di HP Android, Chrome desktop, dan Safari iOS. Kamera memerlukan HTTPS, izin kamera, dan browser yang mendukung getUserMedia.

## Catatan keamanan
QR **identitas statis** bukan bukti fisik yang tidak bisa dipalsukan; foto atau salinan label dapat disalahgunakan. Scan wajib mengurangi salah pilih unit dan menambahkan jejak audit, tetapi tidak cukup sebagai pembuktian kehadiran unit. Untuk keamanan lebih lanjut, gunakan pemeriksaan fisik oleh Petugas, dan bila dibutuhkan QR dinamis bertanda tangan server + bukti GPS/photo yang tervalidasi. Jangan menyimpan kredensial rahasia di QR publik.

## Ruang lingkup
Migrasi tidak memodifikasi transaksi selesai atau stok. Tidak ada fallback ketik ID manual untuk melewati langkah scan. Jika kamera tidak bisa dipakai, lakukan perbaikan izin/browser terlebih dahulu.

**Belum berarti siap produksi** sampai uji silang role, perangkat HP, verifikasi stok, dan audit selesai.
