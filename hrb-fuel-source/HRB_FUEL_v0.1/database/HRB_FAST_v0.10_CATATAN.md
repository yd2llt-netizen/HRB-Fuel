# HRB FAST v0.10.0 — catatan

Perubahan ini frontend. Database tidak diubah.

- Model 5 peran hanya di tampilan: APP_ADMIN tampil "Super Admin", SITE_LOGISTICS_ADMIN dan FUEL_ATTENDANT tampil "Admin Logistik",
  DEPARTMENT_APPROVER tampil "Kepala Site". Kode peran di database tidak berubah, jadi aturan akses (RLS) tetap aman.
- Admin Logistik yang hanya punya peran SITE_LOGISTICS_ADMIN bisa membuka layar scan, tetapi server tetap menolak
  selesai-isi bila akun itu belum punya peran FUEL_ATTENDANT. Beri peran FUEL_ATTENDANT (dengan stasiun) lewat Manajemen Akun
  atau SQL setelah disetujui.
- Impor riwayat: jalankan `HRB_FAST_v0.10_import_riwayat.sql` (opsional, belum dijalankan). Tanpa itu tombol Impor menampilkan pesan.
- Template/ekspor mengikuti kolom dan nilai tabel DashLog (bbm_trx). Rumus PENGGUNAAN dan SALDO dibuat dari kolomnya,
  belum dicocokkan dengan file ekspor asli DashLog.
