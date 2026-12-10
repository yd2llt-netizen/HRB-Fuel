import { useEffect, useState } from 'react'
import { Download, Share, X, RefreshCw, MoreVertical } from 'lucide-react'

/**
 * PWA HRB FUEL: daftar service worker (hanya build produksi) + tombol "Pasang aplikasi".
 * Android/Chrome/Edge: memakai event beforeinstallprompt. iPhone/iPad: petunjuk "Bagikan → Tambah ke Layar Utama".
 */
type InstallPromptEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>}
let deferred:InstallPromptEvent|null=null
let updateAvailable=false
const listeners=new Set<()=>void>()
const emit=()=>listeners.forEach(f=>f())

export function initPwa(){
 if(typeof window==='undefined')return
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e as InstallPromptEvent;emit()})
 window.addEventListener('appinstalled',()=>{deferred=null;emit()})
 if('serviceWorker' in navigator&&import.meta.env.PROD){
  const hadController=Boolean(navigator.serviceWorker.controller)
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
   // Never reload an active voucher/stock form automatically.
   // Notify only when an already-controlled app receives a newer worker.
   if(hadController){updateAvailable=true;emit()}
  })
  window.addEventListener('load',()=>{
   navigator.serviceWorker.register('/sw.js').then(reg=>{
    // Cek versi baru tiap 1 jam selama aplikasi terbuka.
    window.setInterval(()=>{void reg.update().catch(()=>undefined)},60*60*1000)
   }).catch(()=>undefined)
  })
 }
}

export const isStandalone=()=>typeof window!=='undefined'&&(window.matchMedia('(display-mode: standalone)').matches||
 (navigator as Navigator&{standalone?:boolean}).standalone===true)
export const isIos=()=>typeof navigator!=='undefined'&&(/iphone|ipad|ipod/i.test(navigator.userAgent)||
 (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1))

const HIDE_KEY='hrb_fuel_install_hint_hidden'
function readHidden(){try{return window.localStorage.getItem(HIDE_KEY)==='1'}catch{return false}}

export function useInstallPrompt(){
 const [,setTick]=useState(0)
 const [hidden,setHidden]=useState(readHidden)
 useEffect(()=>{const f=()=>setTick(x=>x+1);listeners.add(f);return()=>{listeners.delete(f)}},[])
 const standalone=isStandalone()
 return {
  canPrompt:Boolean(deferred)&&!standalone,
  iosHint:isIos()&&!standalone,
  hidden,
  hide(){try{window.localStorage.setItem(HIDE_KEY,'1')}catch{/* abaikan */}setHidden(true)},
  async install(){
   const ev=deferred
   if(!ev)return false
   await ev.prompt()
   const choice=await ev.userChoice
   deferred=null;emit()
   return choice.outcome==='accepted'
  }
 }
}

/** Kartu ajakan pasang aplikasi (beranda driver/petugas). */
export function InstallCard(){
 const p=useInstallPrompt()
 if(p.hidden||(!p.canPrompt&&!p.iosHint))return null
 return <div className="fl-install" role="note">
  <img src="/icon-192.png" alt="" width={44} height={44}/>
  <div>
   <b>Pasang HRB FUEL di HP</b>
   {p.canPrompt?<small>Buka lebih cepat dari layar utama, tampil layar penuh seperti aplikasi.</small>
    :<small>Ketuk <Share size={13}/> <i>Bagikan</i> di Safari, lalu pilih <i>Tambah ke Layar Utama</i>.</small>}
  </div>
  {p.canPrompt&&<button type="button" className="fl-install-btn" onClick={()=>void p.install()}><Download size={16}/> Pasang</button>}
  <button type="button" className="fl-install-x" aria-label="Sembunyikan" onClick={p.hide}><X size={16}/></button>
 </div>
}

/** Tombol kecil di sidebar untuk akun admin/desktop. */
export function InstallButton(){
 const p=useInstallPrompt()
 if(!p.canPrompt)return null
 return <button type="button" className="sidebar-install" onClick={()=>void p.install()}><Download size={16}/> Pasang aplikasi</button>
}

/** Safe update prompt for installed mobile PWA. User chooses when to reload
 * so unsaved stock/approval/driver forms are never discarded automatically. */
export function VersionUpdateNotice(){
 const [,setTick]=useState(0)
 useEffect(()=>{
  const f=()=>setTick(n=>n+1)
  listeners.add(f)
  return()=>{listeners.delete(f)}
 },[])
 if(!updateAvailable)return null
 return <div className="hrb-update-banner" role="status">
  <div><strong>Versi baru HRB FAST tersedia</strong><small>Simpan pekerjaan Anda sebelum memuat ulang aplikasi.</small></div>
  <button type="button" onClick={()=>window.location.reload()}><RefreshCw size={16}/> Muat versi baru</button>
 </div>
}

/** Tombol "Pasang" kompak di layar depan. Selalu terjangkau: bila browser tidak
 * memberi prompt otomatis, tampilkan petunjuk manual (menu browser / Bagikan). */
export function InstallChip(){
 const p=useInstallPrompt()
 const [open,setOpen]=useState(false)
 if(isStandalone())return null
 async function click(){
  if(p.canPrompt){await p.install();return}
  setOpen(true)
 }
 return <>
  <button type="button" className="ff-install" onClick={()=>void click()} aria-label="Pasang aplikasi"><Download size={15}/>Pasang</button>
  {open&&<div className="modal-backdrop" onClick={()=>setOpen(false)}><div className="modal ff-sheet" role="dialog" aria-modal="true" aria-label="Pasang aplikasi" onClick={e=>e.stopPropagation()}>
   <div className="modal-header"><h2>Pasang HRB FAST</h2><button className="icon-button" onClick={()=>setOpen(false)} aria-label="Tutup"><X size={18}/></button></div>
   <div className="modal-body">
    {p.iosHint
     ?<ol className="ff-steps"><li>Buka di <b>Safari</b>.</li><li>Ketuk <Share size={14}/> <b>Bagikan</b>.</li><li>Pilih <b>Tambah ke Layar Utama</b>.</li></ol>
     :<ol className="ff-steps"><li>Buka di <b>Chrome</b> atau Edge (bukan di dalam WhatsApp/Instagram).</li><li>Ketuk <MoreVertical size={14}/> menu browser.</li><li>Pilih <b>Instal aplikasi</b> atau <b>Tambahkan ke layar utama</b>.</li></ol>}
   </div>
  </div></div>}
 </>
}
