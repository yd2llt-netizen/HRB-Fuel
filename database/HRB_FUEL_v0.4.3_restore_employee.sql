-- HRB FUEL v0.4.3 - restore archived employee, same identity only.
-- Requires v0.4.2 archive migration and v0.4 approval mappings.
-- No deletion of auth users or historical records.
BEGIN;
CREATE TABLE IF NOT EXISTS hrb_archive_internal.employee_restore_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL,
 employee_id uuid NOT NULL,
 previous_archive_at timestamptz NOT NULL,
 previous_archived_by uuid NOT NULL,
 previous_roles jsonb NOT NULL,
 new_role text NOT NULL,
 new_site uuid,
 new_department uuid,
 new_station uuid,
 restored_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hrb_archive_internal.employee_restore_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hrb_archive_internal.employee_restore_audit FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION hrb_archive_internal.lookup_employee(p_email text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM hrb_archive_internal.require_admin();
 IF p_email IS NULL OR length(trim(p_email))>254 THEN RAISE EXCEPTION 'Email tidak valid'; END IF;
 RETURN (SELECT jsonb_build_object('id',p.id,'full_name',p.full_name,'employee_code',p.employee_code)
 FROM public.profiles p JOIN auth.users u ON u.id=p.id
 WHERE lower(u.email)=lower(trim(p_email)) AND p.archived_at IS NOT NULL AND NOT p.is_active
 AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role_code='APP_ADMIN'));
