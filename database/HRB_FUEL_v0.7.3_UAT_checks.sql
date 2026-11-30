-- HRB FUEL v0.7.3 — UAT mutasi solar (READ ONLY).
-- Jalankan setelah migration v0.7.3. Tidak mengubah stok / transaksi.
SELECT
 to_regprocedure('public.hrb_v073_stock_report(uuid,uuid,date,date,text,integer,integer)')
  IS NOT NULL AS fungsi_monitoring_tersedia,
 has_function_privilege(
  'authenticated','public.hrb_v073_stock_report(uuid,uuid,date,date,text,integer,integer)','EXECUTE'
 ) AS akun_login_bisa_akses,
 NOT has_function_privilege(
  'anon','public.hrb_v073_stock_report(uuid,uuid,date,date,text,integer,integer)','EXECUTE'
 ) AS akses_anonim_diblokir;

-- Data dasar yang harus sama sebelum dan sesudah migrasi (kecuali ada transaksi sah).
SELECT
 (SELECT count(*) FROM hrb_fuel_v05.requests) AS total_pengajuan,
 (SELECT count(*) FROM hrb_fuel_v05.events) AS total_histori_approval,
 (SELECT count(*) FROM hrb_fuel_v06.fulfillments) AS total_pengisian_aktual,
 (SELECT count(*) FROM hrb_fuel_v06.stock_ledger) AS total_mutasi_ledger,
 (SELECT coalesce(sum(available_liters),0) FROM hrb_fuel_v06.tank_balances) AS saldo_solar_aktual_liter;

-- Per site: FILL adalah solar keluar ke unit, bukan sekadar APPROVED.
SELECT
 si.name AS site_pengisian,
 count(*) AS jumlah_seluruh_mutasi,
 count(*) FILTER (WHERE l.action='FILL') AS jumlah_pengisian_kendaraan,
 coalesce(sum(-l.delta_liters) FILTER (WHERE l.action='FILL'),0) AS liter_pengisian,
 coalesce(sum(l.delta_liters) FILTER (WHERE l.action='RECEIPT'),0) AS liter_penerimaan_supplier
FROM hrb_fuel_v06.stock_ledger l
JOIN public.fuel_tanks t ON t.id=l.tank_id
JOIN public.fuel_stations st ON st.id=t.station_id
JOIN public.sites si ON si.id=st.site_id
GROUP BY si.id,si.name
ORDER BY si.name;

-- Perinci identitas kendaraan, driver, liter dan saldo tiap pengisian aktual.
SELECT
 l.id AS ledger_id,
 l.occurred_at AS waktu_pengisian_tercatat,
 si.name AS site,
 t.name AS tangki,
 coalesce(u.unit_code,r.unit_label) AS unit,
 u.registration_plate AS nopol,
 coalesce(nullif(trim(p.full_name),''),r.requester_name) AS nama_driver,
 f.actual_liters AS liter_aktual,
 l.balance_after-l.delta_liters AS saldo_sebelum,
 l.balance_after AS saldo_sesudah
FROM hrb_fuel_v06.stock_ledger l
JOIN public.fuel_tanks t ON t.id=l.tank_id
JOIN public.fuel_stations st ON st.id=t.station_id
JOIN public.sites si ON si.id=st.site_id
LEFT JOIN hrb_fuel_v05.requests r ON r.id=l.request_id
LEFT JOIN hrb_fuel_v06.fulfillments f ON f.request_id=l.request_id
LEFT JOIN public.units u ON u.id=r.unit_id
LEFT JOIN public.profiles p ON p.id=r.requester_id
WHERE l.action='FILL'
ORDER BY l.occurred_at DESC,l.id DESC
LIMIT 30;

-- Penjagaan integritas; semua pelanggaran idealnya bernilai 0.
SELECT 'Ledger FILL tanpa pengajuan/realisasi' AS pemeriksaan, count(*)::bigint AS pelanggaran
FROM hrb_fuel_v06.stock_ledger l
LEFT JOIN hrb_fuel_v05.requests r ON r.id=l.request_id
LEFT JOIN hrb_fuel_v06.fulfillments f ON f.request_id=l.request_id
WHERE l.action='FILL' AND (r.id IS NULL OR f.request_id IS NULL)
UNION ALL
SELECT 'Realisasi pengisian tanpa ledger FILL',count(*)::bigint
FROM hrb_fuel_v06.fulfillments f
WHERE NOT EXISTS(
 SELECT 1 FROM hrb_fuel_v06.stock_ledger l
 WHERE l.request_id=f.request_id AND l.action='FILL'
)
UNION ALL
SELECT 'Liter realisasi berbeda dari ledger',count(*)::bigint
FROM hrb_fuel_v06.stock_ledger l
JOIN hrb_fuel_v06.fulfillments f ON f.request_id=l.request_id
WHERE l.action='FILL' AND -l.delta_liters<>f.actual_liters
UNION ALL
SELECT 'Saldo tangki berbeda dari penjumlahan seluruh ledger',count(*)::bigint
FROM hrb_fuel_v06.tank_balances b
WHERE b.available_liters<>coalesce((
 SELECT sum(l.delta_liters) FROM hrb_fuel_v06.stock_ledger l
 WHERE l.tank_id=b.tank_id
),0)
ORDER BY pemeriksaan;

-- Verifikasi otorisasi harus lewat login akun asli pada browser:
-- Admin Site A tidak boleh melihat transaksi site B, bahkan jika mengubah parameter p_site.
-- Kepala Logistik dan Admin Logistik Pusat dapat melihat seluruh site sesuai role.
