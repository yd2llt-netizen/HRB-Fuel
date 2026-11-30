# HRB FUEL v0.7.1 — Per-role Workspace, Logout PWA, Driver Identity

## Ruang lingkup disetujui
User menyetujui 8 usulan, dipecah menjadi v0.7.1 (UI role + logout + nama driver), v0.7.2 (alur baru dan KM/HM), v0.7.3 (dashboard stok lintas site dan khusus site). **v0.7.1 tidak mengubah urutan approval yang masih berjalan**. Perubahan urutan harus dikerjakan di v0.7.2 sebagai migrasi eksplisit yang aman untuk pengajuan lama.

## Perbaikan v0.7.1
1. Sidebar/master menu kini difilter berdasarkan **workspace role**, bukan daftar menu global. Driver: Pengajuan. Petugas Pengisian: Antrean QR. Atasan: Approval + TTD. Admin Site: Approval + stok + TTD. Kepala Logistik: approval final + monitoring stok + antrean + saldo awal. Admin Pusat: monitoring + master unit. Admin Aplikasi: akun/pemetaan/master/audit operasional.
2. Beranda non-Administrator adalah halaman **Role Workspace** dengan shortcut relevan. Administrator tetap memiliki dashboard master.
3. Akun multi-role dapat memilih mode kerja pada dropdown di sidebar; pergantian mengembalikan halaman ke Beranda. Ini hanya preferensi UI. Otorisasi server tetap menurut Supabase roles/RLS.
4. Navigasi bawah HP/PWA selalu berisi tombol **Logout**, Beranda, shortcut role, Menu. Tombol logout menghubungi Supabase Auth dan tidak menampilkan keberhasilan palsu saat API signOut gagal.
5. Daftar dan detail approval menampilkan label **Nama Driver / Operator**, nama profil karyawan terkini, kode karyawan (fallback ID), serta nama yang tersimpan saat pengajuan jika berbeda.
6. Jika profil bernama generic "Operator", UI memperingatkan Administrator untuk melengkapi `profiles.full_name`, bukan mengarang nama driver.
7. Role mode kerja hanya dapat memilih salah satu role aktif akun sendiri. Menyembunyikan menu bukan pengganti pengamanan backend; RPC dan RLS tetap wajib diperiksa.

## Aktivasi SQL (setelah backup)
Jalankan `database/HRB_FUEL_v0.7.1_driver_identity.sql` melalui Supabase SQL Editor untuk menambahkan `requester_profile_name` dan `requester_employee_code` pada respons daftar approval. Fungsi SQL hanya membaca profil dan tidak mengubah request lama, status approval, atau stok.

**Cek** `daftar_pengajuan_tersedia=true`, `akun_login_bisa_melihat=true`, `anonim_diblokir=true`. Jika SQL belum dipasang, halaman tetap menggunakan nama historis `requester_name` dari v0.5.1; kode karyawan tidak muncul.

## UAT yang wajib dilakukan
- [ ] Login Driver: hanya Beranda dan Pengajuan, tanpa menu master/admin.
- [ ] Login Petugas Pengisian: hanya Beranda dan Antrean, tanpa menu admin/stok edit.
- [ ] Admin Site: hanya Beranda, Persetujuan, TTD, Monitoring Stok; data Site dibatasi SQL.
- [ ] Kepala Site: hanya Beranda, Persetujuan, TTD.
- [ ] Kepala Logistik: Beranda, Persetujuan, TTD, Monitoring Stok, Antrean, Saldo Awal dan master yang relevan.
- [ ] Admin Logistik Pusat: Beranda, Monitoring Stok, daftar pengajuan baca-saja dan master yang relevan.
- [ ] Administrator Aplikasi: mengelola akun, pemetaan, master dan monitoring.
- [ ] Multi-role: memilih mode kerja mengubah menu/beranda, tidak menambah role pada Supabase.
- [ ] HP Chrome/Android PWA serta iOS: tombol Logout tampak di bawah, sesi berakhir dan kembali ke login.
- [ ] Saat jaringan bermasalah: kegagalan signOut ditampilkan, tidak mengklaim logout selesai.
- [ ] Approval: identitas driver terlihat di tabel/detail untuk setiap role, tanpa hanya teks "Operator".
- [ ] Profil generic "Operator" memperlihatkan peringatan; ubah nama karyawan melalui Admin, lalu lihat nama aktual.
- [ ] Pengajuan DEPT/SITE/HEAD yang sudah ada tetap berada pada status yang sama.
- [ ] Role workspace tidak dapat membuka menu terlarang hanya dengan mengubah state lokal; backend/RLS memblokir permintaan terlarang.

## Lanjut v0.7.2 dan v0.7.3
- v0.7.2: KM/HM awal yang wajib pada pengajuan, urutan Admin Logistik Site → Atasan Site → Kepala Logistik, KM/HM akhir yang ditutup driver, larangan pengajuan berikutnya bila perjalanan sebelumnya belum ditutup; kompatibilitas request lama dan koreksi meter berjejak audit. SQL approval harus divalidasi sebelum mengaktifkan alur baru.
- v0.7.3: dashboard Kepala Logistik filter site/tangki/periode, ringkasan stok masuk/keluar termasuk **pengisian ke unit** (FILL) dan saldo sebelum/sesudah; Admin Site hanya menerima data site sendiri dari server.
- Koreksi transaksi pengisian selesai dengan Kepala Logistik tetap pekerjaan terpisah; tidak ada edit histori lama.

## Catatan deploy
- Branch `main` terbaru harus di-deploy melalui Cloudflare Pages, lalu lakukan hard refresh.
- SQL migrasi tidak dijalankan dari GitHub; perlu dieksekusi pada Supabase project HRB Fuel oleh pemilik yang berwenang.
- Implementasi UI tidak menjamin keamanan apabila tabel master punya RLS terlalu permisif. Jalankan audit RLS sebelum operasi produksi.
