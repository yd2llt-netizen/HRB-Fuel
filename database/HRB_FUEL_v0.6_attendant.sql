-- HRB FUEL v0.6 | Antrean Petugas Pengisian, realisasi aktual, stok terkontrol.
-- Requires HRB_FUEL_v0.5_requests.sql + HRB_FUEL_site_approver_v051.sql.
-- Jalankan melalui Supabase SQL Editor di PROJECT HRB FUEL saja.
-- Tidak memutasi pengajuan lama atau menginisialisasi stok secara otomatis.
BEGIN;
DO $preflight$
BEGIN
 IF to_regclass('hrb_fuel_v05.requests') IS NULL
  OR to_regclass('hrb_fuel_v05.events') IS NULL
  OR to_regprocedure('hrb_fuel_v05.actor()') IS NULL
  OR to_regclass('public.fuel_tanks') IS NULL
  OR to_regclass('public.user_roles') IS NULL
 THEN RAISE EXCEPTION 'Pasang schema HRB FUEL v0.5 dan master tangki terlebih dahulu'; END IF;
END;
$preflight$;

CREATE SCHEMA IF NOT EXISTS hrb_fuel_v06;
REVOKE ALL ON SCHEMA hrb_fuel_v06 FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v06 TO authenticated;

CREATE TABLE IF NOT EXISTS hrb_fuel_v06.tank_balances (
 tank_id uuid PRIMARY KEY REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
 available_liters numeric(12,2) NOT NULL CHECK(available_liters>=0),
 opened_at timestamptz NOT NULL DEFAULT now(),
 opened_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hrb_fuel_v06.fulfillments (
 request_id uuid PRIMARY KEY REFERENCES hrb_fuel_v05.requests(id) ON DELETE RESTRICT,
 station_id uuid NOT NULL REFERENCES public.fuel_stations(id),
 tank_id uuid NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
 attendant_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 approved_liters numeric(12,2) NOT NULL CHECK(approved_liters>0),
 actual_liters numeric(12,2) NOT NULL CHECK(actual_liters>0 AND actual_liters<=approved_liters),
 note text NOT NULL DEFAULT '',
 completed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hrb_fuel_v06.stock_ledger (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tank_id uuid NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
 request_id uuid UNIQUE REFERENCES hrb_fuel_v05.requests(id),
 action text NOT NULL CHECK(action IN ('OPENING','FILL')),
 delta_liters numeric(12,2) NOT NULL,
 balance_after numeric(12,2) NOT NULL CHECK(balance_after>=0),
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 description text NOT NULL DEFAULT '',
 occurred_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT ledger_action_delta CHECK(
 (action='OPENING' AND request_id IS NULL AND delta_liters>=0) OR
 (action='FILL' AND request_id IS NOT NULL AND delta_liters<0)
 )
);
CREATE INDEX IF NOT EXISTS v06_fulfillment_station_date ON hrb_fuel_v06.fulfillments(station_id,completed_at DESC);
CREATE INDEX IF NOT EXISTS v06_stock_ledger_tank_date ON hrb_fuel_v06.stock_ledger(tank_id,occurred_at DESC);
ALTER TABLE hrb_fuel_v06.tank_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE hrb_fuel_v06.fulfillments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hrb_fuel_v06.stock_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA hrb_fuel_v06 FROM PUBLIC,anon,authenticated;

-- Petugas hanya boleh memproses stasiun yang tercantum dalam user_roles.station_id.
CREATE OR REPLACE FUNCTION hrb_fuel_v06.is_attendant(p_actor uuid,p_station uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $attendant$
 SELECT EXISTS(
  SELECT 1 FROM public.user_roles ur
  JOIN public.profiles pr ON pr.id=ur.user_id
  JOIN public.fuel_stations st ON st.id=ur.station_id
  JOIN public.sites si ON si.id=st.site_id
  WHERE ur.user_id=p_actor AND ur.role_code::text='FUEL_ATTENDANT'
   AND ur.station_id=p_station AND ur.is_active AND pr.is_active
   AND pr.archived_at IS NULL AND st.is_active AND si.is_active
 );
$attendant$;

-- Satu penetapan saldo awal per tangki; wajib diverifikasi Kepala Logistik.
-- Stock opname berkala di luar fase ini memerlukan workflow persetujuan tersendiri.
CREATE OR REPLACE FUNCTION hrb_fuel_v06.open_tank(p_tank uuid,p_liters numeric)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $open_tank$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 t public.fuel_tanks%ROWTYPE;
 st public.fuel_stations%ROWTYPE;
BEGIN
 IF NOT hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS') THEN
  RAISE EXCEPTION 'Hanya Kepala Logistik dapat menetapkan saldo awal tangki' USING ERRCODE='42501';
 END IF;
 IF p_tank IS NULL OR p_liters IS NULL OR p_liters<0 OR
    p_liters<>round(p_liters,2) THEN RAISE EXCEPTION 'Liter saldo awal tidak valid'; END IF;
 SELECT * INTO t FROM public.fuel_tanks WHERE id=p_tank AND is_active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Tangki tidak ditemukan atau tidak aktif'; END IF;
 SELECT * INTO st FROM public.fuel_stations WHERE id=t.station_id AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Stasiun tangki tidak aktif'; END IF;
 IF p_liters>t.capacity_liters THEN RAISE EXCEPTION 'Saldo awal melebihi kapasitas tangki'; END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v06.tank_balances WHERE tank_id=p_tank) THEN
   RAISE EXCEPTION 'Saldo awal tangki sudah ditetapkan; jangan menimpa transaksi stok';
 END IF;
 INSERT INTO hrb_fuel_v06.tank_balances(tank_id,available_liters,opened_by)
 VALUES(p_tank,p_liters,a);
 INSERT INTO hrb_fuel_v06.stock_ledger(tank_id,action,delta_liters,balance_after,actor_id,description)
 VALUES(p_tank,'OPENING',p_liters,p_liters,a,'Saldo awal diverifikasi Kepala Logistik');
 RETURN true;
END;
$open_tank$;

-- Antrian hanya APPROVED; otorisasi dibatasi stasiun petugas.
-- Admin & Kepala Logistik dapat melihat (bukan menyelesaikan pengisian).
CREATE OR REPLACE FUNCTION hrb_fuel_v06.list_queue(p_offset integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $list_queue$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 data jsonb;
 is_manager boolean:=hrb_fuel_v05.has_role(a,'APP_ADMIN') OR hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS');
BEGIN
 IF NOT is_manager AND NOT hrb_fuel_v05.has_role(a,'FUEL_ATTENDANT') THEN
  RAISE EXCEPTION 'Akses Antrean Pengisian hanya untuk Petugas, Administrator atau Kepala Logistik' USING ERRCODE='42501';
 END IF;
 IF p_offset IS NULL OR p_offset<0 OR p_offset>100000 THEN
  RAISE EXCEPTION 'Halaman tidak valid';
 END IF;
 SELECT coalesce(jsonb_agg(item ORDER BY available_sort DESC, approved_at DESC),'[]'::jsonb) INTO data
 FROM (
  SELECT r.approved_at,
   (f.request_id IS NULL AND r.expires_at>now()) AS available_sort,
   jsonb_build_object(
    'id',r.id,'station_id',r.station_id,'station_label',r.station_label,
    'unit_label',r.unit_label,'requester_name',r.requester_name,
    'purpose',r.purpose,'approved_liters',r.current_liters,
    'approved_at',r.approved_at,'expires_at',r.expires_at,
    'version',r.version,'status',
      CASE WHEN f.request_id IS NOT NULL THEN 'COMPLETED'
           WHEN r.expires_at<=now() THEN 'EXPIRED' ELSE 'READY' END,
    'actual_liters',f.actual_liters,'tank_id',f.tank_id,
    'completed_at',f.completed_at,'can_fill',
      f.request_id IS NULL AND r.expires_at>now()
      AND hrb_fuel_v06.is_attendant(a,r.station_id)
   ) AS item
  FROM hrb_fuel_v05.requests r
  LEFT JOIN hrb_fuel_v06.fulfillments f ON f.request_id=r.id
  WHERE r.status='APPROVED'
    AND (is_manager OR hrb_fuel_v06.is_attendant(a,r.station_id))
  ORDER BY (f.request_id IS NULL AND r.expires_at>now()) DESC,
           r.approved_at DESC,r.id DESC
  LIMIT 50 OFFSET p_offset
 ) q;
 RETURN data;
END;
$list_queue$;

CREATE OR REPLACE FUNCTION hrb_fuel_v06.list_tanks()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $list_tanks$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 is_manager boolean:=hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS') OR hrb_fuel_v05.has_role(a,'APP_ADMIN');
 result jsonb;
BEGIN
 IF NOT is_manager AND NOT hrb_fuel_v05.has_role(a,'FUEL_ATTENDANT') THEN
   RAISE EXCEPTION 'Tidak memiliki kewenangan melihat stok tangki' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',t.id,'station_id',t.station_id,'name',t.name,
  'code',t.code,'capacity_liters',t.capacity_liters,
  'available_liters',b.available_liters,
  'initialized',b.tank_id IS NOT NULL
 ) ORDER BY st.name,t.name),'[]'::jsonb) INTO result
 FROM public.fuel_tanks t
 JOIN public.fuel_stations st ON st.id=t.station_id
 LEFT JOIN hrb_fuel_v06.tank_balances b ON b.tank_id=t.id
 WHERE t.is_active AND st.is_active AND
 (is_manager OR hrb_fuel_v06.is_attendant(a,t.station_id));
 RETURN result;
