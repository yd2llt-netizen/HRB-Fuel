import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AlertCircle, Camera, Check, ChevronLeft, ChevronRight, Download, Flag, Fuel, Gauge, ImageDown, LocateFixed, MapPin, Receipt, Route, Search, Share2, Truck, X } from 'lucide-react'
import { useBackLayer } from './backStack'
import { supabase, textValue, type DataMap } from './lib'
import { compressPhoto, errText, fuelTypes, lt, num, rp, unitLabel, type NotaPurchase } from './NotaBbm'
import { canShareFile, downloadBlob, notaPng, safeName, shareBlob, tripPng, type TripImgData } from './outputPng'

/* ============================== tipe & util ============================== */
export type TripPurchase={id:string;fuel_type:string;liters:number;price_per_liter:number|null;total_rp:number;photo_path:string;place_note:string;purchased_at:string}
export type Trip={
 id:string;code:string;unit_id:string;unit_label:string;driver_name:string;meter_type:'KM'|'HM'|'NONE';meter_start:number|null;meter_end:number|null
 start_photo_path:string;end_photo_path:string;destination:string;note:string;end_note:string
 start_lat:number|null;start_lng:number|null;started_at:string;ended_at:string|null;status:'OPEN'|'CLOSED';purchases:TripPurchase[]
}
const TZ='Asia/Makassar'
const hm=(s:string)=>new Date(s).toLocaleTimeString('id-ID',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).replace(':','.')
const dayKey=(s:string|Date)=>new Date(s).toLocaleDateString('en-CA',{timeZone:TZ})
const monthKey=(s:string|Date)=>dayKey(s).slice(0,7)
const dayLabel=(s:string)=>{
 const k=dayKey(s),now=new Date()
 if(k===dayKey(now))return 'Hari ini'
 if(k===dayKey(new Date(now.getTime()-864e5)))return 'Kemarin'
 return new Date(s).toLocaleDateString('id-ID',{timeZone:TZ,day:'2-digit',month:'short'})
}
const n1=(n:number)=>n.toLocaleString('id-ID',{maximumFractionDigits:1})
const dur=(ms:number)=>{const m=Math.max(0,Math.floor(ms/60000)),h=Math.floor(m/60);return h>0?`${h}j ${String(m%60).padStart(2,'0')}m`:`${m} m`}
const parts=(label:string)=>{const a=label.split(' · ').map(x=>x.trim()).filter(Boolean);return a.filter((x,i)=>a.findIndex(y=>y.replace(/\s+/g,'').toLowerCase()===x.replace(/\s+/g,'').toLowerCase())===i)}
export const plateOf=(label:string)=>parts(label)[0]||label
const subOf=(label:string)=>parts(label).slice(1).join(' · ')
const tripDist=(t:Trip)=>t.meter_start!=null&&t.meter_end!=null?Number(t.meter_end)-Number(t.meter_start):null
const tripLiters=(t:Trip)=>t.purchases.reduce((s,p)=>s+Number(p.liters||0),0)
const mUnit=(m:string)=>m==='HM'?'jam':'km'
const FUEL:Record<string,[string,string]>={SOLAR:['SLR','#c08a00'],DEXLITE:['DXL','#12907f'],PERTAMINA_DEX:['DEX','#3a4f76'],PERTALITE:['PLT','#2f8f5f'],PERTAMAX:['PMX','#2f6fd0'],LAINNYA:['BBM','#6b7a8d']}
const fuelName=(v:string)=>fuelTypes.find(f=>f.value===v)?.label||v
const clean=(s:string)=>s.replace(/[^\d.,]/g,'')
const digits=(s:string)=>s.replace(/[^\d]/g,'')

function useNow(ms:number){
 const [t,setT]=useState(()=>Date.now())
 useEffect(()=>{const i=window.setInterval(()=>setT(Date.now()),ms);return()=>window.clearInterval(i)},[ms])
 return t
}

/* ============================== data ============================== */
export function useTrips(enabled:boolean){
 const [trips,setTrips]=useState<Trip[]>([]),[notas,setNotas]=useState<NotaPurchase[]>([]),[err,setErr]=useState(''),[ready,setReady]=useState(false)
 const reload=useCallback(async()=>{
  const c=supabase;if(!c||!enabled)return
  const [a,b]=await Promise.all([c.rpc('hrb_v08_my_trips',{p_limit:40}),c.rpc('hrb_v08_my_purchases',{p_limit:80})])
  const e=a.error||b.error
  if(e){setErr(errText(e));return}
  setErr('');setTrips(Array.isArray(a.data)?a.data as Trip[]:[]);setNotas(Array.isArray(b.data)?b.data as NotaPurchase[]:[]);setReady(true)
 },[enabled])
 useEffect(()=>{void reload()},[reload])
 useEffect(()=>{
  if(!enabled)return
  const f=()=>{if(document.visibilityState==='visible')void reload()}
  document.addEventListener('visibilitychange',f);return()=>document.removeEventListener('visibilitychange',f)
 },[enabled,reload])
 const active=useMemo(()=>trips.find(t=>t.status==='OPEN')||null,[trips])
 return {trips,notas,active,err,ready,reload}
}

