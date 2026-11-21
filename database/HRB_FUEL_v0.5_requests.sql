-- HRB FUEL v0.5: pengajuan dan approval (tanpa mutasi stok).
-- Prasyarat: v0.4.2 archive + pemetaan atasan + tanda tangan v0.4.
-- Jalankan seluruh skrip hanya di project HRB Fuel. Tidak ada perubahan data lama.
BEGIN;
-- Fail cleanly if prerequisite archive/signature migrations are missing.
DO $hrb_preflight$
BEGIN
 IF to_regclass('public.hrb_signature_versions') IS NULL OR to_regclass('public.hrb_approval_assignments') IS NULL OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles' AND column_name='archived_at') OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='units' AND column_name='archived_at') THEN RAISE EXCEPTION 'Pasang SQL v0.4 dan v0.4.2 terlebih dahulu'; END IF;
END;
$hrb_preflight$;
CREATE SCHEMA IF NOT EXISTS hrb_fuel_v05;
REVOKE ALL ON SCHEMA hrb_fuel_v05 FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v05 TO authenticated;
CREATE TABLE IF NOT EXISTS hrb_fuel_v05.requests (
 id uuid PRIMARY KEY, requester_id uuid NOT NULL REFERENCES public.profiles(id),
 unit_id uuid NOT NULL REFERENCES public.units(id),
 owner_site_id uuid NOT NULL REFERENCES public.sites(id),
 department_id uuid NOT NULL REFERENCES public.departments(id),
 station_id uuid NOT NULL REFERENCES public.fuel_stations(id),
 filling_site_id uuid NOT NULL REFERENCES public.sites(id),
 unit_label text NOT NULL, station_label text NOT NULL,
 requester_name text NOT NULL, purpose text NOT NULL,
 requested_liters numeric(12,2) NOT NULL CHECK(requested_liters>0),
 current_liters numeric(12,2) NOT NULL CHECK(current_liters>0),
 status text NOT NULL DEFAULT 'DEPT' CHECK(status IN ('DEPT','SITE','HEAD','APPROVED','REJECTED')),
 revision int NOT NULL DEFAULT 1 CHECK(revision>0),
 version int NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 approved_at timestamptz, expires_at timestamptz,
 CHECK ((status='APPROVED')=(approved_at IS NOT NULL AND expires_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS hrb_fuel_v05.events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request_id uuid NOT NULL REFERENCES hrb_fuel_v05.requests(id),
 actor_id uuid NOT NULL REFERENCES public.profiles(id),
 actor_name text NOT NULL, stage text NOT NULL, action text NOT NULL,
 revision int NOT NULL, liters numeric(12,2) NOT NULL,
 note text NOT NULL, signature_id uuid REFERENCES public.hrb_signature_versions(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hrb_fuel_v05.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE hrb_fuel_v05.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA hrb_fuel_v05 FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS hrb_v05_requests_owner ON hrb_fuel_v05.requests(owner_site_id,department_id);
CREATE INDEX IF NOT EXISTS hrb_v05_requests_filling ON hrb_fuel_v05.requests(filling_site_id);
CREATE INDEX IF NOT EXISTS hrb_v05_requests_requester ON hrb_fuel_v05.requests(requester_id,created_at DESC);
CREATE INDEX IF NOT EXISTS hrb_v05_events_request ON hrb_fuel_v05.events(request_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS hrb_v05_one_open_unit ON hrb_fuel_v05.requests(unit_id) WHERE status IN ('DEPT','SITE','HEAD');

CREATE OR REPLACE FUNCTION hrb_fuel_v05.actor()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();
BEGIN
 IF a IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=a AND p.is_active AND p.archived_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=a AND r.is_active)
 THEN RAISE EXCEPTION 'Akun aktif diperlukan' USING ERRCODE='42501'; END IF;
 RETURN a;
END $$;
CREATE OR REPLACE FUNCTION hrb_fuel_v05.has_role(a uuid,c text,s uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.user_roles r JOIN public.profiles p ON p.id=r.user_id
 WHERE r.user_id=a AND r.role_code::text=c AND r.is_active AND p.is_active AND p.archived_at IS NULL
 AND (s IS NULL OR r.site_id=s))
$$;
CREATE OR REPLACE FUNCTION hrb_fuel_v05.is_dept(a uuid,s uuid,d uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT hrb_fuel_v05.has_role(a,'DEPARTMENT_APPROVER') AND EXISTS(
 SELECT 1 FROM public.hrb_approval_assignments m WHERE m.site_id=s AND m.department_id=d AND m.approver_id=a AND m.is_active)
$$;
CREATE OR REPLACE FUNCTION hrb_fuel_v05.can_act(a uuid,r hrb_fuel_v05.requests)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT a<>r.requester_id AND CASE r.status
 WHEN 'DEPT' THEN hrb_fuel_v05.is_dept(a,r.owner_site_id,r.department_id)
 WHEN 'SITE' THEN hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',r.filling_site_id)
 WHEN 'HEAD' THEN hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS')
 ELSE false END
$$;
CREATE OR REPLACE FUNCTION hrb_fuel_v05.submit(p_id uuid,p_unit uuid,p_station uuid,p_liters numeric,p_purpose text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=hrb_fuel_v05.actor(); u public.units%ROWTYPE; st public.fuel_stations%ROWTYPE; nm text;
BEGIN
 IF NOT hrb_fuel_v05.has_role(a,'DRIVER_OPERATOR') THEN RAISE EXCEPTION 'Hanya Driver / Operator dapat mengajukan' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_liters IS NULL OR NOT(p_liters>0 AND p_liters<=100000 AND p_liters=round(p_liters,2))
 OR p_purpose IS NULL OR length(trim(p_purpose)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Liter atau keperluan tidak valid'; END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v05.requests r WHERE r.id=p_id AND r.requester_id=a AND r.unit_id=p_unit AND r.station_id=p_station AND r.requested_liters=p_liters AND r.purpose=trim(p_purpose)) THEN RETURN p_id; END IF;
 SELECT * INTO u FROM public.units WHERE id=p_unit AND is_active AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unit tidak aktif atau tidak ditemukan'; END IF;
 SELECT * INTO st FROM public.fuel_stations WHERE id=p_station AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Stasiun tidak aktif atau tidak ditemukan'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.site_departments sd JOIN public.sites s ON s.id=sd.site_id JOIN public.departments d ON d.id=sd.department_id WHERE sd.site_id=u.site_id AND sd.department_id=u.department_id AND sd.is_active AND s.is_active AND d.is_active)
 OR NOT EXISTS(SELECT 1 FROM public.sites s WHERE s.id=st.site_id AND s.is_active) THEN RAISE EXCEPTION 'Site atau departemen tidak aktif'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.hrb_approval_assignments m WHERE m.site_id=u.site_id AND m.department_id=u.department_id AND m.is_active AND m.approver_id<>a AND hrb_fuel_v05.has_role(m.approver_id,'DEPARTMENT_APPROVER')) THEN RAISE EXCEPTION 'Belum ada atasan aktif untuk departemen pemilik unit'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.role_code='SITE_LOGISTICS_ADMIN' AND r.site_id=st.site_id AND r.user_id<>a AND hrb_fuel_v05.has_role(r.user_id,'SITE_LOGISTICS_ADMIN',st.site_id)) THEN RAISE EXCEPTION 'Belum ada Admin Logistik Site pengisian yang aktif'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.role_code='HEAD_LOGISTICS' AND r.user_id<>a AND hrb_fuel_v05.has_role(r.user_id,'HEAD_LOGISTICS')) THEN RAISE EXCEPTION 'Belum ada Kepala Logistik aktif'; END IF;
 SELECT full_name INTO nm FROM public.profiles WHERE id=a;
 INSERT INTO hrb_fuel_v05.requests(id,requester_id,unit_id,owner_site_id,department_id,station_id,filling_site_id,unit_label,station_label,requester_name,purpose,requested_liters,current_liters)
 VALUES(p_id,a,u.id,u.site_id,u.department_id,st.id,st.site_id,u.unit_code||' / '||coalesce(u.registration_plate,''),st.name,nm,trim(p_purpose),p_liters,p_liters);
 INSERT INTO hrb_fuel_v05.events(request_id,actor_id,actor_name,stage,action,revision,liters,note) VALUES(p_id,a,nm,'REQUEST','SUBMIT',1,p_liters,trim(p_purpose));
 RETURN p_id;
END $$;
CREATE OR REPLACE FUNCTION hrb_fuel_v05.decide(p_id uuid,p_version int,p_action text,p_liters numeric,p_note text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=hrb_fuel_v05.actor(); r hrb_fuel_v05.requests%ROWTYPE; nm text; sig uuid; n text:=trim(coalesce(p_note,'')); next_status text; new_liters numeric; new_rev int;
BEGIN
 SELECT * INTO r FROM hrb_fuel_v05.requests WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR NOT hrb_fuel_v05.can_act(a,r) THEN RAISE EXCEPTION 'Tidak memiliki kewenangan pada tahapan ini' USING ERRCODE='42501'; END IF;
 IF p_version IS DISTINCT FROM r.version THEN RAISE EXCEPTION 'Data berubah. Muat ulang sebelum menyetujui.'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('APPROVE','REJECT','CORRECT') OR length(n)>500 THEN RAISE EXCEPTION 'Aksi atau catatan tidak valid'; END IF;
 IF p_action<>'APPROVE' AND length(n)<3 THEN RAISE EXCEPTION 'Alasan wajib diisi'; END IF;
 IF p_action<>'REJECT' AND (NOT EXISTS(SELECT 1 FROM public.units u WHERE u.id=r.unit_id AND u.is_active AND u.archived_at IS NULL AND u.site_id=r.owner_site_id AND u.department_id=r.department_id)
 OR NOT EXISTS(SELECT 1 FROM public.fuel_stations s WHERE s.id=r.station_id AND s.is_active AND s.site_id=r.filling_site_id)
 OR NOT EXISTS(SELECT 1 FROM public.site_departments sd JOIN public.sites s ON s.id=sd.site_id JOIN public.departments d ON d.id=sd.department_id WHERE sd.site_id=r.owner_site_id AND sd.department_id=r.department_id AND sd.is_active AND s.is_active AND d.is_active)
 OR NOT EXISTS(SELECT 1 FROM public.sites WHERE id=r.filling_site_id AND is_active)) THEN RAISE EXCEPTION 'Master unit/site berubah atau nonaktif. Tolak dan ajukan ulang.'; END IF;
 new_liters:=r.current_liters; new_rev:=r.revision;
 IF p_action='CORRECT' THEN
   IF r.status<>'SITE' OR p_liters IS NULL OR NOT(p_liters>0 AND p_liters<=100000 AND p_liters=round(p_liters,2)) OR p_liters=r.current_liters THEN RAISE EXCEPTION 'Koreksi liter tidak valid'; END IF;
   next_status:='DEPT';new_liters:=p_liters;new_rev:=r.revision+1;
 ELSIF p_action='REJECT' THEN next_status:='REJECTED';
 ELSE
   -- Satu orang tidak boleh mengisi dua tahapan persetujuan pada revisi yang sama.
   IF EXISTS(SELECT 1 FROM hrb_fuel_v05.events e WHERE e.request_id=r.id AND e.revision=r.revision AND e.action='APPROVE' AND e.actor_id=a) THEN RAISE EXCEPTION 'Tahapan berbeda wajib disetujui orang berbeda'; END IF;
   SELECT id INTO sig FROM public.hrb_signature_versions WHERE user_id=a ORDER BY created_at DESC,id DESC LIMIT 1;
   IF sig IS NULL THEN RAISE EXCEPTION 'Unggah tanda tangan Anda terlebih dahulu'; END IF;
   next_status:=CASE r.status WHEN 'DEPT' THEN 'SITE' WHEN 'SITE' THEN 'HEAD' WHEN 'HEAD' THEN 'APPROVED' END;
 END IF;
 SELECT full_name INTO nm FROM public.profiles WHERE id=a;
 INSERT INTO hrb_fuel_v05.events(request_id,actor_id,actor_name,stage,action,revision,liters,note,signature_id)
 VALUES(r.id,a,nm,r.status,p_action,new_rev,new_liters,n,sig);
 UPDATE hrb_fuel_v05.requests SET status=next_status,current_liters=new_liters,revision=new_rev,version=r.version+1,updated_at=now(),
 approved_at=CASE WHEN next_status='APPROVED' THEN now() END,
 expires_at=CASE WHEN next_status='APPROVED' THEN now()+interval '24 hours' END WHERE id=r.id;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION hrb_fuel_v05.list_requests(p_offset int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=hrb_fuel_v05.actor(); output jsonb;
BEGIN
 IF p_offset IS NULL OR p_offset<0 OR p_offset>100000 THEN RAISE EXCEPTION 'Halaman tidak valid'; END IF;
 SELECT coalesce(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb) INTO output FROM (
 SELECT r.created_at,r.id,to_jsonb(r)||jsonb_build_object('can_act',hrb_fuel_v05.can_act(a,r),
 'events',(SELECT coalesce(jsonb_agg(jsonb_build_object('actor',e.actor_name,'stage',e.stage,'action',e.action,'revision',e.revision,'liters',e.liters,'note',e.note,'created_at',e.created_at) ORDER BY e.id),'[]'::jsonb) FROM hrb_fuel_v05.events e WHERE e.request_id=r.id)) item
 FROM hrb_fuel_v05.requests r WHERE r.requester_id=a OR hrb_fuel_v05.has_role(a,'APP_ADMIN') OR hrb_fuel_v05.has_role(a,'CENTRAL_LOGISTICS_ADMIN')
 OR hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS') OR hrb_fuel_v05.is_dept(a,r.owner_site_id,r.department_id)
 OR hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',r.filling_site_id)
 ORDER BY r.created_at DESC,r.id DESC LIMIT 50 OFFSET p_offset
 ) q;
 RETURN output;
END $$;
-- Internal schema is not exposed via PostgREST. Public wrappers use invoker rights.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hrb_fuel_v05 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hrb_fuel_v05.submit(uuid,uuid,uuid,numeric,text),hrb_fuel_v05.decide(uuid,int,text,numeric,text),hrb_fuel_v05.list_requests(int) TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_v05_submit(p_id uuid,p_unit uuid,p_station uuid,p_liters numeric,p_purpose text) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT hrb_fuel_v05.submit(p_id,p_unit,p_station,p_liters,p_purpose)$$;
CREATE OR REPLACE FUNCTION public.hrb_v05_decide(p_id uuid,p_version int,p_action text,p_liters numeric,p_note text) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT hrb_fuel_v05.decide(p_id,p_version,p_action,p_liters,p_note)$$;
CREATE OR REPLACE FUNCTION public.hrb_v05_list(p_offset int) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT hrb_fuel_v05.list_requests(p_offset)$$;
REVOKE ALL ON FUNCTION public.hrb_v05_submit(uuid,uuid,uuid,numeric,text),public.hrb_v05_decide(uuid,int,text,numeric,text),public.hrb_v05_list(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_v05_submit(uuid,uuid,uuid,numeric,text),public.hrb_v05_decide(uuid,int,text,numeric,text),public.hrb_v05_list(int) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT 'v0.5 installed' AS result, has_function_privilege('authenticated','public.hrb_v05_submit(uuid,uuid,uuid,numeric,text)','EXECUTE') AS authenticated_allowed, NOT has_function_privilege('anon','public.hrb_v05_submit(uuid,uuid,uuid,numeric,text)','EXECUTE') AS anonymous_blocked;
