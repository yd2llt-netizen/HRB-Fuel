-- HRB FUEL v0.5.1: satu Atasan Departemen per SITE PENGISIAN, bukan per departemen.
-- Requires v0.4.2 archive + v0.5 requests + existing role DEPARTMENT_APPROVER.
-- Legacy public.hrb_approval_assignments remains intact for historical reference.
-- Site mappings must be configured afresh before new approvals can proceed.
BEGIN;
DO $site_preflight$
BEGIN
 IF to_regprocedure('hrb_archive_internal.require_admin()') IS NULL
 OR to_regclass('hrb_fuel_v05.requests') IS NULL
 OR to_regclass('public.hrb_approval_assignments') IS NULL
 OR to_regclass('public.user_roles') IS NULL
 OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='archived_at')
 THEN RAISE EXCEPTION 'Prasyarat SQL arsip, pemetaan v0.4, atau pengajuan v0.5 belum terpasang'; END IF;
END;
$site_preflight$;

CREATE SCHEMA IF NOT EXISTS hrb_site_approval;
REVOKE ALL ON SCHEMA hrb_site_approval FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA hrb_site_approval TO authenticated;
CREATE TABLE IF NOT EXISTS hrb_site_approval.assignments (
 site_id uuid PRIMARY KEY REFERENCES public.sites(id),
 approver_id uuid NOT NULL REFERENCES public.profiles(id),
 is_active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid NOT NULL REFERENCES auth.users(id)
);
CREATE TABLE IF NOT EXISTS hrb_site_approval.assignment_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 site_id uuid NOT NULL REFERENCES public.sites(id),
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 action text NOT NULL CHECK (action IN ('SET','DISABLE')),
 before_record jsonb,
 after_record jsonb,
 changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hrb_site_approval.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hrb_site_approval.assignment_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA hrb_site_approval FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION hrb_site_approval.is_authorized(p_user uuid,p_site uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $is_authorized$
 SELECT EXISTS (
  SELECT 1 FROM hrb_site_approval.assignments a
  JOIN public.profiles p ON p.id=a.approver_id
  JOIN public.user_roles r ON r.user_id=p.id
  WHERE a.site_id=p_site AND a.approver_id=p_user AND a.is_active
   AND p.is_active AND p.archived_at IS NULL AND p.site_id=p_site
   AND r.role_code::text='DEPARTMENT_APPROVER' AND r.is_active
 );
$is_authorized$;

CREATE OR REPLACE FUNCTION hrb_site_approval.list_assignments()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $list_site$
DECLARE v_actor uuid:=hrb_archive_internal.require_admin();
BEGIN
 RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object(
   'site_id',a.site_id,'approver_id',a.approver_id,'is_active',a.is_active,'updated_at',a.updated_at
 ) ORDER BY a.site_id)
 FROM hrb_site_approval.assignments a),'[]'::jsonb);
END;
$list_site$;

CREATE OR REPLACE FUNCTION hrb_site_approval.set_assignment(p_site uuid,p_approver uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $set_site$
DECLARE
 actor uuid:=hrb_archive_internal.require_admin();
 old_row jsonb; new_row jsonb;
BEGIN
 IF p_site IS NULL OR p_approver IS NULL THEN RAISE EXCEPTION 'Site dan atasan wajib dipilih'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sites WHERE id=p_site AND is_active) THEN
   RAISE EXCEPTION 'Site pengisian tidak aktif';
 END IF;
 IF NOT EXISTS(
   SELECT 1 FROM public.profiles p
   JOIN public.user_roles r ON r.user_id=p.id
   WHERE p.id=p_approver AND p.is_active AND p.archived_at IS NULL
    AND p.site_id=p_site AND r.is_active AND r.role_code::text='DEPARTMENT_APPROVER'
 ) THEN
   RAISE EXCEPTION 'Atasan tidak aktif, bukan role Atasan Departemen, atau tidak bertugas pada site ini';
 END IF;

 SELECT to_jsonb(a) INTO old_row FROM hrb_site_approval.assignments a WHERE site_id=p_site FOR UPDATE;
 INSERT INTO hrb_site_approval.assignments(site_id,approver_id,is_active,updated_at,updated_by)
 VALUES (p_site,p_approver,true,now(),actor)
 ON CONFLICT (site_id) DO UPDATE SET approver_id=EXCLUDED.approver_id,
   is_active=true,updated_at=now(),updated_by=actor;
 SELECT to_jsonb(a) INTO new_row FROM hrb_site_approval.assignments a WHERE site_id=p_site;
 INSERT INTO hrb_site_approval.assignment_audit(site_id,actor_id,action,before_record,after_record)
 VALUES(p_site,actor,'SET',old_row,new_row);
 RETURN true;
