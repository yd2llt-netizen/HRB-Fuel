-- HRB FAST v0.11 — Akses Super Admin, unit per site, monitoring tangki, impor riwayat (format DashLog)
-- Hanya MENAMBAH objek baru. Tidak mengubah/menghapus data transaksi.
-- Menggantikan HRB_FAST_v0.10_import_riwayat.sql (jangan jalankan keduanya).

create schema if not exists hrb_fuel_v10;

-- ── Helper hak akses (SECURITY DEFINER, tanpa bergantung pada schema lain) ──
create or replace function public.hrb_v10_is_site_admin(p_site uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role_code = 'SITE_LOGISTICS_ADMIN'
      and ur.is_active and p.is_active and p.archived_at is null
      and ur.site_id is not null and ur.site_id = p_site);
$$;

create or replace function public.hrb_v10_can_manage_tank(p_tank uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.hrb_has_role('APP_ADMIN') or public.hrb_has_role('HEAD_LOGISTICS')
    or exists (select 1 from public.fuel_tanks t join public.fuel_stations st on st.id = t.station_id
               where t.id = p_tank and public.hrb_v10_is_site_admin(st.site_id));
$$;

-- ── Riwayat BBM hasil impor Excel ──
create table if not exists hrb_fuel_v10.bbm_history(
  id          bigint generated always as identity primary key,
  tank_id     uuid not null references public.fuel_tanks(id),
  tanggal     date not null,
  tipe        text not null check (tipe in ('SALDO_AWAL','MASUK','KELUAR')),
  departemen  text, user_nama text, kategori text, unit text,
  no_polisi   text, no_register text,
  hm_km_awal  numeric, hm_km_akhir numeric,
  satuan      text, no_po text, no_gr_ir text, no_voucher text,
  liter_masuk numeric, liter_keluar numeric,
  keterangan  text, status_data text default 'OK', src_id text,
  input_by    uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists bbm_history_tank_date on hrb_fuel_v10.bbm_history(tank_id, tanggal);
create unique index if not exists bbm_history_src_uq on hrb_fuel_v10.bbm_history(tank_id, src_id) where src_id is not null;
alter table hrb_fuel_v10.bbm_history enable row level security;  -- tanpa policy: akses hanya lewat fungsi di bawah
revoke all on hrb_fuel_v10.bbm_history from public, anon, authenticated;

-- Impor: Super Admin / Kepala Logistik (semua tangki) atau Admin Logistik (tangki di site-nya saja).
create or replace function public.hrb_v10_import_bbm(p_tank uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.hrb_v10_can_manage_tank(p_tank) then
    raise exception 'Anda tidak berwenang mengimpor data untuk tangki ini' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Data impor harus berisi 1-5000 baris';
  end if;
  insert into hrb_fuel_v10.bbm_history(tank_id,tanggal,tipe,departemen,user_nama,kategori,unit,no_polisi,no_register,
     hm_km_awal,hm_km_akhir,satuan,no_po,no_gr_ir,no_voucher,liter_masuk,liter_keluar,keterangan,status_data,src_id)
  select p_tank,(r->>'tanggal')::date,r->>'tipe',r->>'departemen',r->>'user',r->>'kategori',r->>'unit',
     r->>'noPolisi',r->>'noRegister',nullif(r->>'hmkmAwal','')::numeric,nullif(r->>'hmkmAkhir','')::numeric,
     r->>'satuan',r->>'noPo',r->>'noGrIr',r->>'noVoucher',nullif(r->>'masuk','')::numeric,nullif(r->>'keluar','')::numeric,
     r->>'keterangan',coalesce(nullif(r->>'status',''),'OK'),nullif(r->>'id','')
  from jsonb_array_elements(p_rows) r
  on conflict (tank_id, src_id) where src_id is not null do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Riwayat per tangki (untuk tabel di aplikasi)
create or replace function public.hrb_v10_history(p_tank uuid, p_limit integer default 1000)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.hrb_v10_can_manage_tank(p_tank) then
    raise exception 'Tidak berwenang melihat tangki ini' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(h) - 'input_by' order by h.tanggal desc, h.id desc)
    from (select * from hrb_fuel_v10.bbm_history where tank_id = p_tank
          order by tanggal desc, id desc limit least(greatest(coalesce(p_limit,1000),1),5000)) h), '[]'::jsonb);
end $$;