END $$;
CREATE OR REPLACE FUNCTION hrb_archive_internal.restore_employee(p_id uuid,p_email text,p_full_name text,p_employee_code text,p_role text,p_site uuid,p_department uuid,p_station uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 actor uuid:=hrb_archive_internal.require_admin();
 old_p public.profiles%ROWTYPE;
 old_roles jsonb;
 scope_site uuid;
 scope_station uuid;
 existing_role tid;
BEGIN
 IF p_id IS NULL OR p_id=actor THEN RAISE EXCEPTION 'Akun tidak dapat dipulihkan'; END IF;
 SELECT p.* INTO old_p FROM public.profiles p JOIN auth.users u ON u.id=p.id
 WHERE p.id=p_id AND lower(u.email)=lower(trim(p_email)) FOR UPDATE OF p;
 IF NOT FOUND OR old_p.archived_at IS NULL OR old_p.is_active THEN RAISE EXCEPTION 'Akun tidak berada dalam arsip'; END IF;
 IF EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_id AND role_code='APP_ADMIN') THEN RAISE EXCEPTION 'Akun administrator dilindungi' USING ERRCODE='42501'; END IF;
 IF p_full_name IS NULL OR lower(trim(p_full_name))<>lower(trim(old_p.full_name)) OR nullif(trim(p_employee_code),'') IS DISTINCT FROM nullif(trim(old_p.employee_code),'') THEN
   RAISE EXCEPTION 'Nama dan kode karyawan harus sama dengan akun lama. Email tidak boleh dialihkan ke orang lain.';
 END IF;
 IF p_role IS NULL OR p_role NOT IN ('DRIVER_OPERATOR','DEPARTMENT_APPROVER','SITE_LOGISTICS_ADMIN','FUEL_ATTENDANT','CENTRAL_LOGISTICS_ADMIN','HEAD_LOGISTICS') THEN RAISE EXCEPTION 'Role tidak valid'; END IF;
 IF p_site IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sites WHERE id=p_site AND is_active) THEN RAISE EXCEPTION 'Site tidak aktif atau tidak ditemukan'; END IF;
 IF p_department IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.departments WHERE id=p_department AND is_active) THEN RAISE EXCEPTION 'Departemen tidak aktif atau tidak ditemukan'; END IF;
 IF p_station IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.fuel_stations WHERE id=p_station AND is_active) THEN RAISE EXCEPTION 'Stasiun tidak aktif atau tidak ditemukan'; END IF;
 IF p_role='SITE_LOGISTICS_ADMIN' AND p_site IS NULL THEN RAISE EXCEPTION 'Admin Logistik Site wajib memiliki site'; END IF;
 IF p_role='FUEL_ATTENDANT' AND (p_station IS NULL OR p_site IS NOT NULL) THEN RAISE EXCEPTION 'Petugas BBM wajib memilih stasiun, bukan site'; END IF;
 IF p_role<>'FUEL_ATTENDANT' AND p_station IS NOT NULL THEN RAISE EXCEPTION 'Stasiun hanya untuk Petugas BBM'; END IF;
 scope_site:=CASE WHEN p_role='SITE_LOGISTICS_ADMIN' THEN p_site END;
 scope_station:=CASE WHEN p_role='FUEL_ATTENDANT' THEN p_station END;
 SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) INTO old_roles FROM public.user_roles r WHERE r.user_id=p_id;
 -- Do not automatically reinstate old department approval assignments.
 UPDATE public.hrb_approval_assignments SET is_active=false WHERE approver_id=p_id AND is_active;
 UPDATE public.user_roles SET is_active=false WHERE user_id=p_id AND is_active;
 -- Reuse an inactive role row if it exists, avoiding uniqueness conflicts.
 SELECT r.ctid INTO existing_role FROM public.user_roles r WHERE r.user_id=p_id AND r.role_code=p_role
 ORDER BY (r.site_id IS NOT DISTINCT FROM scope_site AND r.station_id IS NOT DISTINCT FROM scope_station) DESC
 LIMIT 1 FOR UPDATE;
 IF existing_role IS NULL THEN
   INSERT INTO public.user_roles(user_id,role_code,site_id,station_id,is_active)
   VALUES(p_id,p_role,scope_site,scope_station,true);
 ELSE
   UPDATE public.user_roles SET site_id=scope_site,station_id=scope_station,is_active=true WHERE ctid=existing_role;
 END IF;
 UPDATE public.profiles SET archived_at=NULL,archived_by=NULL,is_active=true,site_id=p_site,department_id=p_department,updated_at=now() WHERE id=p_id;
 INSERT INTO hrb_archive_internal.employee_restore_audit(actor_id,employee_id,previous_archive_at,previous_archived_by,previous_roles,new_role,new_site,new_department,new_station)
 VALUES(actor,p_id,old_p.archived_at,old_p.archived_by,old_roles,p_role,p_site,p_department,p_station);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION hrb_archive_internal.lookup_employee(text), hrb_archive_internal.restore_employee(uuid,text,text,text,text,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_archive_internal.lookup_employee(text), hrb_archive_internal.restore_employee(uuid,text,text,text,text,uuid,uuid,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_lookup_archived_employee(p_email text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT hrb_archive_internal.lookup_employee(p_email) $$;
CREATE OR REPLACE FUNCTION public.hrb_restore_archived_employee(p_id uuid,p_email text,p_full_name text,p_employee_code text,p_role text,p_site uuid,p_department uuid,p_station uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT hrb_archive_internal.restore_employee(p_id,p_email,p_full_name,p_employee_code,p_role,p_site,p_department,p_station) $$;
REVOKE ALL ON FUNCTION public.hrb_lookup_archived_employee(text),public.hrb_restore_archived_employee(uuid,text,text,text,text,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_lookup_archived_employee(text),public.hrb_restore_archived_employee(uuid,text,text,text,text,uuid,uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT 'v0.4.3 installed' AS status,
 has_function_privilege('authenticated','public.hrb_restore_archived_employee(uuid,text,text,text,text,uuid,uuid,uuid)','EXECUTE') AS authenticated_rpc,
 NOT has_function_privilege('anon','public.hrb_restore_archived_employee(uuid,text,text,text,text,uuid,uuid,uuid)','EXECUTE') AS anonymous_blocked;
