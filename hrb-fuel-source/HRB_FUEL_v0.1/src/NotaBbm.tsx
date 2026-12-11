import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, Camera, Check, Download, Fuel, Image as ImageIcon, LocateFixed, Map as MapIcon, MapPin, Receipt, RefreshCw, Search, X } from 'lucide-react'
import { supabase, textValue, type DataMap, type DataRow } from './lib'

/**
 * HRB FUEL v0.8 — Nota BBM (diadopsi dari HRB FuelLog v2).
 * Driver mencatat pembelian BBM di luar tangki perusahaan (SPBU / Pertamini / kios):
 * liter, Rp, KM/HM, foto nota, lokasi GPS. Tanpa approval dan tidak mengubah stok tangki.
 * Fitur tersembunyi: dibuka dengan mengetuk tulisan versi 5x cepat (disimpan per perangkat).
 * Otorisasi tetap di server (RPC hrb_v08_* + policy storage bucket hrb-nota).
 */

export const NOTA_UNLOCK_KEY='hrb_fuel_nota_unlock'
export function readNotaUnlock(){try{return window.localStorage.getItem(NOTA_UNLOCK_KEY)==='1'}catch{return false}}
export function writeNotaUnlock(on:boolean){try{if(on)window.localStorage.setItem(NOTA_UNLOCK_KEY,'1');else window.localStorage.removeItem(NOTA_UNLOCK_KEY)}catch{/* storage diblokir */}}

/** Hitung ketukan cepat; panggil onTrigger saat mencapai 5 ketukan dalam 2,5 detik. */
export function useSecretTap(onTrigger:()=>void,count=5){
 const taps=useRef<number[]>([])
 return useCallback(()=>{
  const now=Date.now()
  taps.current=[...taps.current.filter(t=>now-t<2500),now]
  if(taps.current.length>=count){taps.current=[];onTrigger()}
 },[onTrigger,count])
}

export type NotaPurchase={
 id:string;unit_id:string;unit_label:string;unit_type?:string;driver_name?:string;
 site_id?:string|null;site_name?:string|null;fuel_type:string;liters:number;
 price_per_liter:number|null;total_rp:number;meter_type:string;meter_value:number|null;
 latitude:number|null;longitude:number|null;gps_accuracy_m?:number|null;location_manual:boolean;
 place_note:string;photo_path:string;meter_photo_path?:string;note:string;purchased_at:string;
 trip_id?:string|null;trip_code?:string|null;trip_destination?:string|null
}
type MapNota={kind:'NOTA';id:string;lat:number;lng:number;label:string;who:string;liters:number;total_rp:number;manual:boolean;at:string;site:string|null}
type MapTank={kind:'TANGKI';id:string;lat:number;lng:number;label:string;site:string|null;fills:number;liters:number;last_at:string}
type MapData={nota:MapNota[];tangki:MapTank[]}

export const fuelTypes=[
 {value:'SOLAR',label:'Solar',price:6800},
 {value:'DEXLITE',label:'Dexlite',price:13300},
 {value:'PERTAMINA_DEX',label:'Pertamina Dex',price:13600},
 {value:'PERTALITE',label:'Pertalite',price:10000},
 {value:'PERTAMAX',label:'Pertamax',price:12500},
 {value:'LAINNYA',label:'Lainnya',price:0}
] as const
const fuelLabel=(v:string)=>fuelTypes.find(f=>f.value===v)?.label||v
export const rp=(v:number|null|undefined)=>v==null?'—':'Rp '+Math.round(Number(v)).toLocaleString('id-ID')
export const lt=(v:number|null|undefined)=>v==null?'—':Number(v).toLocaleString('id-ID',{maximumFractionDigits:2})+' L'
const dt=(v:string)=>{const d=new Date(v);return Number.isNaN(d.getTime())?'—':d.toLocaleString('id-ID',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}
export const num=(s:string)=>{const n=Number(String(s).replace(/\s/g,'').replace(',','.'));return Number.isFinite(n)?n:NaN}
const escMap:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}
const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>escMap[c]||c)
const localNow=()=>{const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,16)}