-- Hapus seluruh riwayat impor satu tangki (untuk impor ulang). Hanya Super Admin.
create or replace function public.hrb_v10_clear_history(p_tank uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.hrb_has_role('APP_ADMIN') then
    raise exception 'Hanya Super Admin' using errcode = '42501';
  end if;
  delete from hrb_fuel_v10.bbm_history where tank_id = p_tank;
  get diagnostics n = row_count;
  return n;
end $$;

-- Level tangki + seri 14 hari untuk beranda admin. Level = saldo ledger bila sudah ada,
-- jika belum = total riwayat impor (masuk - keluar).
create or replace function public.hrb_v10_tank_levels()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a uuid := auth.uid(); mgr boolean; my_sites uuid[]; today date := (now() at time zone 'Asia/Makassar')::date;
begin
  mgr := public.hrb_has_role('APP_ADMIN') or public.hrb_has_role('HEAD_LOGISTICS');
  select coalesce(array_agg(ur.site_id), '{}') into my_sites
    from public.user_roles ur join public.profiles p on p.id = ur.user_id
   where ur.user_id = a and ur.role_code = 'SITE_LOGISTICS_ADMIN' and ur.is_active and p.is_active and ur.site_id is not null;
  if not mgr and cardinality(my_sites) = 0 then
    raise exception 'Tidak berwenang melihat monitoring tangki' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(x order by x->>'site_name', x->>'name') from (
    select jsonb_build_object(
      'id', t.id, 'code', t.code, 'name', t.name, 'station_name', st.name,
      'site_id', st.site_id, 'site_name', s.name, 'capacity', t.capacity_liters, 'minimum', t.minimum_stock_liters,
      'level', coalesce(b.available_liters, h.net, 0),
      'source', case when b.tank_id is not null then 'LEDGER' when h.net is not null then 'IMPOR' else 'KOSONG' end,
      'last_date', greatest(
          (select max((l.occurred_at at time zone 'Asia/Makassar')::date) from hrb_fuel_v06.stock_ledger l where l.tank_id = t.id),
          (select max(tanggal) from hrb_fuel_v10.bbm_history where tank_id = t.id)),
      'daily', (select jsonb_agg(jsonb_build_object('d', d::text,
          'keluar', coalesce((select sum(-l.delta_liters) from hrb_fuel_v06.stock_ledger l where l.tank_id = t.id
                 and l.action in ('FILL','TRANSFER_OUT') and (l.occurred_at at time zone 'Asia/Makassar')::date = d),0)
                  + coalesce((select sum(liter_keluar) from hrb_fuel_v10.bbm_history where tank_id = t.id and tipe = 'KELUAR' and tanggal = d),0),
          'masuk', coalesce((select sum(l.delta_liters) from hrb_fuel_v06.stock_ledger l where l.tank_id = t.id
                 and l.action in ('RECEIPT','TRANSFER_IN') and (l.occurred_at at time zone 'Asia/Makassar')::date = d),0)
                  + coalesce((select sum(liter_masuk) from hrb_fuel_v10.bbm_history where tank_id = t.id and tipe = 'MASUK' and tanggal = d),0)
        ) order by d) from generate_series(today - 13, today, interval '1 day') g(d0), lateral (select d0::date d) q0)
    ) x
    from public.fuel_tanks t
    join public.fuel_stations st on st.id = t.station_id
    join public.sites s on s.id = st.site_id
    left join hrb_fuel_v06.tank_balances b on b.tank_id = t.id
    left join lateral (select sum(coalesce(liter_masuk,0)) - sum(coalesce(liter_keluar,0)) net
                       from hrb_fuel_v10.bbm_history where tank_id = t.id having count(*) > 0) h on true
    where t.is_active and st.is_active and (mgr or st.site_id = any(my_sites))
  ) q), '[]'::jsonb);
end $$;

-- ── Unit: Admin Logistik biasa boleh mendaftarkan/mengubah unit HANYA di site-nya ──
drop policy if exists hrb_v11_units_site_admin_select on public.units;
create policy hrb_v11_units_site_admin_select on public.units for select to authenticated
  using (public.hrb_v10_is_site_admin(site_id));
drop policy if exists hrb_v11_units_site_admin_insert on public.units;
create policy hrb_v11_units_site_admin_insert on public.units for insert to authenticated
  with check (public.hrb_v10_is_site_admin(site_id) and ((not is_active) or department_id is not null));
drop policy if exists hrb_v11_units_site_admin_update on public.units;
create policy hrb_v11_units_site_admin_update on public.units for update to authenticated
  using (public.hrb_v10_is_site_admin(site_id))
  with check (public.hrb_v10_is_site_admin(site_id) and ((not is_active) or department_id is not null));

-- Hapus unit permanen (Super Admin). Bila sudah dipakai transaksi → otomatis diarsipkan.
create or replace function public.hrb_v10_delete_unit(p_unit uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not public.hrb_has_role('APP_ADMIN') then
    raise exception 'Hanya Super Admin yang dapat menghapus unit' using errcode = '42501';
  end if;
  begin
    delete from public.units where id = p_unit;
    if not found then raise exception 'Unit tidak ditemukan'; end if;
    return 'DELETED';
  exception when foreign_key_violation then
    perform public.hrb_archive_record('unit', p_unit);
    return 'ARCHIVED';
  end;
end $$;

-- ── Grant eksekusi ──
revoke all on function public.hrb_v10_is_site_admin(uuid), public.hrb_v10_can_manage_tank(uuid),
  public.hrb_v10_import_bbm(uuid,jsonb), public.hrb_v10_history(uuid,integer), public.hrb_v10_clear_history(uuid),
  public.hrb_v10_tank_levels(), public.hrb_v10_delete_unit(uuid) from public, anon;
grant execute on function public.hrb_v10_is_site_admin(uuid), public.hrb_v10_can_manage_tank(uuid),
  public.hrb_v10_import_bbm(uuid,jsonb), public.hrb_v10_history(uuid,integer), public.hrb_v10_clear_history(uuid),
  public.hrb_v10_tank_levels(), public.hrb_v10_delete_unit(uuid) to authenticated;

-- ── Super Admin: ramario.hrb@gmail.com (menambah peran, peran lama tidak dihapus) ──
insert into public.user_roles(user_id, role_code, is_active)
select u.id, 'APP_ADMIN', true from auth.users u
where lower(u.email) = 'ramario.hrb@gmail.com'
  and not exists (select 1 from public.user_roles r where r.user_id = u.id and r.role_code = 'APP_ADMIN' and r.is_active);
