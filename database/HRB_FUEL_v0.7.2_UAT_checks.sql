-- HRB FUEL v0.7.2 | Pemeriksaan pascamigrasi (READ ONLY).
-- Jalankan setelah HRB_FUEL_v0.7.2_approval_meter.sql selesai.
-- Sebelum/sesudah migrasi, jumlah request legacy seharusnya SAMA.
-- Tidak ada INSERT, UPDATE, DELETE.

SELECT
 workflow_version,
 status,
 count(*) AS jumlah_pengajuan,
 count(*) FILTER (WHERE meter_start IS NULL) AS tanpa_meter_awal,
 count(*) FILTER (WHERE meter_end IS NOT NULL) AS meter_akhir_terisi
FROM hrb_fuel_v05.requests
GROUP BY workflow_version,status
ORDER BY workflow_version,status;

SELECT
 '01 Pengajuan baru tanpa meter awal' AS pemeriksaan,
 count(*)::bigint AS pelanggaran
FROM hrb_fuel_v05.requests
WHERE workflow_version=2 AND (meter_type NOT IN ('KM','HM') OR meter_start IS NULL)
UNION ALL
SELECT '02 KM/HM akhir lebih kecil dari awal',count(*)::bigint
FROM hrb_fuel_v05.requests
WHERE workflow_version=2 AND meter_end IS NOT NULL AND meter_end<meter_start
UNION ALL
SELECT '03 KM/HM akhir tanpa realisasi pengisian',count(*)::bigint
FROM hrb_fuel_v05.requests r
WHERE r.workflow_version=2 AND r.meter_end IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM hrb_fuel_v06.fulfillments f WHERE f.request_id=r.id)
UNION ALL
SELECT '04 Audit KM/HM awal hilang',count(*)::bigint
FROM hrb_fuel_v05.requests r
WHERE r.workflow_version=2 AND NOT EXISTS(
 SELECT 1 FROM hrb_fuel_v072.meter_events e
 WHERE e.request_id=r.id AND e.event='START'
  AND e.meter_value=r.meter_start AND e.meter_type=r.meter_type)
UNION ALL
SELECT '05 Audit KM/HM akhir hilang',count(*)::bigint
FROM hrb_fuel_v05.requests r
WHERE r.workflow_version=2 AND r.meter_end IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM hrb_fuel_v072.meter_events e
 WHERE e.request_id=r.id AND e.event='END' AND e.meter_value=r.meter_end)
UNION ALL
SELECT '06 Admin Site approval pertama hilang pada alur baru',count(*)::bigint
FROM hrb_fuel_v05.requests r
WHERE r.workflow_version=2 AND r.status IN ('DEPT','HEAD','APPROVED')
 AND NOT EXISTS(SELECT 1 FROM hrb_fuel_v05.events e WHERE e.request_id=r.id
  AND e.stage='SITE' AND e.action='APPROVE' AND e.revision=r.revision)
UNION ALL
SELECT '07 Atasan Site approval kedua hilang pada alur baru',count(*)::bigint
FROM hrb_fuel_v05.requests r
WHERE r.workflow_version=2 AND r.status IN ('HEAD','APPROVED')
 AND NOT EXISTS(SELECT 1 FROM hrb_fuel_v05.events e WHERE e.request_id=r.id
  AND e.stage='DEPT' AND e.action='APPROVE' AND e.revision=r.revision)
UNION ALL
SELECT '08 Kepala Logistik approval final hilang pada alur baru',count(*)::bigint
FROM hrb_fuel_v05.requests r
WHERE r.workflow_version=2 AND r.status='APPROVED'
 AND NOT EXISTS(SELECT 1 FROM hrb_fuel_v05.events e WHERE e.request_id=r.id
  AND e.stage='HEAD' AND e.action='APPROVE' AND e.revision=r.revision)
ORDER BY pemeriksaan;

-- Catatan penggunaan BBM yang belum ditutup oleh driver (v2 only):
SELECT
 r.id AS pengajuan_id,r.requester_name AS nama_driver,r.unit_label,
 r.meter_type,r.meter_start,f.actual_liters,
 f.completed_at AS waktu_pengisian,
 now()-f.completed_at AS usia_belum_ditutup
FROM hrb_fuel_v05.requests r
JOIN hrb_fuel_v06.fulfillments f ON f.request_id=r.id
WHERE r.workflow_version=2 AND r.meter_end IS NULL
ORDER BY f.completed_at DESC LIMIT 50;

-- Cek bahwa surat lama masih ditandai versi 1.
SELECT
 count(*) FILTER (WHERE workflow_version=1) AS total_pengajuan_lama,
 count(*) FILTER (WHERE workflow_version=2) AS total_pengajuan_baru,
 count(*) FILTER (WHERE workflow_version NOT IN (1,2)) AS versi_tidak_valid
FROM hrb_fuel_v05.requests;
