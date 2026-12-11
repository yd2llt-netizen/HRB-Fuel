-- HRB FAST v0.15 | Perjalanan (GO -> selesai) dengan foto KM/HM awal & akhir, nota terhubung ke perjalanan.
-- Requires: HRB_FUEL_v0.8_nota_bbm.sql dan HRB_FAST_v0.13_pom_foto_meter.sql. Aman dijalankan ulang.
-- Hanya MENAMBAH tabel/kolom/fungsi. Tidak menghapus atau mengubah data yang sudah ada.
BEGIN;

CREATE SEQUENCE IF NOT EXISTS hrb_fuel_v08.trip_seq;

CREATE TABLE IF NOT EXISTS hrb_fuel_v08.trips(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 code text NOT NULL UNIQUE,
 unit_id uuid NOT NULL REFERENCES public.units(id),
 unit_label text NOT NULL,
 driver_id uuid NOT NULL,
 driver_name text NOT NULL,
 site_id uuid,
 meter_type text NOT NULL DEFAULT 'NONE',
 meter_start numeric,
 meter_end numeric,
 start_photo_path text NOT NULL DEFAULT '',
 end_photo_path text NOT NULL DEFAULT '',
 destination text NOT NULL DEFAULT '',
 note text NOT NULL DEFAULT '',
 end_note text NOT NULL DEFAULT '',
 start_lat numeric, start_lng numeric, end_lat numeric, end_lng numeric,
 started_at timestamptz NOT NULL DEFAULT now(),
 ended_at timestamptz,
 status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT trips_meter_order CHECK (meter_end IS NULL OR meter_start IS NULL OR meter_end>=meter_start)
);
ALTER TABLE hrb_fuel_v08.trips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hrb_fuel_v08.trips FROM PUBLIC, anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS trips_one_open_per_driver ON hrb_fuel_v08.trips(driver_id) WHERE status='OPEN';
CREATE UNIQUE INDEX IF NOT EXISTS trips_one_open_per_unit ON hrb_fuel_v08.trips(unit_id) WHERE status='OPEN';
CREATE INDEX IF NOT EXISTS trips_driver_started ON hrb_fuel_v08.trips(driver_id,started_at DESC);

ALTER TABLE hrb_fuel_v08.purchases ADD COLUMN IF NOT EXISTS trip_id uuid REFERENCES hrb_fuel_v08.trips(id);
CREATE INDEX IF NOT EXISTS purchases_trip ON hrb_fuel_v08.purchases(trip_id) WHERE trip_id IS NOT NULL;

-- Foto harus diunggah dari folder akun sendiri dan benar-benar ada di bucket.
CREATE OR REPLACE FUNCTION hrb_fuel_v08.check_photo(a uuid,path text,label text,required boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $cp$
BEGIN
 IF coalesce(path,'')='' THEN
  IF required THEN RAISE EXCEPTION '% wajib diunggah',label; END IF;
  RETURN;
 END IF;
 IF split_part(path,'/',1)<>a::text OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='hrb-nota' AND o.name=path) THEN
  RAISE EXCEPTION '% belum terunggah. Ulangi simpan.',label;
 END IF;
END;
$cp$;

CREATE OR REPLACE FUNCTION hrb_fuel_v08.trip_json(t hrb_fuel_v08.trips)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $tj$
 SELECT to_jsonb(t) || jsonb_build_object('purchases',coalesce((
  SELECT jsonb_agg(jsonb_build_object('id',p.id,'fuel_type',p.fuel_type,'liters',p.liters,'price_per_liter',p.price_per_liter,
   'total_rp',p.total_rp,'photo_path',p.photo_path,'place_note',p.place_note,'purchased_at',p.purchased_at) ORDER BY p.purchased_at)
  FROM hrb_fuel_v08.purchases p WHERE p.trip_id=t.id),'[]'::jsonb));
$tj$;

