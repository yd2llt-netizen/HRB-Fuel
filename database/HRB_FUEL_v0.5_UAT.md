# v0.5 UAT (uji dengan akun dan unit khusus pengujian)
1. Pasang SQL v0.4.2 terlebih dahulu. Jalankan SQL v0.5. Pastikan authenticated_allowed dan anonymous_blocked true.
2. Siapkan unit aktif, relasi site/departemen, stasiun, dan pemetaan atasan. Buat empat akun berbeda: driver, atasan, admin site pengisian, kepala logistik. Unggah tanda tangan tiga approver.
3. Driver ajukan 40 L untuk unit site lain, pilih stasiun yang sesuai. Driver lain tidak boleh membaca request.
4. Atasan pemilik unit setujui. Admin site lain tidak boleh melihat atau menyetujui request.
5. Admin site pengisian koreksi 35 L dan beri alasan. Status kembali DEPT; kepala logistik tidak boleh menyetujui sebelum atasan dan admin site memproses revisi.
6. Atasan setujui ulang dan admin site validasi. Kepala logistik setujui. Pastikan waktu kedaluwarsa 24 jam dari persetujuan terakhir.
7. Uji klik ganda, akun nonaktif, tanpa tanda tangan, request ditolak, koreksi tanpa alasan, versi stale dan relasi nonaktif. Tidak boleh ada mutasi stok.
8. Uji ulang QR, akun, hapus logis, GPS, import, login semua role. Jangan gunakan untuk pengisian operasional sebelum voucher dan transaksi tersedia.
Catatan: belum mencakup delegasi kepala logistik, pencetakan voucher dengan gambar tanda tangan, transaksi stok, atau verifikasi QR transaksi. Tidak menghapus data lama.
