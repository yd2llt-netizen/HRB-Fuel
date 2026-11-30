# Kepala Logistik — Akses Global HRB FUEL

Kebijakan: role `HEAD_LOGISTICS` mencakup seluruh site dan departemen PT Hutan Rindang Banua. Form Tambah Karyawan, Edit Akun, Lengkapi Profil, dan pemulihan akun terarsip tidak meminta Site Karyawan maupun Departemen untuk role ini. Saat disimpan, `site_id`, `department_id`, dan `station_id` dikirim sebagai `null`.

Akun role lainnya tetap mengikuti aturan masing-masing, termasuk site wajib untuk Admin Logistik Site dan stasiun wajib untuk Petugas Pengisian.

Tidak diperlukan SQL baru untuk perubahan formulir karena RPC edit, restore, dan orphan sebelumnya menerima nilai null, sementara alur persetujuan final v0.5 memeriksa role HEAD_LOGISTICS pada seluruh site. Jika akun Kepala Logistik lama punya site/departemen, gunakan **Edit** → simpan untuk mengosongkan penempatan tersebut.

## UAT
- Tambah akun Kepala Logistik: hanya nama, email, kode, role yang ditampilkan. Submit mengirim scope kosong (null).
- Edit role lain menjadi Kepala Logistik: site dan departemen hilang dan tersimpan null.
- Edit Kepala Logistik lama: lokasi dan departemen tersimpan null.
- Beralih kembali ke Site Logistics Admin: field site kembali muncul dan wajib dipilih.
- Role Kepala Logistik tidak bisa mengubah site/dept lewat formulir; izin persetujuan tetap divalidasi server.
- Uji tanpa login / role non-admin; fungsi pengelolaan akun harus ditolak server.
- Uji seluruh alur approval dan pengajuan lintas site pada data percobaan.
