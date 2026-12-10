import { useMemo, useState, type FormEvent } from 'react'
import { AlertCircle, Check, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react'
import { supabase, textValue, type DataMap } from './lib'

const errText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):String(e)
const fmt=(n:unknown)=>Number(n??0).toLocaleString('id-ID',{maximumFractionDigits:1})
type F={id:string|null;site_id:string;code:string;name:string;capacity:string;min:string;lat:string;lng:string;radius:string;active:boolean}
const blank:F={id:null,site_id:'',code:'',name:'',capacity:'5000',min:'0',lat:'',lng:'',radius:'',active:true}

/** Tangki Solar + Stasiun BBM = satu data. Satu tangki selalu punya satu stasiun. */
export function TankStationPage({data,onReload,isSuper}:{data:DataMap;onReload:()=>Promise<void>;isSuper:boolean}){
 const [f,setF]=useState<F|null>(null)
 const [busy,setBusy]=useState(false),[err,setErr]=useState(''),[ok,setOk]=useState('')
 const rows=useMemo(()=>data.fuel_tanks.map(t=>{
  const st=data.fuel_stations.find(s=>s.id===t.station_id)||{}
  const site=data.sites.find(s=>s.id===st.site_id)||{}
  return {t,st,siteName:textValue(site,'name')}
 }).sort((a,b)=>a.siteName.localeCompare(b.siteName)||textValue(a.t,'name').localeCompare(textValue(b.t,'name'))),[data])
 const set=<K extends keyof F>(k:K,v:F[K])=>setF(x=>x&&({...x,[k]:v}))
 function open(r?:typeof rows[number]){
  setErr('');setOk('')
  setF(r?{id:String(r.t.id),site_id:String(r.st.site_id||''),code:textValue(r.t,'code'),name:textValue(r.t,'name'),capacity:textValue(r.t,'capacity_liters'),
   min:textValue(r.t,'minimum_stock_liters'),lat:textValue(r.st,'latitude'),lng:textValue(r.st,'longitude'),radius:textValue(r.st,'gps_radius_m'),active:r.t.is_active!==false}:blank)
 }
 async function save(e:FormEvent){
  e.preventDefault();const c=supabase;if(!c||!f||busy)return
  setBusy(true);setErr('')
  try{
   const num=(v:string)=>v.trim()===''?null:Number(v)
   const r=await c.rpc('hrb_v12_save_tank',{p_tank:f.id,p_site:f.site_id||null,p_code:f.code,p_name:f.name,p_capacity:Number(f.capacity),p_min:Number(f.min||0),
    p_lat:num(f.lat),p_lng:num(f.lng),p_radius:num(f.radius),p_active:f.active})
   if(r.error){if(r.error.code==='PGRST202')throw new Error('SQL HRB_FAST_v0.12 belum dipasang.');throw r.error}
   setF(null);setOk('Tersimpan.');await onReload()
  }catch(e){setErr(errText(e))}finally{setBusy(false)}
 }
 async function del(id:string,name:string){
  const c=supabase;if(!c||busy)return
  if(!window.confirm(`Hapus tangki ${name}? Jika sudah punya riwayat, tangki dinonaktifkan saja.`))return
  setBusy(true);setErr('');setOk('')
  try{
   const r=await c.rpc('hrb_v12_delete_tank',{p_tank:id});if(r.error)throw r.error
   setOk(r.data==='DELETED'?'Tangki dihapus.':'Tangki punya riwayat, jadi dinonaktifkan.');await onReload()
  }catch(e){setErr(errText(e))}finally{setBusy(false)}
 }
 return <div className="page-content ts">
  <div className="page-title"><div><h1>Tangki & Stasiun BBM</h1></div><button className="btn primary" onClick={()=>open()}><Plus size={17}/><span>Tambah</span></button></div>
  {err&&<div className="error"><AlertCircle size={16}/>{err}</div>}{ok&&<div className="notice-banner"><Check size={16}/>{ok}</div>}
  <ul className="rq-list">{rows.map(({t,st,siteName})=><li key={String(t.id)} className={'rq-card '+(t.is_active===false?'bad':'ok')}>
   <div className="rq-top"><h3>{textValue(t,'name')}</h3><span className={'rq-chip '+(t.is_active===false?'bad':'ok')}>{t.is_active===false?'Nonaktif':'Aktif'}</span></div>
   <div className="rq-mid"><span className="rq-station">{siteName} · {textValue(t,'code')}</span><span className="rq-liter">{fmt(t.capacity_liters)}<small> L</small></span></div>
   <div className="rq-meta"><span>Min {fmt(t.minimum_stock_liters)} L</span><span>{st.latitude!=null&&st.longitude!=null?<><MapPin size={12}/> GPS {textValue(st,'gps_radius_m')||'—'} m</>:'GPS belum diisi'}</span></div>
   <div className="rq-act"><button className="rq-btn main" onClick={()=>open({t,st,siteName})}><Pencil size={15}/>Edit</button>
    {isSuper&&<button className="rq-btn danger" disabled={busy} onClick={()=>void del(String(t.id),textValue(t,'name'))} aria-label="Hapus"><Trash2 size={15}/></button>}</div>
  </li>)}</ul>
  {!rows.length&&<p className="rq-empty">Belum ada tangki.</p>}
  {f&&<div className="modal-backdrop"><form className="modal" role="dialog" aria-modal="true" onSubmit={e=>void save(e)}>
   <div className="modal-header"><h2>{f.id?'Edit tangki':'Tambah tangki'}</h2><button type="button" className="icon-button" onClick={()=>setF(null)} aria-label="Tutup"><X size={18}/></button></div>
   <div className="modal-body">
    <label className="form-field"><span>Site</span><select required value={f.site_id} onChange={e=>set('site_id',e.target.value)}><option value="">Pilih site</option>{data.sites.filter(s=>s.is_active!==false).map(s=><option key={String(s.id)} value={String(s.id)}>{textValue(s,'name')}</option>)}</select></label>
    <label className="form-field"><span>Kode</span><input required disabled={Boolean(f.id)} value={f.code} onChange={e=>set('code',e.target.value)} placeholder="mis. SBB"/></label>
    <label className="form-field"><span>Nama</span><input required value={f.name} onChange={e=>set('name',e.target.value)}/></label>
    <div className="ts-two"><label className="form-field"><span>Kapasitas (L)</span><input required type="number" min="1" step="any" inputMode="decimal" value={f.capacity} onChange={e=>set('capacity',e.target.value)}/></label>
     <label className="form-field"><span>Minimum (L)</span><input type="number" min="0" step="any" inputMode="decimal" value={f.min} onChange={e=>set('min',e.target.value)}/></label></div>
    <div className="ts-two"><label className="form-field"><span>Latitude</span><input type="number" step="any" inputMode="decimal" value={f.lat} onChange={e=>set('lat',e.target.value)}/></label>
     <label className="form-field"><span>Longitude</span><input type="number" step="any" inputMode="decimal" value={f.lng} onChange={e=>set('lng',e.target.value)}/></label></div>
    <label className="form-field"><span>Radius GPS (m)</span><input type="number" min="1" inputMode="numeric" value={f.radius} onChange={e=>set('radius',e.target.value)}/></label>
    <label className="ac-checks single"><label className={f.active?'on':''}><input type="checkbox" checked={f.active} onChange={e=>set('active',e.target.checked)}/>Aktif</label></label>
   </div>
   <div className="modal-footer"><button type="button" className="btn outline" onClick={()=>setF(null)}>Batal</button><button className="btn primary" disabled={busy}>{busy?'Menyimpan…':'Simpan'}</button></div>
  </form></div>}
 </div>
}
