-- HRB FUEL v0.7.2 | Admin Logistik Site first + KM/HM lifecycle.
-- Apply ONLY AFTER BACKUP and UAT review. Requires v0.5.1, v0.6+, v0.7.
-- Existing requests remain workflow_version=1 and retain their existing
-- status, approvals, signatures, fulfillment history, stock and timestamps.
-- Newly submitted requests are workflow_version=2.
BEGIN;
DO $preflight$
BEGIN
 IF to_regclass('hrb_fuel_v05.requests') IS NULL
    OR to_regclass('hrb_fuel_v05.events') IS NULL
    OR to_regclass('hrb_fuel_v06.fulfillments') IS NULL
    OR to_regclass('hrb_site_approval.assignments') IS NULL
    OR to_regprocedure('hrb_fuel_v05.actor()') IS NULL
    OR to_regprocedure('hrb_fuel_v05.decide(uuid,integer,text,numeric,text)') IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='units' AND column_name='meter_type'
    )
 THEN RAISE EXCEPTION 'Pasang schema HRB FUEL v0.5.1 dan v0.6+ lengkap terlebih dahulu'; END IF;
END;
$preflight$;

CREATE SCHEMA IF NOT EXISTS hrb_fuel_v072;
REVOKE ALL ON SCHEMA hrb_fuel_v072 FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v072 TO authenticated;

ALTER TABLE hrb_fuel_v05.requests
 ADD COLUMN IF NOT EXISTS workflow_version integer NOT NULL DEFAULT 1;
ALTER TABLE hrb_fuel_v05.requests
 ADD COLUMN IF NOT EXISTS meter_type text;
ALTER TABLE hrb_fuel_v05.requests
 ADD COLUMN IF NOT EXISTS meter_start numeric(14,2);
ALTER TABLE hrb_fuel_v05.requests
 ADD COLUMN IF NOT EXISTS meter_end numeric(14,2);
ALTER TABLE hrb_fuel_v05.requests
 ADD COLUMN IF NOT EXISTS meter_ended_at timestamptz;
ALTER TABLE hrb_fuel_v05.requests
 ADD COLUMN IF NOT EXISTS meter_ended_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE hrb_fuel_v05.requests
 DROP CONSTRAINT IF EXISTS v072_workflow_and_meter;
ALTER TABLE hrb_fuel_v05.requests ADD CONSTRAINT v072_workflow_and_meter CHECK (
 (workflow_version=1 AND meter_type IS NULL AND meter_start IS NULL
  AND meter_end IS NULL AND meter_ended_at IS NULL AND meter_ended_by IS NULL)
 OR
 (workflow_version=2 AND meter_type IN ('KM','HM') AND meter_start IS NOT NULL AND meter_start>=0
  AND (
   (meter_end IS NULL AND meter_ended_at IS NULL AND meter_ended_by IS NULL)
   OR
   (meter_end>=meter_start AND meter_ended_at IS NOT NULL AND meter_ended_by IS NOT NULL)
  ))
);
CREATE INDEX IF NOT EXISTS v072_requests_unit_meter
 ON hrb_fuel_v05.requests(unit_id,workflow_version,meter_ended_at DESC)
 WHERE workflow_version=2;

-- Private append-only history of submitted starting readings and completed cycles.
CREATE TABLE IF NOT EXISTS hrb_fuel_v072.meter_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request_id uuid NOT NULL REFERENCES hrb_fuel_v05.requests(id) ON DELETE RESTRICT,
 unit_id uuid NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
 event text NOT NULL CHECK(event IN ('START','END')),
 meter_type text NOT NULL CHECK(meter_type IN ('KM','HM')),
 meter_value numeric(14,2) NOT NULL CHECK(meter_value>=0),
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(request_id,event)
);
CREATE INDEX IF NOT EXISTS v072_meter_events_unit ON hrb_fuel_v072.meter_events(unit_id,created_at DESC);
ALTER TABLE hrb_fuel_v072.meter_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE hrb_fuel_v072.meter_events FROM PUBLIC,anon,authenticated;

-- Admin first for v2, but v1 status interpretation is unchanged. HEAD is final.
CREATE OR REPLACE FUNCTION hrb_fuel_v05.can_act(a uuid,r hrb_fuel_v05.requests)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $can_act$
 SELECT a<>r.requester_id AND CASE r.status
  WHEN 'DEPT' THEN hrb_site_approval.is_authorized(a,r.filling_site_id)
  WHEN 'SITE' THEN hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',r.filling_site_id)
  WHEN 'HEAD' THEN hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS')
  ELSE false END;
