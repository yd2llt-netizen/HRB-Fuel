-- HRB FUEL: perbaikan akun Auth tanpa profil dan role.
-- Prasyarat: HRB_FUEL_v0.4.2_archive.sql sudah dipasang.
-- Tidak menghapus/mengganti auth.users. Semua perubahan dan audit berlangsung atomik.
BEGIN;
CREATE TABLE IF NOT EXISTS hrb_archive_internal.orphan_completion_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  email text NOT NULL,
  full_name text NOT NULL,
  employee_code text,
  role_code text NOT NULL,
  site_id uuid,
  department_id uuid,
  station_id uuid,
  completed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hrb_archive_internal.orphan_completion_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE hrb_archive_internal.orphan_completion_audit FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION hrb_archive_internal.complete_orphan(
  p_user_id uuid, p_email text, p_full_name text, p_employee_code text,
  p_role text, p_site uuid, p_department uuid, p_station uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $hrb_orphan$
DECLARE
  actor uuid := hrb_archive_internal.require_admin();
  v_email text := lower(trim(coalesce(p_email,'')));
  v_name text := trim(coalesce(p_full_name,''));
  v_code text := nullif(trim(coalesce(p_employee_code,'')),'');
  role_site uuid;
  role_station uuid;
BEGIN
  IF actor IS NULL OR p_user_id IS NULL OR p_user_id=actor THEN
    RAISE EXCEPTION 'Akun tidak boleh diperbaiki oleh pengguna ini' USING ERRCODE='42501';
  END IF;
  IF length(v_email) NOT BETWEEN 6 AND 254 OR length(v_name) NOT BETWEEN 3 AND 160 OR
     (v_code IS NOT NULL AND length(v_code)>64) THEN
    RAISE EXCEPTION 'Email, nama, atau kode karyawan tidak valid';
  END IF;
  IF p_role IS NULL OR p_role NOT IN (
    'DRIVER_OPERATOR','DEPARTMENT_APPROVER','SITE_LOGISTICS_ADMIN',
    'FUEL_ATTENDANT','CENTRAL_LOGISTICS_ADMIN','HEAD_LOGISTICS'
  ) THEN
    RAISE EXCEPTION 'Role tidak diperbolehkan';
  END IF;

  -- Lock identity to prevent duplicate concurrent repairs.
  PERFORM 1 FROM auth.users u
    WHERE u.id=p_user_id AND lower(u.email)=v_email
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun login tidak ditemukan atau email tidak cocok';
  END IF;
  IF EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=p_user_id) OR
     EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_user_id) THEN
    RAISE EXCEPTION 'Profil atau role sudah ada: muat ulang data dan periksa akun';
  END IF;
  IF p_site IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.sites WHERE id=p_site AND is_active
  ) THEN RAISE EXCEPTION 'Site tidak aktif atau tidak ditemukan'; END IF;
  IF p_department IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.departments WHERE id=p_department AND is_active
  ) THEN RAISE EXCEPTION 'Departemen tidak aktif atau tidak ditemukan'; END IF;
  IF p_site IS NOT NULL AND p_department IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.site_departments sd WHERE sd.site_id=p_site
       AND sd.department_id=p_department AND sd.is_active
  ) THEN RAISE EXCEPTION 'Relasi Site dan Departemen belum aktif'; END IF;
  IF p_station IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.fuel_stations WHERE id=p_station AND is_active
  ) THEN RAISE EXCEPTION 'Stasiun BBM tidak aktif atau tidak ditemukan'; END IF;

  IF p_role='SITE_LOGISTICS_ADMIN' AND p_site IS NULL THEN
    RAISE EXCEPTION 'Admin Logistik Site wajib memiliki site'; END IF;
  IF p_role='FUEL_ATTENDANT' AND (p_station IS NULL OR p_site IS NOT NULL) THEN
    RAISE EXCEPTION 'Petugas BBM harus memilih stasiun tanpa site langsung'; END IF;
  IF p_role<>'FUEL_ATTENDANT' AND p_station IS NOT NULL THEN
    RAISE EXCEPTION 'Stasiun hanya untuk Petugas Pengisian BBM'; END IF;

  role_site := CASE WHEN p_role='SITE_LOGISTICS_ADMIN' THEN p_site ELSE NULL END;
  role_station := CASE WHEN p_role='FUEL_ATTENDANT' THEN p_station ELSE NULL END;

  INSERT INTO public.profiles(id,full_name,employee_code,site_id,department_id,is_active)
  VALUES(p_user_id,v_name,v_code,p_site,p_department,true);
  INSERT INTO public.user_roles(user_id,role_code,site_id,station_id,is_active)
  VALUES(p_user_id,p_role,role_site,role_station,true);
  INSERT INTO hrb_archive_internal.orphan_completion_audit(
    actor_id,user_id,email,full_name,employee_code,role_code,site_id,department_id,station_id
  ) VALUES(actor,p_user_id,v_email,v_name,v_code,p_role,p_site,p_department,p_station);
  RETURN true;
END;
$hrb_orphan$;
REVOKE ALL ON FUNCTION hrb_archive_internal.complete_orphan(uuid,text,text,text,text,uuid,uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hrb_archive_internal.complete_orphan(uuid,text,text,text,text,uuid,uuid,uuid)
  TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_complete_orphan_account(
  p_user_id uuid, p_email text, p_full_name text, p_employee_code text,
  p_role text, p_site uuid, p_department uuid, p_station uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $hrb_public$
 SELECT hrb_archive_internal.complete_orphan(
   p_user_id,p_email,p_full_name,p_employee_code,p_role,p_site,p_department,p_station
 );
$hrb_public$;
REVOKE ALL ON FUNCTION public.hrb_complete_orphan_account(uuid,text,text,text,text,uuid,uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_complete_orphan_account(uuid,text,text,text,text,uuid,uuid,uuid)
  TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT
  to_regprocedure('public.hrb_complete_orphan_account(uuid,text,text,text,text,uuid,uuid,uuid)') IS NOT NULL AS fungsi_tersedia,
  has_function_privilege('authenticated',
    'public.hrb_complete_orphan_account(uuid,text,text,text,text,uuid,uuid,uuid)','EXECUTE') AS role_login_dapat_memanggil,
  NOT has_function_privilege('anon',
    'public.hrb_complete_orphan_account(uuid,text,text,text,text,uuid,uuid,uuid)','EXECUTE') AS tamu_diblokir;
