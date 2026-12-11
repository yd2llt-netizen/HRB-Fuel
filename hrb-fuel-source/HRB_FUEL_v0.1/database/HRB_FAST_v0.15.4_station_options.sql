-- HRB FAST v0.15.4 — daftar lokasi/stasiun isi tangki untuk driver, lengkap dengan status kesiapan alur persetujuan.
-- Hanya MENAMBAH fungsi baru (tidak mengubah/menghapus data). Sudah dijalankan di database HRB FAST.
create or replace function public.hrb_v15_station_options()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
 v_actor uuid := hrb_fuel_v05.actor();
 v_head boolean;
begin
 if v_actor is null then
  raise exception 'Harus login' using errcode = '42501';
 end if;
 v_head := exists(
  select 1 from public.user_roles r
  where r.role_code::text = 'HEAD_LOGISTICS' and r.user_id <> v_actor
    and hrb_fuel_v05.has_role(r.user_id, 'HEAD_LOGISTICS'));
 return coalesce((
  select jsonb_agg(s.x order by s.x->>'site_name', s.x->>'name')
  from (
   select jsonb_build_object(
     'id', st.id, 'name', st.name, 'site_id', si.id, 'site_name', si.name,
     'ready', (c.appr and c.sadm and v_head),
     'reason', case
        when not c.appr then 'Belum ada Atasan/Kepala Site aktif'
        when not c.sadm then 'Belum ada Admin Logistik Site aktif'
        when not v_head then 'Belum ada Kepala Logistik aktif'
        else null end) as x
   from public.fuel_stations st
   join public.sites si on si.id = st.site_id and si.is_active
   cross join lateral (
     select
      exists(select 1 from hrb_site_approval.assignments m
             where m.site_id = st.site_id and m.is_active and m.approver_id <> v_actor
               and hrb_site_approval.is_authorized(m.approver_id, st.site_id)) as appr,
      exists(select 1 from public.user_roles r
             where r.role_code::text = 'SITE_LOGISTICS_ADMIN' and r.site_id = st.site_id
               and r.user_id <> v_actor
               and hrb_fuel_v05.has_role(r.user_id, 'SITE_LOGISTICS_ADMIN', st.site_id)) as sadm
   ) c
   where st.is_active
  ) s), '[]'::jsonb);
end;
$function$;
revoke all on function public.hrb_v15_station_options() from public, anon;
grant execute on function public.hrb_v15_station_options() to authenticated;
