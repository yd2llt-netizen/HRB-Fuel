# Pengujian Pengajuan BBM v0.5.1 — KPO

## Target
Akun Operator (`DRIVER_OPERATOR`) mengirim satu pengajuan uji untuk stasiun KPO hingga tersimpan dan terlihat dengan status `DEPT` (menunggu Atasan Site Pengisian). **Tahap ini belum memotong stok atau membuat voucher.**

## Diagnosis
1. Login sebagai Admin → Persetujuan → Pemetaan Atasan Site → lihat **Kesiapan Pengajuan per Site**.
2. Jalankan `database/HRB_FUEL_v051_diagnosis_pengajuan.sql` melalui Supabase SQL Editor. SQL hanya SELECT.
3. Di baris stasiun KPO periksa `hasil_diagnosis`. Perbaiki berdasarkan pesan pertama yang muncul, lalu ulangi pemeriksaan:
   - **Belum ada pemetaan**: pilih site **yang dipakai stasiun KPO**, bukan site unit; pilih Atasan Site aktif; klik **Simpan Atasan Site**.
   - **Atasan tidak memenuhi syarat**: cek profil aktif, `archived_at IS NULL`, `profiles.site_id` cocok, role `DEPARTMENT_APPROVER` aktif. Bila ada beberapa calon atasan, Admin memilih salah satu.
   - **Admin Logistik Site belum aktif**: harus ada setidaknya satu akun aktif role `SITE_LOGISTICS_ADMIN` dengan `user_roles.site_id = filling_site_id`.
   - **Kepala Logistik belum aktif**: harus ada minimal satu akun aktif role `HEAD_LOGISTICS` (tanpa pembatasan site).
4. Gunakan menu Manajemen Akun untuk perbaikan profil, role, atau site. JANGAN mengedit data approval langsung lewat SQL kecuali penyebab terdiagnosis.
5. Setelah diagnosis `SIAP`, logout Admin → login akun Operator → pilih unit aktif, stasiun KPO, jumlah uji masuk akal, keperluan **"UJI SISTEM BBM - JANGAN DILAKUKAN PENGISIAN"** → **Kirim Pengajuan** sekali.
6. Pastikan pesan berhasil dan data baru muncul dengan status **Atasan Site Pengisian** (`DEPT`). Bila ada error, kirim teks error asli.
7. Login Atasan Site: buka Pengajuan & Approval → proses pengajuan uji; lanjutkan hanya ketika tanda tangan, role/site dan seluruh tahapan teruji.

## Mengapa akun atasan saja tidak cukup?
Frontend memiliki dua konsep: role pengguna dan mapping `hrb_site_approval.assignments` satu row per site. Backend `hrb_fuel_v05.submit` memeriksa keduanya, selain Admin Logistik Site dan Kepala Logistik. Stasiun `fuel_stations.site_id` menentukan site pengisian, bukan `units.site_id`.

## Catatan keamanan
- SQL diagnosis tidak menulis data, mengubah RLS, atau memberikan role baru.
- Hindari pengajuan 5000 L untuk Light Vehicle kecuali benar-benar valid secara bisnis. Untuk pengujian, gunakan jumlah wajar, dan jangan realisasikan pengisian.
- Tanpa akses konektor Supabase ke project, hasil database live dan submit akhir perlu divalidasi dari akun pengguna.