CREATE OR REPLACE FUNCTION hrb_fuel_v08.start_trip(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $st$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 u public.units%ROWTYPE;
 prof public.profiles%ROWTYPE;
 v_meter numeric:=nullif(p->>'meter_start','')::numeric;
 v_photo text:=trim(coalesce(p->>'start_photo_path',''));
 v_lat numeric:=nullif(p->>'latitude','')::numeric;
 v_lng numeric:=nullif(p->>'longitude','')::numeric;
 mt text; t hrb_fuel_v08.trips%ROWTYPE;
BEGIN
 SELECT * INTO u FROM public.units WHERE id=(p->>'unit_id')::uuid AND is_active AND archived_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unit tidak ditemukan atau tidak aktif'; END IF;
 SELECT * INTO prof FROM public.profiles WHERE id=a;
 mt:=CASE WHEN u.meter_type IN ('KM','HM') THEN u.meter_type ELSE 'NONE' END;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v08.trips x WHERE x.driver_id=a AND x.status='OPEN') THEN
  RAISE EXCEPTION 'Masih ada perjalanan yang belum diselesaikan. Selesaikan dulu.';
 END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v08.trips x WHERE x.unit_id=u.id AND x.status='OPEN') THEN
  RAISE EXCEPTION 'Unit ini sedang dipakai di perjalanan lain yang belum selesai.';
 END IF;
 IF mt<>'NONE' THEN
  IF v_meter IS NULL OR v_meter<0 THEN RAISE EXCEPTION '% awal tidak valid',mt; END IF;
  PERFORM hrb_fuel_v08.check_photo(a,v_photo,'Foto panel '||mt||' awal',true);
 ELSE
  v_meter:=NULL; PERFORM hrb_fuel_v08.check_photo(a,v_photo,'Foto panel awal',false);
 END IF;
 IF (v_lat IS NULL)<>(v_lng IS NULL) THEN RAISE EXCEPTION 'Koordinat tidak lengkap'; END IF;
 INSERT INTO hrb_fuel_v08.trips(code,unit_id,unit_label,driver_id,driver_name,site_id,meter_type,meter_start,start_photo_path,
  destination,note,start_lat,start_lng)
 VALUES('T-'||lpad(nextval('hrb_fuel_v08.trip_seq')::text,5,'0'),u.id,
  concat_ws(' · ',nullif(u.registration_plate,''),nullif(u.unit_code,''),nullif(concat_ws(' ',u.brand,u.model),'')),
  a,coalesce(prof.full_name,'Pengguna'),coalesce(prof.site_id,u.site_id),mt,round(v_meter,1),v_photo,
  left(trim(coalesce(p->>'destination','')),160),left(coalesce(p->>'note',''),500),round(v_lat,7),round(v_lng,7))
 RETURNING * INTO t;
 RETURN hrb_fuel_v08.trip_json(t);
END;
$st$;

