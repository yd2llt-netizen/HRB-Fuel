# HRB FUEL v0.5.1 — Atasan per Site Pengisian (tanpa departemen)

## Aturan
- Role tetap `DEPARTMENT_APPROVER`, label operasionalnya **Atasan Site**.
- Form akun Atasan Site: site **wajib**, departemen **tidak diminta** dan disimpan `null`.
- Setiap site pengisian memiliki **satu** atasan aktif pada `hrb_site_approval.assignments`. Satu atasan hanya dapat dipetakan ke site yang tercatat pada profilnya.
- Semua unit dari departemen dan site asal manapun mengikuti Atasan Site **tempat stasiun pengisian berada**.
- Urutan tetap Driver/Operator → Atasan Site Pengisian → Admin Logistik Site Pengisian → Kepala Logistik. Koreksi liter kembali ke Atasan Site.
- Pemetaan lama `public.hrb_approval_assignments` tidak dihapus tetapi tidak lagi menentukan persetujuan v0.5.
- Tanpa Atasan Site aktif, pengajuan baru pada site tersebut ditolak. Pengajuan DEPT yang masih terbuka membutuhkan pemetaan baru pada site pengisian.
- Hak akses diperiksa di database. Nama role internal dan referensi historis request tidak diubah.

## Pemasangan (penting urutan)
1. Pastikan SQL v0.4.2 (archive) dan v0.5 (request/approval) telah terpasang.
2. Jalankan `database/HRB_FUEL_site_approver_v051.sql` pada SQL Editor Supabase HRB FUEL.
3. Pastikan hasil SELECT menunjukkan `tabel_atasan_site = true`, `fungsi_pemetaan = true`, `tamu_diblokir = true`.
4. Pastikan commit frontend terbaru di Cloudflare sudah berhasil dideploy.
5. Administrator: buat/edit satu akun Atasan Site untuk tiap site; isi Site Karyawan, tidak perlu departemen.
6. Administrator: buka Persetujuan → Pemetaan Atasan Site, pilih site dan akun atasan aktif dengan site yang sama, simpan.
7. Uji lintas departemen serta lintas site sebelum dipakai secara operasional.

## UAT prioritas
1. Role Atasan Departemen dalam tambah/edit/pemulihan akun: Site wajib, Departemen tersembunyi dan `department_id = null`.
2. Coba petakan akun atasan site A ke site B: **ditolak**, tanpa perubahan.
3. Site pengisian A dapat hanya memiliki satu atasan aktif; penetapan ulang mengganti atasan sebelumnya dan mencatat audit.
4. Unit milik departemen X di site asal B yang mengisi di site A harus menuju Atasan Site A, bukan atasan site B/departemen X.
5. Atasan Site A tidak boleh melihat atau menyetujui permintaan untuk site pengisian B (kecuali orang tersebut juga memiliki role lain yang lebih luas).
6. Koreksi jumlah liter oleh Admin Logistik Site A mengembalikan ke Atasan Site A untuk persetujuan ulang.
7. Kepala Logistik tetap global; Admin Logistik Site tetap dibatasi site pengisian.
8. Pengajuan ditolak jika stasiun pengisian tidak aktif atau tidak ada Atasan Site aktif; status yang sudah APPROVED dan histori events tidak diubah.
9. Uji ulang perubahan profil: jika site atau role atasan diubah, mapping lama tidak memberikan hak karena ada pemeriksaan site+role+status secara langsung.
10. Uji fungsi pemetaan dari akun non-Administrator dan anon: harus ditolak, dan tidak boleh ada baris audit.
11. Uji riwayat audit `hrb_site_approval.assignment_audit` via SQL Editor (bukan browser). Perubahan harus tercatat.

**Batasan:** perubahan ini tidak mengaktifkan voucher digital, realisasi pengisian atau pengurangan stok.