END;
$list_tanks$;

CREATE OR REPLACE FUNCTION hrb_fuel_v06.complete(p_request uuid,p_version integer,
 p_tank uuid,p_actual numeric,p_note text DEFAULT '')
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $complete$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 r hrb_fuel_v05.requests%ROWTYPE;
 t public.fuel_tanks%ROWTYPE;
 available numeric(12,2);
 after_stock numeric(12,2);
 attendant_name text;
 note_clean text:=trim(coalesce(p_note,''));
BEGIN
 IF p_request IS NULL OR p_tank IS NULL OR p_version IS NULL OR p_actual IS NULL
  OR p_actual<=0 OR p_actual<>round(p_actual,2) OR length(note_clean)>500 THEN
  RAISE EXCEPTION 'Data realisasi pengisian tidak valid';
 END IF;
 SELECT * INTO r FROM hrb_fuel_v05.requests WHERE id=p_request FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pengajuan tidak ditemukan'; END IF;
 IF NOT hrb_fuel_v06.is_attendant(a,r.station_id) THEN
   RAISE EXCEPTION 'Petugas hanya boleh mengisi di stasiun penugasannya' USING ERRCODE='42501';
 END IF;
 IF r.status<>'APPROVED' OR r.approved_at IS NULL OR r.expires_at IS NULL THEN
   RAISE EXCEPTION 'Pengajuan belum disetujui final';
 END IF;
 IF r.expires_at<=now() THEN RAISE EXCEPTION 'Voucher sudah kedaluwarsa (24 jam)'; END IF;
 IF r.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'Data berubah. Muat ulang antrean.'; END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v06.fulfillments WHERE request_id=p_request) THEN
   RAISE EXCEPTION 'Pengajuan sudah direalisasikan, tidak dapat diisi dua kali';
 END IF;
 IF p_actual>r.current_liters THEN
   RAISE EXCEPTION 'Liter aktual tidak boleh melebihi liter yang disetujui';
 END IF;
 SELECT * INTO t FROM public.fuel_tanks
  WHERE id=p_tank AND station_id=r.station_id AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Tangki tidak aktif atau bukan milik stasiun pengisian'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.fuel_stations st
  JOIN public.sites si ON si.id=st.site_id
  WHERE st.id=r.station_id AND st.is_active
    AND si.is_active AND st.site_id=r.filling_site_id) THEN
  RAISE EXCEPTION 'Stasiun atau site pengisian tidak aktif / berubah';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.units u
  WHERE u.id=r.unit_id AND u.is_active AND u.archived_at IS NULL) THEN
  RAISE EXCEPTION 'Unit sudah tidak aktif; pengisian harus ditunda';
 END IF;
 SELECT available_liters INTO available
 FROM hrb_fuel_v06.tank_balances WHERE tank_id=p_tank FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Saldo awal tangki belum ditetapkan Kepala Logistik'; END IF;
 IF p_actual>available THEN RAISE EXCEPTION 'Stok tangki tidak cukup untuk realisasi'; END IF;
 after_stock:=available-p_actual;
 SELECT full_name INTO attendant_name FROM public.profiles WHERE id=a;
 INSERT INTO hrb_fuel_v06.fulfillments(request_id,station_id,tank_id,
   attendant_id,approved_liters,actual_liters,note)
 VALUES(p_request,r.station_id,p_tank,a,r.current_liters,p_actual,note_clean);
 UPDATE hrb_fuel_v06.tank_balances SET available_liters=after_stock,updated_at=now()
 WHERE tank_id=p_tank;
 INSERT INTO hrb_fuel_v06.stock_ledger(tank_id,request_id,action,
   delta_liters,balance_after,actor_id,description)
 VALUES(p_tank,p_request,'FILL',-p_actual,after_stock,a,note_clean);
 INSERT INTO hrb_fuel_v05.events(request_id,actor_id,actor_name,stage,action,
   revision,liters,note)
 VALUES(p_request,a,coalesce(attendant_name,'Petugas'),'FILL','COMPLETE',
   r.revision,p_actual,'Realisasi pengisian: '||note_clean);
 UPDATE hrb_fuel_v05.requests SET version=version+1,updated_at=now()
 WHERE id=p_request;
 RETURN true;
