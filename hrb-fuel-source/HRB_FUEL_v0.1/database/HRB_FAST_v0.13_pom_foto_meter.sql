-- HRB FAST v0.13 | Nota BBM di pom: tambah foto KM/HM (meter_photo_path).
-- Requires: HRB_FUEL_v0.8_nota_bbm.sql. Aman dijalankan ulang. Tidak menghapus / mengubah data.
BEGIN;
ALTER TABLE hrb_fuel_v08.purchases ADD COLUMN IF NOT EXISTS meter_photo_path text NOT NULL DEFAULT '';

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
 IF v_mphoto<>'' THEN
  IF split_part(v_mphoto,'/',1)<>a::text OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='hrb-nota' AND o.name=v_mphoto) THEN
   RAISE EXCEPTION 'Foto KM/HM belum terunggah. Ulangi simpan.';
  END IF;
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
  place_note,photo_path,meter_photo_path,note,purchased_at)
 VALUES(u.id,
  concat_ws(' · ',nullif(u.registration_plate,''),nullif(u.unit_code,''),nullif(concat_ws(' ',u.brand,u.model),'')),
  a,coalesce(prof.full_name,'Pengguna'),coalesce(prof.site_id,u.site_id),
  CASE WHEN v_fuel IN ('SOLAR','DEXLITE','PERTAMINA_DEX','PERTALITE','PERTAMAX') THEN v_fuel ELSE 'LAINNYA' END,
  round(v_liters,2),round(v_price,2),round(v_total,0),
  CASE WHEN u.meter_type IN ('KM','HM') THEN u.meter_type ELSE 'NONE' END,round(v_meter,1),
  round(v_lat,7),round(v_lng,7),nullif(p->>'gps_accuracy_m','')::integer,
  coalesce((p->>'location_manual')::boolean,false),left(coalesce(p->>'place_note',''),160),
  v_photo,v_mphoto,left(coalesce(p->>'note',''),500),v_at)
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
   latitude,longitude,location_manual,place_note,photo_path,meter_photo_path,note,purchased_at
  FROM hrb_fuel_v08.purchases WHERE driver_id=a
  ORDER BY purchased_at DESC LIMIT least(greatest(coalesce(p_limit,30),1),200)) x),'[]'::jsonb);
END;
$mine$;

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
   pu.latitude,pu.longitude,pu.gps_accuracy_m,pu.location_manual,pu.place_note,pu.photo_path,pu.meter_photo_path,pu.note,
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

NOTIFY pgrst,'reload schema';
COMMIT;
