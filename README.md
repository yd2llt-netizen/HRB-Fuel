# HRB FAST — sumber kode & rilis resmi

**Satu-satunya folder aplikasi yang dibangun GitHub Actions saat ini:**
`hrb-fuel-source/HRB_FUEL_v0.1/`

**Jangan mengunggah pembaruan hanya ke** `/src`, `/public`, atau folder ganda
`hrb-fuel-source/HRB_FUEL_v0.1/HRB_FUEL_v0.1/`.
Pada 1 Desember 2026, v0.9.2 pernah masuk ke folder ganda sehingga build lulus tetapi UI HP tidak berubah.
PR perbaikan menggabungkan v0.9.2 ke folder benar dan menghapus folder ganda.

## Workflow aman

1. Semua perubahan React/CSS/PWA dibuat di folder sumber resmi di atas.
2. GitHub Actions memverifikasi versi `package.json`, `App.tsx`,
   `public/hrb-deploy-check.json`, `public/sw.js` dan file UI HP menggunakan
   `scripts/verify-release.mjs`.
3. GitHub Actions menjalankan TypeScript dan Vite build; tidak mengubah Supabase.
4. Di Cloudflare Pages, pastikan Production branch `main`, Root directory
   `hrb-fuel-source/HRB_FUEL_v0.1`, Build command `npm run build`, Output `dist`.
   Pengaturan Cloudflare tersebut harus diperiksa di Cloudflare secara langsung;
   hasil GitHub Actions saja bukan bukti deployment Cloudflare.
5. Di browser HP buka `https://hrb-fuel.pages.dev/hrb-deploy-check.json`
   dan pastikan nilai `ui` sama dengan versi di aplikasi.
6. Jika aplikasi yang sudah terpasang (PWA) masih lama, pastikan koneksi tersedia;
   setelah versi baru terdeteksi, aplikasi menyediakan opsi **Muat versi baru**.
   Simpan pekerjaan sebelum menekan tombol tersebut.

## Perhatian penting

- Jangan memasukkan Supabase secret / service_role key ke repository atau `VITE_*`.
- Pembaruan UI v0.9.2 bersifat frontend, tidak perlu menulis saldo atau melakukan reversal.
- Pengujian dengan 7 role, termasuk pengisian unit, approval, persediaan, dan reversal
  harus dilakukan sebelum menganggap fungsi produksi telah tervalidasi.
- Folder `/src` dan `/public` di root adalah salinan lama, bukan sumber build
  GitHub Actions. Jangan gunakan sebagai tempat patch selanjutnya.
- SQL migrasi hanya boleh dijalankan melalui proses terpisah, setelah backup dan UAT.
