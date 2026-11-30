-- HRB FUEL: edit akun karyawan (profil, role, lokasi penugasan).
-- Prasyarat: HRB_FUEL_v0.4.2_archive.sql dan v0.4 approval assignments.
-- Tidak mengubah email Auth, kata sandi, status aktif, ID karyawan, atau histori transaksi.
BEGIN;
DO $preflight$
BEGIN
  IF to_regprocedure('hrb_archive_internal.require_admin()') IS NULL
     OR to_regclass('public.hrb_approval_assignments') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema='public' AND table_name='profiles' AND column_name='archived_at'
     ) THEN
    RAISE EXCEPTION 'SQL arsip v0.4.2 dan pemetaan atasan v0.4 harus terpasang lebih dulu';
  END IF;
END;
$preflight$;
CREATE TABLE IF NOT EXISTS hrb_archive_internal.employee_edit_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  target_id uuid NOT NULL REFERENCES auth.users(id),
  old_profile jsonb NOT NULL,
  old_roles jsonb NOT NULL,
  new_profile jsonb NOT NULL,
  new_role text NOT NULL,
  new_site uuid,
  new_department uuid,
  new_station uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hrb_archive_internal.employee_edit_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE hrb_archive_internal.employee_edit_audit FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION hrb_archive_internal.edit_employee(
  p_user_id uuid, p_full_name text, p_employee_code text, p_role text,
  p_site uuid, p_department uuid, p_station uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $edit_employee$
DECLARE
  actor uuid:=hrb_archive_internal.require_admin();
  old_p public.profiles%ROWTYPE;
  old_roles jsonb;
  old_role text;
  active_roles integer;
  existing_role tid;
  role_site uuid;
  role_station uuid;
  employee_name text:=trim(coalesce(p_full_name,''));
  employee_code text:=nullif(trim(coalesce(p_employee_code,'')),'');
BEGIN
  IF actor IS NULL OR p_user_id IS NULL OR p_user_id=actor THEN
    RAISE EXCEPTION 'Akun sendiri atau Administrator tidak dapat diedit' USING ERRCODE='42501';
  END IF;
  SELECT * INTO old_p FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND OR old_p.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Profil karyawan tidak tersedia atau sudah diarsipkan';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles
             WHERE user_id=p_user_id AND role_code::text='APP_ADMIN') THEN
    RAISE EXCEPTION 'Akun Administrator Aplikasi dilindungi' USING ERRCODE='42501';
  END IF;
  SELECT count(*),max(role_code::text) INTO active_roles,old_role
  FROM public.user_roles WHERE user_id=p_user_id AND is_active;
  IF active_roles<>1 THEN
    RAISE EXCEPTION 'Akun memiliki jumlah role aktif tidak standar; perlu peninjauan khusus';
  END IF;
  IF length(employee_name) NOT BETWEEN 3 AND 160 OR
     (employee_code IS NOT NULL AND length(employee_code)>64) THEN
    RAISE EXCEPTION 'Nama atau kode karyawan tidak valid';
  END IF;
  IF p_role IS NULL OR p_role NOT IN (
    'DRIVER_OPERATOR','DEPARTMENT_APPROVER','SITE_LOGISTICS_ADMIN',
    'FUEL_ATTENDANT','CENTRAL_LOGISTICS_ADMIN','HEAD_LOGISTICS'
  ) THEN RAISE EXCEPTION 'Role tidak diperbolehkan'; END IF;

  IF p_site IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.sites WHERE id=p_site AND is_active
  ) THEN RAISE EXCEPTION 'Site tidak aktif'; END IF;
  IF p_department IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments WHERE id=p_department AND is_active
  ) THEN RAISE EXCEPTION 'Departemen tidak aktif'; END IF;
  IF p_site IS NOT NULL AND p_department IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.site_departments
    WHERE site_id=p_site AND department_id=p_department AND is_active
  ) THEN RAISE EXCEPTION 'Relasi Site dan Departemen belum aktif'; END IF;
  IF p_station IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.fuel_stations WHERE id=p_station AND is_active
  ) THEN RAISE EXCEPTION 'Stasiun BBM tidak aktif'; END IF;
  IF p_role='SITE_LOGISTICS_ADMIN' AND p_site IS NULL THEN
    RAISE EXCEPTION 'Admin Logistik Site wajib memilih site'; END IF;
  IF p_role='FUEL_ATTENDANT' AND (p_station IS NULL OR p_site IS NOT NULL) THEN
    RAISE EXCEPTION 'Petugas BBM wajib memilih stasiun tanpa site langsung'; END IF;
  IF p_role<>'FUEL_ATTENDANT' AND p_station IS NOT NULL THEN
    RAISE EXCEPTION 'Stasiun hanya untuk Petugas BBM'; END IF;

  role_site:=CASE WHEN p_role='SITE_LOGISTICS_ADMIN' THEN p_site ELSE NULL END;
  role_station:=CASE WHEN p_role='FUEL_ATTENDANT' THEN p_station ELSE NULL END;
  SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) INTO old_roles
  FROM public.user_roles r WHERE r.user_id=p_user_id;

  -- Hapus penetapan approval lama jika role atau lingkup berubah.
  IF old_role='DEPARTMENT_APPROVER' AND
      (p_role<>'DEPARTMENT_APPROVER'
       OR old_p.site_id IS DISTINCT FROM p_site
       OR old_p.department_id IS DISTINCT FROM p_department) THEN
    UPDATE public.hrb_approval_assignments
    SET is_active=false
    WHERE approver_id=p_user_id AND is_active;
  END IF;

  UPDATE public.user_roles SET is_active=false
  WHERE user_id=p_user_id AND is_active;
  SELECT r.ctid INTO existing_role FROM public.user_roles r
  WHERE r.user_id=p_user_id AND r.role_code::text=p_role
  ORDER BY (r.site_id IS NOT DISTINCT FROM role_site
        AND r.station_id IS NOT DISTINCT FROM role_station) DESC
  LIMIT 1 FOR UPDATE;
  IF existing_role IS NULL THEN
    INSERT INTO public.user_roles(user_id,role_code,site_id,station_id,is_active)
    VALUES(p_user_id,p_role,role_site,role_station,true);
  ELSE
    UPDATE public.user_roles
    SET site_id=role_site,station_id=role_station,is_active=true
    WHERE ctid=existing_role;
  END IF;

  UPDATE public.profiles
  SET full_name=employee_name,employee_code=employee_code,
      site_id=p_site,department_id=p_department,updated_at=now()
  WHERE id=p_user_id;

  INSERT INTO hrb_archive_internal.employee_edit_audit(
    actor_id,target_id,old_profile,old_roles,new_profile,new_role,
    new_site,new_department,new_station
  ) VALUES(
    actor,p_user_id,to_jsonb(old_p),old_roles,
    (SELECT to_jsonb(p) FROM public.profiles p WHERE p.id=p_user_id),
    p_role,p_site,p_department,p_station
  );
  RETURN true;
