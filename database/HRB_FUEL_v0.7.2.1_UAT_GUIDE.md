# HRB FUEL v0.7.2.1 — Pembatalan pengajuan untuk tujuh role

## Perubahan aplikasi
- Tombol **Batalkan** terlihat di kolom Aksi pada daftar **Pengajuan & Approval**, hanya jika backend menyatakan `can_cancel=true`.
- Seluruh role HRB FUEL dapat membuka fitur pembatalan **sesuai kewenangan**: Driver/Operator (pengajuan sendiri), Admin Logistik Site (site pengisian), Atasan Site (site penugasan), Kepala Logistik (lintas site), Admin Logistik Pusat (lintas site), Administrator Aplikasi (lintas site), Petugas Pengisian (stasiun yang terdaftar).
- Workspace Petugas Pengisian kini juga punya menu **Pengajuan & Approval**, bukan hanya antrean QR.
- Konfirmasi pembatalan wajib alasan 5–500 karakter; audit membuat event `CANCEL` dengan pelaku, tahap, revisi, liter dan alasan.
- Status `CANCELLED` membuat pengajuan dan voucher tidak berlaku, namun tidak menghapus record atau histori persetujuan.
- Pengajuan yang sudah memiliki fulfillment **tidak dapat dibatalkan** oleh siapa pun (bahkan Kepala Logistik/Administrator); koreksi transaksi selesai harus lewat workflow koreksi berizin di tahap lain.
- Tidak mengubah stok tangki, fulfillment, meter, ledger, atau tanda tangan.
- Setelah pembatalan, unit yang sebelumnya diblokir oleh pengajuan pending atau voucher belum digunakan dapat diajukan lagi, selama tidak ada blocker lain dan KM/HM Awal memenuhi aturan versi 0.7.2.

## Urutan rilis yang aman
1. Backup database Supabase produksi dan simpan hasil query baseline (jumlah pengajuan, events, fulfillments, ledger, saldo tangki). Idealnya pulihkan backup dalam staging.
2. Jalankan `database/HRB_FUEL_v0.7.2.1_cancellation.sql` di **staging**, bukan langsung pada produksi. Pastikan preflight sukses dan semua boolean pasca-migrasi benar.
3. Uji seluruh skenario di staging termasuk pengecekan role dan simultanitas pengisian vs pembatalan.
4. Setelah disetujui, jadwalkan maintenance singkat dan jalankan SQL yang sama di produksi sekali. SQL tidak membatalkan pengajuan secara otomatis.
5. Jalankan `database/HRB_FUEL_v0.7.2.1_UAT_checks.sql`, verifikasi tidak ada pelanggaran serta saldo/ledger dibanding baseline.
6. Merge PR setelah build CI dan pengujian staging berhasil, lalu pastikan Cloudflare Pages deploy commit terbaru. Logout/login atau hard refresh.
7. Uji kembali tombol Batalkan dengan akun nyata untuk tiap role pada data percobaan nonproduksi.

## Skenario UAT minimum
- [ ] Driver melihat dan dapat membatalkan pengajuan dirinya yang masih status SITE, DEPT, HEAD, atau APPROVED tanpa realisasi.
- [ ] Driver lain tidak dapat membatalkan pengajuan bukan miliknya, kecuali ia juga punya peran tambahan yang secara resmi berwenang.
- [ ] Admin Site dari site sama bisa batal, tetapi Admin Site dari site lain tidak.
- [ ] Atasan Site yang dipetakan ke lokasi pengisian bisa batal, Atasan Site lain tidak.
- [ ] Petugas Pengisian dapat melihat menu Pengajuan & Approval dan membatalkan pengajuan stasiun tugasnya; bukan stasiun lain.
- [ ] Kepala Logistik, Admin Logistik Pusat, Administrator Aplikasi dapat membatalkan pengajuan lintas site yang belum direalisasi.
- [ ] Alasan kosong / kurang dari 5 / lebih dari 500 karakter ditolak oleh frontend dan backend.
- [ ] Klik dua kali atau dua tab dengan versi sama tidak dapat menghasilkan dua event pembatalan.
- [ ] Voucher yang APPROVED namun belum digunakan dibatalkan; hilang dari antrean pengisian.
- [ ] Pengajuan yang telah direalisasikan tidak dapat dibatalkan meski status masih APPROVED; saldo dan ledger tidak berubah.
- [ ] Pengajuan CANCELLED dan REJECTED tidak dapat dibatalkan lagi.
- [ ] Cancel vs pengisian QR secara bersamaan: hanya salah satu transaksi dapat sukses, tidak ada realisasi pada pengajuan CANCELLED.
- [ ] Histori `CANCEL` terlihat pada detail termasuk nama pelaku, timestamp, alasan.
- [ ] Pengajuan lama workflow_version=1 dan baru workflow_version=2 sama-sama kompatibel; approval lama tidak berganti urutan.
- [ ] Setelah cancel, unit dapat diajukan kembali dengan aturan KM/HM Awal valid; pengisian selesai yang belum ada meter akhir tetap diblokir.
- [ ] SQL audit UAT menunjukkan nol pelanggaran; baseline jumlah realisasi, ledger, dan saldo tidak berubah oleh migrasi.

## Diagnostik
- Bila menu Batalkan belum muncul, periksa versi UI Cloudflare dan apakah `hrb_fuel_v05.list_requests` sudah mengembalikan `can_cancel`. Reload dan login ulang.
- Bila endpoint mengembalikan PGRST202, migrasi SQL belum dijalankan atau cache PostgREST belum refresh.
- Bila tombol tidak muncul untuk pengajuan yang sudah diisi solar atau di luar wilayah kerja, itu adalah pembatasan yang disengaja.
- Jangan memodifikasi nilai status secara manual via SQL untuk menghapus blocker. Gunakan tombol Batalkan / workflow resmi.
