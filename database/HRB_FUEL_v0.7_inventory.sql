-- HRB FUEL v0.7.0 | Fuel Inventory Management
-- Mencakup penerimaan solar, transfer tangki satu site, stock opname dua tahap dan rekonsiliasi.
-- PRASYARAT: v0.6.0, v0.6.1, v0.6.2. BACKUP sebelum memasang di produksi.
-- TIDAK mengubah saldo historis pada saat migrasi, hanya struktur/constraint/API.
BEGIN;
DO $check$
BEGIN
 IF to_regclass('hrb_fuel_v06.tank_balances') IS NULL
 OR to_regclass('hrb_fuel_v06.stock_ledger') IS NULL
 OR to_regprocedure('hrb_fuel_v05.actor()') IS NULL
 OR to_regprocedure('hrb_fuel_v05.has_role(uuid,text,uuid)') IS NULL THEN
  RAISE EXCEPTION 'Prasyarat stok HRB FUEL v0.6 belum terpasang';
 END IF;
END;
$check$;

CREATE SCHEMA IF NOT EXISTS hrb_fuel_v07;
REVOKE ALL ON SCHEMA hrb_fuel_v07 FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v07 TO authenticated;

CREATE TABLE IF NOT EXISTS hrb_fuel_v07.movements (
 id uuid PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('RECEIPT','TRANSFER','OPNAME')),
 source_tank_id uuid REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
 destination_tank_id uuid NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
 liters numeric(12,2) NOT NULL CHECK(liters>=0),
 reference_no text NOT NULL CHECK(length(reference_no) BETWEEN 3 AND 120),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT v07_movement_shape CHECK(
 (kind='RECEIPT' AND source_tank_id IS NULL AND liters>0) OR
 (kind='TRANSFER' AND source_tank_id IS NOT NULL AND
   source_tank_id<>destination_tank_id AND liters>0) OR
 (kind='OPNAME' AND source_tank_id IS NULL AND liters>=0)
 )
);
CREATE UNIQUE INDEX IF NOT EXISTS v07_receipt_reference_unique
 ON hrb_fuel_v07.movements(destination_tank_id,upper(reference_no))
 WHERE kind='RECEIPT';
CREATE INDEX IF NOT EXISTS v07_movements_date ON hrb_fuel_v07.movements(occurred_at DESC);

CREATE TABLE IF NOT EXISTS hrb_fuel_v07.stock_opnames (
 id uuid PRIMARY KEY,
 tank_id uuid NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
 recorded_liters numeric(12,2) NOT NULL CHECK(recorded_liters>=0),
 physical_liters numeric(12,2) NOT NULL CHECK(physical_liters>=0),
 baseline_ledger_id bigint NOT NULL CHECK(baseline_ledger_id>=0),
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 proposed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 proposed_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),
 decided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
 decided_at timestamptz,
 decision_note text,
 CONSTRAINT v07_decision_complete CHECK(
  (status='PENDING' AND decided_by IS NULL AND decided_at IS NULL) OR
  (status IN ('APPROVED','REJECTED') AND decided_by IS NOT NULL AND decided_at IS NOT NULL)
 )
);
CREATE UNIQUE INDEX IF NOT EXISTS v07_one_pending_opname_per_tank
 ON hrb_fuel_v07.stock_opnames(tank_id) WHERE status='PENDING';
CREATE INDEX IF NOT EXISTS v07_opname_time ON hrb_fuel_v07.stock_opnames(proposed_at DESC);

