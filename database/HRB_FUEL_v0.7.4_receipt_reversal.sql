-- HRB FUEL v0.7.4: cancellation/reversal of posted supplier receipts only.
-- No existing stock or transaction changes at migration time. Stage/UAT before production.
BEGIN;
CREATE SCHEMA IF NOT EXISTS hrb_fuel_v074;
REVOKE ALL ON SCHEMA hrb_fuel_v074 FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA hrb_fuel_v074 TO authenticated;
CREATE TABLE hrb_fuel_v074.receipt_reversals (
 id uuid PRIMARY KEY,
 movement_id uuid NOT NULL REFERENCES hrb_fuel_v07.movements(id) ON DELETE RESTRICT,
 requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 requested_at timestamptz NOT NULL DEFAULT now(),
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 evidence text NOT NULL CHECK(length(evidence) BETWEEN 3 AND 500),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),
 decided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
 decided_at timestamptz,
 decision_note text CHECK(length(decision_note)<=500),
 CHECK ((status='PENDING' AND decided_by IS NULL AND decided_at IS NULL) OR
 (status IN ('APPROVED','REJECTED') AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decided_by<>requested_by))
);
CREATE UNIQUE INDEX v074_one_active_reversal ON hrb_fuel_v074.receipt_reversals(movement_id)
 WHERE status IN ('PENDING','APPROVED');
ALTER TABLE hrb_fuel_v074.receipt_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hrb_fuel_v074.receipt_reversals FROM PUBLIC,anon,authenticated;
-- Keep earlier constraint semantics; extend only known v0.7 inventory constraints.
ALTER TABLE hrb_fuel_v06.stock_ledger DROP CONSTRAINT v07_ledger_action_allowed, DROP CONSTRAINT v07_ledger_delta_valid;
ALTER TABLE hrb_fuel_v06.stock_ledger ADD CONSTRAINT v07_ledger_action_allowed
 CHECK(action IN ('OPENING','FILL','RECEIPT','TRANSFER_OUT','TRANSFER_IN','OPNAME','RECEIPT_REVERSAL'));
ALTER TABLE hrb_fuel_v06.stock_ledger ADD CONSTRAINT v07_ledger_delta_valid CHECK(
 (action='OPENING' AND request_id IS NULL AND inventory_id IS NULL AND delta_liters>=0) OR
 (action='FILL' AND request_id IS NOT NULL AND inventory_id IS NULL AND delta_liters<0) OR
 (action IN ('RECEIPT','TRANSFER_IN') AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters>0) OR
 (action IN ('TRANSFER_OUT','RECEIPT_REVERSAL') AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters<0) OR
 (action='OPNAME' AND request_id IS NULL AND inventory_id IS NOT NULL AND delta_liters<>0));
CREATE FUNCTION hrb_fuel_v074.request_reversal(p_id uuid,p_movement uuid,p_reason text,p_evidence text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE a uuid:=hrb_fuel_v05.actor(); m hrb_fuel_v07.movements%ROWTYPE; s uuid;
 old hrb_fuel_v074.receipt_reversals%ROWTYPE;
BEGIN
 IF a IS NULL OR p_id IS NULL OR p_movement IS NULL OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 5 AND 500
 OR length(trim(coalesce(p_evidence,''))) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Alasan dan referensi bukti wajib diisi'; END IF;
 SELECT * INTO m FROM hrb_fuel_v07.movements WHERE id=p_movement AND kind='RECEIPT' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Penerimaan tidak ditemukan'; END IF;
 SELECT st.site_id INTO s FROM public.fuel_tanks t JOIN public.fuel_stations st ON st.id=t.station_id WHERE t.id=m.destination_tank_id;
 IF s IS NULL OR NOT coalesce(hrb_fuel_v05.has_role(a,'SITE_LOGISTICS_ADMIN',s),false)
 THEN RAISE EXCEPTION 'Hanya Admin Logistik Site terkait dapat mengajukan reversal' USING ERRCODE='42501'; END IF;
 SELECT * INTO old FROM hrb_fuel_v074.receipt_reversals WHERE id=p_id;
 IF FOUND THEN
 IF old.movement_id=p_movement AND old.requested_by=a AND old.reason=trim(p_reason) AND old.evidence=trim(p_evidence) THEN RETURN p_id; END IF;
 RAISE EXCEPTION 'ID pengajuan telah digunakan'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hrb_fuel_v06.stock_ledger WHERE inventory_id=m.id AND action='RECEIPT' AND tank_id=m.destination_tank_id AND delta_liters=m.liters)
 THEN RAISE EXCEPTION 'Ledger penerimaan tidak cocok'; END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v06.stock_ledger WHERE inventory_id=m.id AND action='RECEIPT_REVERSAL')
 THEN RAISE EXCEPTION 'Penerimaan sudah dibatalkan'; END IF;
 INSERT INTO hrb_fuel_v074.receipt_reversals(id,movement_id,requested_by,reason,evidence)
 VALUES(p_id,m.id,a,trim(p_reason),trim(p_evidence));
 RETURN p_id;
