# HRB FUEL Management System — v0.1 (Development)

Fondasi frontend React + TypeScript + Vite untuk project Supabase HRB Fuel milik PT Hutan Rindang Banua. Tidak ada migrasi database ataupun perubahan pada project lama di paket ini.

## Fitur yang sudah disiapkan
- Login/logout email dan password dengan Supabase Auth.
- Validasi profil aktif dan role dari tabel `profiles` dan `user_roles`.
- Dashboard pusat dari data asli (bukan angka simulasi).
- Master Site, Departemen, relasi Site–Departemen, Stasiun BBM, Tangki Solar, dan Kendaraan/Mesin.
- Form tambah/edit melalui Supabase, dibatasi oleh role dan kebijakan RLS yang sudah dibuat dalam SQL 01–11.
- Pencarian unit plus filter site dan departemen, beserta kolom lokasi unit.
- QR token tidak pernah dibaca oleh aplikasi; saldo tangki tidak dimodifikasi lewat halaman Master.
- Tata letak desktop dan HP, manifest PWA dasar.

## BELUM tersedia pada versi ini
- Pengelolaan akun/role melalui UI, delegasi, tanda tangan, scan QR/barcode dan generate voucher.
- Persetujuan berjenjang, pengisian BBM, ledger stok, saldo aktual, stock opname, koreksi, dashboard efisiensi dan ekspor Excel/PDF.
- Import Excel, pengelolaan QR (akan memerlukan API server khusus), pengujian end-to-end, offline transaksi dan fitur fuel truck.

**Jangan gunakan untuk transaksi stok aktual/approval perusahaan.** Ini aplikasi development v0.1.

## 1. Kebutuhan
- Node.js 20.19+ atau 22+; npm.
- Project Supabase khusus HRB FUEL dengan tabel dan SQL sebelumnya sudah diterapkan.
- Akun Supabase Auth `APP_ADMIN` yang sudah terhubung ke `profiles` dan `user_roles`.
- Supabase **Publishable Key**, bukan Secret / service_role.

## 2. Jalankan di komputer Windows
1. Ekstrak folder ZIP.
2. Buka terminal / PowerShell dalam folder ini.
3. Jalankan `npm install`.
4. Duplikasi `.env.example` menjadi `.env.local`.
5. URL project yang terlihat pada screenshot sudah diisi sebagai contoh. Verifikasi URL tersebut di Supabase, lalu isi `VITE_SUPABASE_PUBLISHABLE_KEY` dari **Supabase Project → Project Settings → API Keys**.
6. Jalankan `npm run dev`.
7. Buka alamat yang tercetak di terminal (biasanya http://localhost:5173).
8. Login dengan email dan password Auth yang Anda buat.

Contoh `.env.local`:

```env
VITE_SUPABASE_URL=https://qijwoedxwnahgjqzwflr.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_XXXXXXXXXXXXXXXX
```

Variabel `VITE_` memang terlihat di browser. Jangan pernah masukkan secret key, database password atau service role key.

## 3. Build & deploy Cloudflare Pages
1. `npm run build` (hasilnya folder `dist`).
2. Buat repository GitHub privat dan upload source, **tanpa `.env.local`**.
3. Buat project Cloudflare Pages, hubungkan repo GitHub.
4. Framework React/Vite, build command `npm run build`, output directory `dist`.
5. Di Cloudflare Pages → Settings → Environment variables, isi dua variabel `VITE_*` yang sama.
6. Deploy. Untuk SPA, Cloudflare Pages mendukung fallback ke `index.html` bila tidak ada `404.html` khusus.
7. Pada Supabase Authentication → URL Configuration, atur **Site URL** dan redirect URL agar sesuai domain Cloudflare Pages.
8. Lakukan uji login, RLS dan fungsi tambah/edit setiap role sebelum digunakan.

## 4. Catatan hak akses
- `APP_ADMIN`: tambah/edit master organisasi, stasiun, tangki, unit.
- `HEAD_LOGISTICS`: tambah/edit stasiun, tangki, unit.
- Role lain: baca sesuai kebijakan RLS. Driver hanya dapat membaca master unit aktif dan kolom yang tidak sensitif.
- Aplikasi tidak memberikan izin khusus di sisi client. RLS database yang menentukan otorisasi sebenarnya.
- `user_roles` dan `profiles` hanya dapat dibaca untuk akun sendiri sesuai SQL 07. Modul manajemen pengguna belum tersedia.
- Semua master edit memanggil API sebagai pengguna login, bukan menggunakan service role.
- `hrb_private.master_audit_log` mencatat perubahan master dari trigger SQL 10A.

## 5. Batasan tahap awal dan catatan uji
- Master `departments` dan `fuel_stations` mungkin masih kosong; isi data sesuai kondisi sebenarnya.
- Tabel `fuel_tanks` hanya menyimpan kapasitas/minimum, **bukan stok aktual**.
- Perubahan unit dari nonaktif menjadi aktif membutuhkan departemen pemilik.
- User tanpa profil aktif atau role aktif tidak bisa masuk dashboard.
- Uji `APP_ADMIN`, `HEAD_LOGISTICS`, `SITE_LOGISTICS_ADMIN`, `DRIVER_OPERATOR` dengan akun terpisah, termasuk upaya akses terlarang. Query screenshot saja belum membuktikan isolasi role.
- Beberapa permintaan UPDATE pada row nonaktif dapat terpengaruh kebijakan SELECT dan izin kolom yang ada; verifikasi lewat aplikasi dan koreksi SQL bila diperlukan.
- Sistem belum memiliki perlindungan produksi lengkap. Jangan impor data karyawan sensitif sampai security test dan audit selesai.

## 6. Jika gagal membaca tabel
- Pastikan isi `.env.local` benar dan restart Vite.
- Cek apakah Data API schema `public` diaktifkan dan GRANT SELECT diberikan sesuai SQL 07–10.
- Di halaman login jangan menggunakan password Supabase Dashboard, tetapi password Auth User yang dibuat khusus.
- Periksa Console (F12) dan error dari aplikasi.
- Tidak perlu membuat ulang database atau menghapus tabel.

## 7. Langkah pengembangan berikutnya
- Pengujian dan penyempurnaan RLS tujuh role; penutupan jalur eskalasi izin.
- Mekanisme admin membuat pengguna via backend tepercaya, tidak dari browser.
- Tanda tangan privat dan pengelolaan delegasi.
- Ledger stok dan transaksi atomik; voucher dan scan unit.
- Stock opname terjadwal; analitik km/L dan L/HM.

Referensi: https://supabase.com/docs/guides/getting-started/tutorials/with-react , https://supabase.com/docs/guides/database/postgres/row-level-security