-- Kepala Logistik may establish per-tank opname frequency; every change is audited.
CREATE TABLE IF NOT EXISTS hrb_fuel_v07.opname_rules (
 tank_id uuid PRIMARY KEY REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
 interval_days integer NOT NULL CHECK(interval_days BETWEEN 1 AND 365),
 updated_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hrb_fuel_v07.opname_rule_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tank_id uuid NOT NULL REFERENCES public.fuel_tanks(id) ON DELETE RESTRICT,
 previous_days integer,
 updated_days integer NOT NULL CHECK(updated_days BETWEEN 1 AND 365),
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hrb_fuel_v07.opname_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE hrb_fuel_v07.opname_rule_audit ENABLE ROW LEVEL SECURITY;

ALTER TABLE hrb_fuel_v07.movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE hrb_fuel_v07.stock_opnames ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA hrb_fuel_v07 FROM PUBLIC,anon,authenticated;

-- Pertahankan integritas ledger v0.6, sambil memperbolehkan mutasi v0.7.
ALTER TABLE hrb_fuel_v06.stock_ledger
 ADD COLUMN IF NOT EXISTS inventory_id uuid
 REFERENCES hrb_fuel_v07.movements(id) ON DELETE RESTRICT;
ALTER TABLE hrb_fuel_v06.stock_ledger
 DROP CONSTRAINT IF EXISTS stock_ledger_action_check;
ALTER TABLE hrb_fuel_v06.stock_ledger
 DROP CONSTRAINT IF EXISTS ledger_action_delta;
ALTER TABLE hrb_fuel_v06.stock_ledger
 DROP CONSTRAINT IF EXISTS v07_ledger_action_allowed;
ALTER TABLE hrb_fuel_v06.stock_ledger
 DROP CONSTRAINT IF EXISTS v07_ledger_delta_valid;
ALTER TABLE hrb_fuel_v06.stock_ledger ADD CONSTRAINT v07_ledger_action_allowed
 CHECK (action IN ('OPENING','FILL','RECEIPT','TRANSFER_OUT','TRANSFER_IN','OPNAME'));
ALTER TABLE hrb_fuel_v06.stock_ledger ADD CONSTRAINT v07_ledger_delta_valid
 CHECK (
  (action='OPENING' AND request_id IS NULL AND inventory_id IS NULL AND delta_liters>=0) OR
  (action='FILL' AND request_id IS NOT NULL AND inventory_id IS NULL AND delta_liters<0) OR
  (action IN ('RECEIPT','TRANSFER_IN') AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters>0) OR
  (action IN ('TRANSFER_OUT') AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters<0) OR
  (action='OPNAME' AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters<>0)
 );
CREATE UNIQUE INDEX IF NOT EXISTS v07_ledger_unique_movement
 ON hrb_fuel_v06.stock_ledger(inventory_id,tank_id,action)
 WHERE inventory_id IS NOT NULL;

-- Helper authorization: every use checks live profile/role and site, never browser claims.
CREATE OR REPLACE FUNCTION hrb_fuel_v07.can_read_site(p_actor uuid,p_site uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $read_site$
 SELECT hrb_fuel_v05.has_role(p_actor,'APP_ADMIN')
 OR hrb_fuel_v05.has_role(p_actor,'CENTRAL_LOGISTICS_ADMIN')
 OR hrb_fuel_v05.has_role(p_actor,'HEAD_LOGISTICS')
 OR hrb_fuel_v05.has_role(p_actor,'SITE_LOGISTICS_ADMIN',p_site);
$read_site$;
CREATE OR REPLACE FUNCTION hrb_fuel_v07.can_post_site(p_actor uuid,p_site uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $post_site$
 SELECT hrb_fuel_v05.has_role(p_actor,'HEAD_LOGISTICS')
 OR hrb_fuel_v05.has_role(p_actor,'SITE_LOGISTICS_ADMIN',p_site);
$post_site$;

-- Any mismatch between recorded balance and complete ledger blocks posting.
-- Repairing ledger inconsistencies requires a separate audited incident workflow.
CREATE OR REPLACE FUNCTION hrb_fuel_v07.reconciled(p_tank uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $reconciled$
 SELECT EXISTS(
  SELECT 1 FROM hrb_fuel_v06.tank_balances b
  WHERE b.tank_id=p_tank AND b.available_liters=(
    SELECT coalesce(sum(l.delta_liters),0)
    FROM hrb_fuel_v06.stock_ledger l WHERE l.tank_id=p_tank
  )
 );
$reconciled$;

-- Read-only inventory snapshot, recent movement history, pending/completed opnames.
CREATE OR REPLACE FUNCTION hrb_fuel_v07.dashboard()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $dashboard$
DECLARE a uuid:=hrb_fuel_v05.actor(); tanks jsonb; movements jsonb; opnames jsonb;
BEGIN
 IF NOT (
  hrb_fuel_v05.has_role(a,'APP_ADMIN')
  OR hrb_fuel_v05.has_role(a,'CENTRAL_LOGISTICS_ADMIN')
  OR hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS')
  OR hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN')
 ) THEN
  RAISE EXCEPTION 'Akses inventaris hanya untuk petugas Logistik yang berwenang' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.site_name,x.station_name,x.tank_name),'[]'::jsonb)
 INTO tanks FROM (
 SELECT t.id,t.code AS tank_code,t.name AS tank_name,t.station_id,
   st.name AS station_name,st.site_id,si.name AS site_name,
   t.capacity_liters,t.minimum_stock_liters,
   rules.interval_days AS opname_interval_days,
   CASE WHEN rules.interval_days IS NOT NULL AND b.tank_id IS NOT NULL
     THEN COALESCE(last_opname.approved_at,b.opened_at)+make_interval(days=>rules.interval_days)
     ELSE NULL END AS next_opname_due,
   b.available_liters,b.tank_id IS NOT NULL AS initialized,
   coalesce(l.total_delta,0) AS ledger_total,
   CASE WHEN b.tank_id IS NULL THEN NULL ELSE b.available_liters-coalesce(l.total_delta,0) END AS reconciliation_diff,
   hrb_fuel_v07.can_post_site(a,st.site_id) AS can_post,
   (hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',st.site_id)) AS can_propose
 FROM public.fuel_tanks t
 JOIN public.fuel_stations st ON st.id=t.station_id
 JOIN public.sites si ON si.id=st.site_id
 LEFT JOIN hrb_fuel_v06.tank_balances b ON b.tank_id=t.id
 LEFT JOIN hrb_fuel_v07.opname_rules rules ON rules.tank_id=t.id
 LEFT JOIN LATERAL (
  SELECT max(o.decided_at) AS approved_at FROM hrb_fuel_v07.stock_opnames o
  WHERE o.tank_id=t.id AND o.status='APPROVED'
 ) last_opname ON true
 LEFT JOIN LATERAL (
  SELECT sum(s.delta_liters) AS total_delta
  FROM hrb_fuel_v06.stock_ledger s WHERE s.tank_id=t.id
 ) l ON true
 WHERE t.is_active AND st.is_active AND si.is_active
   AND hrb_fuel_v07.can_read_site(a,st.site_id)
 ) x;

 SELECT coalesce(jsonb_agg(to_jsonb(y) ORDER BY y.occurred_at DESC),'[]'::jsonb)
 INTO movements FROM (
 SELECT m.id,m.kind,m.source_tank_id,m.destination_tank_id,
  source_t.name AS source_tank_name,target_t.name AS destination_tank_name,
  m.liters,m.reference_no,m.note,m.occurred_at,
  actor.full_name AS actor_name
 FROM hrb_fuel_v07.movements m
 JOIN public.fuel_tanks target_t ON target_t.id=m.destination_tank_id
 JOIN public.fuel_stations st ON st.id=target_t.station_id
 LEFT JOIN public.fuel_tanks source_t ON source_t.id=m.source_tank_id
 LEFT JOIN public.profiles actor ON actor.id=m.actor_id
 WHERE hrb_fuel_v07.can_read_site(a,st.site_id)
 ORDER BY m.occurred_at DESC,m.id DESC LIMIT 100
 ) y;

 SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.proposed_at DESC),'[]'::jsonb)
 INTO opnames FROM (
 SELECT o.id,o.tank_id,t.name AS tank_name,st.name AS station_name,st.site_id,
  o.recorded_liters,o.physical_liters,o.reason,o.status,
  o.proposed_at,o.decided_at,o.decision_note,
  p.full_name AS proposed_by_name,d.full_name AS decided_by_name,
  hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS') AND o.proposed_by<>a AND o.status='PENDING' AS can_decide
 FROM hrb_fuel_v07.stock_opnames o
 JOIN public.fuel_tanks t ON t.id=o.tank_id
 JOIN public.fuel_stations st ON st.id=t.station_id
 LEFT JOIN public.profiles p ON p.id=o.proposed_by
 LEFT JOIN public.profiles d ON d.id=o.decided_by
 WHERE hrb_fuel_v07.can_read_site(a,st.site_id)
 ORDER BY o.proposed_at DESC,o.id DESC LIMIT 100
 ) z;
 RETURN jsonb_build_object('tanks',tanks,'movements',movements,'opnames',opnames);
END;
$dashboard$;

-- Penerimaan solar dari supplier. Referensi dokumen unik per tangki.
-- Perlu stok awal yang sudah disahkan oleh Kepala Logistik.
CREATE OR REPLACE FUNCTION hrb_fuel_v07.receive(
 p_id uuid,p_tank uuid,p_liters numeric,p_reference text,p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $receive$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 t public.fuel_tanks%ROWTYPE; station public.fuel_stations%ROWTYPE;
 balance numeric(12,2); next_balance numeric(12,2);
 ref_clean text:=trim(coalesce(p_reference,'')); note_clean text:=trim(coalesce(p_note,''));
 old hrb_fuel_v07.movements%ROWTYPE;
BEGIN
 IF p_id IS NULL OR p_tank IS NULL OR p_liters IS NULL OR
    p_liters<=0 OR p_liters<>round(p_liters,2) OR
    length(ref_clean) NOT BETWEEN 3 AND 120 OR length(note_clean)>500 THEN
   RAISE EXCEPTION 'Dokumen penerimaan atau jumlah liter tidak valid';
 END IF;
 SELECT * INTO t FROM public.fuel_tanks WHERE id=p_tank AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Tangki penerimaan tidak aktif'; END IF;
 SELECT * INTO station FROM public.fuel_stations
 WHERE id=t.station_id AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Stasiun tidak aktif'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sites WHERE id=station.site_id AND is_active) THEN
  RAISE EXCEPTION 'Site stasiun tidak aktif';
 END IF;
 IF NOT hrb_fuel_v07.can_post_site(a,station.site_id) THEN
   RAISE EXCEPTION 'Penerimaan hanya untuk Admin Logistik Site terkait atau Kepala Logistik' USING ERRCODE='42501';
 END IF;
 SELECT available_liters INTO balance
 FROM hrb_fuel_v06.tank_balances WHERE tank_id=p_tank FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Tetapkan saldo awal tangki terlebih dahulu'; END IF;
 IF NOT hrb_fuel_v07.reconciled(p_tank) THEN
  RAISE EXCEPTION 'Saldo tangki dan ledger tidak cocok. Transaksi diblokir sampai rekonsiliasi.';
 END IF;
 SELECT * INTO old FROM hrb_fuel_v07.movements WHERE id=p_id;
 IF FOUND THEN
   IF old.kind='RECEIPT' AND old.destination_tank_id=p_tank
       AND old.liters=p_liters AND old.reference_no=ref_clean
       AND old.note=note_clean AND old.actor_id=a THEN RETURN p_id; END IF;
   RAISE EXCEPTION 'ID transaksi sudah digunakan untuk data berbeda';
 END IF;
 next_balance:=balance+p_liters;
 IF next_balance>t.capacity_liters THEN
  RAISE EXCEPTION 'Penerimaan melebihi kapasitas tangki (% L)',t.capacity_liters;
 END IF;
 INSERT INTO hrb_fuel_v07.movements(id,kind,source_tank_id,destination_tank_id,liters,reference_no,note,actor_id)
 VALUES(p_id,'RECEIPT',NULL,p_tank,p_liters,ref_clean,note_clean,a);
 UPDATE hrb_fuel_v06.tank_balances SET available_liters=next_balance,updated_at=now()
 WHERE tank_id=p_tank;
 INSERT INTO hrb_fuel_v06.stock_ledger(tank_id,action,delta_liters,balance_after,actor_id,description,inventory_id)
 VALUES(p_tank,'RECEIPT',p_liters,next_balance,a,'Penerimaan '||ref_clean||': '||note_clean,p_id);
 RETURN p_id;
END;
$receive$;

-- Transfer antar tangki pada site yang sama, atomik dengan dua entri ledger.
CREATE OR REPLACE FUNCTION hrb_fuel_v07.transfer(
 p_id uuid,p_source uuid,p_destination uuid,p_liters numeric,p_reference text,p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $transfer$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 source_t public.fuel_tanks%ROWTYPE; dest_t public.fuel_tanks%ROWTYPE;
 source_site uuid; destination_site uuid;
 original_source numeric(12,2); original_destination numeric(12,2);
 old hrb_fuel_v07.movements%ROWTYPE;
 ref_clean text:=trim(coalesce(p_reference,''));note_clean text:=trim(coalesce(p_note,''));
BEGIN
 IF p_id IS NULL OR p_source IS NULL OR p_destination IS NULL OR p_source=p_destination OR
  p_liters IS NULL OR p_liters<=0 OR p_liters<>round(p_liters,2)
  OR length(ref_clean) NOT BETWEEN 3 AND 120 OR length(note_clean)>500 THEN
  RAISE EXCEPTION 'Data transfer tangki tidak valid';
 END IF;
 SELECT * INTO source_t FROM public.fuel_tanks WHERE id=p_source AND is_active;
 SELECT * INTO dest_t FROM public.fuel_tanks WHERE id=p_destination AND is_active;
 IF source_t.id IS NULL OR dest_t.id IS NULL THEN RAISE EXCEPTION 'Kedua tangki harus aktif'; END IF;
 SELECT st.site_id INTO source_site FROM public.fuel_stations st
 JOIN public.sites si ON si.id=st.site_id AND si.is_active
 WHERE st.id=source_t.station_id AND st.is_active;
 SELECT st.site_id INTO destination_site FROM public.fuel_stations st
 JOIN public.sites si ON si.id=st.site_id AND si.is_active
 WHERE st.id=dest_t.station_id AND st.is_active;
 IF source_site IS NULL OR destination_site IS NULL OR source_site<>destination_site THEN
  RAISE EXCEPTION 'Transfer v0.7 hanya diperbolehkan antar tangki di site yang sama';
 END IF;
 IF NOT hrb_fuel_v07.can_post_site(a,source_site) THEN
  RAISE EXCEPTION 'Tidak berwenang melakukan transfer tangki site ini' USING ERRCODE='42501';
 END IF;
 -- Lock balances in canonical tank ID order to avoid deadlocks across transfers.
 PERFORM 1 FROM hrb_fuel_v06.tank_balances
 WHERE tank_id IN (p_source,p_destination) ORDER BY tank_id FOR UPDATE;
 SELECT available_liters INTO original_source FROM hrb_fuel_v06.tank_balances WHERE tank_id=p_source;
 SELECT available_liters INTO original_destination FROM hrb_fuel_v06.tank_balances WHERE tank_id=p_destination;
 IF original_source IS NULL OR original_destination IS NULL THEN
  RAISE EXCEPTION 'Saldo awal kedua tangki harus sudah diverifikasi';
 END IF;
 IF NOT hrb_fuel_v07.reconciled(p_source) OR NOT hrb_fuel_v07.reconciled(p_destination) THEN
   RAISE EXCEPTION 'Saldo salah satu tangki tidak cocok dengan ledger. Transfer diblokir.';
 END IF;
 SELECT * INTO old FROM hrb_fuel_v07.movements WHERE id=p_id;
 IF FOUND THEN
  IF old.kind='TRANSFER' AND old.source_tank_id=p_source
    AND old.destination_tank_id=p_destination AND old.liters=p_liters
    AND old.reference_no=ref_clean AND old.note=note_clean
    AND old.actor_id=a THEN RETURN p_id; END IF;
  RAISE EXCEPTION 'ID transfer sudah digunakan untuk data berbeda';
 END IF;
 IF original_source<p_liters THEN RAISE EXCEPTION 'Stok tangki asal tidak cukup'; END IF;
 IF original_destination+p_liters>dest_t.capacity_liters THEN
  RAISE EXCEPTION 'Transfer melebihi kapasitas tangki tujuan';
 END IF;
 INSERT INTO hrb_fuel_v07.movements(id,kind,source_tank_id,destination_tank_id,liters,reference_no,note,actor_id)
 VALUES(p_id,'TRANSFER',p_source,p_destination,p_liters,ref_clean,note_clean,a);
 UPDATE hrb_fuel_v06.tank_balances SET available_liters=original_source-p_liters,updated_at=now() WHERE tank_id=p_source;
 UPDATE hrb_fuel_v06.tank_balances SET available_liters=original_destination+p_liters,updated_at=now() WHERE tank_id=p_destination;
 INSERT INTO hrb_fuel_v06.stock_ledger(tank_id,action,delta_liters,balance_after,actor_id,description,inventory_id)
 VALUES(p_source,'TRANSFER_OUT',-p_liters,original_source-p_liters,a,'Transfer keluar '||ref_clean,p_id),
       (p_destination,'TRANSFER_IN',p_liters,original_destination+p_liters,a,'Transfer masuk '||ref_clean,p_id);
 RETURN p_id;
END;
$transfer$;

-- Admin Logistik Site mengusulkan opname. Tidak mengubah saldo sebelum disetujui.
CREATE OR REPLACE FUNCTION hrb_fuel_v07.propose_opname(
 p_id uuid,p_tank uuid,p_physical numeric,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $propose_opname$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 t public.fuel_tanks%ROWTYPE;site_id uuid;current_stock numeric(12,2);
 cursor_id bigint;clean_reason text:=trim(coalesce(p_reason,''));
 old hrb_fuel_v07.stock_opnames%ROWTYPE;
BEGIN
 IF p_id IS NULL OR p_tank IS NULL OR p_physical IS NULL OR
  p_physical<0 OR p_physical<>round(p_physical,2) OR
  length(clean_reason) NOT BETWEEN 5 AND 500 THEN
  RAISE EXCEPTION 'Jumlah fisik atau alasan opname tidak valid';
 END IF;
 SELECT * INTO t FROM public.fuel_tanks WHERE id=p_tank AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Tangki opname tidak aktif'; END IF;
 SELECT st.site_id INTO site_id FROM public.fuel_stations st
 JOIN public.sites si ON si.id=st.site_id AND si.is_active
 WHERE st.id=t.station_id AND st.is_active;
 IF site_id IS NULL THEN RAISE EXCEPTION 'Site tangki tidak aktif'; END IF;
 IF NOT hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',site_id) THEN
  RAISE EXCEPTION 'Hanya Admin Logistik Site terkait yang boleh mengusulkan stock opname' USING ERRCODE='42501';
 END IF;
 IF p_physical>t.capacity_liters THEN RAISE EXCEPTION 'Jumlah fisik melebihi kapasitas tangki'; END IF;
 SELECT available_liters INTO current_stock FROM hrb_fuel_v06.tank_balances WHERE tank_id=p_tank FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Saldo awal tangki belum tersedia'; END IF;
 IF NOT hrb_fuel_v07.reconciled(p_tank) THEN
  RAISE EXCEPTION 'Saldo tangki dan ledger tidak cocok. Opname baru diblokir sampai investigasi.';
 END IF;
 SELECT * INTO old FROM hrb_fuel_v07.stock_opnames WHERE id=p_id;
 IF FOUND THEN
  IF old.tank_id=p_tank AND old.physical_liters=p_physical
    AND old.reason=clean_reason AND old.proposed_by=a THEN RETURN p_id; END IF;
  RAISE EXCEPTION 'ID opname sudah pernah digunakan untuk data berbeda';
 END IF;
 SELECT coalesce(max(l.id),0) INTO cursor_id FROM hrb_fuel_v06.stock_ledger l WHERE l.tank_id=p_tank;
 INSERT INTO hrb_fuel_v07.stock_opnames(
 id,tank_id,recorded_liters,physical_liters,baseline_ledger_id,reason,proposed_by
 ) VALUES(p_id,p_tank,current_stock,p_physical,cursor_id,clean_reason,a);
 RETURN p_id;
END;
$propose_opname$;

-- Kepala Logistik memberikan keputusan. Ledger/stock updated ONLY if approved.
-- Reject stale counts if any stock movement occurred after physical count proposal.
CREATE OR REPLACE FUNCTION hrb_fuel_v07.decide_opname(
 p_id uuid,p_approve boolean,p_note text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $decide_opname$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 o hrb_fuel_v07.stock_opnames%ROWTYPE;
 balance numeric(12,2);latest_id bigint;adjustment numeric(12,2);
 clean_note text:=trim(coalesce(p_note,''));
BEGIN
 IF NOT hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS') THEN
  RAISE EXCEPTION 'Hanya Kepala Logistik dapat memutuskan stock opname' USING ERRCODE='42501';
 END IF;
 IF p_id IS NULL OR p_approve IS NULL OR length(clean_note)>500 OR
  (NOT p_approve AND length(clean_note)<5) THEN RAISE EXCEPTION 'Keputusan dan catatan tidak valid'; END IF;
 SELECT * INTO o FROM hrb_fuel_v07.stock_opnames WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pengajuan stock opname tidak ditemukan'; END IF;
 IF o.proposed_by=a THEN RAISE EXCEPTION 'Pengusul tidak boleh menyetujui stock opname sendiri' USING ERRCODE='42501'; END IF;
 IF o.status<>'PENDING' THEN
  IF (o.status='APPROVED')=p_approve AND o.decided_by=a AND
    coalesce(o.decision_note,'')=clean_note THEN RETURN true; END IF;
  RAISE EXCEPTION 'Stock opname sudah diputuskan';
 END IF;
 IF NOT p_approve THEN
  UPDATE hrb_fuel_v07.stock_opnames SET status='REJECTED',decided_by=a,
   decided_at=now(),decision_note=clean_note WHERE id=p_id;
  RETURN true;
 END IF;
 -- Lock balance, then compare to the precise ledger cursor at proposal time.
 SELECT available_liters INTO balance FROM hrb_fuel_v06.tank_balances WHERE tank_id=o.tank_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Saldo tangki sudah tidak tersedia'; END IF;
 IF NOT hrb_fuel_v07.reconciled(o.tank_id) THEN
  RAISE EXCEPTION 'Saldo tangki tidak cocok dengan ledger. Persetujuan diblokir.';
 END IF;
 SELECT coalesce(max(id),0) INTO latest_id FROM hrb_fuel_v06.stock_ledger WHERE tank_id=o.tank_id;
 IF latest_id<>o.baseline_ledger_id OR balance<>o.recorded_liters THEN
  RAISE EXCEPTION 'Stok berubah setelah usulan opname. Tolak dan lakukan hitung ulang.';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.fuel_tanks t
 JOIN public.fuel_stations st ON st.id=t.station_id
 JOIN public.sites si ON si.id=st.site_id
 WHERE t.id=o.tank_id AND t.is_active AND st.is_active AND si.is_active
   AND o.physical_liters<=t.capacity_liters) THEN
  RAISE EXCEPTION 'Tangki/site tidak aktif atau kapasitas berubah';
 END IF;
 adjustment:=o.physical_liters-balance;
 INSERT INTO hrb_fuel_v07.movements(
 id,kind,source_tank_id,destination_tank_id,liters,reference_no,note,actor_id
 ) VALUES(p_id,'OPNAME',NULL,o.tank_id,abs(adjustment),
  'OPNAME-'||upper(left(replace(p_id::text,'-',''),20)),left(o.reason||' | Keputusan: '||clean_note,500),a);
 IF adjustment<>0 THEN
  UPDATE hrb_fuel_v06.tank_balances SET available_liters=o.physical_liters,updated_at=now()
  WHERE tank_id=o.tank_id;
  INSERT INTO hrb_fuel_v06.stock_ledger(
   tank_id,action,delta_liters,balance_after,actor_id,description,inventory_id
  ) VALUES(o.tank_id,'OPNAME',adjustment,o.physical_liters,a,
    'Penyesuaian stock opname disetujui: '||o.reason,p_id);
 END IF;
 UPDATE hrb_fuel_v07.stock_opnames SET status='APPROVED',decided_by=a,
  decided_at=now(),decision_note=clean_note WHERE id=p_id;
 RETURN true;
END;
$decide_opname$;

-- Jadwal stock opname ditetapkan Kepala Logistik, tanpa mengubah saldo tangki.
CREATE OR REPLACE FUNCTION hrb_fuel_v07.set_opname_interval(p_tank uuid,p_days integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $set_interval$
DECLARE
 a uuid:=hrb_fuel_v05.actor();
 old_days integer;
BEGIN
 IF NOT hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS') THEN
  RAISE EXCEPTION 'Hanya Kepala Logistik dapat menetapkan frekuensi stock opname' USING ERRCODE='42501';
 END IF;
 IF p_tank IS NULL OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 365 THEN
  RAISE EXCEPTION 'Frekuensi stock opname harus 1 sampai 365 hari';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.fuel_tanks t
  JOIN public.fuel_stations st ON st.id=t.station_id
  JOIN public.sites si ON si.id=st.site_id
  WHERE t.id=p_tank AND t.is_active AND st.is_active AND si.is_active) THEN
  RAISE EXCEPTION 'Tangki/site tidak aktif';
 END IF;
 SELECT interval_days INTO old_days FROM hrb_fuel_v07.opname_rules WHERE tank_id=p_tank FOR UPDATE;
 IF old_days IS NOT DISTINCT FROM p_days THEN RETURN true; END IF;
 INSERT INTO hrb_fuel_v07.opname_rules(tank_id,interval_days,updated_by,updated_at)
 VALUES(p_tank,p_days,a,now()) ON CONFLICT (tank_id) DO UPDATE
 SET interval_days=EXCLUDED.interval_days,updated_by=a,updated_at=now();
 INSERT INTO hrb_fuel_v07.opname_rule_audit(tank_id,previous_days,updated_days,actor_id)
 VALUES(p_tank,old_days,p_days,a);
 RETURN true;
END;
$set_interval$;

-- Internal functions use a privileged owner; caller identity comes from auth.uid().
-- Never grant any direct table write to authenticated or the public.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hrb_fuel_v07 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
 hrb_fuel_v07.dashboard(),
 hrb_fuel_v07.receive(uuid,uuid,numeric,text,text),
 hrb_fuel_v07.transfer(uuid,uuid,uuid,numeric,text,text),
 hrb_fuel_v07.propose_opname(uuid,uuid,numeric,text),
 hrb_fuel_v07.decide_opname(uuid,boolean,text),
 hrb_fuel_v07.set_opname_interval(uuid,integer)
 TO authenticated;

CREATE OR REPLACE FUNCTION public.hrb_v07_inventory()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $dash_wrap$
 SELECT hrb_fuel_v07.dashboard();
$dash_wrap$;
CREATE OR REPLACE FUNCTION public.hrb_v07_receive(
 p_id uuid,p_tank uuid,p_liters numeric,p_reference text,p_note text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $receive_wrap$
 SELECT hrb_fuel_v07.receive(p_id,p_tank,p_liters,p_reference,p_note);
$receive_wrap$;
CREATE OR REPLACE FUNCTION public.hrb_v07_transfer(
 p_id uuid,p_source uuid,p_destination uuid,p_liters numeric,p_reference text,p_note text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $transfer_wrap$
 SELECT hrb_fuel_v07.transfer(p_id,p_source,p_destination,p_liters,p_reference,p_note);
$transfer_wrap$;
CREATE OR REPLACE FUNCTION public.hrb_v07_opname_propose(
 p_id uuid,p_tank uuid,p_physical numeric,p_reason text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $propose_wrap$
 SELECT hrb_fuel_v07.propose_opname(p_id,p_tank,p_physical,p_reason);
$propose_wrap$;
CREATE OR REPLACE FUNCTION public.hrb_v07_opname_decide(
 p_id uuid,p_approve boolean,p_note text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $decide_wrap$
 SELECT hrb_fuel_v07.decide_opname(p_id,p_approve,p_note);
$decide_wrap$;

CREATE OR REPLACE FUNCTION public.hrb_v07_set_opname_interval(p_tank uuid,p_days integer)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $interval_wrap$
 SELECT hrb_fuel_v07.set_opname_interval(p_tank,p_days);
$interval_wrap$;

REVOKE ALL ON FUNCTION
 public.hrb_v07_inventory(),
 public.hrb_v07_receive(uuid,uuid,numeric,text,text),
 public.hrb_v07_transfer(uuid,uuid,uuid,numeric,text,text),
 public.hrb_v07_opname_propose(uuid,uuid,numeric,text),
 public.hrb_v07_opname_decide(uuid,boolean,text),
 public.hrb_v07_set_opname_interval(uuid,integer)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
 public.hrb_v07_inventory(),
 public.hrb_v07_receive(uuid,uuid,numeric,text,text),
 public.hrb_v07_transfer(uuid,uuid,uuid,numeric,text,text),
 public.hrb_v07_opname_propose(uuid,uuid,numeric,text),
 public.hrb_v07_opname_decide(uuid,boolean,text),
 public.hrb_v07_set_opname_interval(uuid,integer)
 TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

-- Struktur siap? Ini tidak mengonfirmasi saldo ataupun uji transaksi.
SELECT
 to_regclass('hrb_fuel_v07.movements') IS NOT NULL AS mutasi_tersedia,
 to_regclass('hrb_fuel_v07.stock_opnames') IS NOT NULL AS opname_tersedia,
 has_function_privilege('authenticated','public.hrb_v07_inventory()','EXECUTE') AS pengguna_login_bisa_melihat,
 NOT has_function_privilege('anon','public.hrb_v07_receive(uuid,uuid,numeric,text,text)','EXECUTE') AS tamu_diblokir;
