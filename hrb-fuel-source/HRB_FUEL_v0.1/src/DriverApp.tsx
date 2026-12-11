import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, Check, ChevronRight, Droplets, Gauge, MapPin, Search, Truck } from 'lucide-react'
import { supabase, textValue, type DataMap } from './lib'
import { Screen } from './TripApp'

export type Req={id:string;unit_label:string;station_label:string;purpose:string;requested_liters:number;current_liters:number;status:string;created_at:string;meter_type:string|null;meter_start:number|null}
export type OpenMeter={request_id:string;unit_label:string;meter_type:string}
const errText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):String(e)
const L=(n:number)=>Number(n||0).toLocaleString('id-ID',{maximumFractionDigits:1})
const label:Record<string,[string,string]>={REQUEST:['Diajukan','wait'],SITE:['Diperiksa admin','wait'],DEPT:['Menunggu atasan','wait'],HEAD:['Menunggu final','wait'],APPROVED:['Disetujui','ok'],FILL:['Pengisian','ok'],COMPLETED:['Selesai','ok'],REJECTED:['Ditolak','bad'],CANCELLED:['Dibatalkan','bad']}
const when=(s:string)=>new Date(s).toLocaleString('id-ID',{timeZone:'Asia/Makassar',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})
const explain=(e:unknown)=>{
 const m=errText(e)
 if(m.includes('Belum ada Atasan Site'))return 'Site pengisian belum punya Atasan Site. Hubungi Administrator.'
 if(m.includes('Belum ada Admin Logistik'))return 'Site pengisian belum punya Admin Logistik. Hubungi Administrator.'
 if(m.includes('Belum ada Kepala Logistik'))return 'Belum ada Kepala Logistik aktif. Hubungi Administrator.'
 if(/DRIVER_OPERATOR|role|izin|permission|not allowed/i.test(m))return 'Akun ini tidak punya peran Driver, jadi tidak bisa mengajukan. Tambahkan peran Driver di menu Akun.'
 return m
}

/** Daftar pengajuan + KM/HM yang belum ditutup untuk beranda driver. */
export function useDriverFeed(enabled:boolean){
 const [rows,setRows]=useState<Req[]>([]),[open,setOpen]=useState<OpenMeter[]>([]),[loading,setLoading]=useState(false)
 const reload=useCallback(async()=>{
  const c=supabase;if(!c||!enabled)return
  setLoading(true)
  try{
   const [a,b]=await Promise.all([c.rpc('hrb_v05_list',{p_offset:0}),c.rpc('hrb_v072_my_open_meters')])
   if(Array.isArray(a.data))setRows(a.data as Req[])
   if(Array.isArray(b.data))setOpen(b.data as OpenMeter[])
  }finally{setLoading(false)}
 },[enabled])
 useEffect(()=>{void reload()},[reload])
 return {rows,open,loading,reload}
}

export function DriverHome({name,rows,open,onHistory}:{name:string;rows:Req[];open:OpenMeter[];onHistory:()=>void}){
 const month=new Date().toISOString().slice(0,7)
 const mine=rows.filter(r=>r.created_at.slice(0,7)===month)
 const liters=mine.filter(r=>['APPROVED','FILL','COMPLETED'].includes(r.status)).reduce((s,r)=>s+Number(r.current_liters||0),0)
 const waiting=rows.filter(r=>['REQUEST','SITE','DEPT','HEAD'].includes(r.status)).length
 return <div className="d-home">
  {open.length>0&&<button className="d-alert" onClick={onHistory}><AlertCircle size={18}/><span><b>KM/HM akhir belum diisi</b><small>{open[0].unit_label}{open.length>1?` +${open.length-1}`:''}</small></span><ChevronRight size={18}/></button>}
  <div className="d-stats">
   <div><small>Bulan ini</small><b>{L(liters)}<em> L</em></b><i>disetujui</i></div>
   <div><small>Pengajuan</small><b>{mine.length}</b><i>bulan ini</i></div>
   <div><small>Menunggu</small><b>{waiting}</b><i>diproses</i></div>
  </div>
  <div className="d-sec"><h3>Terakhir, {name.split(' ')[0]||'Anda'}</h3><button onClick={onHistory}>Lihat semua</button></div>
  {rows.length===0&&<p className="d-empty">Belum ada pengajuan. Tekan <b>Ajukan</b> di bawah untuk memulai.</p>}
  <ul className="d-list">{rows.slice(0,5).map(r=>{const [t,tone]=label[r.status]||[r.status,'wait'];return <li key={r.id} className={tone}>
   <span className="d-ic"><Droplets size={18}/></span><span className="d-m"><b>{r.unit_label}</b><small>{r.station_label} · {when(r.created_at)}</small></span>
   <span className="d-r"><b>{L(r.current_liters||r.requested_liters)} L</b><i className={'d-chip '+tone}>{t}</i></span></li>})}</ul>
 </div>
}