$can_act$;

-- Block new submissions for any pending request on a unit, active unpaid voucher,
-- or a fulfilled v2 request whose driver has not recorded the closing meter.
-- Legacy fulfilled requests have no meter reading; they are exempt from retroactive closure.
CREATE OR REPLACE FUNCTION hrb_fuel_v072.blocking_request(p_unit uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $blocking$
 SELECT r.id FROM hrb_fuel_v05.requests r
 WHERE r.unit_id=p_unit AND (
   r.status IN ('DEPT','SITE','HEAD')
   OR (r.status='APPROVED' AND
     (
      (r.expires_at>now() AND NOT EXISTS(
        SELECT 1 FROM hrb_fuel_v06.fulfillments f WHERE f.request_id=r.id
      ))
      OR
      (r.workflow_version=2 AND r.meter_end IS NULL AND EXISTS(
        SELECT 1 FROM hrb_fuel_v06.fulfillments f WHERE f.request_id=r.id
      ))
     ))
 )
 ORDER BY r.created_at DESC,r.id DESC LIMIT 1;
$blocking$;

CREATE OR REPLACE FUNCTION hrb_fuel_v072.submit(
 p_id uuid,p_unit uuid,p_station uuid,p_liters numeric,p_purpose text,
 p_meter_type text,p_meter_start numeric
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $submit$
DECLARE
 actor_id uuid:=hrb_fuel_v05.actor();
 u public.units%ROWTYPE;
 st public.fuel_stations%ROWTYPE;
 actor_name text;
 old hrb_fuel_v05.requests%ROWTYPE;
 blocked uuid;
 previous_end numeric(14,2);
 clean_purpose text:=trim(coalesce(p_purpose,''));
 clean_type text:=upper(trim(coalesce(p_meter_type,'')));
BEGIN
 IF NOT hrb_fuel_v05.has_role(actor_id,'DRIVER_OPERATOR') THEN
   RAISE EXCEPTION 'Hanya Driver/Operator dapat mengajukan' USING ERRCODE='42501';
 END IF;
 IF p_id IS NULL OR p_unit IS NULL OR p_station IS NULL OR
    p_liters IS NULL OR p_liters<=0 OR p_liters>100000
    OR p_liters<>round(p_liters,2)
    OR length(clean_purpose) NOT BETWEEN 3 AND 500
    OR clean_type NOT IN ('KM','HM')
    OR p_meter_start IS NULL OR p_meter_start<0
    OR p_meter_start<>round(p_meter_start,2) OR p_meter_start>=1000000000000
 THEN RAISE EXCEPTION 'Liter, keperluan atau KM/HM Awal wajib diisi dengan benar'; END IF;

 -- Serialize by unit (also used by close_meter). A retry reuses p_id.
 PERFORM pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('HRB-FUEL-METER:'||p_unit::text,0)
 );
 SELECT * INTO old FROM hrb_fuel_v05.requests WHERE id=p_id;
 IF FOUND THEN
  IF old.workflow_version=2 AND old.requester_id=actor_id
    AND old.unit_id=p_unit AND old.station_id=p_station
    AND old.requested_liters=p_liters AND old.purpose=clean_purpose
    AND old.meter_type=clean_type AND old.meter_start=p_meter_start
  THEN RETURN p_id; END IF;
  RAISE EXCEPTION 'ID pengajuan sudah digunakan untuk data berbeda';
 END IF;

 SELECT * INTO u FROM public.units WHERE id=p_unit
  AND is_active AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unit tidak aktif atau tidak ditemukan'; END IF;
 IF upper(trim(coalesce(u.meter_type::text,'')))<>clean_type THEN
  RAISE EXCEPTION 'Jenis meter tidak cocok dengan Master Unit. Periksa KM/HM unit.';
 END IF;
 SELECT * INTO st FROM public.fuel_stations WHERE id=p_station AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Stasiun pengisian tidak aktif'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.site_departments sd
  JOIN public.sites si ON si.id=sd.site_id AND si.is_active
  JOIN public.departments d ON d.id=sd.department_id AND d.is_active
  WHERE sd.site_id=u.site_id AND sd.department_id=u.department_id AND sd.is_active
 ) OR NOT EXISTS(SELECT 1 FROM public.sites si WHERE si.id=st.site_id AND si.is_active)
 THEN RAISE EXCEPTION 'Site atau departemen unit/stasiun tidak aktif'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM hrb_site_approval.assignments m
  WHERE m.site_id=st.site_id AND m.is_active AND m.approver_id<>actor_id
   AND hrb_site_approval.is_authorized(m.approver_id,st.site_id)
 ) THEN RAISE EXCEPTION 'Belum ada Atasan/Kepala Site aktif untuk lokasi pengisian'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.user_roles role
  WHERE role.role_code::text='SITE_LOGISTICS_ADMIN'
    AND role.site_id=st.site_id AND role.user_id<>actor_id
    AND hrb_fuel_v05.has_role(role.user_id,'SITE_LOGISTICS_ADMIN',st.site_id)
 ) THEN RAISE EXCEPTION 'Belum ada Admin Logistik Site aktif pada stasiun pengisian'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.user_roles role WHERE role.role_code::text='HEAD_LOGISTICS'
   AND role.user_id<>actor_id AND hrb_fuel_v05.has_role(role.user_id,'HEAD_LOGISTICS')
 ) THEN RAISE EXCEPTION 'Belum ada Kepala Logistik aktif'; END IF;

 SELECT hrb_fuel_v072.blocking_request(p_unit) INTO blocked;
 IF blocked IS NOT NULL THEN
  RAISE EXCEPTION 'Unit memiliki pengajuan aktif atau penggunaan sebelumnya belum ditutup dengan KM/HM Akhir. Selesaikan pengajuan/pencatatan dahulu.';
 END IF;
 SELECT max(r.meter_end) INTO previous_end FROM hrb_fuel_v05.requests r
 WHERE r.unit_id=p_unit AND r.workflow_version=2 AND r.meter_end IS NOT NULL;
 IF previous_end IS NOT NULL AND p_meter_start<previous_end THEN
  RAISE EXCEPTION 'KM/HM Awal tidak boleh lebih kecil dari KM/HM Akhir terakhir (%).',previous_end;
 END IF;

 SELECT full_name INTO actor_name FROM public.profiles WHERE id=actor_id;
 INSERT INTO hrb_fuel_v05.requests(
  id,requester_id,unit_id,owner_site_id,department_id,station_id,filling_site_id,
  unit_label,station_label,requester_name,purpose,requested_liters,current_liters,
  status,workflow_version,meter_type,meter_start
 ) VALUES(
  p_id,actor_id,u.id,u.site_id,u.department_id,st.id,st.site_id,
  u.unit_code||' / '||coalesce(u.registration_plate,''),st.name,
  actor_name,clean_purpose,p_liters,p_liters,'SITE',2,clean_type,p_meter_start
 );
 INSERT INTO hrb_fuel_v05.events(
  request_id,actor_id,actor_name,stage,action,revision,liters,note
 ) VALUES(p_id,actor_id,actor_name,'REQUEST','SUBMIT',1,p_liters,clean_purpose);
 INSERT INTO hrb_fuel_v072.meter_events(
  request_id,unit_id,event,meter_type,meter_value,actor_id
 ) VALUES(p_id,p_unit,'START',clean_type,p_meter_start,actor_id);
 RETURN p_id;
