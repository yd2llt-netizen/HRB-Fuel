import { useEffect, useState } from 'react'
import { ArrowRight, ClipboardList, Fuel, Gauge, Receipt, ScanLine } from 'lucide-react'
import { roleLabels } from './lib'
import { InstallCard } from './pwa'

/**
 * Beranda mobile-first ala HRB FuelLog untuk Driver/Operator & Petugas Pengisian.
 * Hanya tampilan; semua otorisasi tetap di server.
 */
export function FuelMobileHome({role,fullName,notaUnlocked,version,onNavigate,onVersionTap}:{
 role:string;fullName:string;notaUnlocked:boolean;version:string;
 onNavigate:(path:string)=>void;onVersionTap:()=>void
}){
 const [online,setOnline]=useState(()=>typeof navigator==='undefined'?true:navigator.onLine)
 useEffect(()=>{
  const on=()=>setOnline(true),off=()=>setOnline(false)
  window.addEventListener('online',on);window.addEventListener('offline',off)
  return()=>{window.removeEventListener('online',on);window.removeEventListener('offline',off)}
 },[])
 const first=(fullName||'Pengguna').trim().split(/\s+/)[0]
 const hour=new Date().getHours()
 const greet=hour<11?'Selamat pagi':hour<15?'Selamat siang':hour<19?'Selamat sore':'Selamat malam'
 const attendant=role==='FUEL_ATTENDANT'
 return <div className="fl-home">
  <div className="fl-head">
   <div className="fl-head-row">
    <span className="fl-logo"><Fuel size={22}/></span>
    <div><h1>{greet}, {first}</h1><p>{roleLabels[role]||role} · HRB FUEL</p></div>
   </div>
   <div className={'fl-net '+(online?'on':'off')}><i/>{online?'Online · data tersambung ke server':'Offline · periksa sinyal sebelum menyimpan'}</div>
  </div>

  <div className="fl-body">
   <InstallCard/>
   {attendant?<>
    <button type="button" className="fl-go" onClick={()=>onNavigate('fuel-attendant')}>
     <span className="fl-go-ic"><ScanLine size={30}/></span>
     <span><b>Antrean Pengisian</b><small>Scan QR unit · catat realisasi solar dari tangki</small></span><ArrowRight size={20}/>
    </button>
    <button type="button" className="fl-tile" onClick={()=>onNavigate('fuel-requests')}>
     <span className="fl-tile-ic"><ClipboardList size={20}/></span><span><b>Pengajuan BBM</b><small>Lihat status voucher yang disetujui</small></span><ArrowRight size={17}/>
    </button>
   </>:<>
    <button type="button" className="fl-go" onClick={()=>onNavigate('fuel-requests')}>
     <span className="fl-go-ic"><Fuel size={30}/></span>
     <span><b>Ajukan BBM</b><small>Isi solar dari tangki perusahaan · wajib KM/HM awal</small></span><ArrowRight size={20}/>
    </button>
    <button type="button" className="fl-tile" onClick={()=>onNavigate('fuel-requests')}>
     <span className="fl-tile-ic"><Gauge size={20}/></span><span><b>Catat KM/HM akhir</b><small>Tutup pengajuan yang sudah direalisasikan</small></span><ArrowRight size={17}/>
    </button>
   </>}
   {notaUnlocked&&<button type="button" className="fl-tile nota" onClick={()=>onNavigate('nota-bbm')}>
     <span className="fl-tile-ic"><Receipt size={20}/></span><span><b>Beli BBM · Nota</b><small>Isi di SPBU / Pertamini · foto nota + lokasi</small></span><ArrowRight size={17}/>
    </button>}
   <div className="fl-tip">
    {attendant
     ?'Selalu scan QR unit sebelum mengisi. Liter realisasi tidak boleh melebihi voucher yang disetujui.'
     :'Pengajuan baru wajib KM/HM awal. Setelah solar direalisasikan, catat KM/HM akhir agar unit bisa diajukan lagi.'}
   </div>
   <button type="button" className="fl-version" onClick={onVersionTap} aria-label="Versi aplikasi">{version}</button>
  </div>
 </div>
}
