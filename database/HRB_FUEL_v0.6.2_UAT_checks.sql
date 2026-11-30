-- HRB FUEL v0.6.2 | Post-deployment UAT assertions (READ ONLY)
-- Jalankan di SQL Editor Supabase HRB FUEL SETELAH v0.6/v0.6.1/v0.6.2 terpasang.
-- Semua hasil "pelanggaran" normalnya 0, jika memang sudah ada transaksi realisasi.
-- Tidak mengubah stok, status, atau data pengguna.

SELECT '01 Pengisian non-approved' AS pemeriksaan,
 count(*)::bigint AS pelanggaran
FROM hrb_fuel_v06.fulfillments f
JOIN hrb_fuel_v05.requests r ON r.id=f.request_id
WHERE r.status<>'APPROVED' OR r.approved_at IS NULL
UNION ALL
SELECT '02 Liter melebihi persetujuan',
 count(*)::bigint
FROM hrb_fuel_v06.fulfillments
WHERE actual_liters>approved_liters OR actual_liters<=0
UNION ALL
SELECT '03 Pengisian tanpa ledger FILL',
 count(*)::bigint
FROM hrb_fuel_v06.fulfillments f
WHERE NOT EXISTS(
 SELECT 1 FROM hrb_fuel_v06.stock_ledger l
 WHERE l.request_id=f.request_id AND l.tank_id=f.tank_id
  AND l.action='FILL' AND l.delta_liters=-f.actual_liters)
UNION ALL
SELECT '04 Saldo tangki negatif',
 count(*)::bigint
FROM hrb_fuel_v06.tank_balances
WHERE available_liters<0
UNION ALL
SELECT '05 Realisasi melewati 24 jam',
 count(*)::bigint
FROM hrb_fuel_v06.fulfillments f
JOIN hrb_fuel_v05.requests r ON r.id=f.request_id
WHERE f.completed_at>r.expires_at
UNION ALL
SELECT '06 Realisasi melebihi kapasitas tangki',
 count(*)::bigint
FROM hrb_fuel_v06.tank_balances b
JOIN public.fuel_tanks t ON t.id=b.tank_id
WHERE b.available_liters>t.capacity_liters
ORDER BY pemeriksaan;

-- Periksa jumlah QR yang masih terhubung dengan penyelesaian.
-- Transaksi v0.6 yang lebih lama (sebelum QR wajib dipasang) dapat memiliki NULL.
SELECT
 f.request_id,
 r.unit_label,
 r.station_label,
 f.actual_liters,
 f.completed_at,
 s.verified_at AS waktu_scan_qr,
 l.id AS ledger_id,
 l.delta_liters,
 l.balance_after
FROM hrb_fuel_v06.fulfillments f
JOIN hrb_fuel_v05.requests r ON r.id=f.request_id
LEFT JOIN hrb_fuel_v06.scan_verifications s
 ON s.request_id=f.request_id AND s.attendant_id=f.attendant_id
LEFT JOIN hrb_fuel_v06.stock_ledger l
 ON l.request_id=f.request_id AND l.action='FILL'
ORDER BY f.completed_at DESC
LIMIT 30;

-- Tinjau saldo awal dan jumlah transaksi; jangan menulis ke tabel ini manual.
SELECT t.code AS kode_tangki,t.name AS tangki,st.name AS stasiun,
 b.available_liters AS stok_tercatat,
 count(l.id) FILTER (WHERE l.action='FILL') AS jumlah_pengisian,
 COALESCE(sum(l.delta_liters) FILTER(WHERE l.action='FILL'),0) AS total_keluar
FROM public.fuel_tanks t
JOIN public.fuel_stations st ON st.id=t.station_id
LEFT JOIN hrb_fuel_v06.tank_balances b ON b.tank_id=t.id
LEFT JOIN hrb_fuel_v06.stock_ledger l ON l.tank_id=t.id
GROUP BY t.id,t.code,t.name,st.name,b.available_liters
ORDER BY st.name,t.name;