export function errText(e:unknown){
 if(e&&typeof e==='object'){
  const o=e as Record<string,unknown>
  if(o.code==='PGRST202')return /trip/i.test(String(o.message||''))?'SQL HRB_FAST_v0.15_perjalanan.sql belum terpasang di Supabase.':'SQL HRB_FUEL_v0.8_nota_bbm.sql belum terpasang di Supabase.'
  const m=[o.message,o.details,o.hint].filter((x):x is string=>typeof x==='string'&&x.trim().length>0)
  if(m.length){
   const t=m.join(' | ')
   return /bucket not found/i.test(t)?'Penyimpanan foto nota belum disiapkan (jalankan SQL v0.8).':t
  }
 }
 return e instanceof Error?e.message:'Terjadi kesalahan. Periksa koneksi lalu coba lagi.'
}

/** Perkecil foto (maks 1024 px, JPEG ±150 KB) dan beri stempel teks di bawah seperti FuelLog. */
export async function compressPhoto(file:File,stamp:string[]):Promise<Blob>{
 const url=URL.createObjectURL(file)
 try{
  const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
   const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(new Error('Foto tidak dapat dibaca. Ambil ulang foto nota.'));i.src=url
  })
  const scale=Math.min(1,1024/Math.max(img.naturalWidth,img.naturalHeight))
  const w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale))
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('Perangkat tidak mendukung pemrosesan foto')
  ctx.drawImage(img,0,0,w,h)
  const lines=stamp.filter(Boolean).slice(0,3)
  if(lines.length){
   const fs=Math.max(13,Math.round(w/52)),pad=Math.round(fs*.6),bar=lines.length*(fs+6)+pad*2
   ctx.fillStyle='rgba(10,16,28,.62)';ctx.fillRect(0,h-bar,w,bar)
   ctx.fillStyle='#fff';ctx.font=`600 ${fs}px system-ui,sans-serif`;ctx.textBaseline='top'
   lines.forEach((l,ix)=>ctx.fillText(l.slice(0,90),pad,h-bar+pad+ix*(fs+6)))
  }
  return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Gagal memproses foto')),'image/jpeg',0.72))
 }finally{URL.revokeObjectURL(url)}
}

export function unitLabel(u:DataRow){
 const parts=[textValue(u,'registration_plate'),textValue(u,'unit_code'),[textValue(u,'brand'),textValue(u,'model')].filter(Boolean).join(' ')].filter(Boolean)
 return parts.filter((x,i)=>parts.findIndex(y=>y.replace(/\s+/g,'').toLowerCase()===x.replace(/\s+/g,'').toLowerCase())===i).join(' · ')
}

export function NotaPhotoModal({path,title,onClose}:{path:string;title:string;onClose:()=>void}){
 const [url,setUrl]=useState(''),[err,setErr]=useState('')
 useEffect(()=>{
  let live=true
  const client=supabase
  if(!client){setErr('Koneksi Supabase tidak tersedia');return}
  client.storage.from('hrb-nota').createSignedUrl(path,600).then(r=>{
   if(!live)return
   if(r.error||!r.data?.signedUrl)setErr(r.error?errText(r.error):'Foto tidak ditemukan');else setUrl(r.data.signedUrl)
  }).catch(e=>{if(live)setErr(errText(e))})
  return()=>{live=false}
 },[path])
 return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
  <div className="modal nota-photo-modal" onClick={e=>e.stopPropagation()}>
   <div className="modal-header"><div><div className="eyebrow">FOTO NOTA BBM</div><h2>{title}</h2></div>
    <button className="icon-button" onClick={onClose} aria-label="Tutup"><X size={18}/></button></div>
   <div className="modal-body nota-photo-body">
    {err?<div className="error"><AlertCircle size={16}/>{err}</div>:url?<img src={url} alt={'Foto nota '+title}/>:<div className="boot-spinner"/>}
   </div>
   {url&&<div className="modal-footer"><a className="btn outline" href={url} target="_blank" rel="noreferrer"><Download size={16}/> Buka ukuran asli</a></div>}
  </div>
 </div>
}

/* ------------------------------ DRIVER: CATAT NOTA ------------------------------ */

