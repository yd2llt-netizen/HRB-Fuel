-- HRB FUEL v0.4.2 - penghapusan logis / arsip audit
-- Jalankan hanya pada project HRB Fuel melalui SQL Editor (role postgres).
-- Tidak menghapus baris fisik, tidak mengubah policy RLS lama.
BEGIN;
ALTER TABLE public.units ADD COLUMN IF NOT EXISTS archived_at timestamptz, ADD COLUMN IF NOT EXISTS archived_by uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS archived_at timestamptz, ADD COLUMN IF NOT EXISTS archived_by uuid;
CREATE SCHEMA IF NOT EXISTS hrb_archive_internal;
REVOKE ALL ON SCHEMA hrb_archive_internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA hrb_archive_internal TO authenticated;
CREATE OR REPLACE FUNCTION hrb_archive_internal.require_admin()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid();
BEGIN
 IF actor IS NULL OR NOT EXISTS (
   SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
   WHERE p.id=actor AND p.is_active AND p.archived_at IS NULL AND r.is_active AND r.role_code='APP_ADMIN'
 ) THEN RAISE EXCEPTION 'Akses khusus Administrator Aplikasi' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION hrb_archive_internal.require_admin() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION hrb_archive_internal.guard_archive()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.archived_at IS NOT NULL OR NEW.archived_by IS NOT NULL THEN
     RAISE EXCEPTION 'Data baru tidak boleh langsung diarsipkan';
   END IF;
 ELSE
   IF (NEW.archived_at IS DISTINCT FROM OLD.archived_at OR NEW.archived_by IS DISTINCT FROM OLD.archived_by)
      AND current_user <> 'postgres' THEN
      RAISE EXCEPTION 'Gunakan prosedur arsip resmi' USING ERRCODE='42501';
   END IF;
 END IF;
 IF NEW.archived_at IS NOT NULL AND NEW.is_active THEN
   RAISE EXCEPTION 'Data arsip tidak dapat diaktifkan kembali melalui menu biasa';
 END IF;
 IF (NEW.archived_at IS NULL) <> (NEW.archived_by IS NULL) THEN
   RAISE EXCEPTION 'Metadata arsip tidak lengkap';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hrb_archive_internal.guard_archive() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS hrb_guard_unit_archive ON public.units;
CREATE TRIGGER hrb_guard_unit_archive BEFORE INSERT OR UPDATE ON public.units FOR EACH ROW EXECUTE FUNCTION hrb_archive_internal.guard_archive();
DROP TRIGGER IF EXISTS hrb_guard_profile_archive ON public.profiles;
CREATE TRIGGER hrb_guard_profile_archive BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION hrb_archive_internal.guard_archive();
CREATE OR REPLACE FUNCTION hrb_archive_internal.archive_record(p_kind text, p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := hrb_archive_internal.require_admin();
BEGIN
 IF p_id IS NULL THEN RAISE EXCEPTION 'ID wajib diisi'; END IF;
 IF p_kind='unit' THEN
   PERFORM 1 FROM public.units WHERE id=p_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Kendaraan tidak ditemukan'; END IF;
   UPDATE public.units SET is_active=false, archived_at=pg_catalog.now(), archived_by=actor
   WHERE id=p_id AND archived_at IS NULL;
 ELSIF p_kind='employee' THEN
   IF p_id=actor THEN RAISE EXCEPTION 'Tidak dapat menghapus akun sendiri' USING ERRCODE='42501'; END IF;
   PERFORM 1 FROM public.profiles WHERE id=p_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Profil karyawan tidak ditemukan'; END IF;
   IF EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_id AND role_code='APP_ADMIN') THEN
     RAISE EXCEPTION 'Akun Administrator dilindungi' USING ERRCODE='42501';
   END IF;
   UPDATE public.profiles SET is_active=false, archived_at=pg_catalog.now(), archived_by=actor, updated_at=pg_catalog.now()
   WHERE id=p_id AND archived_at IS NULL;
   UPDATE public.user_roles SET is_active=false WHERE user_id=p_id AND is_active;
 ELSE RAISE EXCEPTION 'Jenis data tidak valid';
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION hrb_archive_internal.archive_record(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hrb_archive_internal.archive_record(text,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION hrb_archive_internal.archived_employee_ids(p_ids uuid[])
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM hrb_archive_internal.require_admin();
 IF COALESCE(pg_catalog.array_length(p_ids,1),0)>100 THEN RAISE EXCEPTION 'Maksimum 100 ID'; END IF;
 RETURN COALESCE((SELECT pg_catalog.array_agg(p.id) FROM public.profiles p WHERE p.id=ANY(p_ids) AND p.archived_at IS NOT NULL),ARRAY[]::uuid[]);
END $$;
REVOKE ALL ON FUNCTION hrb_archive_internal.archived_employee_ids(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hrb_archive_internal.archived_employee_ids(uuid[]) TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_archive_record(p_kind text,p_id uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
 SELECT hrb_archive_internal.archive_record(p_kind,p_id);
$$;
CREATE OR REPLACE FUNCTION public.hrb_archived_employee_ids(p_ids uuid[])
RETURNS uuid[] LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
 SELECT hrb_archive_internal.archived_employee_ids(p_ids);
$$;
REVOKE ALL ON FUNCTION public.hrb_archive_record(text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hrb_archived_employee_ids(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_archive_record(text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_archived_employee_ids(uuid[]) TO authenticated;
GRANT SELECT (archived_at) ON public.units TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT table_name,column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name IN ('units','profiles') AND column_name IN ('archived_at','archived_by')
ORDER BY table_name,column_name;
