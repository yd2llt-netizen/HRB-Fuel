import { useEffect, useState } from 'react'
import { Download, Share, X } from 'lucide-react'

/**
 * PWA HRB FUEL: daftar service worker (hanya build produksi) + tombol "Pasang aplikasi".
 * Android/Chrome/Edge: memakai event beforeinstallprompt. iPhone/iPad: petunjuk "Bagikan → Tambah ke Layar Utama".
 */
type InstallPromptEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>}
let deferred:InstallPromptEvent|null=null
const listeners=new Set<()=>void>()
const emit=()=>listeners.forEach(f=>f())

export function initPwa(){
 if(typeof window==='undefined')return
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e as InstallPromptEvent;emit()})
 window.addEventListener('appinstalled',()=>{deferred=null;emit()})
 if('serviceWorker' in navigator&&import.meta.env.PROD){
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
   <b>Pasang HRB FAST di HP</b>
   {p.canPrompt?<small>Buka langsung dari layar utama.</small>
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
