-- HRB FAST v0.16 — Voucher BBM bernomor per site + Tim per Stasiun
-- Aman dijalankan ulang. Hanya MENAMBAH (tabel/kolom/fungsi baru). Tidak menghapus data.
-- Satu perubahan perilaku: hrb_v12_set_account tidak lagi menonaktifkan peran Petugas Pengisian (FUEL_ATTENDANT)
-- saat akun diedit lewat form Akun (sebelumnya peran itu ikut tercabut karena tidak ada di daftar peran form).

create schema if not exists hrb_fuel_v16;

-- ====== A. Format & penomoran voucher per site ======
create table if not exists hrb_fuel_v16.voucher_formats(
  site_id      uuid primary key references public.sites(id),
  format_text  text    not null default '{SEQ:6}',
  reset_period text    not null default 'NEVER' check (reset_period in ('NEVER','YEARLY','MONTHLY')),
  start_seq    integer not null default 1 check (start_seq >= 1),
  item_code    text    not null default '04.1' check (length(item_code) between 1 and 20),
  updated_at   timestamptz not null default now(),
  updated_by   uuid
);
create table if not exists hrb_fuel_v16.voucher_counters(
  site_id    uuid not null references public.sites(id),
  period_key text not null,
  last_seq   integer not null check (last_seq >= 0),
  primary key (site_id, period_key)
);
create table if not exists hrb_fuel_v16.team_audit(
  id bigint generated always as identity primary key,
  actor_id uuid, target_id uuid, role_code text, site_id uuid, station_id uuid, is_on boolean,
  created_at timestamptz not null default now()
);
alter table hrb_fuel_v16.voucher_formats  enable row level security;
alter table hrb_fuel_v16.voucher_counters enable row level security;
alter table hrb_fuel_v16.team_audit       enable row level security;

alter table hrb_fuel_v05.requests
  add column if not exists voucher_no        text,
  add column if not exists voucher_seq       integer,
  add column if not exists voucher_issued_at timestamptz;
create unique index if not exists requests_voucher_no_site_uq
  on hrb_fuel_v05.requests(filling_site_id, voucher_no) where voucher_no is not null;

-- Token format: {SEQ:n} (wajib, tepat satu, n=1..9 digit berisi nol di depan), {SITE}, {YYYY}, {YY}, {MM}, {DD}
create or replace function hrb_fuel_v16.format_error(p text, p_reset text)
returns text language plpgsql immutable set search_path = '' as $$
declare rest text;
begin
  if p is null or length(trim(p)) = 0 then return 'Format wajib diisi'; end if;
  if length(p) > 60 then return 'Format maksimal 60 karakter'; end if;
  if (length(p) - length(replace(p, '{SEQ', ''))) / 4 <> 1 or p !~ '\{SEQ(:[1-9])?\}' then
    return 'Format wajib memuat tepat satu {SEQ} atau {SEQ:6}';
  end if;
  rest := regexp_replace(p, '\{(SEQ(:[1-9])?|SITE|YYYY|YY|MM|DD)\}', '', 'g');
  if rest ~ '[{}]' then return 'Ada kode dalam kurung { } yang tidak dikenali'; end if;
  if rest !~ '^[A-Za-z0-9 /._-]*$' then return 'Hanya huruf, angka, spasi dan / . _ - yang boleh dipakai selain kode'; end if;
  if p_reset = 'YEARLY' and p !~ '\{(YYYY|YY)\}' then
    return 'Reset tahunan: format wajib memuat {YYYY} atau {YY} agar nomor tidak kembar';
  end if;
  if p_reset = 'MONTHLY' and (p !~ '\{(YYYY|YY)\}' or p !~ '\{MM\}') then
    return 'Reset bulanan: format wajib memuat {YYYY}/{YY} dan {MM} agar nomor tidak kembar';
  end if;
  return null;
end $$;

