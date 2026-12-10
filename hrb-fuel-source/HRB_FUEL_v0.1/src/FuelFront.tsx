import { useCallback, useEffect, useRef, useState } from 'react'
import { QrCode, Receipt, Ticket } from 'lucide-react'
import { roleLabels } from './lib'
import { InstallChip } from './pwa'

/**
 * Layar depan HRB FAST — sama untuk semua (sudah/belum login): tombol GO besar.
 * Geser kiri/kanan ke tombol kedua (isi tangki). Tanpa teks penjelasan, hanya titik.
 * Ketuk logo HRB 3x -> login admin.
 */
export function FuelFront({role,fullName,notaUnlocked,version,onGo,onFill,onAdminTap,onNota,onVersionTap}:{
 role?:string;fullName?:string;notaUnlocked?:boolean;version:string
 onGo:()=>void;onFill:()=>void;onAdminTap?:()=>void;onNota?:()=>void;onVersionTap?:()=>void
}){
 const staff=role==='SITE_LOGISTICS_ADMIN'||role==='FUEL_ATTENDANT'||role==='APP_ADMIN'||role==='HEAD_LOGISTICS'
 const [online,setOnline]=useState(()=>typeof navigator==='undefined'?true:navigator.onLine)
 const [pane,setPane]=useState(0)
 const track=useRef<HTMLDivElement>(null)
 const taps=useRef<number[]>([])
 useEffect(()=>{
  const on=()=>setOnline(true),off=()=>setOnline(false)
  window.addEventListener('online',on);window.addEventListener('offline',off)
  return()=>{window.removeEventListener('online',on);window.removeEventListener('offline',off)}
 },[])
 const onScroll=useCallback(()=>{
  const el=track.current;if(!el||!el.clientWidth)return
  const i=Math.round(el.scrollLeft/el.clientWidth)
  setPane(p=>p===i?p:i)
 },[])
 const goPane=(i:number)=>{const el=track.current;if(el)el.scrollTo({left:i*el.clientWidth,behavior:'smooth'})}
 function logoTap(){
  const now=Date.now()
  taps.current=[...taps.current.filter(t=>now-t<1500),now]
  if(taps.current.length>=3){taps.current=[];onAdminTap?.()}
 }
 const first=(fullName||'').trim().split(/\s+/)[0]
 return <div className="ff">
  <header className="ff-head">
   <button type="button" className="ff-logo" onClick={logoTap} aria-label="HRB FAST"><img src="/hrb-logo.png" alt="" width={34} height={34} draggable={false}/></button>
   <div className="ff-who"><b>{first||'HRB FAST'}</b>{role&&<small>{roleLabels[role]||role}</small>}</div>
   <InstallChip/>
   <span className={'ff-net '+(online?'on':'off')} title={online?'Online':'Offline'}><i/>{online?'Online':'Offline'}</span>
  </header>

  <div className="ff-track" ref={track} onScroll={onScroll}>
   <section className="ff-pane" aria-label="Transaksi">
    <button type="button" className="ff-go" onClick={onGo} aria-label="GO">
     <span className="ff-go-ring"/><span className="ff-go-text">GO</span>
    </button>
   </section>
   <section className="ff-pane" aria-label="Isi tangki">
    <button type="button" className="ff-go ff-go-alt" onClick={onFill} aria-label="Isi tangki">
     <span className="ff-go-ring"/>
     <span className="ff-go-ico">{staff?<QrCode size={46}/>:<Ticket size={46}/>}</span>
    </button>
   </section>
  </div>

  <div className="ff-dots" role="tablist">
   {[0,1].map(i=><button key={i} type="button" role="tab" aria-selected={pane===i} aria-label={'Halaman '+(i+1)} className={pane===i?'on':''} onClick={()=>goPane(i)}/>)}
  </div>

  {notaUnlocked&&onNota&&<button type="button" className="ff-nota" onClick={onNota}><Receipt size={18}/>Nota BBM</button>}
  <button type="button" className="ff-ver" onClick={onVersionTap} aria-label="Versi aplikasi">{version}</button>
 </div>
}
