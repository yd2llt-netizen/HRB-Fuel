-- HRB FUEL v0.7.3.1 | Reversal aman transaksi penerimaan dan transfer.
-- PENTING: backup, uji staging, review integritas, kemudian jalankan di production.
-- SQL ini tidak otomatis membatalkan transaksi apa pun.
-- Reversal hanya untuk RECEIPT dan TRANSFER; bukan FILL, saldo awal, atau opname.
BEGIN;
DO $preflight$
BEGIN
 IF to_regclass('hrb_fuel_v07.movements') IS NULL
 OR to_regclass('hrb_fuel_v06.stock_ledger') IS NULL
 OR to_regclass('hrb_fuel_v06.tank_balances') IS NULL
 OR to_regclass('hrb_fuel_v07.stock_opnames') IS NULL
 OR to_regprocedure('hrb_fuel_v073.stock_report(uuid,uuid,date,date,text,integer,integer)') IS NULL
 OR to_regprocedure('hrb_fuel_v07.can_post_site(uuid,uuid)') IS NULL
 OR to_regprocedure('hrb_fuel_v07.reconciled(uuid)') IS NULL
 THEN RAISE EXCEPTION 'Pasang HRB FUEL v0.7.3 dan v0.7 inventory dahulu'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM pg_catalog.pg_constraint
  WHERE conrelid='hrb_fuel_v06.stock_ledger'::regclass
    AND conname='v07_ledger_action_allowed'
 ) OR NOT EXISTS(
  SELECT 1 FROM pg_catalog.pg_constraint
  WHERE conrelid='hrb_fuel_v06.stock_ledger'::regclass
    AND conname='v07_ledger_delta_valid'
 ) THEN RAISE EXCEPTION 'Constraint ledger tidak sesuai baseline v0.7; migrasi dibatalkan'; END IF;
END;
$preflight$;

CREATE SCHEMA IF NOT EXISTS hrb_fuel_v0731;
REVOKE ALL ON SCHEMA hrb_fuel_v0731 FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v0731 TO authenticated;

