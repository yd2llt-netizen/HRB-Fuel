-- HRB FUEL | existing Auth email check before invite; read-only and APP_ADMIN-only
BEGIN;
DO $preflight$
BEGIN
 IF to_regprocedure('hrb_archive_internal.require_admin()') IS NULL THEN
   RAISE EXCEPTION 'Jalankan SQL arsip v0.4.2 terlebih dahulu';
 END IF;
END;
$preflight$;
CREATE OR REPLACE FUNCTION hrb_archive_internal.find_registered_email(p_email text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $lookup$
DECLARE
 actor uuid:=hrb_archive_internal.require_admin();
 em text:=lower(trim(coalesce(p_email,'')));
 v_uid uuid;
 v_prof public.profiles%ROWTYPE;
 v_all int; v_active int; v_status text;
BEGIN
 IF length(em) NOT BETWEEN 6 AND 254 OR position('@' in em)=0 THEN RAISE EXCEPTION 'Email tidak valid'; END IF;
 SELECT u.id INTO v_uid FROM auth.users u WHERE lower(u.email)=em LIMIT 1;
 IF v_uid IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO v_prof FROM public.profiles p WHERE p.id=v_uid;
 SELECT count(*)::int,count(*) FILTER(WHERE r.is_active)::int
 INTO v_all,v_active FROM public.user_roles r WHERE r.user_id=v_uid;
 v_status:=CASE
   WHEN v_prof.id IS NULL AND v_all=0 THEN 'ORPHAN'
   WHEN v_prof.id IS NOT NULL AND v_prof.archived_at IS NOT NULL AND NOT v_prof.is_active THEN 'ARCHIVED'
   WHEN v_prof.id IS NOT NULL AND v_prof.archived_at IS NULL AND v_prof.is_active AND v_active>0 THEN 'ACTIVE'
   ELSE 'NEEDS_REVIEW'
 END;
 RETURN jsonb_build_object('id',v_uid,'status',v_status,
  'full_name',v_prof.full_name,'employee_code',v_prof.employee_code);
END;
$lookup$;
REVOKE ALL ON FUNCTION hrb_archive_internal.find_registered_email(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_archive_internal.find_registered_email(text) TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_find_registered_email(p_email text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $wrapper$
 SELECT hrb_archive_internal.find_registered_email(p_email);
$wrapper$;
REVOKE ALL ON FUNCTION public.hrb_find_registered_email(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_find_registered_email(text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT to_regprocedure('public.hrb_find_registered_email(text)') IS NOT NULL AS fungsi_siap,
 NOT has_function_privilege('anon','public.hrb_find_registered_email(text)','EXECUTE') AS akses_tamu_diblokir;
