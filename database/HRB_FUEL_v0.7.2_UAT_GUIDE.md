# HRB FUEL v0.7.2 — Approval Baru dan Pengendalian KM/HM

## Ruang lingkup yang disetujui
Urutan terbaru untuk pengajuan baru: **Driver/Operator → Admin Logistik Site (validasi pertama) → Atasan/Kepala Site (approval kedua) → Kepala Logistik (final) → Petugas Pengisian scan QR unit → realisasi BBM**. Driver wajib mencatat KM Awal (LV) atau HM Awal (alat berat/mesin) pada pengajuan, lalu KM/HM Akhir ketika penggunaan unit selesai. Pengajuan berikutnya diblokir selama penggunaan v2 sebelumnya sudah direalisasikan tetapi KM/HM Akhir belum tercatat.

## Kompatibilitas pengajuan lama
- **workflow_version=1** adalah semua pengajuan sebelum migrasi; baris existing secara otomatis menerima default `1` tanpa migrasi/hapus histori. Urutan lama tetap `DEPT (Atasan Site) → SITE (Admin Logistik Site) → HEAD (Kepala Logistik)`.
- **workflow_version=2** digunakan hanya pada pengajuan **baru**. Urutannya `SITE (Admin Logistik Site) → DEPT (Atasan/Kepala Site) → HEAD (Kepala Logistik)`.
- Semua versi tetap memiliki status `APPROVED` setelah Kepala Logistik setuju; modul scan QR, stok, voucher 24 jam, dan bukti pengisian menggunakan status ini dan tidak perlu dirombak.
- SQL **tidak mengubah status, liter, saldo, riwayat, signature**, maupun timestamp pengajuan lama.
- Catatan KM/HM Akhir hanya diwajibkan pada **pengisian v2 yang sudah direalisasikan**. Catatan histori v1 yang sudah selesai tidak tiba-tiba diblokir karena dahulu tidak memiliki meter.

## Keamanan dan validasi
- Backend **wajib** memeriksa `units.meter_type` (KM/HM) dan angka meter awal tidak negatif, maksimal dua desimal, serta tidak mundur dari KM/HM akhir sebelumnya.
- `hrb_v072_submit` mengunci transaksi per unit untuk memblokir pengajuan bersamaan. Pengajuan pending DEPT/SITE/HEAD, voucher final yang masih valid tetapi belum direalisasikan, dan pengisian v2 yang belum memiliki meter akhir memblokir pengajuan baru pada unit yang sama.
- `hrb_v072_close_meter`: hanya pengaju yang login dengan role Driver/Operator boleh mengisi KM/HM Akhir; wajib sudah ada fulfillment, nilai akhir ≥ awal, **hanya satu kali**. Tabel privat `hrb_fuel_v072.meter_events` menyimpan audit START/END terpisah.
- Koreksi meter rusak/salah input **belum** dapat diedit sembarangan. Mekanisme koreksi administratif dengan alasan dan approval terpisah perlu dikembangkan agar tidak merusak audit.
- Fungsi submit v0.5 lama `hrb_v05_submit` menolak pengajuan baru agar client lama tidak dapat melewati validasi meter wajib. Deployment frontend dan pemasangan SQL harus dikoordinasikan untuk menghindari jeda pengajuan.
- Otorisasi persetujuan menggunakan role aktif dan site pengisian. Satu orang tidak dapat menyetujui dua tahapan pada revisi yang sama. Bukti tanda tangan tetap diwajibkan per pejabat.
- UI memperlihatkan status alur v1/v2, KM/HM Awal dan Akhir, serta kartu **KM/HM Akhir Wajib Diisi** setelah realisasi.
- Data unit dengan Master `meter_type` kosong/tidak valid ditolak; Master Unit perlu dikoreksi oleh Administrator, bukan diakali dengan nilai meter palsu.

