-- HRB FUEL v0.7.0 | SQL Pemeriksaan Operasional (READ ONLY)
-- Jalankan hanya SETELAH migrasi v0.7_inventory.sql berhasil.
-- Keluaran 0 pada 'pelanggaran' berarti indikator tersebut tidak menemukan masalah.
-- Tidak ada INSERT/UPDATE/DELETE pada dokumen ini.

SELECT '01 Ledger dan saldo tangki berbeda' AS pemeriksaan, count(*)::bigint AS pelanggaran
FROM hrb_fuel_v06.tank_balances b
WHERE b.available_liters <> (SELECT coalesce(sum(l.delta_liters),0)
 FROM hrb_fuel_v06.stock_ledger l WHERE l.tank_id=b.tank_id)
UNION ALL
SELECT '02 Transfer tanpa dua ledger berimbang',count(*)::bigint
FROM hrb_fuel_v07.movements m
WHERE m.kind='TRANSFER' AND (
 (SELECT count(*) FROM hrb_fuel_v06.stock_ledger l
 WHERE l.inventory_id=m.id AND l.action IN ('TRANSFER_OUT','TRANSFER_IN'))<>2
 OR
 (SELECT coalesce(sum(l.delta_liters),0) FROM hrb_fuel_v06.stock_ledger l
 WHERE l.inventory_id=m.id)<>0
)
UNION ALL
SELECT '03 Penerimaan tanpa ledger identik',count(*)::bigint
FROM hrb_fuel_v07.movements m
WHERE m.kind='RECEIPT' AND NOT EXISTS (
 SELECT 1 FROM hrb_fuel_v06.stock_ledger l WHERE l.inventory_id=m.id
 AND l.tank_id=m.destination_tank_id AND l.action='RECEIPT'
 AND l.delta_liters=m.liters
)
UNION ALL
SELECT '04 Stock opname disetujui tapi saldo mutasi tidak tercatat',count(*)::bigint
FROM hrb_fuel_v07.stock_opnames o
WHERE o.status='APPROVED' AND o.recorded_liters<>o.physical_liters
AND NOT EXISTS(
 SELECT 1 FROM hrb_fuel_v06.stock_ledger l
 WHERE l.inventory_id=o.id AND l.action='OPNAME'
 AND l.delta_liters=o.physical_liters-o.recorded_liters
)
UNION ALL
SELECT '05 Stok melebihi kapasitas',count(*)::bigint
FROM hrb_fuel_v06.tank_balances b
JOIN public.fuel_tanks t ON t.id=b.tank_id
WHERE b.available_liters>t.capacity_liters
ORDER BY pemeriksaan;

SELECT
 st.name AS stasiun,t.code AS kode_tangki,t.name AS nama_tangki,
 b.available_liters AS saldo,
 t.minimum_stock_liters AS minimum_stok,
 r.interval_days AS interval_opname_hari,
 (SELECT max(o.decided_at) FROM hrb_fuel_v07.stock_opnames o
 WHERE o.tank_id=t.id AND o.status='APPROVED') AS opname_disetujui_terakhir,
 (SELECT coalesce(sum(l.delta_liters),0)
 FROM hrb_fuel_v06.stock_ledger l WHERE l.tank_id=t.id) AS saldo_menurut_ledger
FROM public.fuel_tanks t
JOIN public.fuel_stations st ON st.id=t.station_id
LEFT JOIN hrb_fuel_v06.tank_balances b ON b.tank_id=t.id
LEFT JOIN hrb_fuel_v07.opname_rules r ON r.tank_id=t.id
ORDER BY st.name,t.code;

SELECT
 o.id,o.status,o.tank_id,o.recorded_liters,o.physical_liters,
 o.proposed_by,o.proposed_at,o.decided_by,o.decided_at
FROM hrb_fuel_v07.stock_opnames o
WHERE o.status='PENDING'
ORDER BY o.proposed_at;
