-- HRB FUEL v0.6.2: Bukti realisasi BBM yang dapat ditelusuri.
-- READ ONLY API: Tidak mengubah stok, voucher, histori, atau role.
-- Prasyarat SQL v0.6 + v0.6.1. Jalankan setelah backup dan kaji RLS.
BEGIN;
DO $preflight$
BEGIN
 IF to_regclass('hrb_fuel_v06.fulfillments') IS NULL
    OR to_regclass('hrb_fuel_v06.stock_ledger') IS NULL
    OR to_regclass('hrb_fuel_v05.requests') IS NULL
    OR to_regclass('hrb_fuel_v06.scan_verifications') IS NULL
    OR to_regprocedure('hrb_fuel_v05.actor()') IS NULL
    OR to_regprocedure('hrb_fuel_v06.complete(uuid,integer,uuid,numeric,text)') IS NULL
 THEN RAISE EXCEPTION 'Pasang HRB_FUEL_v0.6_attendant.sql dan v0.6.1_QR_required.sql terlebih dahulu'; END IF;
END;
$preflight$;

CREATE SCHEMA IF NOT EXISTS hrb_fuel_v062;
REVOKE ALL ON SCHEMA hrb_fuel_v062 FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v062 TO authenticated;

-- Historical evidence: return only completed transactions already recorded in
-- the protected fulfillment + immutable stock ledger. Never use client-supplied
-- liter, balance or attendant metadata for the receipt.
CREATE OR REPLACE FUNCTION hrb_fuel_v062.receipt(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $receipt$
DECLARE
 actor_id uuid:=hrb_fuel_v05.actor();
 req hrb_fuel_v05.requests%ROWTYPE;
 result jsonb;
BEGIN
 IF p_request IS NULL THEN RAISE EXCEPTION 'ID pengajuan wajib dipilih'; END IF;
 SELECT * INTO req FROM hrb_fuel_v05.requests WHERE id=p_request;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pengajuan tidak ditemukan'; END IF;

 IF NOT (
   req.requester_id=actor_id
   OR hrb_fuel_v05.has_role(actor_id,'APP_ADMIN')
   OR hrb_fuel_v05.has_role(actor_id,'HEAD_LOGISTICS')
   OR hrb_fuel_v05.has_role(actor_id,'SITE_LOGISTICS_ADMIN',req.filling_site_id)
   OR hrb_fuel_v06.is_attendant(actor_id,req.station_id)
   OR EXISTS (
      SELECT 1 FROM hrb_fuel_v06.fulfillments f
      WHERE f.request_id=p_request AND f.attendant_id=actor_id
   )
 ) THEN
   RAISE EXCEPTION 'Anda tidak memiliki akses ke bukti pengisian ini'
     USING ERRCODE='42501';
 END IF;

 SELECT jsonb_build_object(
  'request_id',req.id,
  'reference','HRB-FUEL/'||replace(req.id::text,'-',''),
  'station_name',req.station_label,
  'unit_name',req.unit_label,
  'requester_name',req.requester_name,
  'purpose',req.purpose,
  'approved_liters',f.approved_liters,
  'actual_liters',f.actual_liters,
  'approved_at',req.approved_at,
  'expires_at',req.expires_at,
  'completed_at',f.completed_at,
  'attendant_name',COALESCE(p.full_name,'Petugas'),
  'tank_name',t.name,
  'tank_code',t.code,
  'balance_after',l.balance_after,
  'stock_delta',l.delta_liters,
  'ledger_id',l.id,
  'note',f.note,
  'scan_verified_at',sv.verified_at,
  'approval_history',
     COALESCE(
       (SELECT jsonb_agg(jsonb_build_object(
        'stage',ev.stage,'action',ev.action,
        'actor_name',ev.actor_name,'time',ev.created_at,
        'revision',ev.revision,'signature_recorded',ev.signature_id IS NOT NULL
       ) ORDER BY ev.id)
       FROM hrb_fuel_v05.events ev
       WHERE ev.request_id=req.id
         AND ev.action IN ('APPROVE','VALIDATE','ACCEPT','COMPLETE')),
       '[]'::jsonb
     )
 ) INTO result
 FROM hrb_fuel_v06.fulfillments f
 JOIN hrb_fuel_v06.stock_ledger l ON l.request_id=f.request_id
  AND l.tank_id=f.tank_id AND l.action='FILL'
  AND l.delta_liters=-f.actual_liters
 JOIN public.fuel_tanks t ON t.id=f.tank_id
 LEFT JOIN public.profiles p ON p.id=f.attendant_id
 LEFT JOIN hrb_fuel_v06.scan_verifications sv
   ON sv.request_id=f.request_id AND sv.attendant_id=f.attendant_id
 WHERE f.request_id=p_request;

 -- No receipt for an unfulfilled voucher, even when approved.
 RETURN result;
END;
$receipt$;

REVOKE ALL ON FUNCTION hrb_fuel_v062.receipt(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_fuel_v062.receipt(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.hrb_v062_receipt(p_request uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $public_receipt$
 SELECT hrb_fuel_v062.receipt(p_request);
$public_receipt$;

REVOKE ALL ON FUNCTION public.hrb_v062_receipt(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_v062_receipt(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

-- Verify privileges and no unauthorized public execution.
SELECT
 to_regprocedure('public.hrb_v062_receipt(uuid)') IS NOT NULL AS fungsi_bukti_tersedia,
 has_function_privilege('authenticated','public.hrb_v062_receipt(uuid)','EXECUTE') AS akun_login_bisa_memanggil,
 NOT has_function_privilege('anon','public.hrb_v062_receipt(uuid)','EXECUTE') AS anonim_diblokir;
