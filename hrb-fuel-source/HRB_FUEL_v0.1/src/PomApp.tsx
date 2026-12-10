import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AlertCircle, ArrowRight, Camera, Check, ChevronRight, Fuel, Gauge, LocateFixed, MapPin, Receipt, Search, Truck, X } from 'lucide-react'
import { supabase, textValue, type DataMap } from './lib'
import { NotaPhotoModal, compressPhoto, errText, fuelTypes, lt, num, rp, unitLabel, type NotaPurchase } from './NotaBbm'

const dateShort=(s:string)=>new Date(s).toLocaleString('id-ID',{timeZone:'Asia/Makassar',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})

/** Riwayat nota milik driver (isi BBM di pom). */
export function usePomFeed(enabled:boolean){
 const [rows,setRows]=useState<NotaPurchase[]>([]),[err,setErr]=useState('')
 const reload=useCallback(async()=>{
  const c=supabase;if(!c||!enabled)return
  const r=await c.rpc('hrb_v08_my_purchases',{p_limit:30})
  if(r.error){setErr(errText(r.error));return}
  setErr('');setRows(Array.isArray(r.data)?r.data as NotaPurchase[]:[])
 },[enabled])
 useEffect(()=>{void reload()},[reload])
 return {rows,err,reload}
}

/** Dua halaman geser horizontal dengan indikator titik: 0 = isi di pom (utama), 1 = isi tangki. */
export function Pager({pages,onPage}:{pages:{label:string;node:ReactNode}[];onPage:(i:number)=>void}){
 const ref=useRef<HTMLDivElement>(null)
 const [cur,setCur]=useState(0)
 const sync=()=>{
  const el=ref.current;if(!el)return
  const i=Math.round(el.scrollLeft/Math.max(1,el.clientWidth))
  if(i!==cur){setCur(i);onPage(i)}
 }
 const to=(i:number)=>ref.current?.scrollTo({left:i*(ref.current?.clientWidth||0),behavior:'smooth'})
 return <div className="pg">
  <div className="pg-tabs" role="tablist">{pages.map((p,i)=><button key={p.label} role="tab" aria-selected={cur===i} className={cur===i?'on':''} onClick={()=>to(i)}>{p.label}</button>)}</div>
  <div className="pg-track" ref={ref} onScroll={sync}>{pages.map(p=><div className="pg-page" key={p.label}>{p.node}</div>)}</div>
  <div className="pg-dots" aria-hidden="true">{pages.map((p,i)=><i key={p.label} className={cur===i?'on':''}/>)}</div>
 </div>
}

export function PomHome({name,rows,err,onGo,onHistory}:{name:string;rows:NotaPurchase[];err:string;onGo:()=>void;onHistory:()=>void}){
 const [burst,setBurst]=useState(false),[view,setView]=useState<NotaPurchase|null>(null)
 const month=new Date().toISOString().slice(0,7)
 const mine=rows.filter(r=>String(r.purchased_at).slice(0,7)===month)
 const liters=mine.reduce((s,r)=>s+Number(r.liters||0),0),total=mine.reduce((s,r)=>s+Number(r.total_rp||0),0)
 function go(){if(burst)return;setBurst(true);setTimeout(()=>{setBurst(false);onGo()},420)}
 return <div className="d-home">
  <button className={'d-go'+(burst?' burst':'')} onClick={go} aria-label="GO, isi BBM di pom">
   <span className="d-go-glow"/><span className="d-go-wave"/><span className="d-go-wave w2"/>
   <span className="d-go-t"><b>GO</b><small>Isi BBM di pom</small></span><ArrowRight className="d-go-arrow" size={26}/>
  </button>
  <div className="d-stats">
   <div><small>Nota</small><b>{mine.length}</b><i>bulan ini</i></div>
   <div><small>Liter</small><b>{liters.toLocaleString('id-ID',{maximumFractionDigits:0})}<em> L</em></b><i>dibeli</i></div>
   <div><small>Total</small><b>{total>=1e6?(total/1e6).toLocaleString('id-ID',{maximumFractionDigits:1})+' jt':Math.round(total/1000).toLocaleString('id-ID')+' rb'}</b><i>rupiah</i></div>
  </div>
  <div className="d-sec"><h3>Nota terakhir, {name.split(' ')[0]||'Anda'}</h3><button onClick={onHistory}>Lihat semua</button></div>
  {err&&<div className="d-warn"><AlertCircle size={16}/>{err}</div>}
  {!err&&rows.length===0&&<p className="d-empty">Belum ada nota. Tekan <b>GO</b> setelah mengisi di pom.</p>}
  <ul className="d-list">{rows.slice(0,5).map(r=><li key={r.id} className="ok">
   <span className="d-ic"><Receipt size={18}/></span>
   <button className="d-m d-mbtn" onClick={()=>setView(r)}><b>{r.unit_label}</b><small>{dateShort(r.purchased_at)} · {lt(r.liters)}</small></button>
   <span className="d-r"><b>{rp(r.total_rp)}</b></span></li>)}</ul>
  {view&&<NotaPhotoModal path={view.photo_path} title={view.unit_label} onClose={()=>setView(null)}/>}
 </div>
}

