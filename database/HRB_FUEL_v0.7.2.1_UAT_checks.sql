-- HRB FUEL v0.7.2.1 | Post-migration read-only checks.
-- No INSERT, UPDATE or DELETE. Run on staging and after production rollout.
SELECT
 to_regprocedure('public.hrb_v0721_cancel(uuid,integer,text)') IS NOT NULL AS pembatalan_rpc_ada,
 has_function_privilege('authenticated','public.hrb_v0721_cancel(uuid,integer,text)','EXECUTE') AS user_login_boleh_memanggil,
 NOT has_function_privilege('anon','public.hrb_v0721_cancel(uuid,integer,text)','EXECUTE') AS anonim_diblokir,
 to_regprocedure('hrb_fuel_v0721.can_cancel(uuid,hrb_fuel_v05.requests)') IS NOT NULL AS penentuan_hak_tersedia;

SELECT status,count(*) AS jumlah FROM hrb_fuel_v05.requests
GROUP BY status ORDER BY status;

SELECT
 'Pengajuan dibatalkan walau sudah diisi solar' AS pemeriksaan,
 count(*)::bigint AS pelanggaran
FROM hrb_fuel_v05.requests r
JOIN hrb_fuel_v06.fulfillments f ON f.request_id=r.id
WHERE r.status='CANCELLED'
UNION ALL
SELECT 'Pengajuan batal masih memiliki voucher aktif', count(*)::bigint
FROM hrb_fuel_v05.requests r
WHERE r.status='CANCELLED' AND (r.approved_at IS NOT NULL OR r.expires_at IS NOT NULL)
UNION ALL
SELECT 'Pengajuan batal tanpa audit CANCEL',count(*)::bigint
FROM hrb_fuel_v05.requests r
WHERE r.status='CANCELLED'
AND NOT EXISTS(
 SELECT 1 FROM hrb_fuel_v05.events e
 WHERE e.request_id=r.id AND e.action='CANCEL' AND length(trim(e.note)) BETWEEN 5 AND 500
)
UNION ALL
SELECT 'Pengajuan batal audit berulang',count(*)::bigint
FROM (SELECT e.request_id FROM hrb_fuel_v05.events e
 WHERE e.action='CANCEL' GROUP BY e.request_id HAVING count(*)>1) duplicates
ORDER BY pemeriksaan;

-- Confirm no cancellation touched stock ledger: compare ledger count and tank balances
-- against the pre-migration baseline that the operator exported.
SELECT
 (SELECT count(*) FROM hrb_fuel_v06.fulfillments) AS total_realisasi,
 (SELECT count(*) FROM hrb_fuel_v06.stock_ledger) AS total_ledger,
 (SELECT coalesce(sum(available_liters),0) FROM hrb_fuel_v06.tank_balances) AS saldo_total_liter;
