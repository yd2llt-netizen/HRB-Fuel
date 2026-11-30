# HRB FUEL — Hapus Permanen dari Supabase Authentication

## Tujuan
Di **Manajemen Akun**, dua tindakan tersedia:
- **Arsipkan**: menonaktifkan profil dan role, menyimpan Auth/histori. Jika didaftarkan lagi, gunakan proses Pulihkan akun yang sudah ada.
- **Hapus Permanen**: hanya untuk akun **tanpa histori** dan tanpa referensi penting. Jika berhasil, akun dihapus dari `auth.users` via Admin API Supabase, sehingga email boleh diundang lagi sebagai akun baru. Identitas user ID yang baru akan berbeda.

Role APP_ADMIN dan akun yang sedang digunakan tidak dapat dihapus. Karyawan dengan histori transaksi, persetujuan, tanda tangan, atau audit yang terkait akan ditolak demi integritas data.

## Instalasi
1. Simpan cadangan database dan tinjau kebijakan retensi audit sebelum menggunakan penghapusan permanen.
2. Di Supabase SQL Editor project **HRB Fuel** jalankan **seluruh file** `database/HRB_FUEL_permanent_user_deletion.sql`. Prasyarat: SQL archive v0.4.2.
3. Pastikan akhir SQL mengembalikan `check_ready=true`, `anonymous_blocked=true`, `audit_rls_enabled=true`.
4. Supabase Dashboard → **Edge Functions** → **Deploy a new function** → beri nama `hrb-user-delete`. Tempel isi `supabase/functions/hrb-user-delete/index.ts`, deploy.
5. Supabase menyediakan `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` pada environment Edge Function. Pastikan tersedia tanpa mengirim secret ke chat/GitHub/frontend. Jangan menaruh service role key ke variabel VITE_*.
6. Pastikan build Cloudflare berhasil untuk commit frontend terbaru. Reload aplikasi `https://hrb-fuel.pages.dev`.
7. Login sebagai **Administrator Aplikasi**. Buka **Manajemen Akun** → **Hapus Permanen** pada akun uji yang belum punya histori → ketik email lengkap untuk konfirmasi.

**Jangan melakukan uji pertama memakai akun karyawan nyata.**

## Cara kerja & batasan
- Browser hanya mengirim ID dan konfirmasi email ke Edge Function. Backend memverifikasi JWT, APP_ADMIN, email milik akun tepat, serta hasil pemeriksaan SQL.
- SQL memeriksa referensi UUID dan FK pada tabel operasional (termasuk schema privat). Jika ada riwayat atau relasi berbahaya, penghapusan permanen **ditolak**; gunakan Arsipkan dan Pulihkan.
- Penghapusan Auth memakai `supabase.auth.admin.deleteUser(userId)` (hard delete; bukan soft delete), hanya di Edge Function dengan service role secret.
- Supabase Storage dapat memblokir penghapusan jika akun memiliki objek. Jangan hapus file bukti transaksi secara otomatis.
- Database mencatat audit upaya dan hasil di `public.hrb_deleted_user_audit` (RLS, akses service role saja). Email dicatat sebagai hash SHA-256, tidak disimpan teks biasa.
- Penghapusan Auth tidak secara instan menonaktifkan JWT yang sudah diterbitkan. Backend transaksi sensitif harus tetap memeriksa profil/role aktif dan masa berlaku sesi.
- Jika FK belum dirancang dengan `ON DELETE CASCADE` untuk `profiles` dan `user_roles`, fitur dengan sengaja **menolak** penghapusan. Audit log dan transaksi tidak boleh dipaksa CASCADE.
- Penghapusan Auth dan pembaruan audit tidak dapat dibungkus dalam satu transaksi SQL: jika ada error, cek status audit dan Auth secara manual sebelum mengulangi.
- Arsip tidak menghapus akun dari Auth. Untuk karyawan yang sama, pemulihan akun lama jauh lebih aman daripada membuat identitas baru.

## Checklist UAT
- [ ] Non-admin ditolak (403/42501).
- [ ] Administrator tidak dapat menghapus akun sendiri atau APP_ADMIN lainnya.
- [ ] Email konfirmasi salah ditolak tanpa perubahan.
- [ ] Akun uji tanpa histori berhasil dihapus di Auth, profiles dan roles (jika schema mendukung CASCADE).
- [ ] Setelah berhasil, email uji dapat diundang kembali; ID Auth baru berbeda.
- [ ] Akun dengan `hrb_fuel_v05.requests` atau `hrb_fuel_v05.events` ditolak tanpa kehilangan data.
- [ ] Jika akun memiliki file di Storage, proses diblokir dengan pesan; file tidak dihapus otomatis.
- [ ] `hrb_deleted_user_audit` berisi record `DELETED` atau `FAILED`; tidak ada data sensitif/service key di browser.
- [ ] Arsipkan masih bisa dipakai dan Pulihkan tetap berfungsi.

## Pemeriksaan dependensi FK (hanya baca)
```sql
SELECT conrelid::regclass AS table_name,
       confrelid::regclass AS referenced_table,
       conname AS constraint_name,
       CASE confdeltype WHEN 'c' THEN 'CASCADE'
                        WHEN 'n' THEN 'SET NULL'
                        WHEN 'r' THEN 'RESTRICT'
                        WHEN 'a' THEN 'NO ACTION'
                        ELSE confdeltype::text END AS on_delete
FROM pg_constraint
WHERE contype='f'
 AND confrelid IN ('auth.users'::regclass,'public.profiles'::regclass)
ORDER BY 1;
```