export function NotaBbmPage({data,userId}:{data:DataMap;userId:string}){
 const units=useMemo(()=>data.units.filter(u=>u.is_active!==false),[data.units])
 const [unitId,setUnitId]=useState(()=>{try{return window.localStorage.getItem('hrb_nota_last_unit')||''}catch{return ''}})
 const [unitQuery,setUnitQuery]=useState('')
 const [pickUnit,setPickUnit]=useState(false)
 const [fuel,setFuel]=useState<string>('SOLAR')
 const [price,setPrice]=useState('')
 const [total,setTotal]=useState('')
 const [liters,setLiters]=useState('')
 const [lastEdit,setLastEdit]=useState<'total'|'liters'>('total')
 const [meter,setMeter]=useState('')
 const [place,setPlace]=useState('')
 const [note,setNote]=useState('')
 const [boughtAt,setBoughtAt]=useState(localNow)
 const [photo,setPhoto]=useState<File|null>(null)
 const [preview,setPreview]=useState('')
 const [gps,setGps]=useState<{lat:number;lng:number;acc:number}|null>(null)
 const [gpsState,setGpsState]=useState<'idle'|'busy'|'ok'|'fail'>('idle')
 const [gpsMsg,setGpsMsg]=useState('')
 const [manual,setManual]=useState(false)
 const [mLat,setMLat]=useState(''),[mLng,setMLng]=useState('')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState(''),[success,setSuccess]=useState('')
 const [mine,setMine]=useState<NotaPurchase[]>([])
 const [mineErr,setMineErr]=useState('')
 const [viewing,setViewing]=useState<NotaPurchase|null>(null)
 const unit=units.find(u=>String(u.id)===unitId)||null
 const meterType=unit?textValue(unit,'meter_type'):''

 useEffect(()=>{
  try{const saved=window.localStorage.getItem('hrb_nota_price_'+fuel);setPrice(saved||String(fuelTypes.find(f=>f.value===fuel)?.price||''))}
  catch{setPrice(String(fuelTypes.find(f=>f.value===fuel)?.price||''))}
 },[fuel])
 useEffect(()=>{
  const p=num(price)
  if(!(p>0))return
  if(lastEdit==='total'){const t=num(total);if(t>=0&&total!=='')setLiters((t/p).toFixed(2))}
  else{const l=num(liters);if(l>0)setTotal(String(Math.round(l*p)))}
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[price])
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview)},[preview])

 const locate=useCallback(()=>{
  if(!navigator.geolocation){setGpsState('fail');setGpsMsg('GPS tidak tersedia di perangkat ini.');return}
  setGpsState('busy');setGpsMsg('Mengambil lokasi…')
  navigator.geolocation.getCurrentPosition(
   p=>{setGps({lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy)});setGpsState('ok');setGpsMsg('')},
   e=>{setGpsState('fail');setGpsMsg(e.code===1?'Izin lokasi ditolak. Aktifkan lokasi atau isi manual.':'Sinyal GPS lemah. Coba lagi atau isi manual.')},
   {enableHighAccuracy:true,timeout:20000,maximumAge:60000})
 },[])
 useEffect(()=>{locate()},[locate])

 const loadMine=useCallback(async()=>{
  const client=supabase
  if(!client)return
  const r=await client.rpc('hrb_v08_my_purchases',{p_limit:30})
  if(r.error){setMineErr(errText(r.error));return}
  setMineErr('');setMine(Array.isArray(r.data)?r.data as NotaPurchase[]:[])
 },[])
 useEffect(()=>{void loadMine()},[loadMine])

 const matches=useMemo(()=>{
  const q=unitQuery.trim().toLowerCase().replace(/\s+/g,'')
  const list=q?units.filter(u=>unitLabel(u).toLowerCase().replace(/\s+/g,'').includes(q)):units
  return list.slice(0,12)
 },[units,unitQuery])

 function onTotal(v:string){setTotal(v);setLastEdit('total');const p=num(price),t=num(v);if(p>0&&t>=0&&v!=='')setLiters((t/p).toFixed(2))}
 function onLiters(v:string){setLiters(v);setLastEdit('liters');const p=num(price),l=num(v);if(p>0&&l>0)setTotal(String(Math.round(l*p)))}
 function onPhoto(f:File|null){
  setPhoto(f)
  setPreview(old=>{if(old)URL.revokeObjectURL(old);return f?URL.createObjectURL(f):''})
 }
 function resetForm(){
  setTotal('');setLiters('');setMeter('');setPlace('');setNote('');setBoughtAt(localNow());onPhoto(null);setLastEdit('total')
 }

 async function submit(e:FormEvent){
  e.preventDefault()
  setError('');setSuccess('')
  const client=supabase
  if(!client){setError('Koneksi Supabase tidak tersedia');return}
  const l=num(liters),t=num(total),p=num(price)
  if(!unit){setError('Pilih unit terlebih dahulu');return}
  if(!(l>0)){setError('Isi jumlah liter');return}
  if(!(t>=0)||total===''){setError('Isi total Rp sesuai nota');return}
  if(!photo){setError('Foto nota wajib diambil');return}
  let lat:number|null=null,lng:number|null=null,acc:number|null=null,isManual=false
  if(manual){
   const a=num(mLat),b=num(mLng)
   if(mLat!==''||mLng!==''){
    if(!(a>=-90&&a<=90&&b>=-180&&b<=180)){setError('Koordinat manual tidak valid');return}
    lat=a;lng=b
   }
   isManual=true
  }else if(gps){lat=gps.lat;lng=gps.lng;acc=gps.acc}
  else isManual=true
  const when=new Date(boughtAt)
  if(Number.isNaN(when.getTime())){setError('Tanggal beli tidak valid');return}
  setBusy(true)
  try{
   const label=unitLabel(unit)
   const blob=await compressPhoto(photo,[
    `${label}`,
    `${when.toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'})} · ${lt(l)} · ${rp(t)}`,
    lat!=null&&lng!=null?`GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}${isManual?' (manual)':''}`:'Lokasi tidak tersedia'
   ])
   const path=`${userId}/${new Date().toISOString().slice(0,7)}/${crypto.randomUUID()}.jpg`
   const up=await client.storage.from('hrb-nota').upload(path,blob,{contentType:'image/jpeg',upsert:false})
   if(up.error)throw up.error
   const r=await client.rpc('hrb_v08_create_purchase',{p:{
    unit_id:unit.id,fuel_type:fuel,liters:l,total_rp:t,price_per_liter:p>0?p:null,
    meter_value:meter===''?null:num(meter),latitude:lat,longitude:lng,gps_accuracy_m:acc,
    location_manual:isManual,place_note:place.trim(),photo_path:path,note:note.trim(),
    purchased_at:when.toISOString()
   }})
   if(r.error)throw r.error
   try{window.localStorage.setItem('hrb_nota_last_unit',String(unit.id));if(p>0)window.localStorage.setItem('hrb_nota_price_'+fuel,String(p))}catch{/* abaikan */}
   setSuccess(`Nota tersimpan · ${label} · ${lt(l)} · ${rp(t)}`)
   resetForm()
   void loadMine()
   window.scrollTo({top:0,behavior:'smooth'})
  }catch(err){setError(errText(err))}
  finally{setBusy(false)}
 }

 const monthTotal=useMemo(()=>{
  const ym=new Date().toISOString().slice(0,7)
  const rows=mine.filter(m=>String(m.purchased_at).slice(0,7)===ym)
  return {n:rows.length,l:rows.reduce((s,m)=>s+Number(m.liters||0),0),t:rows.reduce((s,m)=>s+Number(m.total_rp||0),0)}
 },[mine])

 return <div className="page-content fl-page">
  <div className="fl-hero">
   <div className="fl-hero-row"><span className="fl-logo"><Receipt size={22}/></span>
    <div><h1>Beli BBM · Nota</h1><p>SPBU, Pertamini, atau kios</p></div></div>
   <div className="fl-k3">
    <div><small>Nota bulan ini</small><b>{monthTotal.n}</b></div>
    <div><small>Liter</small><b>{lt(monthTotal.l)}</b></div>
    <div><small>Total</small><b>{rp(monthTotal.t)}</b></div>
   </div>
  </div>
  {success&&<div className="fl-toast ok"><Check size={18}/>{success}</div>}
  {error&&<div className="error" role="alert"><AlertCircle size={16}/>{error}</div>}

  <form className="fl-form" onSubmit={e=>void submit(e)}>
   <section className="fl-card">
    <div className="fl-card-title">1 · Unit</div>
    {unit&&!pickUnit?<button type="button" className="fl-unit" onClick={()=>setPickUnit(true)}>
      <span className="fl-unit-ic"><Fuel size={22}/></span>
      <span><b>{textValue(unit,'registration_plate')||textValue(unit,'unit_code')}</b>
       <small>{unitLabel(unit)} · meter {meterType||'—'}</small></span>
      <span className="fl-link">Ganti</span>
     </button>
    :<div className="fl-unit-pick">
      <label className="search-field"><Search size={16}/><input autoFocus={pickUnit} value={unitQuery} onChange={e=>setUnitQuery(e.target.value)} placeholder="Cari nopol / kode unit"/></label>
      <div className="fl-unit-list">
       {matches.map(u=><button type="button" key={String(u.id)} className={String(u.id)===unitId?'on':''}
         onClick={()=>{setUnitId(String(u.id));setPickUnit(false);setUnitQuery('')}}>
         <b>{textValue(u,'registration_plate')||textValue(u,'unit_code')}</b><small>{unitLabel(u)}</small></button>)}
       {!matches.length&&<p className="fl-muted">Unit tidak ditemukan. Hubungi admin logistik untuk menambah unit.</p>}
      </div>
     </div>}
   </section>

   <section className="fl-card">
    <div className="fl-card-title">2 · BBM & nota</div>
    <div className="fl-chips">{fuelTypes.map(f=><button type="button" key={f.value} className={fuel===f.value?'on':''} onClick={()=>setFuel(f.value)}>{f.label}</button>)}</div>
    <div className="fl-grid2">
     <label className="fl-field"><span>Total Rp <i>*</i></span><input inputMode="numeric" value={total} onChange={e=>onTotal(e.target.value.replace(/[^\d]/g,''))} placeholder="mis. 340000"/>
      <small>{total?rp(num(total)):'Sesuai angka di nota'}</small></label>
     <label className="fl-field"><span>Liter <i>*</i></span><input inputMode="decimal" value={liters} onChange={e=>onLiters(e.target.value.replace(/[^\d.,]/g,''))} placeholder="mis. 50"/>
      <small>Terhitung otomatis, boleh diubah</small></label>
     <label className="fl-field"><span>Harga / liter</span><input inputMode="numeric" value={price} onChange={e=>setPrice(e.target.value.replace(/[^\d]/g,''))} placeholder="Harga acuan"/>
      <small>Harga acuan, sesuaikan dengan nota</small></label>
     {(meterType==='KM'||meterType==='HM')&&<label className="fl-field"><span>{meterType} saat isi</span><input inputMode="decimal" value={meter} onChange={e=>setMeter(e.target.value.replace(/[^\d.,]/g,''))} placeholder={meterType==='KM'?'Odometer':'Hour meter'}/></label>}
     <label className="fl-field"><span>Tanggal & jam beli</span><input type="datetime-local" value={boughtAt} onChange={e=>setBoughtAt(e.target.value)}/></label>
     <label className="fl-field"><span>Nama tempat</span><input value={place} maxLength={160} onChange={e=>setPlace(e.target.value)} placeholder="mis. SPBU Kintap (opsional)"/></label>
    </div>
   </section>

   <section className="fl-card">
    <div className="fl-card-title">3 · Foto nota <i>*</i></div>
    <label className={'fl-photo'+(preview?' has':'')}>
     <input type="file" accept="image/*" capture="environment" onChange={e=>onPhoto(e.target.files?.[0]||null)}/>
     {preview?<img src={preview} alt="Pratinjau foto nota"/>:<span><Camera size={30}/><b>Ambil foto nota</b><small>Pastikan angka liter & total terbaca</small></span>}
    </label>
    {preview&&<button type="button" className="fl-link" onClick={()=>onPhoto(null)}>Ulangi foto</button>}
   </section>

   <section className="fl-card">
    <div className="fl-card-title">4 · Lokasi</div>
    {!manual?<div className={'fl-gps '+gpsState}>
      <MapPin size={20}/>
      <div>{gpsState==='ok'&&gps?<><b>{gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}</b><small>Akurasi ±{gps.acc} m</small></>
       :<><b>{gpsState==='busy'?'Mengambil lokasi…':'Lokasi belum didapat'}</b><small>{gpsMsg||'Aktifkan GPS di HP'}</small></>}</div>
      <button type="button" className="fl-link" onClick={locate} disabled={gpsState==='busy'}><LocateFixed size={16}/> Ulang</button>
     </div>
    :<div className="fl-grid2">
      <label className="fl-field"><span>Latitude</span><input inputMode="decimal" value={mLat} onChange={e=>setMLat(e.target.value)} placeholder="-3.71234"/></label>
      <label className="fl-field"><span>Longitude</span><input inputMode="decimal" value={mLng} onChange={e=>setMLng(e.target.value)} placeholder="115.61234"/></label>
     </div>}
    <button type="button" className="fl-link" onClick={()=>setManual(m=>!m)}>{manual?'Pakai GPS otomatis':'Sinyal buruk? Isi lokasi manual'}</button>
    {manual&&<small className="fl-muted">Lokasi manual akan ditandai untuk admin.</small>}
   </section>

   <label className="fl-field fl-card"><span>Catatan</span><input value={note} maxLength={500} onChange={e=>setNote(e.target.value)} placeholder="Opsional, mis. isi untuk perjalanan besok pagi"/></label>

   <button className="fl-cta" type="submit" disabled={busy}>{busy?<><RefreshCw size={18} className="spin"/> Menyimpan…</>:<><Check size={19}/> Simpan nota</>}</button>
  </form>

  <div className="fl-section-head"><h2>Riwayat nota saya</h2><button type="button" className="fl-link" onClick={()=>void loadMine()}><RefreshCw size={15}/> Muat ulang</button></div>
  {mineErr&&<div className="error"><AlertCircle size={16}/>{mineErr}</div>}
  <div className="fl-list">
   {mine.map(m=><button type="button" key={m.id} className="fl-row" onClick={()=>setViewing(m)}>
     <span className="fl-row-ic"><Receipt size={18}/></span>
     <span className="fl-row-main"><b>{m.unit_label}</b><small>{dt(m.purchased_at)} · {fuelLabel(m.fuel_type)}{m.place_note?' · '+m.place_note:''}</small></span>
     <span className="fl-row-num"><b>{lt(m.liters)}</b><small>{rp(m.total_rp)}</small></span>
    </button>)}
   {!mine.length&&!mineErr&&<p className="fl-muted fl-empty">Belum ada nota tercatat.</p>}
  </div>
  {viewing&&<NotaPhotoModal path={viewing.photo_path} title={`${viewing.unit_label} · ${lt(viewing.liters)}`} onClose={()=>setViewing(null)}/>}
 </div>
}

