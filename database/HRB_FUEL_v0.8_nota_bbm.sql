-- HRB FUEL v0.8 | Nota BBM (beli BBM di luar tangki perusahaan: SPBU / Pertamini / kios)
-- + data peta lokasi isi BBM untuk admin.
-- Diadopsi dari HRB FuelLog v2 (ramario): driver mencatat liter, Rp, KM/HM, foto nota, lokasi GPS.
-- TIDAK ada approval dan TIDAK mengubah stok tangki (pembelian di luar tangki perusahaan).
--
-- Requires: HRB_FUEL_v0.5_requests.sql (hrb_fuel_v05.actor/has_role) + HRB_FUEL_v0.6_attendant.sql.
-- Jalankan melalui Supabase SQL Editor di PROJECT HRB FUEL saja. Aman dijalankan ulang (idempotent).
-- Tidak mengubah tabel, fungsi atau data versi sebelumnya.
BEGIN;
DO $preflight$
BEGIN
 IF to_regprocedure('hrb_fuel_v05.actor()') IS NULL
  OR to_regprocedure('hrb_fuel_v05.has_role(uuid,text,uuid)') IS NULL
  OR to_regclass('hrb_fuel_v06.fulfillments') IS NULL
  OR to_regclass('public.units') IS NULL
  OR to_regclass('storage.buckets') IS NULL
 THEN RAISE EXCEPTION 'Pasang HRB FUEL v0.5 dan v0.6 terlebih dahulu'; END IF;
END;
$preflight$;

CREATE SCHEMA IF NOT EXISTS hrb_fuel_v08;
REVOKE ALL ON SCHEMA hrb_fuel_v08 FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v08 TO authenticated;

CREATE TABLE IF NOT EXISTS hrb_fuel_v08.purchases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 unit_id uuid NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
 unit_label text NOT NULL,
 driver_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 driver_name text NOT NULL,
 site_id uuid REFERENCES public.sites(id) ON DELETE RESTRICT,
 fuel_type text NOT NULL DEFAULT 'SOLAR'
  CHECK(fuel_type IN ('SOLAR','DEXLITE','PERTAMINA_DEX','PERTALITE','PERTAMAX','LAINNYA')),
 liters numeric(10,2) NOT NULL CHECK(liters>0 AND liters<=2000),
 price_per_liter numeric(12,2) CHECK(price_per_liter IS NULL OR price_per_liter>=0),
 total_rp numeric(14,0) NOT NULL CHECK(total_rp>=0),
 meter_type text NOT NULL DEFAULT 'NONE' CHECK(meter_type IN ('KM','HM','NONE')),
 meter_value numeric(12,1) CHECK(meter_value IS NULL OR meter_value>=0),
 latitude numeric(10,7) CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90),
 longitude numeric(10,7) CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180),
 gps_accuracy_m integer CHECK(gps_accuracy_m IS NULL OR gps_accuracy_m>=0),
 location_manual boolean NOT NULL DEFAULT false,
 place_note text NOT NULL DEFAULT '',
 photo_path text NOT NULL,
 note text NOT NULL DEFAULT '',
 purchased_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT v08_coords_pair CHECK((latitude IS NULL)=(longitude IS NULL))
);
CREATE INDEX IF NOT EXISTS v08_purchases_date ON hrb_fuel_v08.purchases(purchased_at DESC);
CREATE INDEX IF NOT EXISTS v08_purchases_driver ON hrb_fuel_v08.purchases(driver_id,purchased_at DESC);
CREATE INDEX IF NOT EXISTS v08_purchases_site ON hrb_fuel_v08.purchases(site_id,purchased_at DESC);
ALTER TABLE hrb_fuel_v08.purchases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA hrb_fuel_v08 FROM PUBLIC,anon,authenticated;