create or replace function hrb_fuel_v16.render_no(p_format text, p_site_code text, p_seq integer, p_at timestamptz)
returns text language plpgsql stable set search_path = '' as $$
declare t timestamp := (p_at at time zone 'Asia/Makassar'); o text := p_format; m text[]; n int; s text;
begin
  o := replace(o, '{SITE}', coalesce(p_site_code, ''));
  o := replace(o, '{YYYY}', to_char(t, 'YYYY'));
  o := replace(o, '{YY}',   to_char(t, 'YY'));
  o := replace(o, '{MM}',   to_char(t, 'MM'));
  o := replace(o, '{DD}',   to_char(t, 'DD'));
  m := regexp_match(o, '\{SEQ(?::([1-9]))?\}');
  n := coalesce(m[1]::int, 1);
  s := p_seq::text;
  if length(s) < n then s := lpad(s, n, '0'); end if;
  return regexp_replace(o, '\{SEQ(:[1-9])?\}', s);
end $$;

create or replace function hrb_fuel_v16.period_key(p_reset text, p_at timestamptz)
returns text language sql stable set search_path = '' as $$
  select case p_reset
    when 'YEARLY'  then to_char(p_at at time zone 'Asia/Makassar', 'YYYY')
    when 'MONTHLY' then to_char(p_at at time zone 'Asia/Makassar', 'YYYYMM')
    else '' end
$$;

-- Nomor diberikan saat pengajuan disetujui final (urutan tidak bolong oleh pengajuan yang ditolak/dibatalkan).
create or replace function hrb_fuel_v16.assign_voucher()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  f hrb_fuel_v16.voucher_formats%rowtype;
  v_fmt text; v_reset text; v_start int; v_key text; v_seq int; v_code text; v_no text; v_now timestamptz := now(); i int := 0;
begin
  if NEW.status = 'APPROVED' and OLD.status is distinct from 'APPROVED' and NEW.voucher_no is null then
    select * into f from hrb_fuel_v16.voucher_formats where site_id = NEW.filling_site_id;
    v_fmt := coalesce(f.format_text, '{SEQ:6}');
    v_reset := coalesce(f.reset_period, 'NEVER');
    v_start := coalesce(f.start_seq, 1);
    v_key := hrb_fuel_v16.period_key(v_reset, v_now);
    select code into v_code from public.sites where id = NEW.filling_site_id;
    loop
      insert into hrb_fuel_v16.voucher_counters(site_id, period_key, last_seq)
      values (NEW.filling_site_id, v_key, v_start)
      on conflict (site_id, period_key)
        do update set last_seq = hrb_fuel_v16.voucher_counters.last_seq + 1
      returning last_seq into v_seq;
      v_no := hrb_fuel_v16.render_no(v_fmt, v_code, v_seq, v_now);
      exit when not exists(select 1 from hrb_fuel_v05.requests r where r.filling_site_id = NEW.filling_site_id and r.voucher_no = v_no);
      i := i + 1;
      if i > 100 then raise exception 'Nomor voucher tidak dapat dibuat (format bentrok). Periksa Format Voucher.'; end if;
    end loop;
    NEW.voucher_no := v_no; NEW.voucher_seq := v_seq; NEW.voucher_issued_at := v_now;
  end if;
  return NEW;
end $$;

drop trigger if exists trg_assign_voucher on hrb_fuel_v05.requests;
create trigger trg_assign_voucher before update of status on hrb_fuel_v05.requests
  for each row execute function hrb_fuel_v16.assign_voucher();

-- Super Admin: baca pengaturan + nomor berikutnya per site
create or replace function public.hrb_v16_numbering_get()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := hrb_archive_internal.require_admin(); now_ts timestamptz := now();
begin
  return coalesce((
    select jsonb_agg(x order by x->>'site_name') from (
      select jsonb_build_object(
        'site_id', s.id, 'site_name', s.name, 'site_code', s.code,
        'format_text', coalesce(f.format_text, '{SEQ:6}'),
        'reset_period', coalesce(f.reset_period, 'NEVER'),
        'start_seq', coalesce(f.start_seq, 1),
        'item_code', coalesce(f.item_code, '04.1'),
        'configured', f.site_id is not null,
        'last_seq', c.last_seq,
        'next_seq', coalesce(c.last_seq + 1, coalesce(f.start_seq, 1)),
        'next_no', hrb_fuel_v16.render_no(coalesce(f.format_text, '{SEQ:6}'), s.code,
                    coalesce(c.last_seq + 1, coalesce(f.start_seq, 1)), now_ts),
        'issued', (select count(*) from hrb_fuel_v05.requests r where r.filling_site_id = s.id and r.voucher_no is not null)
      ) as x
      from public.sites s
      left join hrb_fuel_v16.voucher_formats f on f.site_id = s.id
      left join hrb_fuel_v16.voucher_counters c
        on c.site_id = s.id and c.period_key = hrb_fuel_v16.period_key(coalesce(f.reset_period, 'NEVER'), now_ts)
      where s.is_active
    ) q), '[]'::jsonb);