/* ============================== pengingat perjalanan ============================== */
export async function askNotify(){
 try{if('Notification' in window&&Notification.permission==='default')await Notification.requestPermission()}catch{/* tidak didukung */}
}
async function swReg(){try{return await navigator.serviceWorker?.getRegistration()}catch{return undefined}}
export async function showTripNotice(plate:string,destination:string,startedAt:string){
 try{
  if(!('Notification' in window)||Notification.permission!=='granted')return
  const body=`${plate}${destination?' → '+destination:''} · mulai ${hm(startedAt)}. Ketuk untuk menyelesaikan.`
  const opts={body,tag:'hrb-trip',renotify:true,requireInteraction:true,icon:'/icon-192.png',badge:'/favicon-32.png',data:{url:'/'}} as NotificationOptions
  const reg=await swReg()
  if(reg)await reg.showNotification('Perjalanan belum diselesaikan',opts);else new Notification('Perjalanan belum diselesaikan',opts)
 }catch{/* abaikan */}
}
async function clearTripNotice(){
 try{const reg=await swReg();(await reg?.getNotifications({tag:'hrb-trip'}))?.forEach(n=>n.close())}catch{/* abaikan */}
 try{(navigator as Navigator&{clearAppBadge?:()=>Promise<void>}).clearAppBadge?.()}catch{/* abaikan */}
}
/** Selama ada perjalanan terbuka: judul tab bertanda, lencana ikon, dan notifikasi pengingat tiap 30 menit selama aplikasi hidup. */
export function useTripReminder(active:Trip|null){
 const ref=useRef(active);ref.current=active
 const id=active?.id
 useEffect(()=>{
  if(!id)return
  const base=document.title
  document.title='● Perjalanan berjalan · HRB FAST'
  try{(navigator as Navigator&{setAppBadge?:(n?:number)=>Promise<void>}).setAppBadge?.(1)}catch{/* abaikan */}
  const iv=window.setInterval(()=>{const t=ref.current;if(t)void showTripNotice(plateOf(t.unit_label),t.destination,t.started_at)},30*60*1000)
  return()=>{window.clearInterval(iv);document.title=base;void clearTripNotice()}
 },[id])
}

/* ============================== komponen dasar ============================== */
export function Screen({title,sub,onClose,back,footer,children}:{title:string;sub?:string;onClose:()=>void;back?:boolean;footer?:ReactNode;children:ReactNode}){
 useBackLayer(true,onClose)
 const [ready,setReady]=useState(false)
 useEffect(()=>{
  let r2=0;const r1=requestAnimationFrame(()=>{r2=requestAnimationFrame(()=>setReady(true))})
  return()=>{cancelAnimationFrame(r1);cancelAnimationFrame(r2)}
 },[])
 return <div className="d-sheet" role="dialog" aria-modal="true" aria-label={title}>
  <header><button className="icon-button" onClick={onClose} aria-label={back?'Kembali':'Tutup'}>{back?<ChevronLeft size={22}/>:<X size={22}/>}</button><div><b>{title}</b>{sub&&<small>{sub}</small>}</div></header>
  <div className="d-body"><div className={'d-in'+(ready?' in':'')}>{ready?children:null}</div></div>
  {footer&&<footer className="d-foot"><div className="d-in">{ready?footer:null}</div></footer>}
 </div>
}

function PhotoBox({title,hint,file,onFile}:{title:string;hint:string;file:File|null;onFile:(f:File|null)=>void}){
 const [url,setUrl]=useState('')
 useEffect(()=>{if(!file){setUrl('');return}const u=URL.createObjectURL(file);setUrl(u);return()=>URL.revokeObjectURL(u)},[file])
 return <div className="d-photo">
  <label className={url?'has':''}>
   <input type="file" accept="image/*" capture="environment" onChange={e=>onFile(e.target.files?.[0]||null)}/>
   {url?<><img src={url} alt={title}/><i className="d-tick"><Check size={15}/></i><em>{title}</em></>:<span><Camera size={26}/><b>{title}</b><small>{hint}</small></span>}
  </label>
  {url&&<button type="button" className="d-relink" onClick={()=>onFile(null)}>Ulangi foto</button>}
 </div>
}

type Gps={lat:number;lng:number;acc:number}
function useGps(delay=700){
 const [gps,setGps]=useState<Gps|null>(null),[st,setSt]=useState<'busy'|'ok'|'fail'>('busy')
 const locate=useCallback(()=>{
  if(!navigator.geolocation){setSt('fail');return}
  setSt('busy')
  navigator.geolocation.getCurrentPosition(p=>{setGps({lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy)});setSt('ok')},()=>setSt('fail'),{enableHighAccuracy:true,timeout:20000,maximumAge:60000})
 },[])
 useEffect(()=>{const t=window.setTimeout(locate,delay);return()=>window.clearTimeout(t)},[locate,delay])
 return {gps,st,locate}
}
type GpsApi=ReturnType<typeof useGps>

function MiniMap({lat,lng}:{lat:number;lng:number}){
 const z=17,n=2**z
 const fx=(lng+180)/360*n,fy=(1-Math.log(Math.tan(lat*Math.PI/180)+1/Math.cos(lat*Math.PI/180))/Math.PI)/2*n
 const tx=Math.floor(fx),ty=Math.floor(fy),ox=(fx-tx)*256,oy=(fy-ty)*256
 return <div className="d-map" aria-hidden="true">
  <div className="d-map-g" style={{transform:`translate(${-(256+ox)}px,${-(256+oy)}px)`}}>
   {[-1,0,1].flatMap(dy=>[-1,0,1].map(dx=><img key={dx+','+dy} src={`https://tile.openstreetmap.org/${z}/${tx+dx}/${ty+dy}.png`} width={256} height={256} alt="" loading="lazy" decoding="async"/>))}
  </div><span className="d-pin"/>
 </div>
}

function PlaceCard({gps,place,setPlace,title='Lokasi'}:{gps:GpsApi;place:string;setPlace:(s:string)=>void;title?:string}){
 const g=gps.gps
 return <section className="d-card">
  <h4><MapPin size={16}/>{title}<em>{gps.st==='ok'&&g?`GPS ±${g.acc} m`:gps.st==='busy'?'Mencari…':'Belum didapat'}</em></h4>
  {g&&<MiniMap lat={g.lat} lng={g.lng}/>}
  <div className={'d-gps '+gps.st}>
   <span>{g?`${g.lat.toFixed(5)}, ${g.lng.toFixed(5)}`:gps.st==='busy'?'Mencari lokasi…':'Lokasi belum didapat. Tetap bisa disimpan.'}</span>
   {g&&<a href={`https://www.google.com/maps?q=${g.lat},${g.lng}`} target="_blank" rel="noreferrer">Google Maps ↗</a>}
   <button type="button" onClick={gps.locate} disabled={gps.st==='busy'}><LocateFixed size={15}/> Ulang</button>
  </div>
  <input className="d-txt" value={place} maxLength={160} onChange={e=>setPlace(e.target.value)} placeholder="Nama tempat pengisian (opsional)"/>
 </section>
}

