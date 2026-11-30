-- HRB FUEL v0.7.3.1 — Audit pembatalan/reversal (READ ONLY).
-- Pemeriksaan ini tidak melakukan reversal, tidak menulis stok, dan tidak mengubah data.
-- Jalankan di staging sesudah migrasi, lalu ulangi di produksi sesudah aktivasi.

SELECT
 to_regprocedure('public.hrb_v0731_reverse_movement(uuid,text)') IS NOT NULL
  AS rpc_reversal_terpasang,
 has_function_privilege('authenticated',
  'public.hrb_v0731_reverse_movement(uuid,text)','EXECUTE') AS rpc_untuk_akun_login,
 NOT has_function_privilege('anon',
  'public.hrb_v0731_reverse_movement(uuid,text)','EXECUTE') AS rpc_anonim_diblokir,
 (SELECT count(*) FROM hrb_fuel_v0731.reversals) AS jumlah_dokumen_direversal;

-- Rekonsiliasi seluruh tangki tanpa mengubah nilai yang tertera.
SELECT t.code AS kode_tangki,t.name AS nama_tangki,
 b.available_liters AS saldo_aktual,
 coalesce(sum(l.delta_liters),0) AS saldo_ledger,
 b.available_liters-coalesce(sum(l.delta_liters),0) AS selisih
FROM hrb_fuel_v06.tank_balances b
JOIN public.fuel_tanks t ON t.id=b.tank_id
LEFT JOIN hrb_fuel_v06.stock_ledger l ON l.tank_id=b.tank_id
GROUP BY t.id,t.code,t.name,b.available_liters
ORDER BY t.code;

-- Reversal harus tepat satu dokumen untuk satu transaksi sumber.
-- Satu penerimaan => satu ledger REVERSAL_OUT.
-- Satu transfer => satu ledger REVERSAL_OUT (tujuan) + REVERSAL_IN (asal).
SELECT
 'Reversal tanpa saldo ledger lengkap' AS pemeriksaan, count(*)::bigint AS pelanggaran
FROM hrb_fuel_v0731.reversals rev
JOIN hrb_fuel_v07.movements m ON m.id=rev.movement_id
WHERE
  (m.kind='RECEIPT' AND
    (SELECT count(*) FROM hrb_fuel_v06.stock_ledger l
     WHERE l.inventory_id=m.id AND l.action='REVERSAL_OUT'
       AND l.tank_id=m.destination_tank_id AND l.delta_liters=-m.liters)<>1)
 OR (m.kind='TRANSFER' AND (
    (SELECT count(*) FROM hrb_fuel_v06.stock_ledger l
     WHERE l.inventory_id=m.id AND l.action='REVERSAL_OUT'
       AND l.tank_id=m.destination_tank_id AND l.delta_liters=-m.liters)<>1
    OR
    (SELECT count(*) FROM hrb_fuel_v06.stock_ledger l
     WHERE l.inventory_id=m.id AND l.action='REVERSAL_IN'
       AND l.tank_id=m.source_tank_id AND l.delta_liters=m.liters)<>1
 ))
UNION ALL
SELECT 'Saldo tangki tidak sesuai ledger',count(*)::bigint
FROM hrb_fuel_v06.tank_balances b
WHERE b.available_liters<>coalesce((
 SELECT sum(l.delta_liters)
 FROM hrb_fuel_v06.stock_ledger l WHERE l.tank_id=b.tank_id
),0)
UNION ALL
SELECT 'Saldo tangki di luar kapasitas',count(*)::bigint
FROM hrb_fuel_v06.tank_balances b
JOIN public.fuel_tanks t ON t.id=b.tank_id
WHERE b.available_liters<0 OR b.available_liters>t.capacity_liters
UNION ALL
SELECT 'Reversal dicatat tanpa dokumen',count(*)::bigint
FROM hrb_fuel_v06.stock_ledger l
WHERE l.action IN ('REVERSAL_IN','REVERSAL_OUT')
AND NOT EXISTS(
 SELECT 1 FROM hrb_fuel_v0731.reversals rev WHERE rev.movement_id=l.inventory_id
)
UNION ALL
SELECT 'Reversal atas jenis transaksi yang dilarang',count(*)::bigint
FROM hrb_fuel_v0731.reversals rev
JOIN hrb_fuel_v07.movements m ON m.id=rev.movement_id
WHERE m.kind NOT IN ('RECEIPT','TRANSFER')
ORDER BY pemeriksaan;

-- Perinci histori reversal dan aktor untuk audit.
SELECT m.reference_no,m.kind,m.liters,
 rev.created_at AS waktu_reversal,
 p.full_name AS pelaku_reversal,
 rev.reason AS alasan,
 m.source_tank_id,m.destination_tank_id
FROM hrb_fuel_v0731.reversals rev
JOIN hrb_fuel_v07.movements m ON m.id=rev.movement_id
LEFT JOIN public.profiles p ON p.id=rev.actor_id
ORDER BY rev.created_at DESC;

-- Baseline sesudah SQL baru seharusnya sama dengan sebelum instalasi,
-- kecuali ada transaksi normal yang sah pada saat yang sama.
SELECT
 (SELECT count(*) FROM hrb_fuel_v06.fulfillments) AS jumlah_pengisian,
 (SELECT count(*) FROM hrb_fuel_v06.stock_ledger) AS total_ledger,
 (SELECT coalesce(sum(available_liters),0) FROM hrb_fuel_v06.tank_balances)
 AS total_stok_solar;