function PhotoBox({title,hint,file,onFile}:{title:string;hint:string;file:File|null;onFile:(f:File|null)=>void}){
 const [url,setUrl]=useState('')
 useEffect(()=>{if(!file){setUrl('');return}const u=URL.createObjectURL(file);setUrl(u);return()=>URL.revokeObjectURL(u)},[file])
 return <div className="d-photo">
  <label className={url?'has':''}>
   <input type="file" accept="image/*" capture="environment" onChange={e=>onFile(e.target.files?.[0]||null)}/>
   {url?<img src={url} alt={title}/>:<span><Camera size={26}/><b>{title}</b><small>{hint}</small></span>}
  </label>
  {url&&<button type="button" className="d-relink" onClick={()=>onFile(null)}>Ulangi foto</button>}
 </div>
}

/** Formulir GO di pom: foto KM/HM, jumlah BBM, foto nota, lokasi otomatis. */
export function PomSheet({data,userId,onClose,onDone}:{data:DataMap;userId:string;onClose:()=>void;onDone:()=>void}){
 const [q,setQ]=useState(''),[unitId,setUnitId]=useState(()=>{try{return window.localStorage.getItem('hrb_nota_last_unit')||''}catch{return ''}})
 const [fuel,setFuel]=useState('SOLAR'),[price,setPrice]=useState(''),[total,setTotal]=useState(''),[liters,setLiters]=useState(''),[last,setLast]=useState<'total'|'liters'>('total')
 const [meter,setMeter]=useState(''),[mPhoto,setMPhoto]=useState<File|null>(null),[nPhoto,setNPhoto]=useState<File|null>(null),[place,setPlace]=useState('')
 const [gps,setGps]=useState<{lat:number;lng:number;acc:number}|null>(null),[gpsState,setGpsState]=useState<'busy'|'ok'|'fail'>('busy')
 const [busy,setBusy]=useState(false),[err,setErr]=useState(''),[done,setDone]=useState(false)
 const units=useMemo(()=>{const t=q.trim().toLowerCase().replace(/\s+/g,'');return data.units.filter(u=>u.is_active!==false&&(!t||unitLabel(u).toLowerCase().replace(/\s+/g,'').includes(t))).slice(0,40)},[data.units,q])
 const sel=data.units.find(u=>String(u.id)===unitId&&u.is_active!==false)
 const mt=sel?textValue(sel,'meter_type').toUpperCase():''
 const hasMeter=mt==='KM'||mt==='HM'

 useEffect(()=>{
  try{setPrice(window.localStorage.getItem('hrb_nota_price_'+fuel)||String(fuelTypes.find(f=>f.value===fuel)?.price||''))}catch{setPrice(String(fuelTypes.find(f=>f.value===fuel)?.price||''))}
 },[fuel])
 useEffect(()=>{
  const p=num(price);if(!(p>0))return
  if(last==='total'){const t=num(total);if(t>=0&&total!=='')setLiters((t/p).toFixed(2))}
  else{const l=num(liters);if(l>0)setTotal(String(Math.round(l*p)))}
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[price])
 const locate=useCallback(()=>{
  if(!navigator.geolocation){setGpsState('fail');return}
  setGpsState('busy')
  navigator.geolocation.getCurrentPosition(p=>{setGps({lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy)});setGpsState('ok')},()=>setGpsState('fail'),{enableHighAccuracy:true,timeout:20000,maximumAge:60000})
 },[])
 useEffect(()=>{locate()},[locate])

 const onTotal=(v:string)=>{setTotal(v);setLast('total');const p=num(price),t=num(v);if(p>0&&t>=0&&v!=='')setLiters((t/p).toFixed(2))}
 const onLiters=(v:string)=>{setLiters(v);setLast('liters');const p=num(price),l=num(v);if(p>0&&l>0)setTotal(String(Math.round(l*p)))}
 const ready=!!sel&&num(liters)>0&&total!==''&&!!nPhoto&&(!hasMeter||(meter!==''&&!!mPhoto))

 async function submit(e:FormEvent){
  e.preventDefault();setErr('')
  const c=supabase;if(!c||!sel||!nPhoto){setErr('Lengkapi data dan foto nota');return}
  const l=num(liters),t=num(total),p=num(price),when=new Date()
  setBusy(true)
  try{
   const label=unitLabel(sel),stamp=(extra:string)=>[label,when.toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'})+' · '+extra,gps?`GPS ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}`:'Lokasi tidak tersedia']
   const folder=`${userId}/${when.toISOString().slice(0,7)}/`
   const up=async(f:File,extra:string)=>{const path=folder+crypto.randomUUID()+'.jpg';const r=await c.storage.from('hrb-nota').upload(path,await compressPhoto(f,stamp(extra)),{contentType:'image/jpeg',upsert:false});if(r.error)throw r.error;return path}
   const photo=await up(nPhoto,`${lt(l)} · ${rp(t)}`)
   const mphoto=mPhoto?await up(mPhoto,`${mt} ${meter}`):''
   const r=await c.rpc('hrb_v08_create_purchase',{p:{unit_id:sel.id,fuel_type:fuel,liters:l,total_rp:t,price_per_liter:p>0?p:null,meter_value:hasMeter&&meter!==''?num(meter):null,
    latitude:gps?.lat??null,longitude:gps?.lng??null,gps_accuracy_m:gps?.acc??null,location_manual:!gps,place_note:place.trim(),photo_path:photo,meter_photo_path:mphoto,note:'',purchased_at:when.toISOString()}})
   if(r.error)throw r.error
   try{window.localStorage.setItem('hrb_nota_last_unit',String(sel.id));if(p>0)window.localStorage.setItem('hrb_nota_price_'+fuel,String(p))}catch{/* abaikan */}
   setDone(true);setTimeout(onDone,1300)
  }catch(x){setErr(errText(x))}finally{setBusy(false)}
 }

 return <div className="d-sheet" role="dialog" aria-modal="true" aria-label="GO isi BBM di pom">
  <header><button className="icon-button" onClick={onClose} aria-label="Tutup"><X size={22}/></button><div><b>GO</b><small>Isi BBM di pom</small></div></header>
  {done?<div className="d-done"><span><Check size={46}/></span><b>Tersimpan</b><small>Nota dan foto sudah tercatat</small></div>
  :<form onSubmit={e=>void submit(e)}>
   <section className="d-card">
    <h4><Truck size={16}/>Kendaraan / mesin</h4>
    {sel?<div className="d-picked"><span><b>{textValue(sel,'registration_plate')||textValue(sel,'unit_code')}</b><small>{unitLabel(sel)}</small></span><button type="button" onClick={()=>setUnitId('')}>Ganti</button></div>
    :<><div className="d-search"><Search size={17}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Cari nopol atau kode unit"/></div>
     <ul className="d-units">{units.map(u=><li key={String(u.id)}><button type="button" onClick={()=>setUnitId(String(u.id))}><b>{textValue(u,'registration_plate')||textValue(u,'unit_code')}</b><small>{unitLabel(u)}</small></button></li>)}
      {!units.length&&<li className="d-empty">Unit tidak ditemukan.</li>}</ul></>}
   </section>
   {sel&&hasMeter&&<section className="d-card">
    <h4><Gauge size={16}/>{mt} saat isi</h4>
    <div className="d-big"><input inputMode="decimal" value={meter} onChange={e=>setMeter(e.target.value.replace(/[^\d.,]/g,''))} placeholder="0"/><span>{mt}</span></div>
    <PhotoBox title={'Foto panel '+mt} hint="Pastikan angka terbaca jelas" file={mPhoto} onFile={setMPhoto}/>
   </section>}
   <section className="d-card">
    <h4><Fuel size={16}/>Jenis BBM</h4>
    <div className="d-chips">{fuelTypes.map(f=><button type="button" key={f.value} className={fuel===f.value?'on':''} onClick={()=>setFuel(f.value)}>{f.label}</button>)}</div>
    <div className="d-two">
     <label><span>Liter</span><div className="d-big sm"><input inputMode="decimal" value={liters} onChange={e=>onLiters(e.target.value.replace(/[^\d.,]/g,''))} placeholder="0"/><span>L</span></div></label>
     <label><span>Total (Rp)</span><div className="d-big sm"><input inputMode="numeric" value={total} onChange={e=>onTotal(e.target.value.replace(/[^\d]/g,''))} placeholder="0"/></div></label>
    </div>
    <small className="d-hint">Harga per liter {price?rp(num(price)):'—'}. Liter dihitung otomatis dari total, boleh diubah.</small>
    <input className="d-txt" inputMode="numeric" value={price} onChange={e=>setPrice(e.target.value.replace(/[^\d]/g,''))} placeholder="Harga per liter (sesuai nota)"/>
   </section>
   <section className="d-card">
    <h4><Receipt size={16}/>Foto nota</h4>
    <PhotoBox title="Foto nota" hint="Angka liter dan total harus terbaca" file={nPhoto} onFile={setNPhoto}/>
   </section>
   <section className="d-card">
    <h4><MapPin size={16}/>Lokasi</h4>
    <div className={'d-gps '+gpsState}>
     <span>{gpsState==='ok'&&gps?`Terdeteksi · ±${gps.acc} m`:gpsState==='busy'?'Mencari lokasi…':'Lokasi belum didapat. Tetap bisa disimpan.'}</span>
     <button type="button" onClick={locate} disabled={gpsState==='busy'}><LocateFixed size={15}/> Ulang</button>
    </div>
    <input className="d-txt" value={place} maxLength={160} onChange={e=>setPlace(e.target.value)} placeholder="Nama pom / tempat (opsional)"/>
   </section>
   {err&&<div className="d-warn big"><AlertCircle size={16}/>{err}</div>}
   <div className="d-submit"><button className="d-gobtn" disabled={!ready||busy}>{busy?'Menyimpan…':'GO · SIMPAN'}</button></div>
  </form>}
 </div>
}

export { ChevronRight }

/** Riwayat gabungan: nota di pom dan pengajuan tangki, dipilih lewat dua tab. */
export function HistoryPane({pom,tank}:{pom:ReactNode;tank:ReactNode}){
 const [t,setT]=useState<'pom'|'tank'>('pom')
 return <div className="pg">
  <div className="pg-tabs"><button className={t==='pom'?'on':''} onClick={()=>setT('pom')}>Isi di Pom</button><button className={t==='tank'?'on':''} onClick={()=>setT('tank')}>Isi Tangki</button></div>
  {t==='pom'?pom:tank}
 </div>
}

export function PomList({rows,err}:{rows:NotaPurchase[];err:string}){
 const [view,setView]=useState<NotaPurchase|null>(null)
 return <div className="d-home">
  {err&&<div className="d-warn"><AlertCircle size={16}/>{err}</div>}
  {!err&&rows.length===0&&<p className="d-empty">Belum ada nota.</p>}
  <ul className="d-list">{rows.map(r=><li key={r.id} className="ok">
   <span className="d-ic"><Receipt size={18}/></span>
   <button className="d-m d-mbtn" onClick={()=>setView(r)}><b>{r.unit_label}</b><small>{dateShort(r.purchased_at)} · {lt(r.liters)}{r.meter_value!=null?` · ${r.meter_type} ${r.meter_value}`:''}</small></button>
   <span className="d-r"><b>{rp(r.total_rp)}</b></span></li>)}</ul>
  {view&&<NotaPhotoModal path={view.photo_path} title={view.unit_label} onClose={()=>setView(null)}/>}
 </div>
}
