# HRB FUEL v0.8: Nota BBM, peta isi, dan beranda mobile driver

Diadopsi dari HRB FuelLog v2 (ramario).

## Yang baru
- **Nota BBM (fitur tersembunyi).** Driver/Operator dan Petugas Pengisian bisa mencatat pembelian BBM di luar tangki perusahaan (SPBU, Pertamini, kios). Data yang dicatat: unit, jenis BBM, total Rp, liter, harga/L, KM/HM, tanggal beli, nama tempat, foto nota, dan lokasi GPS.
  - Total Rp dan liter saling menghitung otomatis dari harga acuan, dan tetap bisa diubah manual.
  - Foto dikecilkan otomatis (maks. 1024 px) dan diberi stempel unit, waktu, liter/Rp, dan GPS.
  - Tidak ada approval dan **tidak mengubah stok tangki**.
- **Nota BBM & Peta (admin).** Peran yang bisa membuka: APP_ADMIN, HEAD_LOGISTICS, CENTRAL_LOGISTICS_ADMIN (semua site), dan SITE_LOGISTICS_ADMIN (hanya site penugasannya).
  - Filter tanggal dan site, ringkasan (jumlah nota, liter, Rp, rata-rata Rp/L), tabel, foto nota, dan unduh CSV.
  - Peta (Leaflet + OpenStreetMap) menampilkan titik nota (oranye, putus-putus untuk lokasi manual) dan tangki perusahaan (hijau, ukuran sesuai liter tersalur pada periode itu, dari koordinat stasiun).
- **Beranda mobile ala FuelLog** untuk DRIVER_OPERATOR dan FUEL_ATTENDANT: header gelap, tombol aksi besar oranye, status online/offline, dan topbar serta bottom nav bergaya FuelLog di HP. Tampilan admin desktop tidak berubah.

## Cara membuka fitur tersembunyi
Ketuk tulisan versi **"HRB FUEL v0.8.0 …"** 5x cepat (dalam 2,5 detik):
- Driver/petugas: tulisan versi ada di bawah beranda.
- Admin: tulisan versi ada di bagian bawah sidebar.

Pengaturan ini tersimpan per perangkat/browser. Ketuk 5x lagi untuk menyembunyikan. Menyembunyikan menu hanya soal tampilan; otorisasi tetap di server (RPC `hrb_v08_*` dan policy storage).

## Urutan deploy
1. Jalankan `HRB_FUEL_v0.8_nota_bbm.sql` di Supabase SQL Editor (project HRB FUEL). Script ini aman diulang. Hasil akhirnya harus empat kolom bernilai `true`.
2. Setelah itu baru merge branch ke `main`. Cloudflare akan otomatis deploy.

## Objek database
- Schema `hrb_fuel_v08`, tabel `purchases` (RLS aktif, tanpa akses tabel langsung).
- Bucket storage privat `hrb-nota` (maks. 2 MB, hanya jpeg/png/webp):
  - Upload hanya ke folder `<uid>/…` milik sendiri.
  - Foto bisa dibaca pemilik dan peran pengelola.
  - Tidak ada update atau hapus dari aplikasi.
- RPC:
  - `hrb_v08_create_purchase(jsonb)`
  - `hrb_v08_my_purchases(int)`
  - `hrb_v08_list_purchases(date,date,uuid)`
  - `hrb_v08_fill_map(date,date,uuid)`
- Pengaman `create_purchase`:
  - Foto harus sudah ada di bucket dan berada di folder akun sendiri.
  - Unit harus aktif.
  - Tanggal beli maksimal 7 hari ke belakang.
  - Pencatatan ganda ditolak: driver, unit, dan liter yang sama dalam 10 menit.

## UAT
| # | Langkah | Hasil yang diharapkan |
|---|---|---|
| 1 | Driver: ketuk versi 5x di beranda | Muncul notifikasi "fitur dibuka", tombol "Beli BBM · Nota" tampil, bottom nav punya "Nota" |
| 2 | Driver: pilih unit, isi Total Rp 340000 (Solar 6800) | Liter otomatis 50.00 |
| 3 | Ganti BBM ke Dexlite | Harga acuan 13300, liter dihitung ulang |
| 4 | Simpan tanpa foto | Ditolak "Foto nota wajib diambil" |
| 5 | Ambil foto, simpan dengan GPS aktif | Muncul notifikasi tersimpan, nota tampil di "Riwayat nota saya", foto bisa dibuka |
| 6 | Tekan simpan lagi dengan unit dan liter yang sama | Ditolak "Nota yang sama baru saja tersimpan" |
| 7 | Matikan GPS → "Isi lokasi manual" → simpan | Tersimpan, admin melihat tanda "manual"/"tanpa GPS" |
| 8 | Admin Logistik Site A | Hanya melihat nota site A |
| 9 | APP_ADMIN: buka Nota BBM & Peta | Titik nota dan tangki tampil di peta, CSV bisa diunduh |
| 10 | Akun yang tidak login / anon | Tidak bisa memanggil RPC (permission denied) |
| 11 | Cek Monitoring Stok Solar | Saldo tangki tidak berubah oleh nota |

## PWA (aplikasi di layar utama)
- Manifest lengkap: ikon PNG 192/512, ikon maskable 512, apple-touch-icon 180, favicon, `lang` id, dan mode `standalone`.
- `sw.js` (hanya aktif di build produksi):
  - Halaman memakai network-first, jadi saat online selalu tampil versi terbaru dan saat offline memakai cadangan cache.
  - File `/assets/*` memakai cache-first.
  - Peta dan font memakai cache terbatas.
  - **Supabase tidak pernah di-cache.**
  - Saat offline tampil halaman "Tidak ada koneksi". Transaksi tetap butuh online.
- `_headers`: `sw.js` dan manifest diberi `no-cache`, `/assets/*` diberi `immutable`.
- Tombol **Pasang**:
  - Android/Chrome: kartu di beranda driver/petugas, dan tombol "Pasang aplikasi" di sidebar admin.
  - iPhone: petunjuk "Bagikan → Tambah ke Layar Utama".
  - Kartu ini bisa disembunyikan.

| # | Langkah | Hasil yang diharapkan |
|---|---|---|
| P1 | Android Chrome: buka situs → beranda | Kartu "Pasang HRB FUEL di HP" muncul → Pasang → ikon HRB FUEL ada di layar utama |
| P2 | Buka dari ikon | Tampil layar penuh tanpa address bar |
| P3 | iPhone Safari | Muncul petunjuk Bagikan → Tambah ke Layar Utama, ikon teal tidak polos |
| P4 | Mode pesawat lalu buka aplikasi | Halaman terbuka dari cache atau halaman "Tidak ada koneksi"; simpan data gagal dengan pesan |
| P5 | Setelah deploy baru, buka ulang saat online | Langsung tampil versi baru (cek tulisan versi) |
