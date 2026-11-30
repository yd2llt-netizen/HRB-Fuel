-- HRB FUEL v0.7.2.1 | Pembatalan pengajuan oleh semua role, sesuai kewenangan.
-- Jalankan pada STAGING setelah backup dan verifikasi v0.7.2, lalu production saat maintenance.
-- Tidak menghapus pengajuan, histori, realisasi, ataupun ledger stok.
BEGIN;
DO $preflight$
BEGIN
 IF to_regclass('hrb_fuel_v05.requests') IS NULL
 OR to_regclass('hrb_fuel_v05.events') IS NULL
 OR to_regclass('hrb_fuel_v06.fulfillments') IS NULL
 OR to_regclass('hrb_site_approval.assignments') IS NULL
 OR to_regprocedure('hrb_fuel_v05.actor()') IS NULL
 OR to_regprocedure('hrb_fuel_v05.list_requests(integer)') IS NULL
 OR NOT EXISTS(SELECT 1 FROM information_schema.columns
  WHERE table_schema='hrb_fuel_v05' AND table_name='requests' AND column_name='workflow_version')
 THEN RAISE EXCEPTION 'Prasyarat HRB FUEL v0.7.2 belum lengkap'; END IF;
 -- Explicitly recognise only known status CHECK names; do not silently discard unknown constraints.
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint
  WHERE conrelid='hrb_fuel_v05.requests'::regclass
  AND conname IN ('requests_status_check','v0721_status_allowed'))
 THEN RAISE EXCEPTION 'Status CHECK pengajuan tidak dikenali. Periksa constraint produksi sebelum migrasi.'; END IF;
END;
$preflight$;

CREATE SCHEMA IF NOT EXISTS hrb_fuel_v0721;
REVOKE ALL ON SCHEMA hrb_fuel_v0721 FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v0721 TO authenticated;

-- Only the single request-status CHECK is extended. All other constraints stay intact.
ALTER TABLE hrb_fuel_v05.requests
 DROP CONSTRAINT IF EXISTS requests_status_check;
ALTER TABLE hrb_fuel_v05.requests
 DROP CONSTRAINT IF EXISTS v0721_status_allowed;
ALTER TABLE hrb_fuel_v05.requests
 ADD CONSTRAINT v0721_status_allowed
 CHECK (status IN ('DEPT','SITE','HEAD','APPROVED','REJECTED','CANCELLED'));

-- Privileged internal predicate: site/assigned-station scoping is mandatory.
-- Active Driver cancels own request; global officers may cancel company-wide;
-- Site Admin + assigned Site Approver only in their filling site;
-- Attendant only at explicitly assigned station.
CREATE OR REPLACE FUNCTION hrb_fuel_v0721.can_cancel(p_actor uuid,p_req hrb_fuel_v05.requests)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $can$
 SELECT p_actor IS NOT NULL
 AND p_req.status IN ('DEPT','SITE','HEAD','APPROVED')
 AND NOT EXISTS(
   SELECT 1 FROM hrb_fuel_v06.fulfillments f WHERE f.request_id=p_req.id
 )
 AND (
  (p_req.requester_id=p_actor
   AND hrb_fuel_v05.has_role(p_actor,'DRIVER_OPERATOR'))
  OR hrb_fuel_v05.has_role(p_actor,'APP_ADMIN')
  OR hrb_fuel_v05.has_role(p_actor,'HEAD_LOGISTICS')
  OR hrb_fuel_v05.has_role(p_actor,'CENTRAL_LOGISTICS_ADMIN')
  OR hrb_fuel_v05.has_role(p_actor,'SITE_LOGISTICS_ADMIN',p_req.filling_site_id)
  OR hrb_site_approval.is_authorized(p_actor,p_req.filling_site_id)
  OR EXISTS (
   SELECT 1 FROM public.user_roles ur
   WHERE ur.user_id=p_actor AND ur.is_active
     AND ur.role_code::text='FUEL_ATTENDANT'
     AND ur.station_id=p_req.station_id
  )
 );
$can$;