END;
$complete$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hrb_fuel_v06 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_fuel_v06.list_queue(integer),
 hrb_fuel_v06.list_tanks(),
 hrb_fuel_v06.open_tank(uuid,numeric),
 hrb_fuel_v06.complete(uuid,integer,uuid,numeric,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hrb_v06_queue(p_offset integer)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $queue_public$
 SELECT hrb_fuel_v06.list_queue(p_offset);
$queue_public$;
CREATE OR REPLACE FUNCTION public.hrb_v06_tanks()
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $tanks_public$
 SELECT hrb_fuel_v06.list_tanks();
$tanks_public$;
CREATE OR REPLACE FUNCTION public.hrb_v06_open_tank(p_tank uuid,p_liters numeric)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $open_public$
 SELECT hrb_fuel_v06.open_tank(p_tank,p_liters);
$open_public$;
CREATE OR REPLACE FUNCTION public.hrb_v06_complete(p_request uuid,p_version integer,
 p_tank uuid,p_actual numeric,p_note text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $complete_public$
 SELECT hrb_fuel_v06.complete(p_request,p_version,p_tank,p_actual,p_note);
$complete_public$;
REVOKE ALL ON FUNCTION public.hrb_v06_queue(integer),
 public.hrb_v06_tanks(),public.hrb_v06_open_tank(uuid,numeric),
 public.hrb_v06_complete(uuid,integer,uuid,numeric,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_v06_queue(integer),
 public.hrb_v06_tanks(),public.hrb_v06_open_tank(uuid,numeric),
 public.hrb_v06_complete(uuid,integer,uuid,numeric,text)
 TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
 to_regclass('hrb_fuel_v06.fulfillments') IS NOT NULL AS tabel_realisasi,
 to_regclass('hrb_fuel_v06.tank_balances') IS NOT NULL AS tabel_stok,
 has_function_privilege('authenticated',
  'public.hrb_v06_queue(integer)','EXECUTE') AS petugas_dapat_memanggil_queue,
 NOT has_function_privilege('anon',
  'public.hrb_v06_complete(uuid,integer,uuid,numeric,text)','EXECUTE') AS tamu_diblokir;
