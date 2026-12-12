import { useState } from 'react'
import { Credit } from './Credit'
import { InstallChip } from './pwa'
import { ThemeToggle, useShell } from './theme'

/**
 * Layar depan HRB FAST: logo di atas, satu tombol GO.
 * Logo perusahaan sebagai penanda saja (tidak ada fitur tersembunyi).
 */
export function FuelFront({version,onGo,onVersionTap}:{version:string;onGo:()=>void;onVersionTap?:()=>void}){
 useShell('fl')
 const [burst,setBurst]=useState(false)
 function go(){
  if(burst)return
  setBurst(true)
  try{navigator.vibrate?.(18)}catch{/* tidak didukung */}
  setTimeout(onGo,340)
 }
 return <div className={'ff ff-solo'+(burst?' bursting':'')}>
  <div className="ff-bg" aria-hidden="true"/>
  <div className="ff-aura"/>
  <div className="ff-corner"><InstallChip/><ThemeToggle/></div>
  <div className="ff-brand" role="img" aria-label="PT Hutan Rindang Banua"><img src="/hrb-logo-emboss.webp" alt="" width={232} height={232} decoding="async"/><span>PT Hutan Rindang Banua</span></div>
  <button type="button" className={'ff-go'+(burst?' burst':'')} onClick={go} aria-label="GO">
   <span className="ff-go-spin"/><span className="ff-go-wave"/><span className="ff-go-wave w2"/><span className="ff-go-ring"/><span className="ff-go-text">GO</span>
  </button>
  <Credit className="ff-credit"/>
  <button type="button" className="ff-ver" onClick={onVersionTap} aria-label="Versi aplikasi">{version}</button>
  <div className="ff-flash"/>
 </div>
}