/* ============================== form BBM ============================== */
function useFuelForm(){
 const [fuel,setFuel]=useState('SOLAR'),[total,setTotal]=useState(''),[liters,setLiters]=useState(''),[nPhoto,setNPhoto]=useState<File|null>(null),[place,setPlace]=useState('')
 const ref=fuelTypes.find(f=>f.value===fuel)?.price||0
 const onTotal=(v:string)=>{setTotal(v);if(ref>0&&v!=='')setLiters((Number(v)/ref).toFixed(2))}
 const onLiters=(v:string)=>{setLiters(v);const l=num(v);if(ref>0&&l>0)setTotal(String(Math.round(l*ref)))}
 const ready=num(liters)>0&&total!==''&&!!nPhoto
 return {fuel,setFuel,total,onTotal,liters,onLiters,nPhoto,setNPhoto,place,setPlace,ref,ready}
}
type FuelForm=ReturnType<typeof useFuelForm>

function FuelFields({f,gps}:{f:FuelForm;gps:GpsApi}){
 return <>
  <section className="d-card">
   <h4><Fuel size={16}/>Jenis bahan bakar</h4>
   <div className="d-fuels">{fuelTypes.map(t=><button type="button" key={t.value} className={f.fuel===t.value?'on':''} style={{'--fc':FUEL[t.value][1]} as CSSProperties} onClick={()=>f.setFuel(t.value)}>
    <i/><b>{t.label}</b><small>{t.price?rp(t.price)+'/L':'harga manual'}</small></button>)}</div>
   <div className="d-two">
    <label><span>Total (Rp)</span><div className="d-big sm"><input inputMode="numeric" value={f.total} onChange={e=>f.onTotal(digits(e.target.value))} placeholder="0"/></div></label>
    <label><span>Liter</span><div className="d-big sm"><input inputMode="decimal" value={f.liters} onChange={e=>f.onLiters(clean(e.target.value))} placeholder="0"/><span>L</span></div></label>
   </div>
   <small className="d-hint">{f.ref>0?`Harga acuan ${rp(f.ref)}/L · isi salah satu, yang lain terhitung otomatis. Keduanya tetap bisa diubah.`:'Isi liter dan total sesuai nota.'}</small>
  </section>
  <PlaceCard gps={gps} place={f.place} setPlace={f.setPlace} title="Lokasi pengisian"/>
  <section className="d-card"><h4><Receipt size={16}/>Foto nota / struk<em>untuk arsip</em></h4>
   <PhotoBox title="Foto nota / struk" hint="Angka liter dan total harus terbaca" file={f.nPhoto} onFile={f.setNPhoto}/></section>
 </>
}

