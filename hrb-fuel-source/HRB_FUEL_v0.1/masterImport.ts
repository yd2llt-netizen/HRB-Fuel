import type { DataMap, DataRow, TableKey } from './lib'

export type ImportTable = 'departments' | 'site_departments' | 'units'
export const importable = (t: TableKey): t is ImportTable => ['departments','site_departments','units'].includes(t)
export const headers: Record<ImportTable,string[]> = {
  departments:['code','name','is_active'],
  site_departments:['site_code','department_code','is_active'],
  units:['unit_code','unit_type','unit_number','registration_plate','brand','model','site_code','department_code','current_location','meter_type','is_active']
}
export type Preview = {line:number; label:string; payload:DataRow; errors:string[]}
export type InputRow = {line:number; values:Record<string,string>; invalidCells?:string[]}
const norm=(v:unknown)=>String(v??'').trim().toUpperCase()
export function validateRows(table:ImportTable,input:InputRow[],data:DataMap):Preview[] {
 const seen=new Set<string>(); const keyOf=(r:DataRow)=>table==='site_departments'?`${r.site_id}/${r.department_id}`:norm(r[table==='units'?'unit_code':'code'])
 const existing=new Set(data[table].map(keyOf))
 return input.map(({line,values:v,invalidCells})=>{
  const errors:string[]=[...(invalidCells||[])]; const payload:DataRow={}
  const val=(k:string)=>String(v[k]??'').trim()
  function required(k:string){const s=val(k);if(!s)errors.push(`${k} wajib diisi`);return s}
  function ref(t:'sites'|'departments',k:string,mandatory:boolean){const s=mandatory?required(k):val(k);if(!s)return null;const found=data[t].filter(r=>norm(r.code)===norm(s)&&r.is_active===true);if(found.length!==1){errors.push(`${k} tidak ditemukan / tidak aktif / ambigu: ${s}`);return null}return found[0].id}
  const bool=norm(val('is_active')); const active=bool===''?table!=='units':['TRUE','1','AKTIF','YA'].includes(bool)
  if(bool&&!['TRUE','FALSE','1','0','AKTIF','NONAKTIF','YA','TIDAK'].includes(bool))errors.push('is_active harus TRUE atau FALSE')
  payload.is_active=active
  if(table==='departments'){payload.code=norm(required('code'));payload.name=required('name')}
  if(table==='site_departments'){payload.site_id=ref('sites','site_code',true);payload.department_id=ref('departments','department_code',true)}
  if(table==='units'){
   payload.unit_code=norm(required('unit_code'));const type=norm(required('unit_type'));const meter=norm(required('meter_type'))
   if(!['LV','HEAVY_EQUIPMENT','GENSET','OTHER'].includes(type))errors.push('unit_type tidak valid')
   if(!['KM','HM','NONE'].includes(meter))errors.push('meter_type tidak valid')
   if((type==='LV'&&meter!=='KM')||(['HEAVY_EQUIPMENT','GENSET'].includes(type)&&meter!=='HM'))errors.push('LV wajib KM; alat berat dan genset wajib HM')
   payload.unit_type=type;payload.meter_type=meter;payload.site_id=ref('sites','site_code',true);payload.department_id=ref('departments','department_code',active)
   if(active && !data.site_departments.some(r=>r.site_id===payload.site_id&&r.department_id===payload.department_id&&r.is_active===true))errors.push('Relasi site-departemen aktif belum tersedia')
   for(const k of ['unit_number','registration_plate','brand','model','current_location'])payload[k]=val(k)||null
  }
  for(const [k,x] of Object.entries(v)){if(x.length>250)errors.push(`${k} melebihi 250 karakter`)}
  const key=keyOf(payload);if(existing.has(key))errors.push('Data sudah ada; impor tidak mengubah data lama');if(seen.has(key))errors.push('Duplikat dalam file');seen.add(key)
  return {line,label:table==='site_departments'?`${val('site_code')} / ${val('department_code')}`:String(payload.unit_code||payload.code||'—'),payload,errors}
 })
}