END;
$submit$;

-- Both workflows use the same existing decision API. Status interpretation and
-- correction resets are conditional on workflow_version, preserving legacy data.
CREATE OR REPLACE FUNCTION hrb_fuel_v05.decide(
 p_id uuid,p_version integer,p_action text,p_liters numeric,p_note text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $decide$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 r hrb_fuel_v05.requests%ROWTYPE;
 nm text;sig uuid;n text:=trim(coalesce(p_note,''));
 next_status text;new_liters numeric;new_rev integer;
BEGIN
 SELECT * INTO r FROM hrb_fuel_v05.requests WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR NOT hrb_fuel_v05.can_act(a,r) THEN
  RAISE EXCEPTION 'Tidak memiliki kewenangan pada tahapan ini' USING ERRCODE='42501';
 END IF;
 IF p_version IS DISTINCT FROM r.version THEN
  RAISE EXCEPTION 'Data berubah. Muat ulang sebelum menyetujui.';
 END IF;
 IF p_action IS NULL OR p_action NOT IN ('APPROVE','REJECT','CORRECT')
  OR length(n)>500 THEN RAISE EXCEPTION 'Aksi atau catatan tidak valid'; END IF;
 IF p_action<>'APPROVE' AND length(n)<3 THEN RAISE EXCEPTION 'Alasan wajib diisi'; END IF;
 IF p_action<>'REJECT' AND (
  NOT EXISTS(SELECT 1 FROM public.units u WHERE u.id=r.unit_id
   AND u.is_active AND u.archived_at IS NULL AND u.site_id=r.owner_site_id
   AND u.department_id=r.department_id)
  OR NOT EXISTS(SELECT 1 FROM public.fuel_stations st WHERE st.id=r.station_id
   AND st.is_active AND st.site_id=r.filling_site_id)
  OR NOT EXISTS(
   SELECT 1 FROM public.site_departments sd
   JOIN public.sites si ON si.id=sd.site_id
   JOIN public.departments d ON d.id=sd.department_id
   WHERE sd.site_id=r.owner_site_id AND sd.department_id=r.department_id
    AND sd.is_active AND si.is_active AND d.is_active)
  OR NOT EXISTS(SELECT 1 FROM public.sites WHERE id=r.filling_site_id AND is_active)
 ) THEN RAISE EXCEPTION 'Master unit/site berubah atau nonaktif. Tolak dan ajukan ulang.'; END IF;
 new_liters:=r.current_liters;new_rev:=r.revision;
 IF p_action='CORRECT' THEN
   IF r.status<>'SITE' OR p_liters IS NULL OR p_liters<=0
     OR p_liters>100000 OR p_liters<>round(p_liters,2)
     OR p_liters=r.current_liters THEN
      RAISE EXCEPTION 'Koreksi liter hanya boleh pada tahap Admin Site'; END IF;
   next_status:=CASE WHEN r.workflow_version=2 THEN 'SITE' ELSE 'DEPT' END;
   new_liters:=p_liters;new_rev:=r.revision+1;
 ELSIF p_action='REJECT' THEN next_status:='REJECTED';
 ELSE
   IF EXISTS(
    SELECT 1 FROM hrb_fuel_v05.events e WHERE e.request_id=r.id
     AND e.revision=r.revision AND e.action='APPROVE' AND e.actor_id=a
   ) THEN RAISE EXCEPTION 'Tahapan berbeda wajib disetujui orang berbeda'; END IF;
   SELECT id INTO sig FROM public.hrb_signature_versions
   WHERE user_id=a ORDER BY created_at DESC,id DESC LIMIT 1;
   IF sig IS NULL THEN RAISE EXCEPTION 'Unggah tanda tangan Anda terlebih dahulu'; END IF;
   next_status:=CASE
     WHEN r.workflow_version=2 THEN
       CASE r.status WHEN 'SITE' THEN 'DEPT'
        WHEN 'DEPT' THEN 'HEAD' WHEN 'HEAD' THEN 'APPROVED' END
     ELSE
       CASE r.status WHEN 'DEPT' THEN 'SITE'
        WHEN 'SITE' THEN 'HEAD' WHEN 'HEAD' THEN 'APPROVED' END
   END;
 END IF;
 IF next_status IS NULL THEN RAISE EXCEPTION 'Tahap persetujuan tidak valid'; END IF;
 SELECT full_name INTO nm FROM public.profiles WHERE id=a;
 INSERT INTO hrb_fuel_v05.events(
  request_id,actor_id,actor_name,stage,action,revision,liters,note,signature_id
 ) VALUES(r.id,a,nm,r.status,p_action,new_rev,new_liters,n,sig);
 UPDATE hrb_fuel_v05.requests SET status=next_status,current_liters=new_liters,
  revision=new_rev,version=r.version+1,updated_at=now(),
  approved_at=CASE WHEN next_status='APPROVED' THEN now() ELSE NULL END,
  expires_at=CASE WHEN next_status='APPROVED' THEN now()+interval '24 hours' ELSE NULL END
 WHERE id=r.id;
 RETURN true;
END;
$decide$;

-- Driver submits ending meter after approved voucher has been physically filled.
-- End value is write-once; raw events are append-only and cannot be edited.
CREATE OR REPLACE FUNCTION hrb_fuel_v072.close_meter(
 p_request uuid,p_meter_end numeric
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $close_meter$
DECLARE
 actor_id uuid:=hrb_fuel_v05.actor();
 r hrb_fuel_v05.requests%ROWTYPE;
BEGIN
 IF NOT hrb_fuel_v05.has_role(actor_id,'DRIVER_OPERATOR') THEN
  RAISE EXCEPTION 'Hanya Driver/Operator aktif dapat menutup penggunaan unit'
   USING ERRCODE='42501';
 END IF;
 IF p_request IS NULL OR p_meter_end IS NULL OR p_meter_end<0
  OR p_meter_end<>round(p_meter_end,2) OR p_meter_end>=1000000000000
 THEN RAISE EXCEPTION 'KM/HM Akhir tidak valid'; END IF;
 -- Lock unit used by submission, including when concurrent new request arrives.
 SELECT * INTO r FROM hrb_fuel_v05.requests WHERE id=p_request;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pengajuan tidak ditemukan'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('HRB-FUEL-METER:'||r.unit_id::text,0)
 );
 SELECT * INTO r FROM hrb_fuel_v05.requests WHERE id=p_request FOR UPDATE;
 IF r.requester_id<>actor_id OR r.workflow_version<>2 THEN
  RAISE EXCEPTION 'Hanya driver pengaju yang boleh menutup meter pengajuan baru'
   USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM hrb_fuel_v06.fulfillments f WHERE f.request_id=p_request
 ) THEN RAISE EXCEPTION 'Pengisian belum direalisasikan. KM/HM Akhir belum dapat dicatat.'; END IF;
 IF r.meter_end IS NOT NULL THEN
  IF r.meter_end=p_meter_end THEN RETURN true; END IF;
  RAISE EXCEPTION 'KM/HM Akhir sudah tercatat dan tidak dapat ditimpa'; END IF;
 IF p_meter_end<r.meter_start THEN
  RAISE EXCEPTION 'KM/HM Akhir tidak boleh lebih kecil dari KM/HM Awal (%)',r.meter_start;
 END IF;
 UPDATE hrb_fuel_v05.requests SET
  meter_end=p_meter_end,meter_ended_at=now(),meter_ended_by=actor_id,
  updated_at=now(),version=version+1
 WHERE id=p_request;
 INSERT INTO hrb_fuel_v072.meter_events(
  request_id,unit_id,event,meter_type,meter_value,actor_id
 ) VALUES(p_request,r.unit_id,'END',r.meter_type,p_meter_end,actor_id);
 RETURN true;
