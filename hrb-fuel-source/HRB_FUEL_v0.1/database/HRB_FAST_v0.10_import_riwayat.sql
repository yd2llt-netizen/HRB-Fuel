-- HRB FAST v0.10 — Impor riwayat BBM (format template DashLog)
-- BELUM DIJALANKAN. Hanya menambah objek baru; tidak mengubah/menghapus data yang ada.
-- Riwayat impor disimpan terpisah dan TIDAK memengaruhi saldo tangki berjalan (stock_ledger).

create schema if not exists hrb_fuel_v10;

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
create index if not exists bbm_history_tank_date on hrb_fuel_v10.bbm_history(tank_id,tanggal);

alter table hrb_fuel_v10.bbm_history enable row level security;

drop policy if exists bbm_history_read on hrb_fuel_v10.bbm_history;
create policy bbm_history_read on hrb_fuel_v10.bbm_history for select to authenticated
  using (public.hrb_has_role('APP_ADMIN') or public.hrb_has_role('HEAD_LOGISTICS'));

-- Impor hanya lewat fungsi ini, hanya Super Admin (APP_ADMIN).
create or replace function public.hrb_v10_import_bbm(p_tank uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.hrb_has_role('APP_ADMIN') then
    raise exception 'Hanya Super Admin yang dapat mengimpor riwayat' using errcode='42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Data impor harus berisi 1-5000 baris';
  end if;
  if not exists (select 1 from public.fuel_tanks where id = p_tank) then
    raise exception 'Tangki tidak ditemukan';
  end if;
  insert into hrb_fuel_v10.bbm_history(tank_id,tanggal,tipe,departemen,user_nama,kategori,unit,no_polisi,no_register,
     hm_km_awal,hm_km_akhir,satuan,no_po,no_gr_ir,no_voucher,liter_masuk,liter_keluar,keterangan,status_data,src_id)
  select p_tank,(r->>'tanggal')::date,r->>'tipe',r->>'departemen',r->>'user',r->>'kategori',r->>'unit',
     r->>'noPolisi',r->>'noRegister',nullif(r->>'hmkmAwal','')::numeric,nullif(r->>'hmkmAkhir','')::numeric,
     r->>'satuan',r->>'noPo',r->>'noGrIr',r->>'noVoucher',nullif(r->>'masuk','')::numeric,nullif(r->>'keluar','')::numeric,
     r->>'keterangan',coalesce(nullif(r->>'status',''),'OK'),nullif(r->>'id','')
  from jsonb_array_elements(p_rows) r;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.hrb_v10_import_bbm(uuid,jsonb) from public, anon;
grant execute on function public.hrb_v10_import_bbm(uuid,jsonb) to authenticated;