CREATE TABLE IF NOT EXISTS hrb_fuel_v0731.reversals(
 movement_id uuid PRIMARY KEY REFERENCES hrb_fuel_v07.movements(id) ON DELETE RESTRICT,
 original_kind text NOT NULL CHECK(original_kind IN ('RECEIPT','TRANSFER')),
 original_liters numeric(12,2) NOT NULL CHECK(original_liters>0),
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hrb_fuel_v0731.reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hrb_fuel_v0731.reversals FROM PUBLIC,anon,authenticated;

-- Perlu tipe ledger eksplisit agar reversal terlihat sebagai transaksi tersendiri.
-- Semua constraint lama selain dua yang dikenali tetap dipertahankan.
ALTER TABLE hrb_fuel_v06.stock_ledger DROP CONSTRAINT v07_ledger_action_allowed;
ALTER TABLE hrb_fuel_v06.stock_ledger DROP CONSTRAINT v07_ledger_delta_valid;
ALTER TABLE hrb_fuel_v06.stock_ledger ADD CONSTRAINT v07_ledger_action_allowed
 CHECK(action IN ('OPENING','FILL','RECEIPT','TRANSFER_OUT','TRANSFER_IN',
  'OPNAME','REVERSAL_IN','REVERSAL_OUT'));
ALTER TABLE hrb_fuel_v06.stock_ledger ADD CONSTRAINT v07_ledger_delta_valid
 CHECK(
   (action='OPENING' AND request_id IS NULL AND inventory_id IS NULL AND delta_liters>=0)
   OR (action='FILL' AND request_id IS NOT NULL AND inventory_id IS NULL AND delta_liters<0)
   OR (action IN ('RECEIPT','TRANSFER_IN','REVERSAL_IN')
       AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters>0)
   OR (action IN ('TRANSFER_OUT','REVERSAL_OUT')
       AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters<0)
   OR (action='OPNAME' AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters<>0)
 );

-- Role authorization is checked in the database, never a claim from the browser.
-- Existing site rules: Kepala Logistik company-wide; Admin Logistik Site for assigned site.
CREATE OR REPLACE FUNCTION hrb_fuel_v0731.reverse_movement(
 p_movement uuid,p_reason text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $reverse$
DECLARE
 v_actor uuid:=hrb_fuel_v05.actor();
 m hrb_fuel_v07.movements%ROWTYPE;
 v_site uuid;
 v_src_site uuid;
 v_src_cap numeric(12,2);
 v_dst_cap numeric(12,2);
 v_src_balance numeric(12,2);
 v_dst_balance numeric(12,2);
 v_old hrb_fuel_v0731.reversals%ROWTYPE;
 v_reason text:=trim(coalesce(p_reason,''));
BEGIN
 IF p_movement IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500 THEN
  RAISE EXCEPTION 'Pilih transaksi dan isi alasan reversal 5–500 karakter';
 END IF;
 IF NOT (
  hrb_fuel_v05.has_role(v_actor,'HEAD_LOGISTICS')
  OR hrb_fuel_v05.has_role(v_actor,'SITE_LOGISTICS_ADMIN')
 ) THEN
  RAISE EXCEPTION 'Hanya Kepala Logistik dan Admin Logistik Site dapat melakukan reversal'
  USING ERRCODE='42501';
 END IF;
 -- Lock original movement: two concurrent attempts cannot post two reversals.
 SELECT * INTO m FROM hrb_fuel_v07.movements
 WHERE id=p_movement FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Transaksi asli tidak ditemukan'; END IF;
 IF m.kind NOT IN ('RECEIPT','TRANSFER') THEN
  RAISE EXCEPTION 'Reversal hanya berlaku untuk Penerimaan Solar atau Transfer Tangki';
 END IF;
 SELECT st.site_id,t.capacity_liters INTO v_site,v_dst_cap
 FROM public.fuel_tanks t
 JOIN public.fuel_stations st ON st.id=t.station_id
 JOIN public.sites si ON si.id=st.site_id
 WHERE t.id=m.destination_tank_id AND t.is_active AND st.is_active AND si.is_active;
 IF v_site IS NULL THEN RAISE EXCEPTION 'Tangki/site tujuan tidak aktif'; END IF;
 IF NOT hrb_fuel_v07.can_post_site(v_actor,v_site) THEN
  RAISE EXCEPTION 'Tidak memiliki kewenangan pada site transaksi' USING ERRCODE='42501';
 END IF;
 IF m.kind='TRANSFER' THEN
  SELECT st.site_id,t.capacity_liters INTO v_src_site,v_src_cap
  FROM public.fuel_tanks t
  JOIN public.fuel_stations st ON st.id=t.station_id
  JOIN public.sites si ON si.id=st.site_id
  WHERE t.id=m.source_tank_id AND t.is_active AND st.is_active AND si.is_active;
  IF v_src_site IS DISTINCT FROM v_site THEN
   RAISE EXCEPTION 'Transfer hanya dapat direversal apabila kedua tangki dalam satu site aktif';
  END IF;
 END IF;
 SELECT * INTO v_old FROM hrb_fuel_v0731.reversals WHERE movement_id=m.id;
 IF FOUND THEN
  IF v_old.actor_id=v_actor AND v_old.reason=v_reason THEN RETURN true; END IF;
  RAISE EXCEPTION 'Transaksi sudah pernah direversal dan tidak dapat diulang';
 END IF;

 -- Both receive and transfer lock tank_balances, same canonical order as original
 -- transfer RPC. Balance state may have changed since the original transaction.
 PERFORM 1 FROM hrb_fuel_v06.tank_balances b
 WHERE b.tank_id=m.destination_tank_id OR
       (m.kind='TRANSFER' AND b.tank_id=m.source_tank_id)
 ORDER BY b.tank_id FOR UPDATE;
 SELECT b.available_liters INTO v_dst_balance
 FROM hrb_fuel_v06.tank_balances b WHERE b.tank_id=m.destination_tank_id;
 IF v_dst_balance IS NULL THEN RAISE EXCEPTION 'Saldo tangki tujuan belum ditetapkan'; END IF;
 IF NOT hrb_fuel_v07.reconciled(m.destination_tank_id) THEN
  RAISE EXCEPTION 'Saldo tangki tujuan dan ledger tidak cocok; reversal ditolak';
 END IF;
 IF v_dst_balance<m.liters THEN
  RAISE EXCEPTION 'Stok tangki tujuan tidak cukup untuk reversal (% L tersedia, % L perlu)',
    v_dst_balance,m.liters;
 END IF;
 IF m.kind='TRANSFER' THEN
  SELECT b.available_liters INTO v_src_balance
  FROM hrb_fuel_v06.tank_balances b WHERE b.tank_id=m.source_tank_id;
  IF v_src_balance IS NULL OR NOT hrb_fuel_v07.reconciled(m.source_tank_id) THEN
   RAISE EXCEPTION 'Saldo tangki asal tidak tersedia atau tidak cocok dengan ledger';
  END IF;
  IF v_src_balance+m.liters>v_src_cap THEN
   RAISE EXCEPTION 'Reversal akan membuat tangki asal melampaui kapasitas';
  END IF;
 END IF;

 -- No reversal while physical-count proposal is pending on an affected tank.
 IF EXISTS (
  SELECT 1 FROM hrb_fuel_v07.stock_opnames o
  WHERE o.status='PENDING'
  AND (o.tank_id=m.destination_tank_id
      OR (m.kind='TRANSFER' AND o.tank_id=m.source_tank_id))
 ) THEN RAISE EXCEPTION 'Ada stock opname dalam proses; selesaikan atau tolak dahulu sebelum reversal'; END IF;

 -- Verify original ledger is complete and corresponds to movement; never invent the
 -- compensating liters from input fields.
 IF m.kind='RECEIPT' THEN
  IF (SELECT count(*) FROM hrb_fuel_v06.stock_ledger l WHERE l.inventory_id=m.id)<>1
    OR NOT EXISTS (
      SELECT 1 FROM hrb_fuel_v06.stock_ledger l
      WHERE l.inventory_id=m.id AND l.tank_id=m.destination_tank_id
       AND l.action='RECEIPT' AND l.delta_liters=m.liters
    )
  THEN RAISE EXCEPTION 'Ledger penerimaan asli tidak lengkap; reversal diblokir'; END IF;
 ELSE
  IF (SELECT count(*) FROM hrb_fuel_v06.stock_ledger l WHERE l.inventory_id=m.id)<>2
    OR NOT EXISTS (
     SELECT 1 FROM hrb_fuel_v06.stock_ledger l
     WHERE l.inventory_id=m.id AND l.tank_id=m.source_tank_id
      AND l.action='TRANSFER_OUT' AND l.delta_liters=-m.liters
    )
    OR NOT EXISTS (
     SELECT 1 FROM hrb_fuel_v06.stock_ledger l
     WHERE l.inventory_id=m.id AND l.tank_id=m.destination_tank_id
      AND l.action='TRANSFER_IN' AND l.delta_liters=m.liters
    )
  THEN RAISE EXCEPTION 'Ledger transfer asli tidak lengkap; reversal diblokir'; END IF;
 END IF;

 INSERT INTO hrb_fuel_v0731.reversals(movement_id,original_kind,original_liters,reason,actor_id)
 VALUES(m.id,m.kind,m.liters,v_reason,v_actor);
 UPDATE hrb_fuel_v06.tank_balances
 SET available_liters=v_dst_balance-m.liters,updated_at=now()
 WHERE tank_id=m.destination_tank_id;
 INSERT INTO hrb_fuel_v06.stock_ledger(
  tank_id,action,delta_liters,balance_after,actor_id,description,inventory_id
 ) VALUES (
  m.destination_tank_id,'REVERSAL_OUT',-m.liters,v_dst_balance-m.liters,
  v_actor,'REVERSAL '||m.kind||' '||m.reference_no||': '||v_reason,m.id
 );
 IF m.kind='TRANSFER' THEN
  UPDATE hrb_fuel_v06.tank_balances
  SET available_liters=v_src_balance+m.liters,updated_at=now()
  WHERE tank_id=m.source_tank_id;
  INSERT INTO hrb_fuel_v06.stock_ledger(
   tank_id,action,delta_liters,balance_after,actor_id,description,inventory_id
  ) VALUES (
   m.source_tank_id,'REVERSAL_IN',m.liters,v_src_balance+m.liters,
   v_actor,'REVERSAL TRANSFER '||m.reference_no||': '||v_reason,m.id
  );
 END IF;
 RETURN true;
END;
$reverse$;

-- The single report endpoint remains backwards compatible: new extra JSON fields.
-- Original movement records remain in history, marked "Direversal"; append-only
-- REVERSAL_IN / REVERSAL_OUT ledger rows show the offsetting movement.
CREATE OR REPLACE FUNCTION hrb_fuel_v073.stock_report(
 p_site uuid DEFAULT NULL,
 p_tank uuid DEFAULT NULL,
 p_from date DEFAULT NULL,
 p_to date DEFAULT NULL,
 p_action text DEFAULT NULL,
 p_offset integer DEFAULT 0,
 p_limit integer DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $report$
DECLARE
 v_actor uuid:=hrb_fuel_v05.actor();
 v_tanks jsonb;
 v_balance numeric(16,2);
 v_report jsonb;
BEGIN
 IF NOT (
    hrb_fuel_v05.has_role(v_actor,'SITE_LOGISTICS_ADMIN')
    OR hrb_fuel_v05.has_role(v_actor,'HEAD_LOGISTICS')
    OR hrb_fuel_v05.has_role(v_actor,'CENTRAL_LOGISTICS_ADMIN')
    OR hrb_fuel_v05.has_role(v_actor,'APP_ADMIN')
 ) THEN RAISE EXCEPTION 'Hanya Logistik berwenang dapat melihat laporan mutasi stok' USING ERRCODE='42501'; END IF;

 IF p_offset IS NULL OR p_offset<0 OR p_offset>1000000
 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
 OR (p_from IS NOT NULL AND p_to IS NOT NULL AND p_from>p_to)
 OR (p_action IS NOT NULL AND p_action NOT IN
    ('OPENING','RECEIPT','FILL','TRANSFER_OUT','TRANSFER_IN','OPNAME','REVERSAL_OUT','REVERSAL_IN'))
 THEN RAISE EXCEPTION 'Filter, rentang tanggal, atau halaman tidak valid'; END IF;

 -- A request for an unauthorized site/tank must be rejected, not silently broadened.
 IF p_site IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.sites si WHERE si.id=p_site
    AND hrb_fuel_v07.can_read_site(v_actor,si.id)
 ) THEN RAISE EXCEPTION 'Tidak memiliki akses ke site yang dipilih' USING ERRCODE='42501'; END IF;
 IF p_tank IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.fuel_tanks t
  JOIN public.fuel_stations st ON st.id=t.station_id
  WHERE t.id=p_tank AND (p_site IS NULL OR st.site_id=p_site)
    AND hrb_fuel_v07.can_read_site(v_actor,st.site_id)
 ) THEN RAISE EXCEPTION 'Tangki tidak tersedia pada hak akses / site yang dipilih' USING ERRCODE='42501'; END IF;

 -- Site/tank choices are generated by the server, never from untrusted client roles.
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.site_name,t.station_name,t.tank_name),'[]'::jsonb)
 INTO v_tanks FROM (
  SELECT t.id,t.code AS tank_code,t.name AS tank_name,
   st.id AS station_id,st.name AS station_name,
   si.id AS site_id,si.name AS site_name,
   b.available_liters, t.minimum_stock_liters,
   (b.tank_id IS NOT NULL) AS initialized
  FROM public.fuel_tanks t
  JOIN public.fuel_stations st ON st.id=t.station_id
  JOIN public.sites si ON si.id=st.site_id
  LEFT JOIN hrb_fuel_v06.tank_balances b ON b.tank_id=t.id
  WHERE hrb_fuel_v07.can_read_site(v_actor,st.site_id)
 ) t;

 -- Current stock is NOT a historical period-end balance.
 SELECT coalesce(sum(b.available_liters),0)
 INTO v_balance
 FROM hrb_fuel_v06.tank_balances b
 JOIN public.fuel_tanks t ON t.id=b.tank_id
 JOIN public.fuel_stations st ON st.id=t.station_id
 WHERE hrb_fuel_v07.can_read_site(v_actor,st.site_id)
   AND (p_site IS NULL OR st.site_id=p_site)
   AND (p_tank IS NULL OR t.id=p_tank);

 -- All physical FILL entries are read from the immutable stock ledger.
 -- Pagination is applied after filtering; summary covers the entire filtered period.
 WITH scoped AS MATERIALIZED (
  SELECT l.id AS ledger_id, l.occurred_at, l.action,
   l.delta_liters,l.balance_after,
   (l.balance_after-l.delta_liters) AS balance_before,
   l.request_id,l.inventory_id AS movement_id,
   (rev.movement_id IS NOT NULL) AS is_reversed,
   rev.reason AS reversal_reason,rev.created_at AS reversed_at,
   (l.action IN ('RECEIPT','TRANSFER_OUT')
     AND m.kind IN ('RECEIPT','TRANSFER')
     AND rev.movement_id IS NULL
     AND hrb_fuel_v07.can_post_site(v_actor,st.site_id)) AS can_reverse,
   st.site_id,si.name AS site_name,
   t.id AS tank_id,t.code AS tank_code,t.name AS tank_name,
   st.name AS station_name,
   r.unit_id,r.unit_label,
   u.unit_code,u.registration_plate,
   coalesce(nullif(trim(dp.full_name),''),
            nullif(trim(r.requester_name),'')) AS driver_name,
   dp.employee_code AS driver_employee_code,
   coalesce(nullif(trim(ap.full_name),''),'—') AS recorded_by,
   f.actual_liters,f.approved_liters,
   m.reference_no,m.note AS movement_note,
   CASE WHEN l.action IN ('TRANSFER_IN','REVERSAL_OUT') THEN src.name
        WHEN l.action IN ('TRANSFER_OUT','REVERSAL_IN') THEN dst.name
        ELSE NULL END AS counterparty_tank_name,
   l.description
  FROM hrb_fuel_v06.stock_ledger l
  JOIN public.fuel_tanks t ON t.id=l.tank_id
  JOIN public.fuel_stations st ON st.id=t.station_id
  JOIN public.sites si ON si.id=st.site_id
  LEFT JOIN hrb_fuel_v05.requests r ON r.id=l.request_id
  LEFT JOIN public.units u ON u.id=r.unit_id
  LEFT JOIN public.profiles dp ON dp.id=r.requester_id
  LEFT JOIN public.profiles ap ON ap.id=l.actor_id
  LEFT JOIN hrb_fuel_v06.fulfillments f ON f.request_id=l.request_id
  LEFT JOIN hrb_fuel_v07.movements m ON m.id=l.inventory_id
  LEFT JOIN hrb_fuel_v0731.reversals rev ON rev.movement_id=m.id
  LEFT JOIN public.fuel_tanks src ON src.id=m.source_tank_id
  LEFT JOIN public.fuel_tanks dst ON dst.id=m.destination_tank_id
  WHERE hrb_fuel_v07.can_read_site(v_actor,st.site_id)
   AND (p_site IS NULL OR st.site_id=p_site)
   AND (p_tank IS NULL OR l.tank_id=p_tank)
   AND (p_action IS NULL OR l.action=p_action)
   -- Dates are interpreted as WITA for display/filter consistency.
   AND (p_from IS NULL OR l.occurred_at >= (p_from::timestamp AT TIME ZONE 'Asia/Makassar'))
   AND (p_to IS NULL OR l.occurred_at < ((p_to+1)::timestamp AT TIME ZONE 'Asia/Makassar'))
 ), summary AS (
  SELECT count(*)::bigint AS transaction_count,
   count(*) FILTER (WHERE action='FILL')::bigint AS fill_count,
   coalesce(sum(delta_liters) FILTER (WHERE action='OPENING'),0) AS opening_liters,
   coalesce(sum(delta_liters) FILTER (WHERE action='RECEIPT'),0) AS receipt_liters,
   coalesce(sum(-delta_liters) FILTER (WHERE action='FILL'),0) AS fill_liters,
   coalesce(sum(delta_liters) FILTER (WHERE action='TRANSFER_IN'),0) AS transfer_in_liters,
   coalesce(sum(-delta_liters) FILTER (WHERE action='TRANSFER_OUT'),0) AS transfer_out_liters,
   coalesce(sum(delta_liters) FILTER (WHERE action='OPNAME'),0) AS opname_net_liters,
   coalesce(sum(delta_liters) FILTER (WHERE action='REVERSAL_IN'),0) AS reversal_in_liters,
   coalesce(sum(-delta_liters) FILTER (WHERE action='REVERSAL_OUT'),0) AS reversal_out_liters,
   count(DISTINCT movement_id) FILTER (WHERE action IN ('REVERSAL_IN','REVERSAL_OUT'))::bigint AS reversal_count,
   coalesce(sum(delta_liters),0) AS net_ledger_delta_liters
  FROM scoped
 ), page AS (
  SELECT * FROM scoped ORDER BY occurred_at DESC,ledger_id DESC
  LIMIT p_limit OFFSET p_offset
 )
 SELECT jsonb_build_object(
  'summary',to_jsonb(summary),
  'transactions',coalesce((
   SELECT jsonb_agg(to_jsonb(page) ORDER BY page.occurred_at DESC,page.ledger_id DESC)
   FROM page),'[]'::jsonb)
 )
 INTO v_report FROM summary;

 RETURN coalesce(v_report,'{}'::jsonb)
   || jsonb_build_object('tanks',v_tanks,'current_balance_liters',v_balance);
END;
$report$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hrb_fuel_v0731 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_fuel_v0731.reverse_movement(uuid,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.hrb_v0731_reverse_movement(
 p_movement uuid,p_reason text
) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $rpc$
 SELECT hrb_fuel_v0731.reverse_movement(p_movement,p_reason);
$rpc$;
REVOKE ALL ON FUNCTION public.hrb_v0731_reverse_movement(uuid,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_v0731_reverse_movement(uuid,text)
 TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
 to_regprocedure('public.hrb_v0731_reverse_movement(uuid,text)') IS NOT NULL
  AS fungsi_reversal_tersedia,
 has_function_privilege('authenticated',
  'public.hrb_v0731_reverse_movement(uuid,text)','EXECUTE') AS akses_login,
 NOT has_function_privilege('anon',
  'public.hrb_v0731_reverse_movement(uuid,text)','EXECUTE') AS tamu_diblokir,
 (SELECT count(*) FROM hrb_fuel_v0731.reversals) AS total_reversal_tercatat;