end $$;

-- Super Admin: simpan format; p_next (opsional) = nomor berikutnya pada periode berjalan (hanya boleh maju)
create or replace function public.hrb_v16_numbering_save(
  p_site uuid, p_format text, p_reset text, p_start integer, p_item_code text, p_next integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := hrb_archive_internal.require_admin(); err text; v_key text; cur int; v_code text; now_ts timestamptz := now();
begin
  if p_site is null or not exists(select 1 from public.sites where id = p_site) then raise exception 'Site tidak valid'; end if;
  if p_reset not in ('NEVER','YEARLY','MONTHLY') then raise exception 'Jenis reset tidak valid'; end if;
  if p_start is null or p_start < 1 or p_start > 999999999 then raise exception 'Nomor awal tidak valid'; end if;
  if length(trim(coalesce(p_item_code, ''))) not between 1 and 20 then raise exception 'Kode barang wajib diisi (maks. 20 karakter)'; end if;
  err := hrb_fuel_v16.format_error(p_format, p_reset);
  if err is not null then raise exception '%', err; end if;

  insert into hrb_fuel_v16.voucher_formats(site_id, format_text, reset_period, start_seq, item_code, updated_at, updated_by)
  values (p_site, p_format, p_reset, p_start, trim(p_item_code), now(), a)
  on conflict (site_id) do update set format_text = excluded.format_text, reset_period = excluded.reset_period,
    start_seq = excluded.start_seq, item_code = excluded.item_code, updated_at = now(), updated_by = a;

  if p_next is not null then
    if p_next < 1 or p_next > 999999999 then raise exception 'Nomor berikutnya tidak valid'; end if;
    v_key := hrb_fuel_v16.period_key(p_reset, now_ts);
    select last_seq into cur from hrb_fuel_v16.voucher_counters where site_id = p_site and period_key = v_key for update;
    if cur is not null and p_next <= cur then
      raise exception 'Nomor berikutnya harus lebih besar dari nomor terakhir yang sudah terbit (%).', cur;
    end if;
    insert into hrb_fuel_v16.voucher_counters(site_id, period_key, last_seq) values (p_site, v_key, p_next - 1)
    on conflict (site_id, period_key) do update set last_seq = excluded.last_seq;
  end if;

  select code into v_code from public.sites where id = p_site;
  select last_seq into cur from hrb_fuel_v16.voucher_counters
   where site_id = p_site and period_key = hrb_fuel_v16.period_key(p_reset, now_ts);
  return jsonb_build_object('ok', true,
    'next_no', hrb_fuel_v16.render_no(p_format, v_code, coalesce(cur + 1, p_start), now_ts));
end $$;

-- Data voucher untuk dicetak: hanya pihak yang berhak melihat pengajuan tersebut
create or replace function public.hrb_v16_voucher(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a uuid := hrb_fuel_v05.actor();
  r hrb_fuel_v05.requests%rowtype;
  u public.units%rowtype;
  si public.sites%rowtype; st public.fuel_stations%rowtype; dp public.departments%rowtype; pr public.profiles%rowtype;
  f hrb_fuel_v16.voucher_formats%rowtype;
  fl hrb_fuel_v06.fulfillments%rowtype;
  fl_name text;
  appr jsonb; fuel text;
begin
  select * into r from hrb_fuel_v05.requests where id = p_request;
  if not found or not (
        r.requester_id = a
     or hrb_fuel_v05.has_role(a, 'APP_ADMIN')
     or hrb_fuel_v05.has_role(a, 'CENTRAL_LOGISTICS_ADMIN')
     or hrb_fuel_v05.has_role(a, 'HEAD_LOGISTICS')
     or hrb_site_approval.is_authorized(a, r.filling_site_id)
     or hrb_fuel_v05.has_role(a, 'SITE_LOGISTICS_ADMIN', r.filling_site_id)
     or exists(select 1 from public.user_roles ur where ur.user_id = a and ur.is_active
               and ur.role_code::text = 'FUEL_ATTENDANT' and ur.station_id = r.station_id)
  ) then raise exception 'Voucher tidak ditemukan' using errcode = '42501'; end if;
  if r.status <> 'APPROVED' or r.voucher_no is null then raise exception 'Voucher baru tersedia setelah persetujuan final'; end if;

  select * into u  from public.units u2 where u2.id = r.unit_id;
  select * into si from public.sites si2 where si2.id = r.filling_site_id;
  select * into st from public.fuel_stations s2 where s2.id = r.station_id;
  select * into dp from public.departments d2 where d2.id = r.department_id;
  select * into pr from public.profiles p2 where p2.id = r.requester_id;
  select * into f  from hrb_fuel_v16.voucher_formats ff where ff.site_id = r.filling_site_id;
  select * into fl from hrb_fuel_v06.fulfillments ful where ful.request_id = r.id;
  if found then select full_name into fl_name from public.profiles where id = fl.attendant_id; end if;

  fuel := case upper(coalesce(u.fuel_type::text, ''))
            when '' then 'Solar' when 'SOLAR' then 'Solar' when 'BIOSOLAR' then 'Solar'
            else initcap(replace(lower(u.fuel_type::text), '_', ' ')) end;

  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into appr from (
    select distinct on (e.stage) e.stage as k,
      jsonb_build_object('name', e.actor_name, 'at', e.created_at, 'signature', sv.png_base64) as v
    from hrb_fuel_v05.events e
    left join public.hrb_signature_versions sv on sv.id = e.signature_id
    where e.request_id = r.id and e.action = 'APPROVE' and e.revision = r.revision and e.stage in ('SITE','DEPT','HEAD')
    order by e.stage, e.id desc
  ) q;

  return jsonb_build_object(
    'request_id', r.id,
    'voucher_no', r.voucher_no,
    'issued_at', coalesce(r.voucher_issued_at, r.approved_at),
    'approved_at', r.approved_at, 'expires_at', r.expires_at,
    'plate', u.registration_plate, 'register_no', u.unit_code,
    'vehicle', nullif(trim(concat_ws(' ', u.brand, u.model)), ''), 'vehicle_type', u.unit_type,
    'site_code', si.code, 'site_name', si.name, 'station_name', st.name,
    'department', coalesce(dp.code, dp.name),
    'meter_type', r.meter_type, 'meter_start', r.meter_start,
    'item_code', coalesce(f.item_code, '04.1'), 'item_name', fuel,
    'liters', r.current_liters, 'purpose', r.purpose,
    'requester_name', coalesce(pr.full_name, r.requester_name), 'requester_code', pr.employee_code,
    'approvals', appr,
    'fulfilled', case when fl.request_id is null then null else
       jsonb_build_object('attendant', fl_name, 'actual_liters', fl.actual_liters, 'completed_at', fl.completed_at) end
  );
end $$;

-- ====== B. Tim per Stasiun (Super Admin) ======
create or replace function hrb_fuel_v16.move_site(p_user uuid, p_site uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare cur uuid; nm text;
begin
  if not exists(select 1 from public.sites where id = p_site and is_active) then raise exception 'Site tidak aktif'; end if;
  select site_id into cur from public.profiles where id = p_user;
  if cur is not null and cur <> p_site and (
      exists(select 1 from public.user_roles r where r.user_id = p_user and r.is_active
             and r.role_code::text in ('DRIVER_OPERATOR','DEPARTMENT_APPROVER'))
      or exists(select 1 from hrb_site_approval.assignments m where m.approver_id = p_user and m.is_active)) then
    select name into nm from public.sites where id = cur;
    raise exception 'Akun ini masih bertugas di site % . Lepas dulu dari site itu, atau ubah di tab Semua Akun.', nm;
  end if;
  update public.profiles set site_id = p_site, updated_at = now() where id = p_user;
end $$;

create or replace function public.hrb_v16_team()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := hrb_archive_internal.require_admin(); ppl jsonb; sts jsonb; heads jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.full_name, 'code', p.employee_code, 'active', p.is_active, 'site_id', p.site_id,
      'roles', coalesce((select jsonb_agg(jsonb_build_object('role', r.role_code, 'site_id', r.site_id, 'station_id', r.station_id))
                         from public.user_roles r where r.user_id = p.id and r.is_active), '[]'::jsonb)
    ) order by p.full_name), '[]'::jsonb)
  into ppl from public.profiles p where p.archived_at is null;

  select coalesce(jsonb_agg(x order by x->>'site_name', x->>'name'), '[]'::jsonb) into sts from (
    select jsonb_build_object(
      'id', st.id, 'name', st.name, 'active', st.is_active, 'site_id', si.id, 'site_name', si.name, 'site_code', si.code,
      'tanks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'code', t.code, 'capacity', t.capacity_liters) order by t.name)
                         from public.fuel_tanks t where t.station_id = st.id and t.is_active), '[]'::jsonb),
      'attendants', coalesce((select jsonb_agg(ur.user_id) from public.user_roles ur join public.profiles p on p.id = ur.user_id
                         where ur.role_code::text = 'FUEL_ATTENDANT' and ur.station_id = st.id and ur.is_active and p.is_active), '[]'::jsonb),
      'site_admins', coalesce((select jsonb_agg(ur.user_id) from public.user_roles ur join public.profiles p on p.id = ur.user_id
                         where ur.role_code::text = 'SITE_LOGISTICS_ADMIN' and ur.site_id = si.id and ur.is_active and p.is_active), '[]'::jsonb),
      'drivers', coalesce((select jsonb_agg(p.id) from public.profiles p join public.user_roles ur on ur.user_id = p.id
                         where p.site_id = si.id and p.is_active and p.archived_at is null
                           and ur.role_code::text = 'DRIVER_OPERATOR' and ur.is_active), '[]'::jsonb),
      'approver', (select m.approver_id from hrb_site_approval.assignments m where m.site_id = si.id and m.is_active),
      'approver_ok', coalesce((select hrb_site_approval.is_authorized(m.approver_id, si.id) from hrb_site_approval.assignments m
                         where m.site_id = si.id and m.is_active), false)
    ) as x
    from public.fuel_stations st join public.sites si on si.id = st.site_id where si.is_active
  ) q;

  select coalesce(jsonb_agg(ur.user_id), '[]'::jsonb) into heads
  from public.user_roles ur join public.profiles p on p.id = ur.user_id
  where ur.role_code::text = 'HEAD_LOGISTICS' and ur.is_active and p.is_active;

  return jsonb_build_object('people', ppl, 'stations', sts, 'heads', heads);
