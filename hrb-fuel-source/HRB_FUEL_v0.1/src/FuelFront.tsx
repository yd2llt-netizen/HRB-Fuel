import { useRef, useState } from 'react'
import { Credit } from './Credit'
import { FastMark } from './FastMark'
import { InstallChip } from './pwa'
import { ThemeToggle, useShell } from './theme'

/**
 * Layar depan HRB FAST: logo di atas, satu tombol GO.
 * Ketuk logo 3x -> masuk mode admin. Tanpa teks penjelasan.
 */
export function FuelFront({version,onGo,onAdminTap,onVersionTap}:{version:string;onGo:()=>void;onAdminTap?:()=>void;onVersionTap?:()=>void}){
 useShell('fl')
 const taps=useRef<number[]>([])
 const [burst,setBurst]=useState(false)
 const [pop,setPop]=useState(false)
 function logoTap(){
  const now=Date.now()
  taps.current=[...taps.current.filter(t=>now-t<1500),now]
  setPop(true);setTimeout(()=>setPop(false),220)
  if(taps.current.length>=3){taps.current=[];onAdminTap?.()}
 }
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
  <div className="ff-brand"><img src="/hrb-logo-line.webp" alt="" width={112} height={112} decoding="async"/><span>PT Hutan Rindang Banua</span></div>
  <button type="button" className={'ff-logo-big'+(pop?' pop':'')} onClick={logoTap} aria-label="HRB FAST"><FastMark/></button>
  <button type="button" className={'ff-go'+(burst?' burst':'')} onClick={go} aria-label="GO">
   <span className="ff-go-spin"/><span className="ff-go-wave"/><span className="ff-go-wave w2"/><span className="ff-go-ring"/><span className="ff-go-text">GO</span>
  </button>
  <Credit className="ff-credit"/>
  <button type="button" className="ff-ver" onClick={onVersionTap} aria-label="Versi aplikasi">{version}</button>
  <div className="ff-flash"/>
 </div>
}
