-- HRB FAST v0.12 — Tangki+Stasiun digabung, pengelolaan akun Super Admin
-- Hanya menambah fungsi baru. Tidak mengubah tabel/data yang ada.

-- ── Tangki & Stasiun BBM = satu entitas ──
create or replace function public.hrb_v12_save_tank(
  p_tank uuid, p_site uuid, p_code text, p_name text, p_capacity numeric, p_min numeric,
  p_lat numeric, p_lng numeric, p_radius integer, p_active boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare sid uuid; tid uuid := p_tank;
begin
  if not (public.hrb_has_role('APP_ADMIN') or public.hrb_has_role('HEAD_LOGISTICS')) then
    raise exception 'Hanya Super Admin / Kepala Logistik' using errcode = '42501';
  end if;
  if coalesce(trim(p_code),'') = '' or coalesce(trim(p_name),'') = '' then raise exception 'Kode dan nama wajib diisi'; end if;
  if p_site is null or not exists (select 1 from public.sites where id = p_site) then raise exception 'Site wajib dipilih'; end if;
  if p_capacity is null or p_capacity <= 0 then raise exception 'Kapasitas harus lebih dari 0'; end if;
  if coalesce(p_min,0) < 0 or coalesce(p_min,0) > p_capacity then raise exception 'Stok minimum tidak valid'; end if;
  if tid is null then
    insert into public.fuel_stations(site_id, code, name, latitude, longitude, gps_radius_m, is_active)
    values (p_site, upper(trim(p_code)), trim(p_name), p_lat, p_lng, p_radius, coalesce(p_active,true)) returning id into sid;
    insert into public.fuel_tanks(station_id, code, name, tank_type, capacity_liters, minimum_stock_liters, is_active)
    values (sid, upper(trim(p_code)), trim(p_name), 'MAIN', p_capacity, coalesce(p_min,0), coalesce(p_active,true)) returning id into tid;
  else
    select station_id into sid from public.fuel_tanks where id = tid;
    if sid is null then raise exception 'Tangki tidak ditemukan'; end if;
    update public.fuel_stations set site_id = p_site, name = trim(p_name), latitude = p_lat, longitude = p_lng,
      gps_radius_m = p_radius, is_active = coalesce(p_active,true) where id = sid;
    update public.fuel_tanks set name = trim(p_name), capacity_liters = p_capacity, minimum_stock_liters = coalesce(p_min,0),
      is_active = coalesce(p_active,true) where id = tid;
  end if;
  return tid;
end $$;

create or replace function public.hrb_v12_delete_tank(p_tank uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if not public.hrb_has_role('APP_ADMIN') then raise exception 'Hanya Super Admin' using errcode = '42501'; end if;
  select station_id into sid from public.fuel_tanks where id = p_tank;
  if sid is null then raise exception 'Tangki tidak ditemukan'; end if;
  begin
    delete from public.fuel_tanks where id = p_tank;
    delete from public.fuel_stations where id = sid;
    return 'DELETED';
  exception when foreign_key_violation then
    update public.fuel_tanks set is_active = false where id = p_tank;
    update public.fuel_stations set is_active = false where id = sid;
    return 'DEACTIVATED';
  end;
end $$;

-- ── Akun: Super Admin dapat mengatur banyak peran sekaligus ──
create or replace function public.hrb_v12_set_account(
  p_user uuid, p_full_name text, p_employee_code text, p_roles text[], p_site uuid, p_department uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  if not public.hrb_has_role('APP_ADMIN') then raise exception 'Hanya Super Admin' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'Profil tidak ditemukan'; end if;
  if length(trim(coalesce(p_full_name,''))) < 3 then raise exception 'Nama tidak valid'; end if;
  if p_roles is null or cardinality(p_roles) = 0 then raise exception 'Pilih minimal satu peran'; end if;
  foreach r in array p_roles loop
    if r not in ('APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN','DEPARTMENT_APPROVER','DRIVER_OPERATOR') then
      raise exception 'Peran % tidak dikenali', r;
    end if;
  end loop;
  if p_user = auth.uid() and not ('APP_ADMIN' = any(p_roles)) then
    raise exception 'Peran Super Admin akun sendiri tidak boleh dilepas';
  end if;
  if 'SITE_LOGISTICS_ADMIN' = any(p_roles) and p_site is null then
    raise exception 'Admin Logistik wajib memiliki site';
  end if;
  update public.profiles set full_name = trim(p_full_name), employee_code = nullif(trim(coalesce(p_employee_code,'')),''),
    site_id = p_site, department_id = p_department, updated_at = now() where id = p_user;
  update public.user_roles set is_active = false
   where user_id = p_user and is_active
     and not (role_code = any(p_roles) and (role_code <> 'SITE_LOGISTICS_ADMIN' or site_id is not distinct from p_site));
  foreach r in array p_roles loop
    insert into public.user_roles(user_id, role_code, site_id, station_id, is_active)
    values (p_user, r, case when r = 'SITE_LOGISTICS_ADMIN' then p_site end, null, true)
    on conflict (user_id, role_code, site_id, station_id) do update set is_active = true;
  end loop;
  return true;
end $$;

-- Hapus akun permanen: boleh bila tidak punya histori transaksi (jejak undangan dibersihkan).
create or replace function public.hrb_v12_purge_account(p_target uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare chk jsonb; blocking text[]; em text;
begin
  if not public.hrb_has_role('APP_ADMIN') then raise exception 'Hanya Super Admin' using errcode = '42501'; end if;
  chk := hrb_archive_internal.can_delete_auth_user(p_target);
  select coalesce(array_agg(x), '{}') into blocking from jsonb_array_elements_text(chk->'reasons') x
   where x not like 'public.user_access_audit.%' and x not like 'FK tidak CASCADE:%'
     and x not like 'profiles tidak memakai%' and x not like 'user_roles tidak memakai%';
  if cardinality(blocking) > 0 then return jsonb_build_object('allowed', false, 'reasons', to_jsonb(blocking)); end if;
  select email into em from auth.users where id = p_target;
  delete from public.user_access_audit where target_user_id = p_target or actor_user_id = p_target;
  delete from public.user_roles where user_id = p_target;
  delete from public.profiles where id = p_target;
  insert into public.hrb_deleted_user_audit(id, actor_id, deleted_user_id, email_sha256, status, requested_at)
  values (gen_random_uuid(), auth.uid(), p_target, encode(sha256(convert_to(lower(coalesce(em,'')), 'UTF8')), 'hex'), 'PENDING', now());
  return jsonb_build_object('allowed', true, 'reasons', '[]'::jsonb);
end $$;

revoke all on function public.hrb_v12_save_tank(uuid,uuid,text,text,numeric,numeric,numeric,numeric,integer,boolean),
  public.hrb_v12_delete_tank(uuid), public.hrb_v12_set_account(uuid,text,text,text[],uuid,uuid),
  public.hrb_v12_purge_account(uuid) from public, anon;
grant execute on function public.hrb_v12_save_tank(uuid,uuid,text,text,numeric,numeric,numeric,numeric,integer,boolean),
  public.hrb_v12_delete_tank(uuid), public.hrb_v12_set_account(uuid,text,text,text[],uuid,uuid),
  public.hrb_v12_purge_account(uuid) to authenticated;