CREATE OR REPLACE FUNCTION hrb_fuel_v08.end_trip(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $et$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 t hrb_fuel_v08.trips%ROWTYPE;
 v_meter numeric:=nullif(p->>'meter_end','')::numeric;
 v_photo text:=trim(coalesce(p->>'end_photo_path',''));
 v_lat numeric:=nullif(p->>'latitude','')::numeric;
 v_lng numeric:=nullif(p->>'longitude','')::numeric;
BEGIN
 SELECT * INTO t FROM hrb_fuel_v08.trips WHERE id=(p->>'trip_id')::uuid AND driver_id=a FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Perjalanan tidak ditemukan'; END IF;
 IF t.status<>'OPEN' THEN RAISE EXCEPTION 'Perjalanan ini sudah diselesaikan'; END IF;
 IF t.meter_type<>'NONE' THEN
  IF v_meter IS NULL OR v_meter<t.meter_start THEN RAISE EXCEPTION '% akhir tidak boleh lebih kecil dari % awal (%)',t.meter_type,t.meter_type,t.meter_start; END IF;
  IF v_meter-t.meter_start>5000 THEN RAISE EXCEPTION 'Selisih % lebih dari 5.000. Periksa angka yang diketik.',t.meter_type; END IF;
  PERFORM hrb_fuel_v08.check_photo(a,v_photo,'Foto panel '||t.meter_type||' akhir',true);
 ELSE
  v_meter:=NULL; PERFORM hrb_fuel_v08.check_photo(a,v_photo,'Foto panel akhir',false);
 END IF;
 IF (v_lat IS NULL)<>(v_lng IS NULL) THEN RAISE EXCEPTION 'Koordinat tidak lengkap'; END IF;
 UPDATE hrb_fuel_v08.trips SET status='CLOSED',ended_at=now(),meter_end=round(v_meter,1),end_photo_path=v_photo,
  end_note=left(coalesce(p->>'note',''),500),end_lat=round(v_lat,7),end_lng=round(v_lng,7)
 WHERE id=t.id RETURNING * INTO t;
 RETURN hrb_fuel_v08.trip_json(t);
END;
$et$;

CREATE OR REPLACE FUNCTION hrb_fuel_v08.my_trips(p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $mt$
DECLARE a uuid:=hrb_fuel_v05.actor();
BEGIN
 RETURN coalesce((SELECT jsonb_agg(hrb_fuel_v08.trip_json(t) ORDER BY t.started_at DESC)
  FROM hrb_fuel_v08.trips t WHERE t.id IN (
   SELECT x.id FROM hrb_fuel_v08.trips x WHERE x.driver_id=a ORDER BY x.started_at DESC
   LIMIT least(greatest(coalesce(p_limit,30),1),100))),'[]'::jsonb);
END;
$mt$;

-- create_purchase: terima trip_id opsional (perjalanan harus milik pengguna, masih berjalan, unit sama).
CREATE OR REPLACE FUNCTION hrb_fuel_v08.create_purchase(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $create$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 u public.units%ROWTYPE;
 prof public.profiles%ROWTYPE;
 v_liters numeric:=(p->>'liters')::numeric;
 v_total numeric:=(p->>'total_rp')::numeric;
 v_price numeric:=nullif(p->>'price_per_liter','')::numeric;
 v_meter numeric:=nullif(p->>'meter_value','')::numeric;
 v_lat numeric:=nullif(p->>'latitude','')::numeric;
 v_lng numeric:=nullif(p->>'longitude','')::numeric;
 v_photo text:=trim(coalesce(p->>'photo_path',''));
 v_mphoto text:=trim(coalesce(p->>'meter_photo_path',''));
 v_fuel text:=upper(coalesce(nullif(p->>'fuel_type',''),'SOLAR'));
 v_at timestamptz:=coalesce(nullif(p->>'purchased_at','')::timestamptz,now());
 v_trip uuid:=nullif(p->>'trip_id','')::uuid;
 new_id uuid;
BEGIN
 SELECT * INTO u FROM public.units WHERE id=(p->>'unit_id')::uuid AND is_active AND archived_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unit tidak ditemukan atau tidak aktif'; END IF;
 SELECT * INTO prof FROM public.profiles WHERE id=a;
 IF v_trip IS NOT NULL AND NOT EXISTS(SELECT 1 FROM hrb_fuel_v08.trips t WHERE t.id=v_trip AND t.driver_id=a AND t.unit_id=u.id AND t.status='OPEN') THEN
  RAISE EXCEPTION 'Perjalanan tidak ditemukan atau sudah selesai';
 END IF;
 IF v_liters IS NULL OR v_liters<=0 OR v_liters>2000 THEN RAISE EXCEPTION 'Liter tidak valid'; END IF;
 IF v_total IS NULL OR v_total<0 THEN RAISE EXCEPTION 'Total Rp tidak valid'; END IF;
 IF v_photo='' OR split_part(v_photo,'/',1)<>a::text THEN RAISE EXCEPTION 'Foto nota wajib diunggah dari akun sendiri'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='hrb-nota' AND o.name=v_photo) THEN
  RAISE EXCEPTION 'Foto nota belum terunggah. Ulangi simpan.';
 END IF;
 IF v_mphoto<>'' THEN
  IF split_part(v_mphoto,'/',1)<>a::text OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='hrb-nota' AND o.name=v_mphoto) THEN
   RAISE EXCEPTION 'Foto KM/HM belum terunggah. Ulangi simpan.';
  END IF;
 END IF;
 IF v_at>now()+interval '10 minutes' OR v_at<now()-interval '7 days' THEN
  RAISE EXCEPTION 'Tanggal beli harus dalam 7 hari terakhir';
 END IF;
 IF (v_lat IS NULL)<>(v_lng IS NULL) THEN RAISE EXCEPTION 'Koordinat tidak lengkap'; END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v08.purchases x WHERE x.driver_id=a AND x.unit_id=u.id
   AND x.liters=v_liters AND x.created_at>now()-interval '10 minutes') THEN
  RAISE EXCEPTION 'Nota yang sama baru saja tersimpan';
 END IF;
 INSERT INTO hrb_fuel_v08.purchases(unit_id,unit_label,driver_id,driver_name,site_id,fuel_type,liters,
  price_per_liter,total_rp,meter_type,meter_value,latitude,longitude,gps_accuracy_m,location_manual,
  place_note,photo_path,meter_photo_path,note,purchased_at,trip_id)
 VALUES(u.id,
  concat_ws(' · ',nullif(u.registration_plate,''),nullif(u.unit_code,''),nullif(concat_ws(' ',u.brand,u.model),'')),
  a,coalesce(prof.full_name,'Pengguna'),coalesce(prof.site_id,u.site_id),
  CASE WHEN v_fuel IN ('SOLAR','DEXLITE','PERTAMINA_DEX','PERTALITE','PERTAMAX') THEN v_fuel ELSE 'LAINNYA' END,
  round(v_liters,2),round(v_price,2),round(v_total,0),
  CASE WHEN u.meter_type IN ('KM','HM') THEN u.meter_type ELSE 'NONE' END,round(v_meter,1),
  round(v_lat,7),round(v_lng,7),nullif(p->>'gps_accuracy_m','')::integer,
  coalesce((p->>'location_manual')::boolean,false),left(coalesce(p->>'place_note',''),160),
  v_photo,v_mphoto,left(coalesce(p->>'note',''),500),v_at,v_trip)
 RETURNING id INTO new_id;
 RETURN new_id;