end $$;

create or replace function public.hrb_v16_assign(p_user uuid, p_role text, p_site uuid, p_station uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare a uuid := hrb_archive_internal.require_admin(); prof public.profiles%rowtype;
begin
  select * into prof from public.profiles where id = p_user and archived_at is null;
  if not found then raise exception 'Akun tidak ditemukan'; end if;
  if p_on and not prof.is_active then raise exception 'Akun nonaktif. Aktifkan dulu di tab Semua Akun.'; end if;

  if p_role = 'SITE_LOGISTICS_ADMIN' then
    if p_site is null or not exists(select 1 from public.sites where id = p_site) then raise exception 'Site tidak valid'; end if;
    insert into public.user_roles(user_id, role_code, site_id, station_id, is_active) values (p_user, p_role, p_site, null, p_on)
    on conflict (user_id, role_code, site_id, station_id) do update set is_active = p_on;
  elsif p_role = 'FUEL_ATTENDANT' then
    if p_station is null or not exists(select 1 from public.fuel_stations where id = p_station) then raise exception 'Stasiun tidak valid'; end if;
    insert into public.user_roles(user_id, role_code, site_id, station_id, is_active) values (p_user, p_role, null, p_station, p_on)
    on conflict (user_id, role_code, site_id, station_id) do update set is_active = p_on;
  elsif p_role = 'HEAD_LOGISTICS' then
    insert into public.user_roles(user_id, role_code, site_id, station_id, is_active) values (p_user, p_role, null, null, p_on)
    on conflict (user_id, role_code, site_id, station_id) do update set is_active = p_on;
  elsif p_role = 'DRIVER_OPERATOR' then
    if p_on then
      if p_site is null then raise exception 'Site wajib dipilih'; end if;
      perform hrb_fuel_v16.move_site(p_user, p_site);
    end if;
    insert into public.user_roles(user_id, role_code, site_id, station_id, is_active) values (p_user, p_role, null, null, p_on)
    on conflict (user_id, role_code, site_id, station_id) do update set is_active = p_on;
  else
    raise exception 'Peran ini tidak diatur dari halaman Tim per Stasiun';
  end if;
  insert into hrb_fuel_v16.team_audit(actor_id, target_id, role_code, site_id, station_id, is_on) values (a, p_user, p_role, p_site, p_station, p_on);
  return true;
end $$;

create or replace function public.hrb_v16_set_approver(p_site uuid, p_user uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare a uuid := hrb_archive_internal.require_admin(); prof public.profiles%rowtype; ok boolean;
begin
  select * into prof from public.profiles where id = p_user and archived_at is null;
  if not found or not prof.is_active then raise exception 'Akun tidak ditemukan atau nonaktif'; end if;
  perform hrb_fuel_v16.move_site(p_user, p_site);
  insert into public.user_roles(user_id, role_code, site_id, station_id, is_active) values (p_user, 'DEPARTMENT_APPROVER', null, null, true)
  on conflict (user_id, role_code, site_id, station_id) do update set is_active = true;
  ok := hrb_site_approval.set_assignment(p_site, p_user);
  insert into hrb_fuel_v16.team_audit(actor_id, target_id, role_code, site_id, station_id, is_on) values (a, p_user, 'DEPARTMENT_APPROVER', p_site, null, true);
  return ok;
end $$;

-- hrb_v12_set_account: sama seperti sebelumnya, tetapi peran Petugas Pengisian (per stasiun) tidak ikut dinonaktifkan.
create or replace function public.hrb_v12_set_account(p_user uuid, p_full_name text, p_employee_code text, p_roles text[], p_site uuid, p_department uuid)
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
   where user_id = p_user and is_active and role_code <> 'FUEL_ATTENDANT'
     and not (role_code = any(p_roles) and (role_code <> 'SITE_LOGISTICS_ADMIN' or site_id is not distinct from p_site));
  foreach r in array p_roles loop
    insert into public.user_roles(user_id, role_code, site_id, station_id, is_active)
    values (p_user, r, case when r = 'SITE_LOGISTICS_ADMIN' then p_site end, null, true)
    on conflict (user_id, role_code, site_id, station_id) do update set is_active = true;
  end loop;
  return true;
end $$;

-- Izin eksekusi: hanya pengguna login (otorisasi sebenarnya di dalam fungsi)
revoke all on function public.hrb_v16_numbering_get() from public, anon;
revoke all on function public.hrb_v16_numbering_save(uuid, text, text, integer, text, integer) from public, anon;
revoke all on function public.hrb_v16_voucher(uuid) from public, anon;
revoke all on function public.hrb_v16_team() from public, anon;
revoke all on function public.hrb_v16_assign(uuid, text, uuid, uuid, boolean) from public, anon;
revoke all on function public.hrb_v16_set_approver(uuid, uuid) from public, anon;
grant execute on function public.hrb_v16_numbering_get() to authenticated;
grant execute on function public.hrb_v16_numbering_save(uuid, text, text, integer, text, integer) to authenticated;
grant execute on function public.hrb_v16_voucher(uuid) to authenticated;
grant execute on function public.hrb_v16_team() to authenticated;
grant execute on function public.hrb_v16_assign(uuid, text, uuid, uuid, boolean) to authenticated;
grant execute on function public.hrb_v16_set_approver(uuid, uuid) to authenticated;