END;$fn$;
CREATE FUNCTION hrb_fuel_v074.decide_reversal(p_id uuid,p_approve boolean,p_note text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE a uuid:=hrb_fuel_v05.actor(); r hrb_fuel_v074.receipt_reversals%ROWTYPE;
 m hrb_fuel_v07.movements%ROWTYPE; original hrb_fuel_v06.stock_ledger%ROWTYPE; b numeric;
BEGIN
 IF a IS NULL OR NOT coalesce(hrb_fuel_v05.has_role(a,'HEAD_LOGISTICS'),false)
 THEN RAISE EXCEPTION 'Hanya Kepala Logistik dapat memutuskan reversal' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_approve IS NULL OR length(trim(coalesce(p_note,'')))>500 OR
 (NOT p_approve AND length(trim(coalesce(p_note,'')))<5) THEN RAISE EXCEPTION 'Keputusan/catatan tidak valid'; END IF;
 SELECT * INTO r FROM hrb_fuel_v074.receipt_reversals WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pengajuan reversal tidak ditemukan'; END IF;
 IF r.requested_by=a THEN RAISE EXCEPTION 'Tidak boleh menyetujui atau menolak pengajuan sendiri' USING ERRCODE='42501'; END IF;
 IF r.status<>'PENDING' THEN
 IF r.decided_by=a AND r.status=(CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END) AND coalesce(r.decision_note,'')=trim(coalesce(p_note,'')) THEN RETURN true; END IF;
 RAISE EXCEPTION 'Pengajuan telah diputuskan'; END IF;
 IF p_approve THEN
 SELECT * INTO m FROM hrb_fuel_v07.movements WHERE id=r.movement_id AND kind='RECEIPT';
 IF NOT FOUND THEN RAISE EXCEPTION 'Penerimaan tidak ditemukan'; END IF;
 SELECT available_liters INTO b FROM hrb_fuel_v06.tank_balances WHERE tank_id=m.destination_tank_id FOR UPDATE;
 IF NOT FOUND OR NOT hrb_fuel_v07.reconciled(m.destination_tank_id) THEN RAISE EXCEPTION 'Saldo tangki belum direkonsiliasi'; END IF;
 SELECT * INTO original FROM hrb_fuel_v06.stock_ledger WHERE inventory_id=m.id AND tank_id=m.destination_tank_id AND action='RECEIPT';
 IF NOT FOUND OR original.delta_liters<>m.liters THEN RAISE EXCEPTION 'Ledger asli tidak cocok'; END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v06.stock_ledger WHERE inventory_id=m.id AND action='RECEIPT_REVERSAL') THEN RAISE EXCEPTION 'Penerimaan sudah dibalik'; END IF;
 IF b<m.liters OR EXISTS(SELECT 1 FROM hrb_fuel_v06.stock_ledger WHERE tank_id=m.destination_tank_id AND id>=original.id AND balance_after<m.liters)
 THEN RAISE EXCEPTION 'Reversal dapat membuat saldo saat ini atau historis negatif; perlu rekonsiliasi khusus'; END IF;
 IF EXISTS(SELECT 1 FROM hrb_fuel_v07.stock_opnames WHERE tank_id=m.destination_tank_id AND status='APPROVED' AND decided_at>=original.occurred_at)
 THEN RAISE EXCEPTION 'Terdapat opname disetujui sesudah penerimaan; perlu rekonsiliasi khusus'; END IF;
 UPDATE hrb_fuel_v06.tank_balances SET available_liters=b-m.liters,updated_at=now() WHERE tank_id=m.destination_tank_id;
 INSERT INTO hrb_fuel_v06.stock_ledger(tank_id,action,delta_liters,balance_after,actor_id,description,inventory_id)
 VALUES(m.destination_tank_id,'RECEIPT_REVERSAL',-m.liters,b-m.liters,a,'Reversal penerimaan '||m.reference_no||' / '||r.id::text,m.id);
 END IF;
 UPDATE hrb_fuel_v074.receipt_reversals SET status=CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END,
 decided_by=a,decided_at=now(),decision_note=trim(coalesce(p_note,'')) WHERE id=p_id;
 RETURN true;
