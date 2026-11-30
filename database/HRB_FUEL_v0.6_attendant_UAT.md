# HRB FUEL v0.6 — Full Approve → Petugas Pengisian → Realisasi Solar

## Masalah yang diselesaikan
v0.5.1 menyelesaikan approval sampai `APPROVED`, tetapi `FUEL_ATTENDANT` belum memiliki menu antrean dan belum termasuk izin daftar pengajuan. Modul v0.6 menambahkan **Antrean Pengisian BBM** yang disaring dengan `public.user_roles.station_id`, bukan site unit atau nama akun.

## Perubahan
- **Petugas Pengisian BBM**: menu Antrean Pengisian BBM; daftar voucher final aktif, selesai, dan kedaluwarsa untuk stasiun tugas sendiri.
- **Kepala Logistik**: buka menu Saldo Awal Tangki, masukkan liter stok fisik awal yang telah diverifikasi (satu kali per tangki).
- **Realisasi**: petugas memilih tangki di stasiun yang sesuai, mengisi liter aktual ≤ disetujui dan ≤ stok, lalu konfirmasi. Database mengurangi saldo stok dalam satu transaksi dan menulis `fulfillments`, `stock_ledger`, dan `hrb_fuel_v05.events`. Pengajuan yang sama tidak boleh diselesaikan dua kali.
- **Kedaluwarsa**: setelah `expires_at` (24 jam dari final approval), realisasi ditolak pada server; pengajuan lama tetap tersimpan sebagai histori. Untuk pengisian nyata perlu pengajuan baru.
- **Tanpa akses stasiun**: akun Petugas Pengisian wajib memiliki satu role `FUEL_ATTENDANT` aktif dengan `station_id` yang tepat; belum dipetakan → tidak menampilkan antrean.
- **Pembatasan**: APP_ADMIN / HEAD_LOGISTICS dapat memantau antrean global, tetapi hanya Petugas Pengisian berwenang untuk menyelesaikan transaksi. Admin tidak bisa menyelesaikannya atas nama petugas.

## Pengaktifan (urut wajib)
1. Pastikan migrasi v0.5 dan v0.5.1 sudah berjalan; pengajuan yang diuji berstatus `APPROVED`.
2. **Backup database dan verifikasi tangki serta saldo fisik.** Jangan input stok estimasi atau angka percobaan di database produksi.
3. Buka Supabase SQL Editor (project HRB Fuel), jalankan seluruh `database/HRB_FUEL_v0.6_attendant.sql`.
4. Periksa hasil `tabel_realisasi=true`, `tabel_stok=true`, `petugas_dapat_memanggil_queue=true`, dan `tamu_diblokir=true`. Ini pemeriksaan GRANT; akses sebenarnya tetap diverifikasi fungsi menurut role/stasiun.
5. Deploy branch `main` terbaru ke Cloudflare Pages. Logout dan login ulang sebagai Petugas Pengisian.
6. Di **Manajemen Akun**, periksa akun petugas memiliki role aktif **Petugas Pengisian BBM** dan **Stasiun: KPO** (ID harus cocok dengan pilihan Stasiun Pengisian pada pengajuan).
7. Petugas membuka **Operasional BBM → Antrean Pengisian BBM**. Voucher yang telah `APPROVED`, stasiun sesuai, dan belum kedaluwarsa terlihat di **Menunggu Pengisian**.
8. Kepala Logistik membuka **Saldo Awal Tangki** dan menetapkan saldo fisik benar yang telah dia verifikasi (satu kali per tangki).
9. Petugas dapat memilih **Proses Pengisian**, memilih tangki, memasukkan liter aktual, dan menyelesaikan. Database mengurangi stok setelah transaksi berhasil.

## UAT wajib — lakukan pada data uji dan tangki uji yang benar-benar dikhususkan untuk pengujian
- [ ] Akun petugas stasiun KPO hanya melihat pengajuan `APPROVED` untuk stasiun KPO, bukan stasiun lain.
- [ ] Petugas nonaktif / tanpa role atau station_id ditolak.
- [ ] Pengajuan `DEPT`, `SITE`, `HEAD`, `REJECTED` tidak muncul.
- [ ] Pengajuan `APPROVED` yang melewati `expires_at` muncul sebagai kedaluwarsa, tidak bisa diproses.
- [ ] Satu pengajuan `APPROVED` yang belum kedaluwarsa tampak di Menunggu Pengisian.
- [ ] Kepala Logistik bisa membuka satu saldo tangki tanpa pernah menimpa saldo tangki yang sudah diinisialisasi.
- [ ] Petugas tidak bisa merealisasikan sebelum saldo awal tangki tersedia.
- [ ] Isi liter melebihi persetujuan atau stok ditolak oleh database (bukan hanya browser).
- [ ] Tangki di stasiun lain ditolak.
- [ ] Dua transaksi simultan untuk permintaan sama: hanya satu berhasil.
- [ ] Dua permintaan serentak terhadap tangki sama tidak menghasilkan stok negatif.
- [ ] Stok berkurang sesuai liter aktual, tidak menurut liter disetujui.
- [ ] Realisasi tidak dapat diproses dua kali dan tercatat di log transaksi.
- [ ] APP_ADMIN dan HEAD_LOGISTICS bisa melihat antrean tetapi tidak bisa menyelesaikan pengisian.
- [ ] Pengajuan yang sudah selesai tampil sebagai **Selesai** dengan liter realisasi, bukan Ready.

## Pemeriksaan SQL baca-saja
```sql
-- Voucher final beserta stasiun (hindari membagikan data personal secara publik).
SELECT r.id,r.station_label,r.unit_label,r.status,
       r.approved_at,r.expires_at,
       f.actual_liters,f.completed_at
FROM hrb_fuel_v05.requests r
LEFT JOIN hrb_fuel_v06.fulfillments f ON f.request_id=r.id
WHERE r.status='APPROVED'
ORDER BY r.approved_at DESC LIMIT 30;

-- Role petugas dan stasiun yang ditugaskan.
SELECT p.full_name,ur.role_code::text,ur.is_active,st.name AS stasiun_tugas
FROM public.user_roles ur
JOIN public.profiles p ON p.id=ur.user_id
LEFT JOIN public.fuel_stations st ON st.id=ur.station_id
WHERE ur.role_code::text='FUEL_ATTENDANT';
```

## Catatan ruang lingkup
Ini merupakan fondasi pengisian real-time dan saldo awal yang terkendali. Fitur stock opname berkala dengan approval Kepala Logistik, koreksi transaksi selesai, sinkronisasi voucher QR, dan efisiensi km/L masih fase berikutnya. Jangan menggunakan modul ini untuk operasional penuh sampai UAT dan rekonsiliasi stok nyata lulus.

**Jangan menjalankan fungsi `hrb_v06_complete` langsung dari SQL Editor sebagai superuser untuk memaksa bypass role.** Semua realisasi wajib dilakukan dari login Petugas Pengisian BBM agar actor dan stasiun terverifikasi.