-- Bucket foto nota: privat, maks 2 MB, hanya gambar. Foto dibaca lewat signed URL.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('hrb-nota','hrb-nota',false,2097152,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=2097152,
 allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp'];

-- Upload hanya ke folder milik sendiri: <auth.uid()>/....
DROP POLICY IF EXISTS hrb_nota_insert_own ON storage.objects;
CREATE POLICY hrb_nota_insert_own ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='hrb-nota' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
-- Baca: pemilik foto, atau peran pengelola (Admin, Kepala Logistik, Admin Logistik Site/Pusat).
DROP POLICY IF EXISTS hrb_nota_read ON storage.objects;
CREATE POLICY hrb_nota_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='hrb-nota' AND (
  (storage.foldername(name))[1]=(SELECT auth.uid())::text
  OR (SELECT public.hrb_has_role('APP_ADMIN')) OR (SELECT public.hrb_has_role('HEAD_LOGISTICS'))
  OR (SELECT public.hrb_has_role('SITE_LOGISTICS_ADMIN')) OR (SELECT public.hrb_has_role('CENTRAL_LOGISTICS_ADMIN'))
 ));
-- Tidak ada policy UPDATE/DELETE: foto nota tidak bisa ditimpa atau dihapus dari aplikasi.

-- Cakupan pengelola: global (Admin/Kepala/Pusat) atau daftar site Admin Logistik Site.
CREATE OR REPLACE FUNCTION hrb_fuel_v08.scope(p_actor uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $scope$
 SELECT jsonb_build_object(
  'global', hrb_fuel_v05.has_role(p_actor,'APP_ADMIN') OR hrb_fuel_v05.has_role(p_actor,'HEAD_LOGISTICS')
            OR hrb_fuel_v05.has_role(p_actor,'CENTRAL_LOGISTICS_ADMIN'),
  'sites', coalesce((SELECT jsonb_agg(DISTINCT ur.site_id) FROM public.user_roles ur
            WHERE ur.user_id=p_actor AND ur.is_active AND ur.role_code::text='SITE_LOGISTICS_ADMIN'
              AND ur.site_id IS NOT NULL),'[]'::jsonb));
$scope$;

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
 v_fuel text:=upper(coalesce(nullif(p->>'fuel_type',''),'SOLAR'));
 v_at timestamptz:=coalesce(nullif(p->>'purchased_at','')::timestamptz,now());
 new_id uuid;
BEGIN
 SELECT * INTO u FROM public.units WHERE id=(p->>'unit_id')::uuid AND is_active AND archived_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unit tidak ditemukan atau tidak aktif'; END IF;
 SELECT * INTO prof FROM public.profiles WHERE id=a;
 IF v_liters IS NULL OR v_liters<=0 OR v_liters>2000 THEN RAISE EXCEPTION 'Liter tidak valid'; END IF;
 IF v_total IS NULL OR v_total<0 THEN RAISE EXCEPTION 'Total Rp tidak valid'; END IF;
 IF v_photo='' OR split_part(v_photo,'/',1)<>a::text THEN RAISE EXCEPTION 'Foto nota wajib diunggah dari akun sendiri'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='hrb-nota' AND o.name=v_photo) THEN
  RAISE EXCEPTION 'Foto nota belum terunggah. Ulangi simpan.';
 END IF;
 IF v_at>now()+interval '10 minutes' OR v_at<now()-interval '7 days' THEN
  RAISE EXCEPTION 'Tanggal beli harus dalam 7 hari terakhir';
 END IF;
 IF (v_lat IS NULL)<>(v_lng IS NULL) THEN RAISE EXCEPTION 'Koordinat tidak lengkap'; END IF;
 -- Cegah dobel kirim (sinyal buruk / tombol ditekan 2x).
 IF EXISTS(SELECT 1 FROM hrb_fuel_v08.purchases x WHERE x.driver_id=a AND x.unit_id=u.id
   AND x.liters=v_liters AND x.created_at>now()-interval '10 minutes') THEN
  RAISE EXCEPTION 'Nota yang sama baru saja tersimpan';
 END IF;
 INSERT INTO hrb_fuel_v08.purchases(unit_id,unit_label,driver_id,driver_name,site_id,fuel_type,liters,
  price_per_liter,total_rp,meter_type,meter_value,latitude,longitude,gps_accuracy_m,location_manual,
  place_note,photo_path,note,purchased_at)
 VALUES(u.id,
  concat_ws(' · ',nullif(u.registration_plate,''),nullif(u.unit_code,''),nullif(concat_ws(' ',u.brand,u.model),'')),
  a,coalesce(prof.full_name,'Pengguna'),coalesce(prof.site_id,u.site_id),
  CASE WHEN v_fuel IN ('SOLAR','DEXLITE','PERTAMINA_DEX','PERTALITE','PERTAMAX') THEN v_fuel ELSE 'LAINNYA' END,
  round(v_liters,2),round(v_price,2),round(v_total,0),
  CASE WHEN u.meter_type IN ('KM','HM') THEN u.meter_type ELSE 'NONE' END,round(v_meter,1),
  round(v_lat,7),round(v_lng,7),nullif(p->>'gps_accuracy_m','')::integer,
  coalesce((p->>'location_manual')::boolean,false),left(coalesce(p->>'place_note',''),160),
  v_photo,left(coalesce(p->>'note',''),500),v_at)
 RETURNING id INTO new_id;
 RETURN new_id;
