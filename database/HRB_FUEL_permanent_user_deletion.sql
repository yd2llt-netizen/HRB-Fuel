-- HRB FUEL: safe hard-delete eligibility and deletion audit.
-- Run via Supabase SQL Editor, AFTER the v0.4.2 archive SQL.
-- No users or business data are modified by this migration.
BEGIN;
DO $check_prerequisites$
BEGIN
 IF to_regprocedure('hrb_archive_internal.require_admin()') IS NULL THEN
   RAISE EXCEPTION 'SQL archive v0.4.2 harus terpasang terlebih dahulu';
 END IF;
END;
$check_prerequisites$;

CREATE TABLE IF NOT EXISTS public.hrb_deleted_user_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 deleted_user_id uuid NOT NULL,
 email_sha256 text NOT NULL CHECK (char_length(email_sha256)=64),
 status text NOT NULL CHECK (status IN ('PENDING','DELETED','FAILED')),
 error_note text,
 requested_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz
);
ALTER TABLE public.hrb_deleted_user_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hrb_deleted_user_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hrb_deleted_user_audit TO service_role;

CREATE OR REPLACE FUNCTION hrb_archive_internal.can_delete_auth_user(p_target uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $can_delete$
DECLARE
 actor uuid:=hrb_archive_internal.require_admin();
 blocks text[]:=ARRAY[]::text[];
 item record; has_link boolean; email_found text;
BEGIN
 IF p_target IS NULL OR p_target=actor THEN
  RETURN jsonb_build_object('allowed',false,'reasons',jsonb_build_array('Akun Administrator sendiri dilindungi'));
 END IF;
 SELECT u.email INTO email_found FROM auth.users u WHERE u.id=p_target;
 IF email_found IS NULL THEN
  RETURN jsonb_build_object('allowed',false,'reasons',jsonb_build_array('Akun Auth sudah tidak ditemukan'));
 END IF;
 IF EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_target AND r.role_code::text='APP_ADMIN') THEN
  RETURN jsonb_build_object('allowed',false,'reasons',jsonb_build_array('Role Administrator Aplikasi tidak boleh dihapus'));
 END IF;

 -- All application UUID references outside the two account tables are conservative blockers.
 -- This includes transaction histories, approvals, signatures and audit trails without FK.
 FOR item IN
   SELECT n.nspname AS schema_name,c.relname AS table_name,a.attname AS column_name
   FROM pg_catalog.pg_class c
   JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
   WHERE c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped
     AND a.atttypid='uuid'::regtype
     AND a.attname IN (
       'user_id','actor_id','employee_id','target_id','target_user_id','deleted_user_id',
       'requester_id','approver_id','created_by','updated_by','archived_by',
       'profile_id','operator_id','driver_id','uploaded_by','reviewed_by',
       'approved_by','validated_by','submitted_by','completed_by','admin_id'
     )
     AND n.nspname NOT IN ('auth','storage','pg_catalog','information_schema',
        'realtime','extensions','vault','supabase_migrations','graphql','graphql_public')
     AND n.nspname NOT LIKE 'pg_%'
     AND NOT (n.nspname='public' AND c.relname='user_roles' AND a.attname='user_id')
     AND NOT (n.nspname='public' AND c.relname='profiles')
     AND NOT (n.nspname='public' AND c.relname='hrb_deleted_user_audit')
   ORDER BY n.nspname,c.relname,a.attname
 LOOP
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE %I=$1 LIMIT 1)',
     item.schema_name,item.table_name,item.column_name)
     INTO has_link USING p_target;
   IF has_link THEN
     blocks:=array_append(blocks,item.schema_name||'.'||item.table_name||'.'||item.column_name);
   END IF;
 END LOOP;

 -- Detect ALL declared foreign-key references, regardless of column naming.
 -- This avoids silently cascading away business history with unusual column names.
 FOR item IN
  SELECT n.nspname AS schema_name,c.relname AS table_name,a.attname AS column_name
  FROM pg_catalog.pg_constraint co
  JOIN pg_catalog.pg_class c ON c.oid=co.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum=co.conkey[1]
  JOIN pg_catalog.pg_attribute parent_col ON parent_col.attrelid=co.confrelid AND parent_col.attnum=co.confkey[1]
  WHERE co.contype='f'
   AND co.confrelid IN ('auth.users'::regclass,'public.profiles'::regclass)
   AND cardinality(co.conkey)=1 AND cardinality(co.confkey)=1
   AND parent_col.attname='id'
   AND n.nspname NOT IN ('auth','storage')
   AND NOT (n.nspname='public' AND c.relname IN ('profiles','user_roles'))
   AND NOT (n.nspname='public' AND c.relname='hrb_deleted_user_audit')
 LOOP
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE %I=$1 LIMIT 1)',
    item.schema_name,item.table_name,item.column_name)
    INTO has_link USING p_target;
  IF has_link THEN
   IF NOT (item.schema_name||'.'||item.table_name||'.'||item.column_name = ANY(blocks)) THEN
     blocks:=array_append(blocks,item.schema_name||'.'||item.table_name||'.'||item.column_name);
   END IF;
  END IF;
 END LOOP;

 -- Account rows may only be removed by the Auth API when DB FKs cascade safely.
 FOR item IN
  SELECT co.conname,n.nspname AS schema_name,c.relname AS table_name
  FROM pg_catalog.pg_constraint co
  JOIN pg_catalog.pg_class c ON c.oid=co.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE co.contype='f'
   AND co.conrelid IN ('public.profiles'::regclass,'public.user_roles'::regclass)
   AND co.confrelid IN ('auth.users'::regclass,'public.profiles'::regclass)
   AND co.confdeltype <> 'c'
 LOOP
   blocks:=array_append(blocks,'FK tidak CASCADE: '||item.schema_name||'.'||item.table_name||'.'||item.conname);
 END LOOP;

 -- No FK at all on an account table would leave orphaned records behind.
 IF EXISTS(SELECT 1 FROM public.profiles WHERE id=p_target)
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint co
       WHERE co.contype='f' AND co.conrelid='public.profiles'::regclass
         AND co.confrelid='auth.users'::regclass AND co.confdeltype='c') THEN
   blocks:=array_append(blocks,'profiles tidak memakai FK CASCADE ke auth.users');
 END IF;
 IF EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_target)
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint co
       WHERE co.contype='f' AND co.conrelid='public.user_roles'::regclass
         AND co.confrelid IN ('auth.users'::regclass,'public.profiles'::regclass)
         AND co.confdeltype='c') THEN
   blocks:=array_append(blocks,'user_roles tidak memakai FK CASCADE ke akun');
 END IF;

 RETURN jsonb_build_object('allowed',cardinality(blocks)=0,'reasons',to_jsonb(blocks));
END;
$can_delete$;

REVOKE ALL ON FUNCTION hrb_archive_internal.can_delete_auth_user(uuid)
 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hrb_archive_internal.can_delete_auth_user(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_can_delete_auth_user(p_target uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $public_check$
 SELECT hrb_archive_internal.can_delete_auth_user(p_target);
$public_check$;
REVOKE ALL ON FUNCTION public.hrb_can_delete_auth_user(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_can_delete_auth_user(uuid) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
  to_regprocedure('public.hrb_can_delete_auth_user(uuid)') IS NOT NULL AS check_ready,
  NOT has_function_privilege('anon','public.hrb_can_delete_auth_user(uuid)','EXECUTE') AS anonymous_blocked,
  (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.hrb_deleted_user_audit'::regclass) AS audit_rls_enabled;
