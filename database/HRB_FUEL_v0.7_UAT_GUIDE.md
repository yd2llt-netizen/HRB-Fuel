# HRB FUEL v0.7 — Fuel Inventory Management

## Lingkup rilis
- **Penerimaan supplier**: Admin Logistik Site (pada site tangki) atau Kepala Logistik mencatat liter masuk dengan nomor DO/surat jalan unik per tangki. Stok dan ledger bertambah dalam satu transaksi.
- **Transfer antar tangki**: hanya dalam **site yang sama**. Saldo tangki asal berkurang, tujuan bertambah, dua entri ledger dicatat atomik dan jumlah bersih transfer adalah nol.
- **Stock opname**: Admin Logistik Site mengusulkan hasil hitung fisik dan alasan. Kepala Logistik berwenang menyetujui/menolak. Saldo hanya berubah pada **persetujuan** dan hanya jika sejak pengajuan tidak ada mutasi stok lain. Jika ada perubahan stok sementara, kepala wajib menolak dan meminta hitung ulang.
- **Frekuensi stock opname**: Kepala Logistik menetapkan interval 1–365 hari **per tangki**. Riwayat pengaturan dicatat dalam `hrb_fuel_v07.opname_rule_audit`.
- **Monitoring**: Stok per tangki dan stasiun/site, minimum stok, jatuh tempo opname, indikasi selisih saldo sistem dengan ledger, histori terbaru 100 mutasi, 100 pengajuan opname.
- **Hak akses**: `APP_ADMIN` dan `CENTRAL_LOGISTICS_ADMIN` hanya membaca; `SITE_LOGISTICS_ADMIN` menambah penerimaan/transfer dalam site sendiri dan mengusulkan opname; `HEAD_LOGISTICS` mengelola penerimaan/transfer seluruh site, memutuskan opname, dan menetapkan frekuensi. Akun biasa tidak diberi akses.
- **Prasyarat stok**: Saldo awal per tangki harus telah dikonfirmasi Kepala Logistik dalam menu v0.6 sebelumnya. Migrasi tidak menebak saldo atau memasukkan contoh transaksi.

## Instalasi
1. Ambil backup database; ekspor saldo, ledger, dan daftar tangki sebagai bahan rekonsiliasi.
2. Pastikan SQL v0.5/v0.5.1/v0.6/v0.6.1/v0.6.2 sudah terpasang.
3. Jalankan satu file `database/HRB_FUEL_v0.7_inventory.sql` melalui Supabase SQL Editor project HRB FUEL. Ini memodifikasi constraint ledger agar mendukung jenis mutasi baru, tetapi **tidak menambah/menghapus transaksi stok atau mengubah saldo saat migrasi**.
4. Pastikan hasil terakhir: `mutasi_tersedia=true`, `opname_tersedia=true`, `pengguna_login_bisa_melihat=true`, `tamu_diblokir=true`.
5. Periksa Cloudflare deployment menggunakan commit frontend v0.7 terbaru, lalu logout/login sebagai akun terkait.
6. Menu baru **Operasional BBM → Manajemen Stok Solar** tampil bagi role Logistik. Kepala Logistik masih dapat mengakses **Saldo Awal Tangki** untuk inisialisasi tangki yang belum memiliki saldo.
7. Jalankan `database/HRB_FUEL_v0.7_UAT_checks.sql` untuk membaca rekonsiliasi database. Lakukan pengujian dengan tangki/site **uji khusus**, bukan mengubah stok produksi untuk sekadar demonstrasi.

## UAT wajib
- [ ] Admin Logistik Site tidak bisa mencatat mutasi tangki di site lain.
- [ ] Admin Logistik Pusat dan APP_ADMIN bisa memonitor tetapi tidak bisa memposting stok.
- [ ] Penerimaan dengan nomor referensi yang sama pada tangki yang sama ditolak.
- [ ] Penerimaan melebihi kapasitas ditolak tanpa mutasi.
- [ ] Transfer lintas site ditolak tanpa mutasi; transfer dalam site benar-benar menghasilkan dua ledger dengan total perubahan nol.
- [ ] Transfer kekurangan stok ditolak; transfer ke tangki melebihi kapasitas ditolak.
- [ ] Pengguna tidak bisa melakukan transaksi pada tangki yang belum punya saldo awal, tidak aktif, atau site tidak aktif.
- [ ] Dua permintaan stok bersamaan tidak menghasilkan saldo negatif maupun oversold.
- [ ] Hasil transaksi sukses mencatat ID unik dan tidak menggandakan stok saat memakai UUID yang sama.
- [ ] Selisih `available_liters` dengan jumlah ledger = 0; sistem menolak posting jika ledger sudah tidak seimbang.
- [ ] Usulan opname tidak langsung mengubah stok; hanya satu usulan pending per tangki.
- [ ] Head Logistics menyetujui opname: tercatat status, actor, waktu, ledger adjustment dan saldo final.
- [ ] Head Logistics menolak opname: tanpa mutasi, disertai alasan.
- [ ] Jika ada penerimaan/pengisian/transfer setelah usulan opname, approval lama ditolak sebagai stale.
- [ ] Head Logistics bisa mengubah frekuensi stock opname per tangki dan audit perubahan tersimpan.
- [ ] Akun lain tidak dapat memanggil RPC dengan ID tangki milik site berbeda.
- [ ] Uji tampilan HP, koneksi terputus, dan print/report sesuai kebutuhan berikutnya.

## Batasan rilis v0.7
- Penerimaan dan transfer menggunakan referensi dokumen tekstual; **belum ada unggah PDF/foto DO**.
- Transfer hanya **dalam satu site**. Transfer antar-site/fuel truck akan melalui pengembangan tersendiri dengan serah terima.
- Koreksi transaksi pengisian yang sudah selesai dengan approval Kepala Logistik **belum termasuk**; tidak boleh mengedit ledger secara langsung. Rancang koreksi auditable di v0.7.1.
- Pengingat jatuh tempo stock opname baru ditampilkan di dashboard; push/email notifikasi masih fase berikutnya.
- Ini belum siap produksi penuh sebelum UAT, audit RLS/SQL advisor, dan pemeriksaan stok lapangan selesai.