END;
$edit_employee$;
REVOKE ALL ON FUNCTION hrb_archive_internal.edit_employee(uuid,text,text,text,uuid,uuid,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_archive_internal.edit_employee(uuid,text,text,text,uuid,uuid,uuid)
  TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_edit_employee_account(
  p_user_id uuid,p_full_name text,p_employee_code text,p_role text,
  p_site uuid,p_department uuid,p_station uuid
) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $public_edit$
 SELECT hrb_archive_internal.edit_employee(
   p_user_id,p_full_name,p_employee_code,p_role,p_site,p_department,p_station
 );
$public_edit$;
REVOKE ALL ON FUNCTION public.hrb_edit_employee_account(uuid,text,text,text,uuid,uuid,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_edit_employee_account(uuid,text,text,text,uuid,uuid,uuid)
  TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT
 to_regprocedure('public.hrb_edit_employee_account(uuid,text,text,text,uuid,uuid,uuid)') IS NOT NULL AS fungsi_tersedia,
 has_function_privilege('authenticated','public.hrb_edit_employee_account(uuid,text,text,text,uuid,uuid,uuid)','EXECUTE') AS authenticated_execute,
 NOT has_function_privilege('anon','public.hrb_edit_employee_account(uuid,text,text,text,uuid,uuid,uuid)','EXECUTE') AS anonymous_blocked;
