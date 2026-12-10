import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Droplets, Fuel, QrCode, Receipt, Ticket } from 'lucide-react'
import { roleLabels } from './lib'

/**
 * Layar depan ala HRB FuelLog: tombol GO besar -> langsung ke transaksi.
 * Geser (kiri/kanan) -> layar isi BBM di tangki.
 * Hanya tampilan; otorisasi tetap di server.
 */
export function FuelFront({role,fullName,notaUnlocked,version,onNavigate,onVersionTap}:{
 role:string;fullName:string;notaUnlocked:boolean;version:string
 onNavigate:(path:string,opts?:{newRequest?:boolean})=>void;onVersionTap:()=>void
}){
 const staff=role==='SITE_LOGISTICS_ADMIN'||role==='FUEL_ATTENDANT'
 const [online,setOnline]=useState(()=>typeof navigator==='undefined'?true:navigator.onLine)
 const [pane,setPane]=useState(0)
 const track=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  const on=()=>setOnline(true),off=()=>setOnline(false)
  window.addEventListener('online',on);window.addEventListener('offline',off)
  return()=>{window.removeEventListener('online',on);window.removeEventListener('offline',off)}
 },[])
 const go=useCallback((i:number)=>{
  const el=track.current;if(!el)return
  el.scrollTo({left:i*el.clientWidth,behavior:'smooth'});setPane(i)
 },[])
 const onScroll=()=>{
  const el=track.current;if(!el||!el.clientWidth)return
  const i=Math.round(el.scrollLeft/el.clientWidth)
  setPane(p=>p===i?p:i)
 }
 const first=(fullName||'').trim().split(/\s+/)[0]||'Pengguna'
 return <div className="ff">
  <header className="ff-head">
   <span className="ff-logo"><Fuel size={20}/></span>
   <div className="ff-who"><b>{first}</b><small>{roleLabels[role]||role}</small></div>
   <span className={'ff-net '+(online?'on':'off')} title={online?'Online':'Offline'}><i/>{online?'Online':'Offline'}</span>
  </header>

  <div className="ff-tabs" role="tablist">
   <button role="tab" aria-selected={pane===0} className={pane===0?'on':''} onClick={()=>go(0)}><Ticket size={15}/>Transaksi</button>
   <button role="tab" aria-selected={pane===1} className={pane===1?'on':''} onClick={()=>go(1)}><Droplets size={15}/>Isi tangki</button>
  </div>

  <div className="ff-track" ref={track} onScroll={onScroll}>
   <section className="ff-pane" aria-label="Transaksi">
    <button type="button" className="ff-go" onClick={()=>onNavigate('fuel-requests',{newRequest:!staff})}>
     <span className="ff-go-ring"/><span className="ff-go-text">GO</span>
    </button>
    <p className="ff-cap">{staff?'Pengajuan & persetujuan':'Ajukan BBM'}</p>
    <button type="button" className="ff-hint" onClick={()=>go(1)}>Geser untuk isi tangki <ChevronRight size={16}/></button>
   </section>

   <section className="ff-pane" aria-label="Isi tangki">
    <button type="button" className="ff-go ff-go-alt" onClick={()=>onNavigate(staff?'fuel-attendant':'fuel-requests')}>
     <span className="ff-go-ring"/>
     <span className="ff-go-ico">{staff?<QrCode size={46}/>:<Ticket size={46}/>}</span>
    </button>
    <p className="ff-cap">{staff?'Scan QR unit & isi':'Voucher saya'}</p>
    <button type="button" className="ff-hint" onClick={()=>go(0)}><ChevronLeft size={16}/> Kembali ke transaksi</button>
   </section>
  </div>

  <div className="ff-dots" aria-hidden="true"><i className={pane===0?'on':''}/><i className={pane===1?'on':''}/></div>

  {notaUnlocked&&<button type="button" className="ff-nota" onClick={()=>onNavigate('nota-bbm')}><Receipt size={18}/>Beli BBM di SPBU (nota)</button>}
  <button type="button" className="ff-ver" onClick={onVersionTap} aria-label="Versi aplikasi">{version}</button>
 </div>
}