END;
$create$;

CREATE OR REPLACE FUNCTION hrb_fuel_v08.my_purchases(p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $mine$
DECLARE a uuid:=hrb_fuel_v05.actor();
BEGIN
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.purchased_at DESC) FROM (
  SELECT p.id,p.unit_id,p.unit_label,p.driver_name,p.fuel_type,p.liters,p.price_per_liter,p.total_rp,p.meter_type,p.meter_value,
   p.latitude,p.longitude,p.location_manual,p.place_note,p.photo_path,p.meter_photo_path,p.note,p.purchased_at,
   p.trip_id,t.code AS trip_code,t.destination AS trip_destination
  FROM hrb_fuel_v08.purchases p LEFT JOIN hrb_fuel_v08.trips t ON t.id=p.trip_id
  WHERE p.driver_id=a
  ORDER BY p.purchased_at DESC LIMIT least(greatest(coalesce(p_limit,30),1),200)) x),'[]'::jsonb);
END;
$mine$;

-- Pembungkus publik (pola sama dengan hrb_v08_*).
CREATE OR REPLACE FUNCTION public.hrb_v08_start_trip(p jsonb) RETURNS jsonb LANGUAGE sql SET search_path='' AS $$ SELECT hrb_fuel_v08.start_trip(p); $$;
CREATE OR REPLACE FUNCTION public.hrb_v08_end_trip(p jsonb) RETURNS jsonb LANGUAGE sql SET search_path='' AS $$ SELECT hrb_fuel_v08.end_trip(p); $$;
CREATE OR REPLACE FUNCTION public.hrb_v08_my_trips(p_limit integer) RETURNS jsonb LANGUAGE sql SET search_path='' AS $$ SELECT hrb_fuel_v08.my_trips(p_limit); $$;
REVOKE ALL ON FUNCTION public.hrb_v08_start_trip(jsonb),public.hrb_v08_end_trip(jsonb),public.hrb_v08_my_trips(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hrb_v08_start_trip(jsonb),public.hrb_v08_end_trip(jsonb),public.hrb_v08_my_trips(integer) TO authenticated;
REVOKE ALL ON FUNCTION hrb_fuel_v08.check_photo(uuid,text,text,boolean),hrb_fuel_v08.trip_json(hrb_fuel_v08.trips) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION hrb_fuel_v08.start_trip(jsonb),hrb_fuel_v08.end_trip(jsonb),hrb_fuel_v08.my_trips(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION hrb_fuel_v08.start_trip(jsonb),hrb_fuel_v08.end_trip(jsonb),hrb_fuel_v08.my_trips(integer) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