END;
$create$;

CREATE OR REPLACE FUNCTION hrb_fuel_v08.my_purchases(p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $mine$
DECLARE a uuid:=hrb_fuel_v05.actor();
BEGIN
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.purchased_at DESC) FROM (
  SELECT id,unit_id,unit_label,fuel_type,liters,price_per_liter,total_rp,meter_type,meter_value,
   latitude,longitude,location_manual,place_note,photo_path,note,purchased_at
  FROM hrb_fuel_v08.purchases WHERE driver_id=a
  ORDER BY purchased_at DESC LIMIT least(greatest(coalesce(p_limit,30),1),200)) x),'[]'::jsonb);
END;
$mine$;

-- Daftar nota untuk pengelola (dibatasi site untuk Admin Logistik Site).
CREATE OR REPLACE FUNCTION hrb_fuel_v08.list_purchases(p_from date,p_to date,p_site uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $list$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 sc jsonb:=hrb_fuel_v08.scope(a);
 is_global boolean:=(sc->>'global')::boolean;
BEGIN
 IF NOT is_global AND jsonb_array_length(sc->'sites')=0 THEN
  RAISE EXCEPTION 'Akses Nota BBM hanya untuk Admin, Kepala Logistik, Admin Logistik Site/Pusat' USING ERRCODE='42501';
 END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>370 THEN
  RAISE EXCEPTION 'Rentang tanggal tidak valid (maks. 1 tahun)';
 END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.purchased_at DESC) FROM (
  SELECT pu.id,pu.unit_id,pu.unit_label,u.unit_type,pu.driver_name,pu.site_id,si.name AS site_name,
   pu.fuel_type,pu.liters,pu.price_per_liter,pu.total_rp,pu.meter_type,pu.meter_value,
   pu.latitude,pu.longitude,pu.gps_accuracy_m,pu.location_manual,pu.place_note,pu.photo_path,pu.note,
   pu.purchased_at,pu.created_at
  FROM hrb_fuel_v08.purchases pu
  JOIN public.units u ON u.id=pu.unit_id
  LEFT JOIN public.sites si ON si.id=pu.site_id
  WHERE pu.purchased_at>=p_from::timestamptz AND pu.purchased_at<(p_to+1)::timestamptz
   AND (p_site IS NULL OR pu.site_id=p_site OR u.site_id=p_site)
   AND (is_global OR sc->'sites' ? pu.site_id::text OR sc->'sites' ? u.site_id::text)
  ORDER BY pu.purchased_at DESC LIMIT 2000) x),'[]'::jsonb);
END;
$list$;

