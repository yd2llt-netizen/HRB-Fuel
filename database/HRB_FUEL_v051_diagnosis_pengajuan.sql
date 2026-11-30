-- HRB FUEL v0.5.1 | Pemeriksaan kesiapan pengajuan (READ ONLY)
-- Fokus: stasiun KPO / site Asam-Asam sesuai uji Operator.
-- Run in Supabase SQL Editor as postgres. TIDAK mengubah data.
-- Sumber penentu approval: fuel_stations.site_id, BUKAN site unit / departemen unit.

SELECT
  st.name AS stasiun_pengisian,
  si.name AS site_pengisian,
  st.id AS station_id,
  st.site_id AS filling_site_id,
  st.is_active AS stasiun_aktif,
  si.is_active AS site_aktif,
  mp.is_active AS pemetaan_aktif,
  ap.full_name AS atasan_terpetakan,
  ap.is_active AS atasan_profil_aktif,
  (ap.archived_at IS NULL AND ap.id IS NOT NULL) AS atasan_tidak_diarsipkan,
  (ap.site_id = st.site_id) AS atasan_site_cocok,
  EXISTS (
    SELECT 1 FROM public.user_roles ar
    WHERE ar.user_id = mp.approver_id
      AND ar.role_code::text = 'DEPARTMENT_APPROVER' AND ar.is_active
  ) AS atasan_role_aktif,
  (
    SELECT count(DISTINCT p.id) FROM public.profiles p
    JOIN public.user_roles r ON r.user_id=p.id
    WHERE p.site_id=st.site_id AND p.is_active AND p.archived_at IS NULL
      AND r.role_code::text='DEPARTMENT_APPROVER' AND r.is_active
  ) AS jumlah_kandidat_atasan,
  (
    SELECT count(DISTINCT p.id) FROM public.profiles p
    JOIN public.user_roles r ON r.user_id=p.id
    WHERE p.is_active AND p.archived_at IS NULL
      AND r.role_code::text='SITE_LOGISTICS_ADMIN' AND r.is_active
      AND r.site_id=st.site_id
  ) AS jumlah_admin_logistik_site,
  (
    SELECT count(DISTINCT p.id) FROM public.profiles p
    JOIN public.user_roles r ON r.user_id=p.id
    WHERE p.is_active AND p.archived_at IS NULL
      AND r.role_code::text='HEAD_LOGISTICS' AND r.is_active
  ) AS jumlah_kepala_logistik_global,
  CASE
    WHEN NOT st.is_active OR NOT si.is_active THEN
      'BLOKIR: stasiun atau site tidak aktif'
    WHEN mp.site_id IS NULL OR NOT mp.is_active THEN
      'BLOKIR: belum ada Pemetaan Atasan Site aktif'
    WHEN ap.id IS NULL OR NOT ap.is_active OR ap.archived_at IS NOT NULL
      OR ap.site_id IS DISTINCT FROM st.site_id
      OR NOT EXISTS (
        SELECT 1 FROM public.user_roles ar WHERE ar.user_id=mp.approver_id
          AND ar.role_code::text='DEPARTMENT_APPROVER' AND ar.is_active
      ) THEN
      'BLOKIR: akun Atasan Site tidak memenuhi syarat'
    WHEN NOT EXISTS (
      SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
      WHERE p.is_active AND p.archived_at IS NULL
        AND r.role_code::text='SITE_LOGISTICS_ADMIN' AND r.site_id=st.site_id AND r.is_active
    ) THEN 'BLOKIR: Admin Logistik Site belum aktif'
    WHEN NOT EXISTS (
      SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
      WHERE p.is_active AND p.archived_at IS NULL
        AND r.role_code::text='HEAD_LOGISTICS' AND r.is_active
    ) THEN 'BLOKIR: Kepala Logistik global belum aktif'
    ELSE 'SIAP: prasyarat peran approval terpenuhi'
  END AS hasil_diagnosis
FROM public.fuel_stations st
JOIN public.sites si ON si.id=st.site_id
LEFT JOIN hrb_site_approval.assignments mp ON mp.site_id=st.site_id
LEFT JOIN public.profiles ap ON ap.id=mp.approver_id
WHERE st.name ILIKE '%KPO%' OR si.name ILIKE '%Asam%'
ORDER BY si.name,st.name;

-- Daftar kandidat atasan yang BENAR-BENAR aktif pada site stasiun pengisian KPO.
SELECT si.name AS site_pengisian, p.full_name AS nama_atasan,
       p.employee_code AS kode_karyawan, p.is_active AS profil_aktif,
       p.archived_at IS NULL AS belum_diarsipkan,
       r.role_code::text AS role, r.is_active AS role_aktif,
       (mp.approver_id=p.id AND mp.is_active) AS sudah_dipetakan
FROM public.fuel_stations st
JOIN public.sites si ON si.id=st.site_id
JOIN public.profiles p ON p.site_id=st.site_id
JOIN public.user_roles r ON r.user_id=p.id AND r.role_code::text='DEPARTMENT_APPROVER'
LEFT JOIN hrb_site_approval.assignments mp ON mp.site_id=st.site_id
WHERE st.name ILIKE '%KPO%' OR si.name ILIKE '%Asam%'
ORDER BY si.name,p.full_name;
