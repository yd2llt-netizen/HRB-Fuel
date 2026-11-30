# HRB FUEL v0.7.3 — Monitoring Keluar–Masuk Solar per Site

## Masalah yang diperbaiki

Dashboard Admin Logistik Site sebelumnya berisi akses cepat, bukan laporan mutasi aktual. Pada modul inventaris lama, tabel histori hanya menampilkan penerimaan/transfer/opname dari `hrb_fuel_v07.movements`, sehingga transaksi `FILL` (pengisian solar ke kendaraan dan alat) tidak tercantum.

## Perubahan

1. **Dashboard Home Admin Logistik Site** kini menampilkan ringkasan stok dan tabel transaksi aktual di bawah kartu mode kerja aktif. Kepala Logistik dan Admin Logistik Pusat juga dapat melihat ringkasan pada Beranda menurut kewenangan.
2. **Manajemen Stok Solar → Dashboard Mutasi Lengkap** menjadi tab pertama, menampilkan data yang sama. Tab **Saldo & Rekonsiliasi** tetap tersedia; tidak ada fitur stok lama yang dihapus.
3. Setiap pengisian memuat waktu, site/stasiun, tangki, kode unit, nomor polisi, nama driver sesuai profil atau snapshot permohonan, jumlah solar keluar aktual, petugas pencatat, nomor voucher, saldo sebelum dan sesudah.
4. Jenis mutasi `OPENING`, `RECEIPT`, `TRANSFER_IN`, `TRANSFER_OUT`, `OPNAME`, dan **`FILL`** berasal dari ledger stok yang sama.
5. Filter site, tangki, jenis, periode WITA (inclusive date), dan paginasi server 25 baris. Ringkasan dan jumlah transaksi menghitung **seluruh data yang cocok dengan filter**, bukan hanya satu halaman.
6. **Saldo saat ini** adalah saldo aktual terkini dari `tank_balances`, tidak dimundurkan karena filter tanggal historis; dinyatakan eksplisit di UI.
7. Kontrol akses dipaksakan di fungsi server. Admin Site tidak dapat melihat site di luar penugasannya, termasuk lewat perubahan parameter RPC.

**Catatan:** Transfer antartangki menghasilkan dua entri ledger (masuk dan keluar), sehingga jumlah baris mutasi bukan selalu jumlah dokumen atau jumlah kendaraan. Voucher yang disetujui tetapi belum direalisasikan bukan termasuk solar keluar.

## Keamanan dan akurasi

- RPC `public.hrb_v073_stock_report` bersifat *read-only*; fungsi tidak menulis tabel dan tidak memodifikasi voucher, saldo, pengajuan, meter, atau approval.
- Fungsi menggunakan `hrb_fuel_v05.actor()` dan `hrb_fuel_v07.can_read_site()`, bukan role dari browser.
- Penolakan eksplisit dilakukan jika filter site/tangki berada di luar kewenangan.
- Identitas driver diambil dari `profiles` atau snapshot `requests`. Jika data asli belum ada, UI menyatakan belum tercatat dan tidak merekayasa nama.
- Saldo sebelum transaksi dihitung dari `balance_after - delta_liters` pada ledger setiap tangki; bukan menghitung dari pagination.
- Pengguna tidak boleh memperbaiki riwayat dengan edit SQL langsung.

## Urutan rollout

1. Backup Supabase **HRB FUEL** Production; simpan baseline total `requests`, `events`, `fulfillments`, `stock_ledger`, dan `tank_balances`.
2. Uji SQL `database/HRB_FUEL_v0.7.3_stock_report.sql` pada database staging/salinan yang mengandung transaksi pengisian.
3. Jalankan `database/HRB_FUEL_v0.7.3_UAT_checks.sql`, pastikan hitungan dan integritas ledger konsisten. Lakukan pemeriksaan role dengan akun nyata (Admin Site terkait/tidak terkait, Kepala Logistik, Admin Pusat, Driver).
4. Setelah lolos UAT, di jendela perubahan terencana, pasang SQL di Production **sebelum** deployment frontend baru.
5. Gabungkan Pull Request GitHub yang lulus build ke `main`, pastikan Cloudflare Pages deploy versi 0.7.3.
6. Logout/login atau hard refresh. Buka Dashboard Admin Site dan Monitoring Stok Solar. Cocokkan jumlah transaksi FILL, liter, nama driver dan saldo terhadap SQL dan bukti pengisian.
7. Pastikan pengajuan, approval, QR, voucher, stock opname dan pembatalan v0.7.2.1 masih berfungsi.

## Checklist penerimaan

- [ ] Pada Admin Logistik Site, riwayat pengisian muncul di Beranda (bukan sekadar shortcut).
- [ ] Empat transaksi yang dilaporkan pengguna ditemukan **bila memang sudah masuk ledger**, tanpa membatasi daftar ke 100 mutasi inventaris terakhir.
- [ ] FILL menampilkan kendaraan/unit, driver, liter aktual, tangki dan saldo sebelum/sesudah.
- [ ] Saldo sesudah di transaksi yang sama cocok dengan `stock_ledger.balance_after`.
- [ ] Filter site untuk Admin Site hanya menunjukkan site yang dia berhak lihat.
- [ ] Mengubah `p_site`/ `p_tank` lewat console ke site lain ditolak server (42501).
- [ ] Filter tanggal menggunakan WITA, jumlah mutasi dan total liter tidak hanya dari halaman aktif.
- [ ] Saldo saat ini tetap aktual walaupun filter tanggal dibuat historis.
- [ ] Penerimaan, transfer dua sisi, opname, dan saldo awal punya tipe yang benar.
- [ ] Pengajuan APPROVED tanpa realisasi **tidak** muncul sebagai stok keluar.
- [ ] SQL UAT tidak menemukan FILL tanpa relasi atau ketidaksesuaian saldo.
- [ ] Total saldo produksi dan jumlah transaksi tidak berubah akibat instalasi fungsi baca-saja.

## Batasan

- Belum ada koreksi transaksi selesai, ekspor Excel, atau dashboard efisiensi konsumsi. Fokus ini adalah data mutasi yang benar, dapat diverifikasi, dan mudah dilihat Admin Site.
- Pemeriksaan build TypeScript/React bukan bukti migrasi Supabase berhasil. Harus melakukan UAT database dan role.
- Kode dan migrasi dikomit ke GitHub tetapi tidak otomatis memasang SQL ke Supabase.