const stampLines=(plate:string,gps:Gps|null,who:string,extra?:string)=>[
 new Date().toLocaleString('id-ID',{timeZone:TZ,weekday:'long',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).replace(':','.')+' WITA · '+plate+(extra?' · '+extra:''),
 gps?`${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (±${gps.acc} m)`:'Lokasi tidak tersedia',
 'HRB FAST · '+who
]
async function uploadStamped(userId:string,file:File,lines:string[]){
 const c=supabase;if(!c)throw new Error('Koneksi Supabase tidak tersedia')
 const path=`${userId}/${monthKey(new Date())}/${crypto.randomUUID()}.jpg`
 const r=await c.storage.from('hrb-nota').upload(path,await compressPhoto(file,lines),{contentType:'image/jpeg',upsert:false})
 if(r.error)throw r.error
 return path
}
async function savePurchase(a:{userId:string;who:string;unitId:string;plate:string;trip:string;f:FuelForm;gps:Gps|null}){
 const c=supabase;if(!c||!a.f.nPhoto)throw new Error('Lengkapi data dan foto nota')
 const l=num(a.f.liters),t=num(a.f.total)
 const path=await uploadStamped(a.userId,a.f.nPhoto,stampLines(a.plate,a.gps,a.who,`${lt(l)} · ${rp(t)}`))
 const price=l>0&&t>0?Math.round(t/l):a.f.ref>0?a.f.ref:null
 const r=await c.rpc('hrb_v08_create_purchase',{p:{unit_id:a.unitId,fuel_type:a.f.fuel,liters:l,total_rp:t,price_per_liter:price,meter_value:null,
  latitude:a.gps?.lat??null,longitude:a.gps?.lng??null,gps_accuracy_m:a.gps?.acc??null,location_manual:!a.gps,place_note:a.f.place.trim(),
  photo_path:path,meter_photo_path:'',note:'',trip_id:a.trip,purchased_at:new Date().toISOString()}})
 if(r.error)throw r.error
}

const lsGet=(k:string)=>{try{return window.localStorage.getItem(k)||''}catch{return ''}}
const lsSet=(k:string,v:string)=>{try{window.localStorage.setItem(k,v)}catch{/* abaikan */}}

/* ============================== GO: mulai perjalanan ============================== */
export function GoTripSheet({data,userId,who,trips,onClose,onDone}:{data:DataMap;userId:string;who:string;trips:Trip[];onClose:()=>void;onDone:(t:Trip,warn:string)=>void}){
 const [q,setQ]=useState(''),[unitId,setUnitId]=useState(()=>lsGet('hrb_trip_last_unit'))
 const [meter,setMeter]=useState(''),[mPhoto,setMPhoto]=useState<File|null>(null),[dest,setDest]=useState(''),[note,setNote]=useState('')
 const [fuelMode,setFuelMode]=useState<'now'|'later'|'none'>('later')
 const f=useFuelForm(),gps=useGps()
 const [busy,setBusy]=useState(false),[err,setErr]=useState('')
 const units=useMemo(()=>{const t=q.trim().toLowerCase().replace(/\s+/g,'');return data.units.filter(u=>u.is_active!==false&&(!t||unitLabel(u).toLowerCase().replace(/\s+/g,'').includes(t))).slice(0,40)},[data.units,q])
 const sel=data.units.find(u=>String(u.id)===unitId&&u.is_active!==false)
 const mt=sel?textValue(sel,'meter_type').toUpperCase():''
 const hasMeter=mt==='KM'||mt==='HM'
 const plate=sel?(textValue(sel,'registration_plate')||textValue(sel,'unit_code')):''
 const lastEnd=useMemo(()=>trips.find(t=>t.unit_id===unitId&&t.status==='CLOSED'&&t.meter_end!=null)?.meter_end??null,[trips,unitId])
 const recent=useMemo(()=>{try{return JSON.parse(lsGet('hrb_trip_dest')||'[]') as string[]}catch{return []}},[])
 const siteChips=useMemo(()=>data.sites.filter(s=>s.is_active!==false).map(s=>'Site '+textValue(s,'name').replace(/^site\s+/i,'')).slice(0,4),[data.sites])
 const chips=useMemo(()=>[...new Set([...recent,...siteChips,'Kantor','Survey lapangan'])].slice(0,6),[recent,siteChips])
 const meterOk=!hasMeter||(meter!==''&&num(meter)>=0&&!!mPhoto)
 const ready=!!sel&&meterOk&&dest.trim().length>=2&&(fuelMode!=='now'||f.ready)
 const miss=[!sel&&'unit',sel&&hasMeter&&meter===''&&mt+' awal',sel&&hasMeter&&!mPhoto&&'foto panel',dest.trim().length<2&&'tujuan',fuelMode==='now'&&!f.ready&&'data BBM & foto nota'].filter(Boolean).join(', ')
 async function submit(){
  const c=supabase;if(!c||!sel||!ready||busy)return
  setBusy(true);setErr('');void askNotify()
  let trip:Trip
  try{
   const sp=hasMeter&&mPhoto?await uploadStamped(userId,mPhoto,stampLines(plate,gps.gps,who,`${mt} ${meter}`)):''
   const r=await c.rpc('hrb_v08_start_trip',{p:{unit_id:sel.id,meter_start:hasMeter?num(meter):null,start_photo_path:sp,destination:dest.trim(),note:note.trim(),latitude:gps.gps?.lat??null,longitude:gps.gps?.lng??null}})
   if(r.error)throw r.error
   trip=r.data as Trip
  }catch(x){setErr(errText(x));setBusy(false);return}
  lsSet('hrb_trip_last_unit',String(sel.id));lsSet('hrb_trip_dest',JSON.stringify([...new Set([dest.trim(),...recent])].slice(0,4)))
  let warn=''
  if(fuelMode==='now'){
   try{await savePurchase({userId,who,unitId:String(sel.id),plate,trip:trip.id,f,gps:gps.gps})}
   catch(x){warn='Perjalanan sudah dimulai, tetapi nota belum tersimpan ('+errText(x)+'). Tambahkan lewat tombol Isi BBM.'}
  }
  setBusy(false);onDone(trip,warn)
 }
 return <Screen title="GO" sub="Perjalanan baru · pengingat aktif sampai ditutup" onClose={onClose} footer={<>
   {err&&<div className="d-warn big"><AlertCircle size={16}/>{err}</div>}
   {!ready&&miss&&<p className="d-miss">Lengkapi: <b>{miss}</b></p>}
   <button className="d-gobtn" disabled={!ready||busy} onClick={()=>void submit()}>{busy?'Memulai…':'GO'}</button></>}>
  <section className="d-card">
   <h4><Truck size={16}/>Kendaraan / mesin</h4>
   {sel?<div className="d-picked"><span className="d-pk-ic"><Truck size={22}/></span><span><b>{plate}</b><small>{subOf(unitLabel(sel))||mt}</small></span><button type="button" onClick={()=>setUnitId('')}>Ganti</button></div>
   :<><div className="d-search"><Search size={17}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Cari nopol atau kode unit"/></div>
    <ul className="d-units">{units.map(u=><li key={String(u.id)}><button type="button" onClick={()=>setUnitId(String(u.id))}><b>{textValue(u,'registration_plate')||textValue(u,'unit_code')}</b><small>{subOf(unitLabel(u))}</small></button></li>)}
     {!units.length&&<li className="d-empty">Unit tidak ditemukan.</li>}</ul></>}
  </section>
  {sel&&hasMeter&&<section className="d-card">
   <h4><Gauge size={16}/>{mt} awal{lastEnd!=null&&<em>terakhir {n1(lastEnd)}</em>}</h4>
   <div className="d-big"><input inputMode="decimal" value={meter} onChange={e=>setMeter(clean(e.target.value))} placeholder="0"/><span>{mt}</span></div>
   {lastEnd!=null&&meter!==''&&num(meter)<lastEnd&&<small className="d-hint warn">Lebih kecil dari catatan terakhir ({n1(lastEnd)}). Pastikan angka sudah benar.</small>}
   <PhotoBox title={'Foto panel '+mt+' awal'} hint="Angka harus terbaca" file={mPhoto} onFile={setMPhoto}/>
  </section>}
  <section className="d-card">
   <h4><Route size={16}/>Tujuan</h4>
   <div className="d-chips">{chips.map(c=><button type="button" key={c} className={dest===c?'on':''} onClick={()=>setDest(c)}>{c}</button>)}</div>
   <input className="d-txt" value={dest} maxLength={160} onChange={e=>setDest(e.target.value)} placeholder="Tujuan perjalanan"/>
   <input className="d-txt" value={note} maxLength={300} onChange={e=>setNote(e.target.value)} placeholder="Catatan (opsional)"/>
  </section>
  <section className="d-card">
   <h4><Fuel size={16}/>Isi BBM<em>{fuelMode==='now'?'dicatat sekarang':fuelMode==='later'?'bisa ditambah nanti':'tanpa isi BBM'}</em></h4>
   <div className="d-seg">{([['now','Isi sekarang'],['later','Isi nanti'],['none','Tidak isi']] as const).map(([k,l])=><button type="button" key={k} className={fuelMode===k?'on':''} onClick={()=>setFuelMode(k)}>{l}</button>)}</div>
  </section>
  {fuelMode==='now'&&<FuelFields f={f} gps={gps}/>}
  {fuelMode!=='now'&&<PlaceCard gps={gps} place="" setPlace={()=>undefined} title="Lokasi awal"/>}
 </Screen>
}

/* ============================== tambah isi BBM pada perjalanan ============================== */
export function FuelSheet({trip,userId,who,onClose,onDone}:{trip:Trip;userId:string;who:string;onClose:()=>void;onDone:()=>void}){
 const f=useFuelForm(),gps=useGps()
 const [busy,setBusy]=useState(false),[err,setErr]=useState('')
 async function submit(){
  if(!f.ready||busy)return
  setBusy(true);setErr('')
  try{await savePurchase({userId,who,unitId:trip.unit_id,plate:plateOf(trip.unit_label),trip:trip.id,f,gps:gps.gps});onDone()}
  catch(x){setErr(errText(x));setBusy(false)}
 }
 return <Screen title="Isi BBM" sub={`${plateOf(trip.unit_label)} · ${trip.code}`} onClose={onClose} footer={<>
   {err&&<div className="d-warn big"><AlertCircle size={16}/>{err}</div>}
   <button className="d-gobtn" disabled={!f.ready||busy} onClick={()=>void submit()}>{busy?'Menyimpan…':'Simpan nota'}</button></>}>
  <div className="d-trip-ref"><Truck size={18}/><span><b>{plateOf(trip.unit_label)}</b><small>{trip.destination||'Perjalanan berjalan'} · mulai {hm(trip.started_at)}</small></span></div>
  <FuelFields f={f} gps={gps}/>
 </Screen>
}

/* ============================== selesai perjalanan ============================== */
function Kv({k,v}:{k:string;v:ReactNode}){return <div><small>{k}</small><b>{v}</b></div>}

export function EndTripSheet({trip,userId,who,onClose,onClosed,onDone}:{trip:Trip;userId:string;who:string;onClose:()=>void;onClosed:()=>void;onDone:()=>void}){
 const mt=trip.meter_type,hasMeter=mt!=='NONE'
 const [meter,setMeter]=useState(''),[photo,setPhoto]=useState<File|null>(null),[note,setNote]=useState('')
 const gps=useGps(),now=useNow(30000)
 const [busy,setBusy]=useState(false),[err,setErr]=useState(''),[closed,setClosed]=useState<Trip|null>(null)
 const start=Number(trip.meter_start??0),end=num(meter)
 const dist=hasMeter&&meter!==''&&end>=start?end-start:null
 const liters=tripLiters(trip)
 const cons=dist&&liters>0?(mt==='KM'?`${n1(dist/liters)} km/L`:`${n1(liters/dist)} L/jam`):'—'
 const badOrder=hasMeter&&meter!==''&&end<start
 const ready=!hasMeter||(meter!==''&&!badOrder&&!!photo)
 const miss=[hasMeter&&meter===''&&mt+' akhir',hasMeter&&!photo&&'foto panel'].filter(Boolean).join(', ')
 async function submit(){
  const c=supabase;if(!c||!ready||busy)return
  setBusy(true);setErr('')
  try{
   const p=hasMeter&&photo?await uploadStamped(userId,photo,stampLines(plateOf(trip.unit_label),gps.gps,who,`${mt} ${meter}`)):''
   const r=await c.rpc('hrb_v08_end_trip',{p:{trip_id:trip.id,meter_end:hasMeter?end:null,end_photo_path:p,note:note.trim(),latitude:gps.gps?.lat??null,longitude:gps.gps?.lng??null}})
   if(r.error)throw r.error
   setClosed(r.data as Trip);onClosed()
  }catch(x){setErr(errText(x))}finally{setBusy(false)}
 }
 if(closed)return <TripDone trip={closed} onClose={onDone}/>
 return <Screen title="Selesai perjalanan" sub={`${plateOf(trip.unit_label)} → ${trip.destination||'—'}`} onClose={onClose} footer={<>
   {err&&<div className="d-warn big"><AlertCircle size={16}/>{err}</div>}
   {!ready&&miss&&<p className="d-miss">Lengkapi: <b>{miss}</b></p>}
   <button className="d-gobtn end" disabled={!ready||busy} onClick={()=>void submit()}><Flag size={20}/>{busy?'Menutup…':`Tutup perjalanan${dist!=null?` · ${n1(dist)} ${mUnit(mt)}`:''}`}</button></>}>
  <section className="d-card d-kv">
   <Kv k="Mulai" v={`${dayLabel(trip.started_at)} · ${hm(trip.started_at)}`}/><Kv k="Durasi" v={dur(now-new Date(trip.started_at).getTime())}/>
   {hasMeter&&<Kv k={mt+' awal'} v={n1(start)}/>}<Kv k="Tujuan" v={trip.destination||'—'}/>
  </section>
  <section className="d-card">
   <h4><Fuel size={16}/>BBM perjalanan ini<em>{trip.purchases.length} nota · {n1(liters)} L</em></h4>
   {trip.purchases.length===0?<p className="d-empty tight">Belum ada nota BBM di perjalanan ini.</p>
   :<ul className="d-mini">{trip.purchases.map(p=><li key={p.id}><span className="d-fb" style={{'--fc':FUEL[p.fuel_type]?.[1]||'#6b7a8d'} as CSSProperties}>{FUEL[p.fuel_type]?.[0]||'BBM'}</span><span><b>{n1(Number(p.liters))} L · {rp(p.total_rp)}</b><small>{dayLabel(p.purchased_at)} · {hm(p.purchased_at)}</small></span></li>)}</ul>}
  </section>
  {hasMeter&&<section className="d-card">
   <h4><Gauge size={16}/>{mt} akhir<em>{mt} awal {n1(start)}</em></h4>
   <div className="d-big"><input inputMode="decimal" value={meter} onChange={e=>setMeter(clean(e.target.value))} placeholder="0"/><span>{mt}</span></div>
   {badOrder&&<div className="d-warn"><AlertCircle size={16}/>{mt} akhir tidak boleh lebih kecil dari {mt} awal.</div>}
   <div className="d-chipstat"><div><small>{mt==='KM'?'Jarak':'Jam kerja'}</small><b>{dist!=null?`${n1(dist)} ${mUnit(mt)}`:'—'}</b></div><div><small>BBM</small><b>{n1(liters)} L</b></div><div><small>Konsumsi</small><b>{cons}</b></div></div>
   <PhotoBox title={'Foto panel '+mt+' akhir'} hint="Angka harus terbaca" file={photo} onFile={setPhoto}/>
  </section>}
  <section className="d-card"><h4>Catatan<em>opsional</em></h4>
   <textarea className="d-txt area" value={note} maxLength={300} onChange={e=>setNote(e.target.value)} placeholder="mis. jalan rusak, muatan penuh, putar balik"/></section>
 </Screen>
}

function TripDone({trip,onClose}:{trip:Trip;onClose:()=>void}){
 const [img,setImg]=useState(false)
 useBackLayer(!img,onClose)
 const dist=tripDist(trip),liters=tripLiters(trip)
 if(img)return <TripImageScreen trip={trip} onClose={()=>setImg(false)}/>
 return <div className="d-sheet d-finish" role="dialog" aria-modal="true" aria-label="Perjalanan selesai">
  <div className="d-body"><div className="d-in">
   <div className="d-done"><span><Flag size={44}/></span><b>Perjalanan selesai</b><small>Foto panel awal & akhir digabung jadi satu gambar — bisa diunduh PNG.</small></div>
   <section className="d-card d-sum">
    <div><span>Unit</span><b>{plateOf(trip.unit_label)}</b></div><div><span>Tujuan</span><b>{trip.destination||'—'}</b></div>
    {trip.meter_type!=='NONE'&&<div><span>{trip.meter_type}</span><b>{n1(Number(trip.meter_start))} → {n1(Number(trip.meter_end))}</b></div>}
    {dist!=null&&<div><span>{trip.meter_type==='KM'?'Jarak':'Jam kerja'}</span><b>{n1(dist)} {mUnit(trip.meter_type)}</b></div>}
    <div><span>BBM</span><b>{n1(liters)} L{dist&&liters>0&&trip.meter_type==='KM'?` · ${n1(dist/liters)} km/L`:''}</b></div>
   </section>
   <button className="d-btn big" onClick={()=>setImg(true)}><ImageDown size={19}/>Lihat gambar & unduh PNG</button>
   <button className="d-btn ghost solid" onClick={onClose}>Selesai</button>
  </div></div>
 </div>
}

/* ============================== gambar keluaran ============================== */
function tripImgData(t:Trip):TripImgData{
 return {plate:plateOf(t.unit_label),sub:subOf(t.unit_label),meter:t.meter_type,start:t.meter_start!=null?Number(t.meter_start):null,end:t.meter_end!=null?Number(t.meter_end):null,
  destination:t.destination,code:t.code,liters:tripLiters(t),notas:t.purchases.length,startedAt:t.started_at,endedAt:t.ended_at,
  gps:t.start_lat!=null&&t.start_lng!=null?`GPS ${Number(t.start_lat).toFixed(5)}, ${Number(t.start_lng).toFixed(5)}`:''}
}
function ImageActions({make,name,text}:{make:()=>Promise<Blob>;name:string;text:string}){
 const [busy,setBusy]=useState(''),[err,setErr]=useState('')
 async function run(kind:'dl'|'share'){
  setBusy(kind);setErr('')
  try{
   const b=await make()
   if(kind==='share'&&canShareFile(b,name)){await shareBlob(b,name,text)}else downloadBlob(b,name)
  }catch(x){setErr(errText(x))}finally{setBusy('')}
 }
 return <div className="d-acts">
  <button className="d-btn big" disabled={Boolean(busy)} onClick={()=>void run('dl')}><Download size={19}/>{busy==='dl'?'Menyiapkan…':'Unduh PNG'}</button>
  {typeof navigator.share==='function'&&<button className="d-btn ghost solid" disabled={Boolean(busy)} onClick={()=>void run('share')}><Share2 size={18}/>Bagikan</button>}
  {err&&<div className="d-warn big"><AlertCircle size={16}/>{err}</div>}
 </div>
}
function TripImage({trip}:{trip:Trip}){
 const [url,setUrl]=useState(''),[blob,setBlob]=useState<Blob|null>(null),[err,setErr]=useState('')
 const key=trip.id+trip.ended_at+trip.purchases.length
 useEffect(()=>{
  let live=true,u=''
  setUrl('');setErr('')
  tripPng(tripImgData(trip),trip.start_photo_path,trip.end_photo_path).then(b=>{if(!live)return;u=URL.createObjectURL(b);setBlob(b);setUrl(u)}).catch(x=>{if(live)setErr(errText(x))})
  return()=>{live=false;if(u)URL.revokeObjectURL(u)}
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key])
 const name=`HRB-FAST_${safeName(trip.code+' '+plateOf(trip.unit_label))}.png`
 return <>
  <div className="d-img">{err?<div className="d-warn big"><AlertCircle size={16}/>{err}</div>:url?<img src={url} alt={'Perjalanan '+trip.code}/>:<div className="d-img-load"><div className="boot-spinner"/></div>}</div>
  {blob&&<ImageActions make={()=>Promise.resolve(blob)} name={name} text={`Perjalanan ${plateOf(trip.unit_label)} · ${trip.code}`}/>}
 </>
}
function TripImageScreen({trip,onClose}:{trip:Trip;onClose:()=>void}){
 return <Screen title={`${plateOf(trip.unit_label)} → ${trip.destination||'—'}`} sub={`${dayLabel(trip.started_at)} · ${hm(trip.started_at)}${trip.ended_at?' – '+hm(trip.ended_at):''} · ${trip.code}`} back onClose={onClose}>
  <TripImage trip={trip}/>
 </Screen>
}

/* ============================== beranda ============================== */
export function ActiveTripBar({trip,onEnd}:{trip:Trip;onEnd:()=>void}){
 const now=useNow(30000),ms=now-new Date(trip.started_at).getTime(),long=ms>8*3600e3
 return <button className={'fl2-bar'+(long?' warn':'')} onClick={onEnd}>
  <i/><span><b>{long?'Perjalanan sudah lama berjalan':'Perjalanan berjalan'}</b><small>{plateOf(trip.unit_label)} · {dur(ms)}</small></span><em>Selesai</em><ChevronRight size={16}/>
 </button>
}

export function TripHome({name,trips,notas,active,err,ready,onEnd,onAddFuel,onTab,onOpenNota}:{name:string;trips:Trip[];notas:NotaPurchase[];active:Trip|null;err:string;ready:boolean
 onEnd:()=>void;onAddFuel:()=>void;onTab:(id:string)=>void;onOpenNota:(n:NotaPurchase)=>void}){
 const now=useNow(30000),mk=monthKey(new Date())
 const nm=notas.filter(r=>monthKey(r.purchased_at)===mk),liters=nm.reduce((s,r)=>s+Number(r.liters||0),0)
 const done=trips.filter(t=>t.status==='CLOSED'&&monthKey(t.started_at)===mk)
 const km=done.filter(t=>t.meter_type==='KM'&&tripLiters(t)>0),avg=km.reduce((s,t)=>s+(tripDist(t)||0),0)/Math.max(1,km.reduce((s,t)=>s+tripLiters(t),0))
 return <div className="d-home">
  {err&&<div className="d-warn"><AlertCircle size={16}/>{err}</div>}
  {active?<div className="d-trip">
   <div className="d-trip-top"><span className="d-live"><i/>Perjalanan berjalan</span><em>{dur(now-new Date(active.started_at).getTime())}</em></div>
   <h2>{plateOf(active.unit_label)}<ChevronRight size={20}/>{active.destination||'—'}</h2>
   <div className="d-trip-meta"><span>Mulai <b>{hm(active.started_at)}</b></span>{active.meter_type!=='NONE'&&<span>{active.meter_type} awal <b>{n1(Number(active.meter_start))}</b></span>}<span>BBM <b>{n1(tripLiters(active))} L</b></span></div>
   <button className="d-trip-end" onClick={onEnd}><Flag size={18}/>Selesai perjalanan</button>
  </div>:<div className="d-idle"><Truck size={26}/><div><b>{ready?'Tidak ada perjalanan berjalan':'Memuat…'}</b><small>Tekan <b>GO</b> di bawah untuk memulai perjalanan.</small></div></div>}
  {active&&<button className="d-add" onClick={onAddFuel}><Fuel size={17}/>Tambah isi BBM</button>}
  <div className="d-stats">
   <div><small>Bulan ini</small><b>{n1(liters)}<em> L</em></b><i>{nm.length} nota</i></div>
   <div><small>Perjalanan</small><b>{done.length}</b><i>selesai</i></div>
   <div><small>Rata-rata</small><b>{km.length?n1(avg):'—'}</b><i>km / liter</i></div>
  </div>
  <div className="d-sec"><h3>Nota terakhir{name?`, ${name.split(' ')[0]}`:''}</h3><button onClick={()=>onTab('nota')}>Lihat semua</button></div>
  {ready&&notas.length===0&&<p className="d-empty">Belum ada nota BBM.</p>}
  <ul className="d-list">{notas.slice(0,4).map(r=><NotaRow key={r.id} n={r} onOpen={onOpenNota}/>)}</ul>
 </div>
}

/* ============================== daftar ============================== */
function NotaRow({n,onOpen}:{n:NotaPurchase;onOpen:(n:NotaPurchase)=>void}){
 const [code,color]=FUEL[n.fuel_type]||FUEL.LAINNYA
 return <li><button className="d-row" onClick={()=>onOpen(n)}>
  <span className="d-fb" style={{'--fc':color} as CSSProperties}>{code}</span>
  <span className="d-m"><b>{plateOf(n.unit_label)} · {n1(Number(n.liters))} L</b><small>{dayLabel(n.purchased_at)} · {hm(n.purchased_at)}{n.trip_destination?` → ${n.trip_destination}`:''}</small></span>
  <span className="d-r"><b>{rp(n.total_rp)}</b>{n.trip_code&&<i className="d-chip"><Route size={11}/>{n.trip_code}</i>}</span><ChevronRight size={16} className="d-go-r"/>
 </button></li>
}
export function NotaTab({notas,err,onOpen}:{notas:NotaPurchase[];err:string;onOpen:(n:NotaPurchase)=>void}){
 return <div className="d-home">
  <div className="d-sec"><h3>Nota BBM</h3></div>
  {err&&<div className="d-warn"><AlertCircle size={16}/>{err}</div>}
  {!err&&notas.length===0&&<p className="d-empty">Belum ada nota.</p>}
  <ul className="d-list">{notas.map(r=><NotaRow key={r.id} n={r} onOpen={onOpen}/>)}</ul>
  {notas.length>0&&<p className="d-foot-hint">Ketuk nota untuk melihat foto & detail · menampilkan {notas.length} nota terakhir.</p>}
 </div>
}
export function TripsTab({trips,err,onOpen}:{trips:Trip[];err:string;onOpen:(t:Trip)=>void}){
 return <div className="d-home">
  <div className="d-sec"><h3>Perjalanan</h3></div>
  {err&&<div className="d-warn"><AlertCircle size={16}/>{err}</div>}
  {!err&&trips.length===0&&<p className="d-empty">Belum ada perjalanan. Tekan <b>GO</b> untuk memulai.</p>}
  <ul className="d-list">{trips.map(t=>{const d=tripDist(t);return <li key={t.id}><button className="d-row" onClick={()=>onOpen(t)}>
   <span className={'d-fb trip'+(t.status==='OPEN'?' live':'')}><Route size={17}/></span>
   <span className="d-m"><b>{plateOf(t.unit_label)} → {t.destination||'—'}</b><small>{dayLabel(t.started_at)} · {hm(t.started_at)}{t.ended_at?'–'+hm(t.ended_at):''} · {t.code}</small></span>
   <span className="d-r"><b>{t.status==='OPEN'?'Berjalan':d!=null?`${n1(d)} ${mUnit(t.meter_type)}`:'Selesai'}</b><i className={'d-chip '+(t.status==='OPEN'?'wait':'ok')}>{n1(tripLiters(t))} L</i></span><ChevronRight size={16} className="d-go-r"/>
  </button></li>})}</ul>
 </div>
}

/* ============================== detail ============================== */
export function TripDetail({trip,onClose,onEnd,onOpenNota,notas}:{trip:Trip;onClose:()=>void;onEnd:(t:Trip)=>void;onOpenNota:(n:NotaPurchase)=>void;notas:NotaPurchase[]}){
 const d=tripDist(trip),liters=tripLiters(trip),open=trip.status==='OPEN'
 const mine=notas.filter(n=>n.trip_id===trip.id)
 return <Screen title={`${plateOf(trip.unit_label)} → ${trip.destination||'—'}`} sub={`${dayLabel(trip.started_at)} · ${hm(trip.started_at)}${trip.ended_at?' – '+hm(trip.ended_at):''} · ${trip.code}`} back onClose={onClose}
  footer={open?<button className="d-gobtn end" onClick={()=>onEnd(trip)}><Flag size={20}/>Selesai perjalanan</button>:undefined}>
  {!open&&<TripImage trip={trip}/>}
  <section className="d-card d-kv">
   {trip.meter_type!=='NONE'&&<><Kv k={trip.meter_type+' awal'} v={n1(Number(trip.meter_start))}/><Kv k={trip.meter_type+' akhir'} v={trip.meter_end!=null?n1(Number(trip.meter_end)):'—'}/></>}
   {d!=null&&<Kv k={trip.meter_type==='KM'?'Jarak':'Jam kerja'} v={`${n1(d)} ${mUnit(trip.meter_type)}`}/>}
   {d!=null&&liters>0&&<Kv k="Konsumsi" v={trip.meter_type==='KM'?`${n1(d/liters)} km/L`:`${n1(liters/d)} L/jam`}/>}
   <Kv k="BBM" v={`${n1(liters)} L`}/><Kv k="Nota" v={`${trip.purchases.length} · foto di arsip`}/>
   {trip.note&&<Kv k="Catatan awal" v={trip.note}/>}{trip.end_note&&<Kv k="Catatan akhir" v={trip.end_note}/>}
  </section>
  {mine.length>0&&<section className="d-card"><h4><Receipt size={16}/>Nota perjalanan ini</h4><ul className="d-list flat">{mine.map(n=><NotaRow key={n.id} n={n} onOpen={onOpenNota}/>)}</ul></section>}
 </Screen>
}

function useSigned(path:string){
 const [url,setUrl]=useState(''),[err,setErr]=useState('')
 useEffect(()=>{
  let live=true;const c=supabase
  if(!c||!path){setErr('Foto tidak ditemukan');return}
  c.storage.from('hrb-nota').createSignedUrl(path,600).then(r=>{if(!live)return;if(r.error||!r.data?.signedUrl)setErr(r.error?errText(r.error):'Foto tidak ditemukan');else setUrl(r.data.signedUrl)}).catch(x=>{if(live)setErr(errText(x))})
  return()=>{live=false}
 },[path])
 return {url,err}
}
export function NotaDetail({nota,onClose}:{nota:NotaPurchase;onClose:()=>void}){
 const {url,err}=useSigned(nota.photo_path)
 const color=(FUEL[nota.fuel_type]||FUEL.LAINNYA)[1]
 const gps=nota.latitude!=null&&nota.longitude!=null?`GPS ${Number(nota.latitude).toFixed(5)}, ${Number(nota.longitude).toFixed(5)}`:''
 const make=()=>notaPng({plate:plateOf(nota.unit_label),sub:subOf(nota.unit_label),fuel:fuelName(nota.fuel_type),liters:Number(nota.liters),price:nota.price_per_liter,total:Number(nota.total_rp),place:nota.place_note,at:nota.purchased_at,trip:nota.trip_code||'',dest:nota.trip_destination||'',gps},nota.photo_path)
 return <Screen title={`${plateOf(nota.unit_label)} · ${n1(Number(nota.liters))} L`} sub={`${dayLabel(nota.purchased_at)} · ${hm(nota.purchased_at)} WITA`} back onClose={onClose}>
  <div className="d-nota-photo">{err?<div className="d-warn big"><AlertCircle size={16}/>{err}</div>:url?<img src={url} alt="Foto nota"/>:<div className="d-img-load"><div className="boot-spinner"/></div>}<span>Nota</span></div>
  <section className="d-card d-kv">
   <Kv k="BBM" v={<span className="d-fdot"><i style={{background:color}}/>{fuelName(nota.fuel_type)}</span>}/><Kv k="Liter · harga/L" v={`${n1(Number(nota.liters))} L · ${nota.price_per_liter?Math.round(Number(nota.price_per_liter)).toLocaleString('id-ID'):'—'}`}/>
   <Kv k="Total" v={rp(nota.total_rp)}/><Kv k="Waktu" v={`${hm(nota.purchased_at)} WITA`}/>
   <Kv k="Tempat" v={nota.place_note||'—'}/>{nota.trip_code&&<Kv k="Perjalanan" v={nota.trip_code}/>}{nota.trip_destination&&<Kv k="Tujuan" v={nota.trip_destination}/>}
  </section>
  <ImageActions make={make} name={`HRB-FAST_Nota_${safeName(plateOf(nota.unit_label))}_${dayKey(nota.purchased_at)}.png`} text={`Nota BBM ${plateOf(nota.unit_label)} · ${lt(nota.liters)} · ${rp(nota.total_rp)}`}/>
 </Screen>
}

