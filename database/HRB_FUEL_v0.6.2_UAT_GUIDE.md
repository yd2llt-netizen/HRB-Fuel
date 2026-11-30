# HRB FUEL v0.6.2 — Finalisasi Realisasi dan Bukti Transaksi

## Perubahan dari v0.6.1
- **Petugas**: setelah scan QR dan klik Selesaikan Pengisian yang dikonfirmasi database, sistem beralih ke tab **Selesai** dan menampilkan bukti transaksi.
- **Petugas / Kepala Logistik / Admin**: tombol **Lihat / Cetak Bukti** di tab Selesai. Data bukti diperoleh dari RPC baca-saja `hrb_v062_receipt`, bukan dibentuk dari input browser.
- **Bukti**: nomor referensi unik berbasis UUID asli, unit, stasiun, tangki, jumlah disetujui, liter aktual, catatan, pemohon, petugas, persetujuan, waktu scan, ID mutasi, saldo tepat setelah pengisian, histori approval dengan indikasi adanya versi tanda tangan.
- **Kegagalan koneksi setelah klik Selesai**: browser tidak otomatis mengulang transaksi. Petugas diarahkan memeriksa tab **Selesai** sebelum melakukan ulang, menghindari pengajuan berganda.
- **Tanggal dan zona waktu** mengikuti pengaturan browser/perangkat, dengan label zona waktu bila tersedia (bukan dipaksa WITA).
- **Bukti hanya ada jika pengisian sudah selesai** dan terdapat pasangan transaksi di ledger. Requester, petugas stasiun, Admin Logistik Site, Kepala Logistik, dan APP_ADMIN dapat membukanya berdasarkan otorisasi di backend.

## Aktivasi
1. Backup database terlebih dahulu. Pastikan migrasi v0.5 → v0.5.1 → v0.6 → v0.6.1 **sudah dipasang dan lulus pemeriksaan**.
2. Di Supabase SQL Editor project HRB FUEL, jalankan **`database/HRB_FUEL_v0.6.2_receipt.sql`**. Ini hanya menambahkan satu API **read-only**, tidak mengubah saldo atau historis.
3. Pastikan hasil `fungsi_bukti_tersedia = true`, `akun_login_bisa_memanggil = true` dan `anonim_diblokir = true`.
4. Pastikan Cloudflare Pages memakai commit main yang mengandung v0.6.2. Refresh/logout-login.
5. Login akun Petugas Pengisian yang telah memiliki role aktif di stasiun pengisian.
6. Untuk transaksi yang sudah **Selesai**: buka Antrean Pengisian BBM → **Selesai** → **Lihat / Cetak Bukti**.
7. Untuk transaksi pengujian baru: gunakan unit dan tangki khusus uji dengan stok awal yang diverifikasi; full approve → scan QR unit → input liter aktual wajar → selesai → cetak. Jangan masukkan stok fiktif pada tangki operasional.
8. Jalankan `database/HRB_FUEL_v0.6.2_UAT_checks.sql` untuk memeriksa relasi stok dan rekonsiliasi catatan.

## UAT prioritas — harus dibuktikan
- [ ] Bukti belum dapat diakses untuk voucher READY/EXPIRED yang belum direalisasikan.
- [ ] Voucher READY tanpa scan QR ditolak server.
- [ ] QR salah, petugas stasiun lain, approval kedaluwarsa, stok kosong, liter melebihi approved semuanya ditolak **tanpa mutasi stok**.
- [ ] Setelah realisasi, tepat satu fulfillment, satu ledger FILL, satu event COMPLETE; saldo berkurang sesuai liter aktual.
- [ ] Klik dua kali/dua perangkat atau putus jaringan setelah submit tidak menggandakan transaksi.
- [ ] Bukti dapat dibuka setelah reload serta dari browser lain yang memiliki hak yang sama.
- [ ] Bukti sesuai data di database (UUID pengajuan, liter, waktu, tangki, saldo setelah transaksi).
- [ ] Browser print menyajikan A4 portrait; karakter khusus pada nama/catatan tidak dapat disisipkan sebagai HTML/JS.
- [ ] Akun non-petugas tak berwenang, anon, dan petugas stasiun lain ditolak ketika meminta bukti by ID.
- [ ] Waktu pada bukti sesuai pengaturan zona waktu pengguna, tidak selalu diberi label WITA.
- [ ] Stok fisik disandingkan dengan ledger sebelum digunakan untuk operasional.

## Catatan penting
- **Belum** menciptakan invoice, voucher PDF resmi atau tanda tangan digital yang melekat; hanya menunjukkan apakah referensi tanda tangan di histori tersedia.
- Saldo pada bukti adalah **saldo setelah transaksi**, bukan saldo tangki saat ini.
- QR unit statis dapat disalin; verifikasi lapangan dan prosedur petugas tetap wajib.
- Stock opname dengan approval dan koreksi transaksi selesai belum menjadi cakupan v0.6.2 (lanjutan v0.7).
- Tidak ada pekerjaan otomatis/deploy produksi dilakukan oleh migrasi. Pengujian nyata tetap perlu dilakukan setelah SQL dan Cloudflare dirilis.
