import { createClient } from '@supabase/supabase-js'

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
export const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
export const configured = Boolean(supabaseUrl?.startsWith('https://') && publishableKey && !publishableKey.includes('REPLACE_ME') && !publishableKey.startsWith('sb_secret_'))
export const supabase = configured ? createClient(supabaseUrl!, publishableKey!, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
}) : null

export const tableKeys = ['sites', 'departments', 'site_departments', 'fuel_stations', 'fuel_tanks', 'units'] as const
export type TableKey = typeof tableKeys[number]
export type DataRow = Record<string, unknown>
export type DataMap = Record<TableKey, DataRow[]>
export const emptyData = (): DataMap => ({sites: [], departments: [], site_departments: [], fuel_stations: [], fuel_tanks: [], units: []})

export const names: Record<TableKey, string> = {
  sites: 'Master Site', departments: 'Master Departemen', site_departments: 'Relasi Site & Departemen', fuel_stations: 'Stasiun Pengisian', fuel_tanks: 'Tangki Solar', units: 'Kendaraan & Mesin'
}
export const descriptions: Record<TableKey, string> = {
  sites: 'Daftar lokasi operasional PT Hutan Rindang Banua',
  departments: 'Identitas dan klasifikasi departemen perusahaan',
  site_departments: 'Pemetaan departemen untuk kebutuhan approval',
  fuel_stations: 'Stasiun pengisian dan koordinat GPS',
  fuel_tanks: 'Kapasitas tangki utama dan cadangan, bukan saldo aktual',
  units: 'Inventaris unit dengan pencarian lintas site, departemen, dan lokasi'
}
export const safeColumns: Record<TableKey, string> = {
  sites: 'id,code,name,is_active,created_at',
  departments: 'id,code,name,is_active,created_at',
  site_departments: 'site_id,department_id,is_active,created_at',
  fuel_stations: 'id,site_id,code,name,description,latitude,longitude,gps_radius_m,is_active,created_at',
  fuel_tanks: 'id,station_id,code,name,tank_type,capacity_liters,minimum_stock_liters,is_active,created_at',
  units: 'id,unit_code,unit_type,unit_number,registration_plate,brand,model,site_id,department_id,current_location,meter_type,fuel_type,is_active'
}

export const roleLabels: Record<string, string> = {
  APP_ADMIN: 'Super Admin', HEAD_LOGISTICS: 'Kepala Logistik', CENTRAL_LOGISTICS_ADMIN: 'Admin Logistik Pusat (lama)',
  SITE_LOGISTICS_ADMIN: 'Admin Logistik', DRIVER_OPERATOR: 'Driver',
  FUEL_ATTENDANT: 'Admin Logistik (pengisian)', DEPARTMENT_APPROVER: 'Kepala Site'
}

/** Peran yang boleh dipilih saat menambah/mengedit karyawan (model 5 peran). */
export const assignableRoles=['DRIVER_OPERATOR','SITE_LOGISTICS_ADMIN','DEPARTMENT_APPROVER','HEAD_LOGISTICS'] as const

export const canWrite = (roles: string[], table: TableKey) => roles.includes('APP_ADMIN') || (roles.includes('HEAD_LOGISTICS') && ['fuel_stations','fuel_tanks','units'].includes(table)) || (roles.includes('SITE_LOGISTICS_ADMIN') && table === 'units')

export function textValue(row: DataRow, key: string) {
  const value = row[key]
  return value == null ? '' : String(value)
}
export function shortNumber(x: number) { return new Intl.NumberFormat('id-ID').format(x) }