-- Titik peta: nota BBM (koordinat GPS driver) + pengisian dari tangki (koordinat stasiun).
CREATE OR REPLACE FUNCTION hrb_fuel_v08.fill_map(p_from date,p_to date,p_site uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $map$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 sc jsonb:=hrb_fuel_v08.scope(a);
 is_global boolean:=(sc->>'global')::boolean;
 nota jsonb; tangki jsonb;
BEGIN
 IF NOT is_global AND jsonb_array_length(sc->'sites')=0 THEN
  RAISE EXCEPTION 'Akses peta hanya untuk Admin, Kepala Logistik, Admin Logistik Site/Pusat' USING ERRCODE='42501';
 END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>370 THEN
  RAISE EXCEPTION 'Rentang tanggal tidak valid (maks. 1 tahun)';
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind','NOTA','id',pu.id,'lat',pu.latitude,'lng',pu.longitude,
   'label',pu.unit_label,'who',pu.driver_name,'liters',pu.liters,'total_rp',pu.total_rp,
   'manual',pu.location_manual,'at',pu.purchased_at,'site',si.name)),'[]'::jsonb) INTO nota
 FROM hrb_fuel_v08.purchases pu JOIN public.units u ON u.id=pu.unit_id
 LEFT JOIN public.sites si ON si.id=pu.site_id
 WHERE pu.latitude IS NOT NULL
  AND pu.purchased_at>=p_from::timestamptz AND pu.purchased_at<(p_to+1)::timestamptz
  AND (p_site IS NULL OR pu.site_id=p_site OR u.site_id=p_site)
  AND (is_global OR sc->'sites' ? pu.site_id::text OR sc->'sites' ? u.site_id::text);
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind','TANGKI','id',st.id,'lat',st.latitude,'lng',st.longitude,
   'label',st.name,'site',si.name,'fills',g.fills,'liters',g.liters,'last_at',g.last_at)),'[]'::jsonb) INTO tangki
 FROM (SELECT f.station_id,count(*) AS fills,sum(f.actual_liters) AS liters,max(f.completed_at) AS last_at
       FROM hrb_fuel_v06.fulfillments f
       WHERE f.completed_at>=p_from::timestamptz AND f.completed_at<(p_to+1)::timestamptz
       GROUP BY f.station_id) g
 JOIN public.fuel_stations st ON st.id=g.station_id
 LEFT JOIN public.sites si ON si.id=st.site_id
 WHERE st.latitude IS NOT NULL AND st.longitude IS NOT NULL
  AND (p_site IS NULL OR st.site_id=p_site)
  AND (is_global OR sc->'sites' ? st.site_id::text);
 RETURN jsonb_build_object('nota',nota,'tangki',tangki);
END;
$map$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hrb_fuel_v08 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_fuel_v08.create_purchase(jsonb),hrb_fuel_v08.my_purchases(integer),
 hrb_fuel_v08.list_purchases(date,date,uuid),hrb_fuel_v08.fill_map(date,date,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.hrb_v08_create_purchase(p jsonb)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $c$ SELECT hrb_fuel_v08.create_purchase(p); $c$;
CREATE OR REPLACE FUNCTION public.hrb_v08_my_purchases(p_limit integer)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $m$ SELECT hrb_fuel_v08.my_purchases(p_limit); $m$;
CREATE OR REPLACE FUNCTION public.hrb_v08_list_purchases(p_from date,p_to date,p_site uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $l$ SELECT hrb_fuel_v08.list_purchases(p_from,p_to,p_site); $l$;
CREATE OR REPLACE FUNCTION public.hrb_v08_fill_map(p_from date,p_to date,p_site uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $f$ SELECT hrb_fuel_v08.fill_map(p_from,p_to,p_site); $f$;
REVOKE ALL ON FUNCTION public.hrb_v08_create_purchase(jsonb),public.hrb_v08_my_purchases(integer),
 public.hrb_v08_list_purchases(date,date,uuid),public.hrb_v08_fill_map(date,date,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_v08_create_purchase(jsonb),public.hrb_v08_my_purchases(integer),
 public.hrb_v08_list_purchases(date,date,uuid),public.hrb_v08_fill_map(date,date,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
 to_regclass('hrb_fuel_v08.purchases') IS NOT NULL AS tabel_nota,
 EXISTS(SELECT 1 FROM storage.buckets WHERE id='hrb-nota' AND NOT public) AS bucket_privat,
 has_function_privilege('authenticated','public.hrb_v08_create_purchase(jsonb)','EXECUTE') AS driver_dapat_simpan,
 NOT has_function_privilege('anon','public.hrb_v08_create_purchase(jsonb)','EXECUTE') AS tamu_diblokir;