/* ------------------------------ PETA (Leaflet via CDN) ------------------------------ */

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { L?: any } }
let leafletPromise:Promise<any>|null=null
function loadLeaflet():Promise<any>{
 if(window.L)return Promise.resolve(window.L)
 if(leafletPromise)return leafletPromise
 leafletPromise=new Promise((resolve,reject)=>{
  const css=document.createElement('link');css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';document.head.appendChild(css)
  const s=document.createElement('script');s.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';s.async=true
  s.onload=()=>window.L?resolve(window.L):reject(new Error('Peta gagal dimuat'))
  s.onerror=()=>{leafletPromise=null;reject(new Error('Peta gagal dimuat. Periksa koneksi internet.'))}
  document.head.appendChild(s)
 })
 return leafletPromise
}

export function FillMap({map,onOpenNota}:{map:MapData;onOpenNota:(id:string)=>void}){
 const box=useRef<HTMLDivElement|null>(null)
 const inst=useRef<any>(null)
 const layer=useRef<any>(null)
 const [err,setErr]=useState('')
 const openRef=useRef(onOpenNota)
 openRef.current=onOpenNota
 const dataRef=useRef(map)
 dataRef.current=map
 useEffect(()=>{
  let live=true
  loadLeaflet().then(L=>{
   if(!live||!box.current||inst.current)return
   const m=L.map(box.current,{zoomControl:true,attributionControl:true}).setView([-3.45,115.55],8)
   L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(m)
   inst.current=m;layer.current=L.layerGroup().addTo(m)
   setTimeout(()=>m.invalidateSize(),120)
   draw()
  }).catch(e=>{if(live)setErr(errText(e))})
  return()=>{live=false;if(inst.current){inst.current.remove();inst.current=null;layer.current=null}}
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])
 function draw(){
  const L=window.L,m=inst.current,g=layer.current
  const map=dataRef.current
  if(!L||!m||!g)return
  g.clearLayers()
  const pts:[number,number][]=[]
  const maxL=Math.max(1,...map.tangki.map(t=>Number(t.liters)||0))
  map.tangki.forEach(t=>{
   const r=9+Math.round(13*Math.sqrt((Number(t.liters)||0)/maxL))
   L.circleMarker([t.lat,t.lng],{radius:r,color:'#0a7a6b',weight:2,fillColor:'#16b49c',fillOpacity:.45})
    .bindPopup(`<b>${esc(t.label)}</b><br>${esc(t.site||'')}<br>${t.fills} pengisian · ${esc(lt(t.liters))}<br><small>Terakhir ${esc(dt(t.last_at))}</small>`).addTo(g)
   pts.push([t.lat,t.lng])
  })
  map.nota.forEach(n=>{
   const mk=L.circleMarker([n.lat,n.lng],{radius:7,color:n.manual?'#9a5f06':'#c2410c',weight:2,fillColor:n.manual?'#f5b041':'#ff6b35',fillOpacity:.9,dashArray:n.manual?'3 3':undefined})
   mk.bindPopup(`<b>${esc(n.label)}</b><br>${esc(n.who)} · ${esc(dt(n.at))}<br>${esc(lt(n.liters))} · ${esc(rp(n.total_rp))}${n.manual?'<br><i>Lokasi manual</i>':''}<br><a href="#" data-nota="${esc(n.id)}">Lihat foto nota</a>`)
   mk.on('popupopen',(ev:any)=>{
    const a=ev.popup.getElement()?.querySelector('a[data-nota]')
    if(a)a.addEventListener('click',(ce:Event)=>{ce.preventDefault();openRef.current(n.id)},{once:true})
   })
   mk.addTo(g);pts.push([n.lat,n.lng])
  })
  if(pts.length===1)m.setView(pts[0],13)
  else if(pts.length>1)m.fitBounds(L.latLngBounds(pts),{padding:[28,28],maxZoom:14})
 }
 useEffect(()=>{draw()
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[map])
 return <div className="fl-map-wrap">
  {err&&<div className="error"><AlertCircle size={16}/>{err}</div>}
  <div ref={box} className="fl-map" role="region" aria-label="Peta lokasi isi BBM"/>
  <div className="fl-map-legend"><span><i className="dot nota"/>Nota BBM (GPS)</span><span><i className="dot manual"/>Lokasi manual</span><span><i className="dot tank"/>Tangki perusahaan (besar = liter)</span></div>
 </div>
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* ------------------------------ ADMIN: NOTA BBM & PETA ------------------------------ */

const isoDate=(d:Date)=>{const x=new Date(d);x.setMinutes(x.getMinutes()-x.getTimezoneOffset());return x.toISOString().slice(0,10)}

export function NotaAdminPage({data}:{data:DataMap}){
 const [from,setFrom]=useState(()=>{const d=new Date();d.setDate(d.getDate()-30);return isoDate(d)})
 const [to,setTo]=useState(()=>isoDate(new Date()))
 const [site,setSite]=useState('')
 const [q,setQ]=useState('')
 const [rows,setRows]=useState<NotaPurchase[]>([])
 const [map,setMap]=useState<MapData>({nota:[],tangki:[]})
 const [loading,setLoading]=useState(false)
 const [error,setError]=useState('')
 const [viewing,setViewing]=useState<NotaPurchase|null>(null)
 const sites=useMemo(()=>data.sites.filter(s=>s.is_active!==false),[data.sites])

 const load=useCallback(async()=>{
  const client=supabase
  if(!client)return
  setLoading(true);setError('')
  try{
   const args={p_from:from,p_to:to,p_site:site||null}
   const [a,b]=await Promise.all([client.rpc('hrb_v08_list_purchases',args),client.rpc('hrb_v08_fill_map',args)])
   if(a.error)throw a.error
   if(b.error)throw b.error
   setRows(Array.isArray(a.data)?a.data as NotaPurchase[]:[])
   const m=b.data as Partial<MapData>|null
   setMap({nota:Array.isArray(m?.nota)?m!.nota as MapNota[]:[],tangki:Array.isArray(m?.tangki)?m!.tangki as MapTank[]:[]})
  }catch(e){setError(errText(e))}
  finally{setLoading(false)}
 },[from,to,site])
 useEffect(()=>{void load()},[load])

 const shown=useMemo(()=>{
  const s=q.trim().toLowerCase()
  return s?rows.filter(r=>[r.unit_label,r.driver_name,r.place_note,r.site_name,r.note].join(' ').toLowerCase().includes(s)):rows
 },[rows,q])
 const sum=useMemo(()=>{
  const l=shown.reduce((x,r)=>x+Number(r.liters||0),0),t=shown.reduce((x,r)=>x+Number(r.total_rp||0),0)
  return {n:shown.length,l,t,avg:l>0?t/l:0,noGps:shown.filter(r=>r.latitude==null||r.location_manual).length}
 },[shown])

 function exportCsv(){
  const head=['Tanggal','Unit','Driver','Site','BBM','Liter','Harga/L','Total Rp','Meter','Nilai meter','Tempat','Latitude','Longitude','Lokasi manual','Catatan']
  const lines=shown.map(r=>[dt(r.purchased_at),r.unit_label,r.driver_name||'',r.site_name||'',fuelLabel(r.fuel_type),r.liters,r.price_per_liter??'',r.total_rp,r.meter_type,r.meter_value??'',r.place_note,r.latitude??'',r.longitude??'',r.location_manual?'Ya':'Tidak',r.note]
   .map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';'))
  const blob=new Blob(['﻿'+[head.join(';'),...lines].join('\r\n')],{type:'text/csv;charset=utf-8'})
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`nota-bbm_${from}_${to}.csv`;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
 }

 return <div className="page-content">
  <div className="page-title"><div><div className="eyebrow">HRB FAST · FITUR TERSEMBUNYI</div><h1>Nota BBM & Peta Isi</h1>
   <p>Pembelian BBM di luar tangki perusahaan. Tidak memengaruhi stok.</p></div>
   <div className="tool-actions"><button className="btn outline" onClick={()=>void load()} disabled={loading}><RefreshCw size={16} className={loading?'spin':''}/> Muat ulang</button>
    <button className="btn primary" onClick={exportCsv} disabled={!shown.length}><Download size={16}/> Unduh CSV</button></div>
  </div>
  <div className="panel nota-filter">
   <label className="form-field"><span>Dari</span><input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label>
   <label className="form-field"><span>Sampai</span><input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)}/></label>
   <label className="form-field"><span>Site</span><select value={site} onChange={e=>setSite(e.target.value)}><option value="">Semua site</option>{sites.map(s=><option key={String(s.id)} value={String(s.id)}>{textValue(s,'name')}</option>)}</select></label>
   <label className="form-field nota-q"><span>Cari</span><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Nopol, driver, tempat…"/></label>
  </div>
  {error&&<div className="error"><AlertCircle size={16}/>{error}</div>}
  <div className="metric-grid nota-metrics">
   <div className="metric"><div className="metric-icon amber"><Receipt size={21}/></div><div className="metric-value">{sum.n}<span>nota</span></div><div className="metric-label">Nota BBM</div></div>
   <div className="metric"><div className="metric-icon teal"><Fuel size={21}/></div><div className="metric-value">{lt(sum.l)}</div><div className="metric-label">Total liter</div></div>
   <div className="metric"><div className="metric-icon blue"><Receipt size={21}/></div><div className="metric-value">{rp(sum.t)}</div><div className="metric-label">Total belanja · rata {sum.avg?rp(sum.avg)+'/L':'—'}</div></div>
   <div className="metric"><div className="metric-icon violet"><MapPin size={21}/></div><div className="metric-value">{sum.noGps}<span>nota</span></div><div className="metric-label">Lokasi manual / kosong</div></div>
  </div>
  <div className="panel"><div className="panel-head"><div><h3><MapIcon size={16}/> Peta lokasi isi BBM</h3><p>Oranye: nota driver. Hijau: tangki perusahaan.</p></div></div>
   <FillMap map={map} onOpenNota={id=>{const r=rows.find(x=>x.id===id);if(r)setViewing(r)}}/>
  </div>
  <div className="panel master-panel" style={{marginTop:18}}>
   <div className="table-scroll"><table className="data-table">
    <thead><tr><th>Tanggal</th><th>Unit</th><th>Driver</th><th>Site</th><th>BBM</th><th className="right">Liter</th><th className="right">Total</th><th>Tempat / lokasi</th><th>Nota</th></tr></thead>
    <tbody>{shown.map(r=><tr key={r.id}>
     <td>{dt(r.purchased_at)}</td><td className="primary-cell">{r.unit_label}</td><td>{r.driver_name}</td><td>{r.site_name||'—'}</td><td>{fuelLabel(r.fuel_type)}</td>
     <td className="right">{lt(r.liters)}</td><td className="right">{rp(r.total_rp)}</td>
     <td>{r.place_note||'—'}{r.latitude==null?<span className="state-tag off" style={{marginLeft:6}}>tanpa GPS</span>:r.location_manual?<span className="state-tag off" style={{marginLeft:6}}>manual</span>:null}</td>
     <td><button className="small-action" onClick={()=>setViewing(r)}><ImageIcon size={14}/> Lihat</button></td>
    </tr>)}</tbody>
   </table></div>
   {!shown.length&&<div className="empty"><Receipt size={30}/><strong>{loading?'Memuat…':'Belum ada nota pada periode ini'}</strong><p>Nota dicatat driver dari menu Beli BBM (Nota).</p></div>}
  </div>
  {viewing&&<NotaPhotoModal path={viewing.photo_path} title={`${viewing.unit_label} · ${lt(viewing.liters)} · ${viewing.driver_name||''}`} onClose={()=>setViewing(null)}/>}
 </div>
}