END;$fn$;
REVOKE ALL ON FUNCTION hrb_fuel_v074.request_reversal(uuid,uuid,text,text),hrb_fuel_v074.decide_reversal(uuid,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hrb_fuel_v074.request_reversal(uuid,uuid,text,text),hrb_fuel_v074.decide_reversal(uuid,boolean,text) TO authenticated;
CREATE FUNCTION public.hrb_v074_request_reversal(p_id uuid,p_movement uuid,p_reason text,p_evidence text)
 RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$ SELECT hrb_fuel_v074.request_reversal(p_id,p_movement,p_reason,p_evidence); $fn$;
CREATE FUNCTION public.hrb_v074_decide_reversal(p_id uuid,p_approve boolean,p_note text)
 RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$ SELECT hrb_fuel_v074.decide_reversal(p_id,p_approve,p_note); $fn$;
REVOKE ALL ON FUNCTION public.hrb_v074_request_reversal(uuid,uuid,text,text),public.hrb_v074_decide_reversal(uuid,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hrb_v074_request_reversal(uuid,uuid,text,text),public.hrb_v074_decide_reversal(uuid,boolean,text) TO authenticated;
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
    ('OPENING','RECEIPT','FILL','TRANSFER_OUT','TRANSFER_IN','OPNAME','RECEIPT_REVERSAL'))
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
   l.request_id,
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
   CASE WHEN l.action='TRANSFER_IN' THEN src.name
        WHEN l.action='TRANSFER_OUT' THEN dst.name
        ELSE NULL END AS counterparty_tank_name,
   l.description,
   m.id AS inventory_id, rv.id AS reversal_id, rv.status AS reversal_status,
   rv.reason AS reversal_reason, rv.evidence AS reversal_evidence, rv.decision_note AS reversal_decision_note,
   (l.action='RECEIPT' AND (rv.status IS NULL OR rv.status='REJECTED') AND hrb_fuel_v05.has_role(v_actor,'SITE_LOGISTICS_ADMIN',st.site_id)) AS can_request_reversal,
   (l.action='RECEIPT' AND rv.status='PENDING' AND rv.requested_by<>v_actor AND hrb_fuel_v05.has_role(v_actor,'HEAD_LOGISTICS')) AS can_decide_reversal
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
  LEFT JOIN LATERAL (SELECT x.* FROM hrb_fuel_v074.receipt_reversals x WHERE x.movement_id=l.inventory_id ORDER BY x.requested_at DESC,x.id DESC LIMIT 1) rv ON l.action IN ('RECEIPT','RECEIPT_REVERSAL')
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
   coalesce(sum(-delta_liters) FILTER (WHERE action='RECEIPT_REVERSAL'),0) AS receipt_reversal_liters,
   coalesce(sum(-delta_liters) FILTER (WHERE action='FILL'),0) AS fill_liters,
   coalesce(sum(delta_liters) FILTER (WHERE action='TRANSFER_IN'),0) AS transfer_in_liters,
   coalesce(sum(-delta_liters) FILTER (WHERE action='TRANSFER_OUT'),0) AS transfer_out_liters,
   coalesce(sum(delta_liters) FILTER (WHERE action='OPNAME'),0) AS opname_net_liters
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


NOTIFY pgrst,'reload schema';
COMMIT;
