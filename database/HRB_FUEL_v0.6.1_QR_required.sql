-- HRB FUEL v0.6.1 | Wajib scan QR identitas unit sebelum realisasi.
-- Requires database/HRB_FUEL_v0.6_attendant.sql and existing QrDialog labels.
-- Barcode format already printed: HRBFUEL:UNIT:<unit UUID>.
-- No stock balances or old transactions are modified by this migration.
BEGIN;
DO $preflight$
BEGIN
 IF to_regclass('hrb_fuel_v06.fulfillments') IS NULL
   OR to_regprocedure('hrb_fuel_v06.complete(uuid,integer,uuid,numeric,text)') IS NULL
   OR to_regclass('hrb_fuel_v05.requests') IS NULL
 THEN
  RAISE EXCEPTION 'Pasang SQL HRB_FUEL_v0.6_attendant.sql terlebih dahulu';
 END IF;
END;
$preflight$;

CREATE TABLE IF NOT EXISTS hrb_fuel_v06.scan_verifications(
 request_id uuid NOT NULL REFERENCES hrb_fuel_v05.requests(id) ON DELETE RESTRICT,
 attendant_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 unit_id uuid NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
 request_version integer NOT NULL CHECK(request_version>0),
 verified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (request_id,attendant_id)
);
CREATE INDEX IF NOT EXISTS hrb_v061_scan_recent ON hrb_fuel_v06.scan_verifications(verified_at);
ALTER TABLE hrb_fuel_v06.scan_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE hrb_fuel_v06.scan_verifications FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION hrb_fuel_v06.verify_unit(
 p_request uuid,p_version integer,p_payload text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $verify_qr$
DECLARE
 actor_id uuid:=hrb_fuel_v05.actor();
 req hrb_fuel_v05.requests%ROWTYPE;
 raw_code text:=upper(trim(coalesce(p_payload,'')));
BEGIN
 IF p_request IS NULL OR p_version IS NULL
  OR length(raw_code)>120 OR length(raw_code)<45
  OR raw_code !~ '^HRBFUEL:UNIT:[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$'
 THEN
   RAISE EXCEPTION 'QR bukan label unit resmi HRB FUEL';
 END IF;
 SELECT * INTO req FROM hrb_fuel_v05.requests WHERE id=p_request FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pengajuan tidak ditemukan'; END IF;
 IF NOT hrb_fuel_v06.is_attendant(actor_id,req.station_id) THEN
   RAISE EXCEPTION 'Petugas tidak bertugas pada stasiun voucher ini' USING ERRCODE='42501';
 END IF;
 IF req.status<>'APPROVED' OR req.expires_at IS NULL OR req.expires_at<=now()
 THEN RAISE EXCEPTION 'Voucher belum Full Approve atau sudah kedaluwarsa'; END IF;
 IF req.version IS DISTINCT FROM p_version THEN
   RAISE EXCEPTION 'Versi voucher berubah. Muat ulang antrean.';
 END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v06.fulfillments f WHERE f.request_id=req.id) THEN
   RAISE EXCEPTION 'Pengajuan sudah diselesaikan';
 END IF;
 IF raw_code<>('HRBFUEL:UNIT:'||upper(req.unit_id::text)) THEN
   RAISE EXCEPTION 'QR unit yang dipindai TIDAK cocok dengan unit pada voucher';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.units u WHERE u.id=req.unit_id
   AND u.is_active AND u.archived_at IS NULL) THEN
   RAISE EXCEPTION 'Unit pada QR tidak aktif';
 END IF;
 INSERT INTO hrb_fuel_v06.scan_verifications(
  request_id,attendant_id,unit_id,request_version,verified_at
 ) VALUES(req.id,actor_id,req.unit_id,req.version,now())
 ON CONFLICT (request_id,attendant_id) DO UPDATE SET
  unit_id=EXCLUDED.unit_id,
  request_version=EXCLUDED.request_version,
  verified_at=EXCLUDED.verified_at;
 RETURN true;
END;
$verify_qr$;

-- Keep the existing v0.6 fulfillment logic, with an added mandatory server-side scan guard.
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
 -- A verified QR scan is required for this exact request, unit, attendant and version.
 IF NOT EXISTS(
   SELECT 1 FROM hrb_fuel_v06.scan_verifications v
   WHERE v.request_id=p_request AND v.attendant_id=a AND v.unit_id=r.unit_id
     AND v.request_version=r.version AND v.verified_at > now()-interval '15 minutes'
 ) THEN
   RAISE EXCEPTION 'Scan QR Code unit terlebih dahulu (berlaku 15 menit)' USING ERRCODE='42501';
 END IF;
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

REVOKE ALL ON FUNCTION hrb_fuel_v06.verify_unit(uuid,integer,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_fuel_v06.verify_unit(uuid,integer,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_v061_verify_unit(
 p_request uuid,p_version integer,p_payload text
)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $verify_public$
 SELECT hrb_fuel_v06.verify_unit(p_request,p_version,p_payload);
$verify_public$;
REVOKE ALL ON FUNCTION public.hrb_v061_verify_unit(uuid,integer,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_v061_verify_unit(uuid,integer,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
 to_regclass('hrb_fuel_v06.scan_verifications') IS NOT NULL AS tabel_scan_tersedia,
 has_function_privilege('authenticated',
 'public.hrb_v061_verify_unit(uuid,integer,text)','EXECUTE') AS akun_login_bisa_memanggil,
 NOT has_function_privilege('anon',
 'public.hrb_v061_verify_unit(uuid,integer,text)','EXECUTE') AS anonim_diblokir;