END;
$close_meter$;

-- Private, role-scoped read endpoints, no direct table privileges.
CREATE OR REPLACE FUNCTION hrb_fuel_v072.unit_state(p_unit uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $unit_state$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 blocked uuid;
 last_end numeric(14,2);
 reason text;
 owner_requester uuid;
BEGIN
 IF NOT hrb_fuel_v05.has_role(a,'DRIVER_OPERATOR') THEN
  RAISE EXCEPTION 'Hanya Driver/Operator boleh memeriksa KM/HM unit' USING ERRCODE='42501';
 END IF;
 IF p_unit IS NULL THEN RAISE EXCEPTION 'Pilih unit terlebih dahulu'; END IF;
 SELECT hrb_fuel_v072.blocking_request(p_unit) INTO blocked;
 SELECT max(r.meter_end) INTO last_end FROM hrb_fuel_v05.requests r
 WHERE r.unit_id=p_unit AND r.workflow_version=2 AND r.meter_end IS NOT NULL;
 IF blocked IS NOT NULL THEN
  SELECT requester_id INTO owner_requester FROM hrb_fuel_v05.requests WHERE id=blocked;
  reason:=CASE WHEN owner_requester=a
    THEN 'Pengajuan atau penggunaan unit sebelumnya belum selesai. Jika sudah diisi solar, lengkapi KM/HM Akhir terlebih dahulu.'
    ELSE 'Unit masih memiliki pengajuan/penggunaan aktif oleh driver lain. Hubungi Admin Logistik Site untuk tindak lanjut.' END;
 END IF;
 RETURN jsonb_build_object(
  'blocked',blocked IS NOT NULL,'message',coalesce(reason,''),
  'last_meter_end',last_end
 );
END;
$unit_state$;

CREATE OR REPLACE FUNCTION hrb_fuel_v072.my_open_meters()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $my_open$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 result jsonb;
BEGIN
 IF NOT hrb_fuel_v05.has_role(a,'DRIVER_OPERATOR') THEN
  RAISE EXCEPTION 'Hanya Driver/Operator dapat melihat pemakaian unit' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.completed_at DESC),'[]'::jsonb)
 INTO result FROM (
   SELECT r.id AS request_id,r.unit_id,r.unit_label,r.station_label,
     r.meter_type,r.meter_start,f.completed_at,f.actual_liters
   FROM hrb_fuel_v05.requests r
   JOIN hrb_fuel_v06.fulfillments f ON f.request_id=r.id
   WHERE r.requester_id=a AND r.workflow_version=2 AND r.meter_end IS NULL
   ORDER BY f.completed_at DESC,r.id DESC LIMIT 100
 ) x;
 RETURN result;