type StationOpt={id:string;name:string;site_id:string;site_name:string;ready:boolean;reason:string|null}
const QUICK=[20,50,100,200]
const PURPOSES=['Operasional lapangan','Perjalanan dinas','Angkut material','Genset / mesin']

/** Formulir GO: satu layar, chip cepat, tombol GO oranye di bawah. */
export function GoSheet({data,onClose,onDone}:{data:DataMap;onClose:()=>void;onDone:()=>void}){
 const [q,setQ]=useState(''),[unit,setUnit]=useState(''),[site,setSite]=useState(''),[station,setStation]=useState('')
 const [liters,setLiters]=useState(''),[purpose,setPurpose]=useState(''),[detail,setDetail]=useState(''),[meter,setMeter]=useState('')
 const [state,setState]=useState<{blocked:boolean;message:string;last_meter_end:number|null}|null>(null)
 const [checking,setChecking]=useState(false),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false)
 const [id]=useState(()=>crypto.randomUUID())
 const units=useMemo(()=>data.units.filter(u=>u.is_active===true&&[u.unit_code,u.registration_plate,u.unit_number,u.brand,u.model].join(' ').toLowerCase().includes(q.trim().toLowerCase())).slice(0,40),[data.units,q])
 const sel=data.units.find(u=>String(u.id)===unit)
 const mt=String(sel?.meter_type||'').toUpperCase()
 /* Daftar lokasi mengikuti tangki/stasiun aktif di server, lengkap dengan status kesiapan alur persetujuannya. */
 const [opts,setOpts]=useState<StationOpt[]|null>(null)
 useEffect(()=>{
  if(!supabase)return
  let live=true
  void supabase.rpc('hrb_v15_station_options').then(r=>{
   if(!live)return
   if(r.error||!Array.isArray(r.data)){setOpts(null);return}
   setOpts((r.data as Record<string,unknown>[]).map(o=>({id:String(o.id),name:String(o.name||''),site_id:String(o.site_id||''),site_name:String(o.site_name||''),ready:o.ready===true,reason:o.reason?String(o.reason):null})))
  })
  return()=>{live=false}
 },[])
 const all:StationOpt[]=opts??data.fuel_stations.filter(st=>st.is_active===true).map(st=>({id:String(st.id),name:textValue(st,'name'),site_id:String(st.site_id),site_name:textValue(data.sites.find(s=>String(s.id)===String(st.site_id))||{},'name'),ready:true,reason:null}))
 const sites=[...new Map(all.map(o=>[o.site_id,{id:o.site_id,name:o.site_name||o.name,ready:all.some(x=>x.site_id===o.site_id&&x.ready)}])).values()]
 const stations=all.filter(st=>st.site_id===site)
 const noneReady=opts!==null&&opts.length>0&&!opts.some(o=>o.ready)
 useEffect(()=>{
  setState(null);setMeter('');if(!unit||!supabase)return
  let live=true;setChecking(true)
  void supabase.rpc('hrb_v072_unit_state',{p_unit:unit}).then(r=>{if(!live)return;setChecking(false);if(r.error)setErr('Status meter: '+errText(r.error));else setState(r.data as typeof state)})
  return()=>{live=false}
 },[unit])
 function pickSite(v:string){setErr('');setSite(v);const m=all.filter(st=>st.site_id===v&&st.ready);setStation(m.length===1?m[0].id:'')}
 const meterOk=meter.trim()!==''&&Number.isFinite(Number(meter))&&Number(meter)>=0
 const finalPurpose=[purpose,detail.trim()].filter(Boolean).join(' · ')
 const ready=!!sel&&['KM','HM'].includes(mt)&&!!state&&!state.blocked&&!checking&&meterOk&&!!station&&Number(liters)>0&&finalPurpose.length>=3
 async function submit(){
  const c=supabase;if(!c||!ready||busy)return
  setBusy(true);setErr('')
  try{
   const r=await c.rpc('hrb_v072_submit',{p_id:id,p_unit:unit,p_station:station,p_liters:Number(liters),p_purpose:finalPurpose,p_meter_type:mt,p_meter_start:Number(meter)})
   if(r.error)throw r.error
   setDone(true);setTimeout(onDone,1300)
  }catch(x){setErr(explain(x))}finally{setBusy(false)}
 }
 if(done)return <div className="d-sheet" role="dialog" aria-modal="true" aria-label="Pengajuan terkirim"><div className="d-body"><div className="d-in"><div className="d-done"><span><Check size={46}/></span><b>Terkirim</b><small>Menunggu pemeriksaan admin</small></div></div></div></div>
 return <Screen title="Ajukan" sub="Pengisian dari tangki site" onClose={onClose} footer={<>
   {err&&<div className="d-warn big"><AlertCircle size={16}/>{err}</div>}
   <button className="d-gobtn" disabled={!ready||busy} onClick={()=>void submit()}>{busy?'Mengirim…':'Kirim pengajuan'}</button></>}>
   <section className="d-card">
    <h4><Truck size={16}/>Kendaraan / mesin</h4>
    {sel?<div className="d-picked"><span><b>{textValue(sel,'unit_code')}</b><small>{textValue(sel,'registration_plate')||'—'} · {[textValue(sel,'brand'),textValue(sel,'model')].filter(Boolean).join(' ')||mt}</small></span><button type="button" onClick={()=>setUnit('')}>Ganti</button></div>
    :<><div className="d-search"><Search size={17}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Cari kode, plat, merek"/></div>
     <ul className="d-units">{units.map(u=><li key={String(u.id)}><button type="button" onClick={()=>setUnit(String(u.id))}><b>{textValue(u,'unit_code')}</b><small>{textValue(u,'registration_plate')||'—'} · {textValue(u,'brand')} {textValue(u,'model')}</small></button></li>)}
      {!units.length&&<li className="d-empty">Unit tidak ditemukan.</li>}</ul></>}
   </section>
   {sel&&<section className="d-card">
    <h4><Gauge size={16}/>{mt||'KM/HM'} awal</h4>
    <div className="d-big"><input inputMode="decimal" type="number" min="0" step="0.01" value={meter} onChange={e=>setMeter(e.target.value)} placeholder="0"/><span>{mt}</span></div>
    {checking&&<small className="d-hint">Memeriksa meter…</small>}
    {state?.last_meter_end!=null&&<small className="d-hint">Terakhir tercatat {L(state.last_meter_end)} {mt}</small>}
    {state?.blocked&&<div className="d-warn"><AlertCircle size={16}/>{state.message}</div>}
    {!['KM','HM'].includes(mt)&&<div className="d-warn"><AlertCircle size={16}/>Jenis meter unit belum diatur. Hubungi admin.</div>}
   </section>}
   <section className="d-card">
    <h4><MapPin size={16}/>Isi di</h4>
    <div className="d-chips">{sites.map(s=><button type="button" key={s.id} className={(site===s.id?'on':'')+(s.ready?'':' off')} aria-disabled={!s.ready} onClick={()=>s.ready?pickSite(s.id):setErr('Lokasi '+s.name+' belum bisa dipakai: '+(all.find(o=>o.site_id===s.id&&o.reason)?.reason||'alur persetujuan belum lengkap')+'. Hubungi admin.')}>{s.name}</button>)}</div>
    {noneReady&&<div className="d-warn"><AlertCircle size={16}/>Belum ada lokasi yang siap menerima pengajuan. Admin perlu melengkapi Atasan Site, Admin Logistik Site, dan Kepala Logistik.</div>}
    {site&&stations.length>1&&<div className="d-chips sub">{stations.map(s=><button type="button" key={s.id} className={(station===s.id?'on':'')+(s.ready?'':' off')} aria-disabled={!s.ready} onClick={()=>s.ready?setStation(s.id):setErr(s.name+': '+(s.reason||'belum siap')+'. Hubungi admin.')}>{s.name}</button>)}</div>}
   </section>
   <section className="d-card">
    <h4><Droplets size={16}/>Jumlah solar</h4>
    <div className="d-big"><input inputMode="decimal" type="number" min="1" step="any" value={liters} onChange={e=>setLiters(e.target.value)} placeholder="0"/><span>L</span></div>
    <div className="d-chips">{QUICK.map(n=><button type="button" key={n} className={Number(liters)===n?'on':''} onClick={()=>setLiters(String(n))}>{n} L</button>)}</div>
   </section>
   <section className="d-card">
    <h4>Keperluan</h4>
    <div className="d-chips">{PURPOSES.map(p=><button type="button" key={p} className={purpose===p?'on':''} onClick={()=>setPurpose(purpose===p?'':p)}>{p}</button>)}</div>
    <input className="d-txt" value={detail} onChange={e=>setDetail(e.target.value)} placeholder="Tujuan / catatan singkat"/>
   </section>
 </Screen>
}
