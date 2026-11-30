-- HRB FUEL v0.7.1 | Penegasan identitas driver pada daftar approval.
-- Read-only function change only; preserve historical requester_name snapshot.
-- Prasyarat v0.5.1 approval/site mapping; backup database before running.
BEGIN;
DO $check$
BEGIN
 IF to_regclass('hrb_fuel_v05.requests') IS NULL OR
  to_regprocedure('hrb_fuel_v05.list_requests(integer)') IS NULL OR
  to_regclass('hrb_site_approval.assignments') IS NULL
 THEN RAISE EXCEPTION 'Pasang SQL alur approval v0.5.1 sebelum pembaruan identitas'; END IF;
END;
$check$;

-- Same original permissions and site scoping, with extra current requester profile
-- metadata to disambiguate generic names such as "Operator".
CREATE OR REPLACE FUNCTION hrb_fuel_v05.list_requests(p_offset int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $list_driver$
DECLARE a uuid:=hrb_fuel_v05.actor(); output jsonb;
BEGIN
 IF p_offset IS NULL OR p_offset<0 OR p_offset>100000 THEN
  RAISE EXCEPTION 'Halaman tidak valid';
 END IF;
 SELECT coalesce(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb) INTO output
 FROM (
  SELECT r.created_at,r.id,
  to_jsonb(r)||jsonb_build_object(
    'can_act',hrb_fuel_v05.can_act(a,r),
    'requester_profile_name',p.full_name,
    'requester_employee_code',p.employee_code,
    'events',(SELECT coalesce(jsonb_agg(jsonb_build_object(
      'actor',e.actor_name,'stage',e.stage,'action',e.action,'revision',e.revision,
      'liters',e.liters,'note',e.note,'created_at',e.created_at
    ) ORDER BY e.id),'[]'::jsonb)
    FROM hrb_fuel_v05.events e WHERE e.request_id=r.id)
  ) item
  FROM hrb_fuel_v05.requests r
  LEFT JOIN public.profiles p ON p.id=r.requester_id
  WHERE r.requester_id=a OR hrb_fuel_v05.has_role(a,'APP_ADMIN')
   OR hrb_fuel_v05.has_role(a,'CENTRAL_LOGISTICS_ADMIN')
   OR hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS')
   OR hrb_site_approval.is_authorized(a,r.filling_site_id)
   OR hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',r.filling_site_id)
  ORDER BY r.created_at DESC,r.id DESC LIMIT 50 OFFSET p_offset
 ) q;
 RETURN output;
END;
$list_driver$;

-- Replace does not change the function's existing EXECUTE grants. Verify explicitly.
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
 to_regprocedure('hrb_fuel_v05.list_requests(integer)') IS NOT NULL AS daftar_pengajuan_tersedia,
 has_function_privilege('authenticated','public.hrb_v05_list(integer)','EXECUTE') AS akun_login_bisa_melihat,
 NOT has_function_privilege('anon','public.hrb_v05_list(integer)','EXECUTE') AS anonim_diblokir;
