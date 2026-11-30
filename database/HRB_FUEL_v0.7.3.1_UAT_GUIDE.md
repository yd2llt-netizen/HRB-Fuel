# HRB FUEL v0.7.3.1 — Cancel / Reversal Penerimaan dan Transfer Solar

## Tujuan
Memberikan tombol **Reversal** kepada **Kepala Logistik** dan **Admin Logistik Site** untuk mengoreksi transaksi Penerimaan Solar atau Transfer Tangki yang sudah terposting secara keliru. Semua transaksi sebelumnya tetap ada sebagai bukti audit. Reversal hanya boleh satu kali per transaksi asli.

## Otorisasi
- **Kepala Logistik** boleh reversal penerimaan/transfer seluruh site.
- **Admin Logistik Site** boleh reversal penerimaan/transfer di site penugasannya saja.
- **Administrator Aplikasi, Admin Logistik Pusat, Driver/Operator, Atasan Site dan Petugas Pengisian** tidak diberi izin reversal stok.
- Kontrol ditegakkan oleh `hrb_fuel_v07.can_post_site(authenticated_actor, site_id)` dalam RPC berotorisasi, bukan hanya di tombol.

## Tindakan yang didukung

| Sumber transaksi | Proses reversal | Batasan |
|---|---|---|
| `RECEIPT` / penerimaan supplier | Tambahkan ledger `REVERSAL_OUT`, kurangi saldo tangki sebesar liter penerimaan asli | Saldo terkini harus mencukupi |
| `TRANSFER` / antar tangki satu site | Tambahkan ledger `REVERSAL_OUT` pada tangki tujuan, dan `REVERSAL_IN` pada tangki asal | Saldo tujuan cukup, tangki asal tidak melebihi kapasitas |

**Tidak didukung:** `FILL` (solar sudah masuk ke kendaraan), `OPENING` (saldo awal), `OPNAME` (stock opname telah disahkan). Transaksi FILL yang keliru harus menggunakan alur koreksi realisasi yang terpisah, bukan penghapusan stok.

## Keamanan dan audit
- Alasan wajib minimal 5 dan maksimal 500 karakter.
- Transaksi asli tetap utuh. Tabel audit privat `hrb_fuel_v0731.reversals` menyimpan transaksi sumber, pelaku, alasan, waktu.
- Ledger pembalik baru dicatat, bukan UPDATE/DELETE pada ledger sebelumnya.
- Satu transaksi hanya dapat direversal satu kali (PK `movement_id`).
- Database mengunci baris transaksi sumber dan saldo kedua tangki sesuai urutan UUID; konflik paralel / klik ganda ditolak atau idempoten.
- Verifikasi ledger awal memastikan liter reversal berasal dari dokumen asli, tidak dari input browser.
- Jika stok tidak cukup, melebihi kapasitas, rekonsiliasi tidak cocok, site/tangki nonaktif, atau stock opname sedang pending, reversal ditolak dan tidak ada perubahan stok.
- Semua perubahan saldo/ledger/audit dilakukan dalam satu transaksi PostgreSQL, sehingga kegagalan menggagalkan semuanya.

## Cara penggunaan (setelah fitur live)
1. Login sebagai **Kepala Logistik** atau **Admin Logistik Site** yang ditugaskan ke site tersebut.
2. Buka **Dashboard → Keluar–Masuk Solar**, atau **Monitoring Stok Solar → Dashboard Mutasi Lengkap**.
3. Temukan baris **Penerimaan solar** atau **Transfer keluar** yang belum direversal; klik tombol **Reversal** pada kolom **Aksi**.
4. Isi alasan lengkap; tekan **Konfirmasi Reversal**, lalu konfirmasi lagi.
5. Lihat status **Direversal**, dua ledger pembalik pada transfer, saldo terbaru dan riwayat pelaku.
6. Bila transaksi salah secara fisik dan koreksi masih memerlukan dokumen resmi, lampirkan bukti pada SOP administrasi perusahaan (v1 tidak memiliki upload bukti di modul reversal).

## Urutan aman instalasi
1. Buat backup database produksi dan ekspor baseline saldo/ledger, jangan hanya tangkapan layar.
2. Jalankan `database/HRB_FUEL_v0.7.3.1_reversal.sql` di **staging** dahulu.
3. Jalankan `database/HRB_FUEL_v0.7.3.1_UAT_checks.sql` untuk memeriksa saldo dan ledger; lakukan uji reversal penerimaan maupun transfer dengan data percobaan.
4. Uji keamanan akun Admin Site A terhadap site B, Kepala Logistik, dan role yang tidak berwenang. Akses lintas site harus ditolak database.
5. Uji reversal bersamaan dengan penerimaan/pengisian, penolakan saldo tidak cukup, kapasitas, opname pending, dan reversal kedua.
6. Setelah uji selesai, pasang SQL di produksi dalam change window. **SQL ini sendiri tidak melakukan reversal transaksi apa pun.**
7. Verifikasi fungsi dengan `UAT_checks.sql`, lalu merge Pull Request setelah build berhasil dan biarkan Cloudflare deploy UI v0.7.3.1.
8. Cocokkan saldo, jejak audit, dan histori pengguna di produksi; jangan lakukan reversal pada transaksi historis nyata tanpa bukti/otorisasi bisnis yang sesuai.

## Skenario UAT wajib
- [ ] Kepala Logistik dapat reversal penerimaan dari site mana pun yang memiliki saldo mencukupi.
- [ ] Admin Logistik Site dapat reversal penerimaan pada site sendiri, tidak pada site lain.
- [ ] Kepala Logistik dan Admin Site terkait dapat reversal transfer antartangki satu site.
- [ ] Saldo tujuan turun dan saldo asal naik sebesar liter transfer asli; total perusahaan tidak berubah.
- [ ] Saldo tujuan cukup sebelum reversal, tidak negatif setelah reversal.
- [ ] Kapasitas tangki asal tidak terlampaui.
- [ ] Transaksi yang sudah direversal tidak memiliki tombol baru dan RPC tidak menggandakan mutasi.
- [ ] Audit memuat aktor, alasan, waktu dan dokumen asal.
- [ ] Saldo tangki tetap cocok dengan agregasi ledger.
- [ ] FILL, OPENING, OPNAME tidak menampilkan tombol reversal.
- [ ] Pending stock opname menyebabkan reversal ditolak.
- [ ] Pengujian transaksi concurrent menjaga stok tidak minus.
- [ ] Reversal lama tetap muncul di riwayat walau periode filter berubah.
- [ ] UI tetap berfungsi pada ponsel dan komputer.

## Catatan
Fitur **Cancel Pengajuan BBM** sebelumnya tetap terpisah; membatalkan permohonan yang belum direalisasi tidak sama dengan reversal penerimaan/transfer yang sudah memengaruhi stok.
