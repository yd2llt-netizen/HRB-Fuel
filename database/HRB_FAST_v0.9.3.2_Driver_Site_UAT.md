# HRB FAST v0.9.3.2 — UAT Pilihan Kendaraan dan Site Pengisian

## Tujuan
Driver/Operator memilih **kendaraan aktif dari seluruh site** dan **site pengisian BBM** secara terpisah. Dropdown stasiun hanya memuat stasiun aktif dari site pengisian tersebut.

Alur untuk pengajuan baru tetap dikendalikan **server**, menggunakan `fuel_stations.site_id` sebagai `requests.filling_site_id`:

1. Admin Logistik Site pengisian (`SITE_LOGISTICS_ADMIN`)
2. Atasan/Kepala Site pengisian (pemetaan `hrb_site_approval.assignments`, role `DEPARTMENT_APPROVER`)
3. Kepala Logistik **global** (`HEAD_LOGISTICS`) → status APPROVED; voucher berlaku 24 jam.

Kendaraan dapat memiliki `units.site_id` berbeda dari site pengisian. Tidak perlu izin dari site asal kendaraan sebagai tahap tambahan.

## Cara verifikasi setelah deploy v0.9.3.2

- [ ] Buka `/hrb-deploy-check.json`; pastikan `ui` = `v0.9.3.2`.
- [ ] Login sebagai Driver di Site A. Di Pengajuan BBM, kendaraan dari Site A dan Site B yang aktif **harus terlihat**. Bila tidak, evaluasi RLS SELECT `public.units` untuk Driver; UI tidak dapat melewati batas akses database.
- [ ] Pilih kendaraan Site A, lalu `Site Pengisian BBM` Site B; pilihan stasiun hanya milik Site B.
- [ ] Site pengisian berubah B → C; pilihan stasiun B harus **dibersihkan** (atau otomatis dipilih ulang apabila Site C hanya memiliki satu stasiun).
- [ ] Cari unit lewat kode/plat. Pengajuan harus menggunakan unit yang benar meski `units.site_id` berbeda dari `fuel_stations.site_id`.
- [ ] Gunakan KM/HM awal yang valid, jumlah liter, dan keperluan. Kirim **hanya menggunakan pengajuan uji yang disetujui tim operasional**.
- [ ] Periksa `requests.filling_site_id` = site stasiun yang dipilih; `requests.owner_site_id` = site asli unit.
- [ ] Admin Logistik Site B dapat melihat/memproses pengajuan Site B; Admin Site A tidak dapat menyetujuinya.
- [ ] Atasan/Kepala Site B dapat menyetujui sesuai pemetaan; Atasan Site A tidak dapat.
- [ ] Kepala Logistik global dapat memberikan approval final, dan voucher terbit dengan `expires_at` 24 jam setelah final.
- [ ] Coba site tanpa stasiun aktif, unit nonaktif, unit dengan pengajuan aktif, dan KM/HM yang belum ditutup: submit harus diblokir dengan pesan informatif.
- [ ] Uji cancel, tombol Detail/Proses, preview Voucher, dan scan QR unit untuk memastikan tidak ada regresi.
- [ ] Tidak ada perubahan saldo tangki atau konsumsi BBM dari pengajuan dan persetujuan saja.

## Ketentuan keamanan
Tidak ada migrasi SQL baru untuk pembaruan antarmuka ini. API `hrb_v072_submit` tetap memverifikasi unit, site/stasiun, mapping Atasan, Admin Site, Kepala Logistik, meter dan pengajuan ganda pada server.

**Jangan menyetujui atau merealisasi transaksi produksi hanya untuk pengujian.**