END;
$my_open$;

-- Direct access to privileged functions is allowed only through wrappers;
-- functions validate auth.uid() and active roles/site on every call.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hrb_fuel_v072 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
 hrb_fuel_v072.submit(uuid,uuid,uuid,numeric,text,text,numeric),
 hrb_fuel_v072.close_meter(uuid,numeric),
 hrb_fuel_v072.unit_state(uuid),
 hrb_fuel_v072.my_open_meters()
 TO authenticated;
-- blocking_request is a helper executed under SECURITY DEFINER, no direct grant.

CREATE OR REPLACE FUNCTION public.hrb_v072_submit(
 p_id uuid,p_unit uuid,p_station uuid,p_liters numeric,p_purpose text,
 p_meter_type text,p_meter_start numeric
)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $submit_public$
 SELECT hrb_fuel_v072.submit(p_id,p_unit,p_station,p_liters,p_purpose,p_meter_type,p_meter_start);
$submit_public$;
CREATE OR REPLACE FUNCTION public.hrb_v072_close_meter(
 p_request uuid,p_meter_end numeric
)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $close_public$
 SELECT hrb_fuel_v072.close_meter(p_request,p_meter_end);
$close_public$;
CREATE OR REPLACE FUNCTION public.hrb_v072_unit_state(p_unit uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $state_public$
 SELECT hrb_fuel_v072.unit_state(p_unit);
$state_public$;
CREATE OR REPLACE FUNCTION public.hrb_v072_my_open_meters()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $open_public$
 SELECT hrb_fuel_v072.my_open_meters();
$open_public$;

-- Prevent old clients from bypassing mandatory start meter by using v0.5 API.
CREATE OR REPLACE FUNCTION public.hrb_v05_submit(
 p_id uuid,p_unit uuid,p_station uuid,p_liters numeric,p_purpose text
)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $legacy_disabled$
BEGIN
 RAISE EXCEPTION 'Aplikasi lama tidak mendukung KM/HM Awal. Perbarui HRB FUEL ke v0.7.2 sebelum mengajukan.'
 USING ERRCODE='42501';
END;
$legacy_disabled$;
REVOKE ALL ON FUNCTION hrb_fuel_v05.submit(uuid,uuid,uuid,numeric,text)
 FROM PUBLIC,anon,authenticated;

REVOKE ALL ON FUNCTION
 public.hrb_v072_submit(uuid,uuid,uuid,numeric,text,text,numeric),
 public.hrb_v072_close_meter(uuid,numeric),
 public.hrb_v072_unit_state(uuid),
 public.hrb_v072_my_open_meters(),
 public.hrb_v05_submit(uuid,uuid,uuid,numeric,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
 public.hrb_v072_submit(uuid,uuid,uuid,numeric,text,text,numeric),
 public.hrb_v072_close_meter(uuid,numeric),
 public.hrb_v072_unit_state(uuid),
 public.hrb_v072_my_open_meters(),
 public.hrb_v05_submit(uuid,uuid,uuid,numeric,text)
 TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
 to_regclass('hrb_fuel_v072.meter_events') IS NOT NULL AS meter_audit_tersedia,
 has_function_privilege('authenticated',
  'public.hrb_v072_submit(uuid,uuid,uuid,numeric,text,text,numeric)','EXECUTE')
  AS submit_baru_tersedia,
 NOT has_function_privilege('anon',
  'public.hrb_v072_submit(uuid,uuid,uuid,numeric,text,text,numeric)','EXECUTE')
  AS tamu_submit_diblokir,
 (SELECT count(*) FROM hrb_fuel_v05.requests WHERE workflow_version=1)
  AS pengajuan_lama_dipertahankan;