END;
$set_site$;

CREATE OR REPLACE FUNCTION hrb_site_approval.disable_assignment(p_site uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $disable_site$
DECLARE
 actor uuid:=hrb_archive_internal.require_admin();
 old_row jsonb; new_row jsonb;
BEGIN
 IF p_site IS NULL THEN RAISE EXCEPTION 'Site wajib dipilih'; END IF;
 SELECT to_jsonb(a) INTO old_row FROM hrb_site_approval.assignments a
 WHERE site_id=p_site AND is_active FOR UPDATE;
 IF old_row IS NULL THEN RAISE EXCEPTION 'Tidak ada pemetaan site aktif'; END IF;
 UPDATE hrb_site_approval.assignments
 SET is_active=false,updated_at=now(),updated_by=actor WHERE site_id=p_site;
 SELECT to_jsonb(a) INTO new_row FROM hrb_site_approval.assignments a WHERE site_id=p_site;
 INSERT INTO hrb_site_approval.assignment_audit(site_id,actor_id,action,before_record,after_record)
 VALUES(p_site,actor,'DISABLE',old_row,new_row);
 RETURN true;
END;
$disable_site$;

-- Akses ke schema internal hanya melalui fungsi yang terkontrol.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hrb_site_approval FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hrb_site_approval.list_assignments(),
 hrb_site_approval.set_assignment(uuid,uuid),hrb_site_approval.disable_assignment(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.hrb_site_approval_list()
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $public_list$
 SELECT hrb_site_approval.list_assignments();
$public_list$;
CREATE OR REPLACE FUNCTION public.hrb_site_approval_set(p_site uuid,p_approver uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $public_set$
 SELECT hrb_site_approval.set_assignment(p_site,p_approver);
$public_set$;
CREATE OR REPLACE FUNCTION public.hrb_site_approval_disable(p_site uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $public_disable$
 SELECT hrb_site_approval.disable_assignment(p_site);
$public_disable$;
REVOKE ALL ON FUNCTION public.hrb_site_approval_list(),
 public.hrb_site_approval_set(uuid,uuid),public.hrb_site_approval_disable(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_site_approval_list(),
 public.hrb_site_approval_set(uuid,uuid),public.hrb_site_approval_disable(uuid) TO authenticated;

-- The existing v0.5 request API signatures do not change.
-- Atasan Site is determined by station.site_id / request.filling_site_id.
CREATE OR REPLACE FUNCTION hrb_fuel_v05.can_act(a uuid,r hrb_fuel_v05.requests)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT a<>r.requester_id AND CASE r.status
 WHEN 'DEPT' THEN hrb_site_approval.is_authorized(a,r.filling_site_id)
 WHEN 'SITE' THEN hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',r.filling_site_id)
 WHEN 'HEAD' THEN hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS')
 ELSE false END
$$;

CREATE OR REPLACE FUNCTION hrb_fuel_v05.submit(p_id uuid,p_unit uuid,p_station uuid,p_liters numeric,p_purpose text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=hrb_fuel_v05.actor(); u public.units%ROWTYPE; st public.fuel_stations%ROWTYPE; nm text;
BEGIN
 IF NOT hrb_fuel_v05.has_role(a,'DRIVER_OPERATOR') THEN RAISE EXCEPTION 'Hanya Driver / Operator dapat mengajukan' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_liters IS NULL OR NOT(p_liters>0 AND p_liters<=100000 AND p_liters=round(p_liters,2))
 OR p_purpose IS NULL OR length(trim(p_purpose)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Liter atau keperluan tidak valid'; END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v05.requests r WHERE r.id=p_id AND r.requester_id=a AND r.unit_id=p_unit AND r.station_id=p_station AND r.requested_liters=p_liters AND r.purpose=trim(p_purpose)) THEN RETURN p_id; END IF;
 SELECT * INTO u FROM public.units WHERE id=p_unit AND is_active AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unit tidak aktif atau tidak ditemukan'; END IF;
 SELECT * INTO st FROM public.fuel_stations WHERE id=p_station AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Stasiun tidak aktif atau tidak ditemukan'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.site_departments sd JOIN public.sites s ON s.id=sd.site_id JOIN public.departments d ON d.id=sd.department_id WHERE sd.site_id=u.site_id AND sd.department_id=u.department_id AND sd.is_active AND s.is_active AND d.is_active)
 OR NOT EXISTS(SELECT 1 FROM public.sites s WHERE s.id=st.site_id AND s.is_active) THEN RAISE EXCEPTION 'Site atau departemen tidak aktif'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hrb_site_approval.assignments m WHERE m.site_id=st.site_id AND m.is_active AND m.approver_id<>a AND hrb_site_approval.is_authorized(m.approver_id,st.site_id)) THEN RAISE EXCEPTION 'Belum ada Atasan Site aktif untuk lokasi pengisian BBM'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.role_code='SITE_LOGISTICS_ADMIN' AND r.site_id=st.site_id AND r.user_id<>a AND hrb_fuel_v05.has_role(r.user_id,'SITE_LOGISTICS_ADMIN',st.site_id)) THEN RAISE EXCEPTION 'Belum ada Admin Logistik Site pengisian yang aktif'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.role_code='HEAD_LOGISTICS' AND r.user_id<>a AND hrb_fuel_v05.has_role(r.user_id,'HEAD_LOGISTICS')) THEN RAISE EXCEPTION 'Belum ada Kepala Logistik aktif'; END IF;
 SELECT full_name INTO nm FROM public.profiles WHERE id=a;
 INSERT INTO hrb_fuel_v05.requests(id,requester_id,unit_id,owner_site_id,department_id,station_id,filling_site_id,unit_label,station_label,requester_name,purpose,requested_liters,current_liters)
 VALUES(p_id,a,u.id,u.site_id,u.department_id,st.id,st.site_id,u.unit_code||' / '||coalesce(u.registration_plate,''),st.name,nm,trim(p_purpose),p_liters,p_liters);
 INSERT INTO hrb_fuel_v05.events(request_id,actor_id,actor_name,stage,action,revision,liters,note) VALUES(p_id,a,nm,'REQUEST','SUBMIT',1,p_liters,trim(p_purpose));
 RETURN p_id;
END $$;

CREATE OR REPLACE FUNCTION hrb_fuel_v05.list_requests(p_offset int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=hrb_fuel_v05.actor(); output jsonb;
BEGIN
 IF p_offset IS NULL OR p_offset<0 OR p_offset>100000 THEN RAISE EXCEPTION 'Halaman tidak valid'; END IF;
 SELECT coalesce(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb) INTO output FROM (
 SELECT r.created_at,r.id,to_jsonb(r)||jsonb_build_object('can_act',hrb_fuel_v05.can_act(a,r),
 'events',(SELECT coalesce(jsonb_agg(jsonb_build_object('actor',e.actor_name,'stage',e.stage,'action',e.action,'revision',e.revision,'liters',e.liters,'note',e.note,'created_at',e.created_at) ORDER BY e.id),'[]'::jsonb) FROM hrb_fuel_v05.events e WHERE e.request_id=r.id)) item
 FROM hrb_fuel_v05.requests r WHERE r.requester_id=a OR hrb_fuel_v05.has_role(a,'APP_ADMIN') OR hrb_fuel_v05.has_role(a,'CENTRAL_LOGISTICS_ADMIN')
 OR hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS') OR hrb_site_approval.is_authorized(a,r.filling_site_id)
 OR hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',r.filling_site_id)
 ORDER BY r.created_at DESC,r.id DESC LIMIT 50 OFFSET p_offset
 ) q;
 RETURN output;
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
 to_regclass('hrb_site_approval.assignments') IS NOT NULL AS tabel_atasan_site,
 to_regprocedure('public.hrb_site_approval_set(uuid,uuid)') IS NOT NULL AS fungsi_pemetaan,
 NOT has_function_privilege('anon','public.hrb_site_approval_set(uuid,uuid)','EXECUTE') AS tamu_diblokir,
 has_function_privilege('authenticated','public.hrb_site_approval_set(uuid,uuid)','EXECUTE') AS pengguna_login_dapat_memanggil;