## Urutan rilis yang aman
1. **Backup produksi** termasuk `hrb_fuel_v05.requests`, `events`, `hrb_fuel_v06.fulfillments`, `user_roles`, dan master unit. Ekspor daftar status aktif dan baris pembanding.
2. Uji migrasi `database/HRB_FUEL_v0.7.2_approval_meter.sql` pada database staging atau salinan sebelum menjalankannya di produksi.
3. Pada jendela pemeliharaan terencana, hentikan pengajuan baru sebentar. Jalankan migrasi di Supabase SQL Editor HRB FUEL. Migrasi tidak menyentuh stok.
4. Verifikasi SELECT hasil SQL: `meter_audit_tersedia=true`, `submit_baru_tersedia=true`, `tamu_submit_diblokir=true`; jumlah pengajuan lama sama sebelum/sesudah migrasi.
5. Pastikan Cloudflare Pages deploy commit `main` terbaru versi **0.7.2**. Logout dan login ulang, atau refresh tanpa cache.
6. Uji khusus di site/tangki **pengujian**, bukan membuat transaksi fiktif pada tangki produksi. Jalankan `database/HRB_FUEL_v0.7.2_UAT_checks.sql` setelahnya.

## UAT wajib
- [ ] Driver akun asli memilih unit KM/HM dan tidak bisa submit meter kosong, negatif, atau jenis meter salah.
- [ ] Driver tidak bisa submit dua pengajuan pending untuk satu unit, sekalipun di dua tab/browser.
- [ ] Setelah submit, baru `workflow_version=2`, status `SITE`, dan Admin Logistik Site **langsung** melihat tombol Proses.
- [ ] Admin Site lain hanya dapat melihat data yang memang diizinkan oleh hak akses, tanpa bisa menyetujui site berbeda.
- [ ] Admin Logistik Site mengoreksi liter disertai alasan → revisi baru tercatat; persetujuan Admin kemudian mengirim ke `DEPT` (Atasan/Kepala Site).
- [ ] Atasan/Kepala Site menyetujui → status `HEAD`, lalu Kepala Logistik menyetujui → `APPROVED` dengan voucher 24 jam.
- [ ] Tiap persetujuan memerlukan tanda tangan dan tidak bisa diselesaikan dua kali atau oleh pengaju sendiri.
- [ ] Pengajuan **v1 yang sudah berstatus `DEPT`** tetap harus melewati Atasan Site dahulu; v1 `SITE` tetap Admin Site.
- [ ] Petugas dapat memindai QR yang sesuai dan merealisasikan hanya setelah final approve.
- [ ] Setelah realisasi, Driver melihat kartu **KM/HM Akhir Wajib Diisi** dan pengajuan berikutnya pada unit itu diblokir.
- [ ] Driver mencatat KM/HM Akhir ≥ Awal dan nilai audit START/END tersimpan tepat satu kali.
- [ ] Akun Driver lain tidak bisa menutup penggunaan unit milik driver sebelumnya.
- [ ] Sesudah penutupan, pengajuan unit dapat dibuat lagi dengan KM/HM Awal yang tidak mundur dari Akhir terakhir.
- [ ] Voucher yang kedaluwarsa tanpa realisasi tidak memerlukan meter akhir; pengajuan baru bisa dilakukan.
- [ ] Rejected request tidak menyebabkan lock permanen; pengajuan baru dapat dibuat.
- [ ] SQL audit read-only menghasilkan 0 pelanggaran; periksa Supabase Auth, RLS, browser HP/PWA dan scan QR.

## Batasan rilis
- Belum ada koreksi meter dengan approval untuk meter rusak/rolling. Perlu workflow audit yang terpisah untuk pengecualian.
- Belum ada notifikasi otomatis atau dashboard efisiensi; akan ditindaklanjuti v0.7.3.
- Tidak ada pengujian produksi yang dianggap lulus hanya dari build React; pengujian SQL, real role, QR kamera, dan stock ledger tetap wajib.