-- Atomic cancellation. Both this API and physical filling lock the same request row,
-- so an already dispensed request cannot be cancelled even under concurrent clicks.
CREATE OR REPLACE FUNCTION hrb_fuel_v0721.cancel(
 p_id uuid,p_version integer,p_reason text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $cancel$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 r hrb_fuel_v05.requests%ROWTYPE;
 actor_name text;
 reason_clean text:=trim(coalesce(p_reason,''));
BEGIN
 IF p_id IS NULL OR p_version IS NULL OR length(reason_clean) NOT BETWEEN 5 AND 500
 THEN RAISE EXCEPTION 'Pengajuan, versi, dan alasan pembatalan 5–500 karakter wajib diisi'; END IF;
 SELECT * INTO r FROM hrb_fuel_v05.requests WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pengajuan tidak ditemukan'; END IF;
 IF p_version IS DISTINCT FROM r.version THEN
  RAISE EXCEPTION 'Data pengajuan berubah. Muat ulang sebelum membatalkan.';
 END IF;
 IF NOT hrb_fuel_v0721.can_cancel(a,r) THEN
  RAISE EXCEPTION 'Pembatalan tidak diizinkan: beda kewenangan, status final, atau solar sudah direalisasikan'
   USING ERRCODE='42501';
 END IF;
 -- Separate check inside request lock for unambiguous audit even if permissions change.
 IF EXISTS(SELECT 1 FROM hrb_fuel_v06.fulfillments WHERE request_id=p_id) THEN
  RAISE EXCEPTION 'Pengisian sudah direalisasikan, pembatalan ditolak';
 END IF;
 SELECT full_name INTO actor_name FROM public.profiles WHERE id=a;
 INSERT INTO hrb_fuel_v05.events (
  request_id,actor_id,actor_name,stage,action,revision,liters,note
 ) VALUES (
  r.id,a,coalesce(nullif(trim(actor_name),''),'Pengguna'),
  r.status,'CANCEL',r.revision,r.current_liters,reason_clean
 );
 UPDATE hrb_fuel_v05.requests
 SET status='CANCELLED',approved_at=NULL,expires_at=NULL,
     version=r.version+1,updated_at=now()
 WHERE id=r.id;
 RETURN true;
END;
$cancel$;

-- Keep v0.7.1 identity and history fields; add role-scoped cancellation flag.
-- This allows attendant to see only requests for stations explicitly assigned to them.
CREATE OR REPLACE FUNCTION hrb_fuel_v05.list_requests(p_offset integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $list$
DECLARE a uuid:=hrb_fuel_v05.actor(); output jsonb;
BEGIN
 IF p_offset IS NULL OR p_offset<0 OR p_offset>100000 THEN
  RAISE EXCEPTION 'Halaman tidak valid';
 END IF;
 SELECT coalesce(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb)
 INTO output FROM (
  SELECT r.created_at,r.id,
   to_jsonb(r)||jsonb_build_object(
    'can_act',hrb_fuel_v05.can_act(a,r),
    'can_cancel',hrb_fuel_v0721.can_cancel(a,r),
    'requester_profile_name',p.full_name,
    'requester_employee_code',p.employee_code,
    'events',(SELECT coalesce(jsonb_agg(jsonb_build_object(
      'actor',e.actor_name,'stage',e.stage,'action',e.action,
      'revision',e.revision,'liters',e.liters,
      'note',e.note,'created_at',e.created_at
    ) ORDER BY e.id),'[]'::jsonb)
    FROM hrb_fuel_v05.events e WHERE e.request_id=r.id)
   ) item
  FROM hrb_fuel_v05.requests r
  LEFT JOIN public.profiles p ON p.id=r.requester_id
  WHERE r.requester_id=a
   OR hrb_fuel_v05.has_role(a,'APP_ADMIN')
   OR hrb_fuel_v05.has_role(a,'CENTRAL_LOGISTICS_ADMIN')
   OR hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS')
   OR hrb_site_approval.is_authorized(a,r.filling_site_id)
   OR hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',r.filling_site_id)
   OR EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id=a AND ur.is_active
      AND ur.role_code::text='FUEL_ATTENDANT'
      AND ur.station_id=r.station_id
   )
  ORDER BY r.created_at DESC,r.id DESC LIMIT 50 OFFSET p_offset
 ) q;
 RETURN output;
END;
$list$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hrb_fuel_v0721 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
 hrb_fuel_v0721.cancel(uuid,integer,text)
 TO authenticated;
-- can_cancel is a private helper, never executable directly by a client.
CREATE OR REPLACE FUNCTION public.hrb_v0721_cancel(
 p_id uuid,p_version integer,p_reason text
)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $wrapper$
 SELECT hrb_fuel_v0721.cancel(p_id,p_version,p_reason);
$wrapper$;
REVOKE ALL ON FUNCTION public.hrb_v0721_cancel(uuid,integer,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_v0721_cancel(uuid,integer,text)
 TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

-- Read-only verification: should return true, true, true; existing rows unaffected.
SELECT
 to_regprocedure('public.hrb_v0721_cancel(uuid,integer,text)') IS NOT NULL AS fungsi_batal_tersedia,
 has_function_privilege('authenticated','public.hrb_v0721_cancel(uuid,integer,text)','EXECUTE') AS pengguna_aktif_bisa_memanggil,
 NOT has_function_privilege('anon','public.hrb_v0721_cancel(uuid,integer,text)','EXECUTE') AS tamu_diblokir,
 (SELECT count(*) FROM hrb_fuel_v05.requests WHERE status='CANCELLED') AS jumlah_pengajuan_batal;
