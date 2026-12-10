import { useRef } from 'react'
import { InstallChip } from './pwa'
import { ThemeToggle } from './theme'

/**
 * Layar depan HRB FAST: logo aplikasi di atas, satu tombol GO.
 * Ketuk logo 3x -> masuk mode admin. Tanpa teks penjelasan.
 */
export function FuelFront({version,onGo,onAdminTap,onVersionTap}:{version:string;onGo:()=>void;onAdminTap?:()=>void;onVersionTap?:()=>void}){
 const taps=useRef<number[]>([])
 function logoTap(){
  const now=Date.now()
  taps.current=[...taps.current.filter(t=>now-t<1500),now]
  if(taps.current.length>=3){taps.current=[];onAdminTap?.()}
 }
 return <div className="ff ff-solo">
  <div className="ff-corner"><InstallChip/><ThemeToggle/></div>
  <button type="button" className="ff-logo-big" onClick={logoTap} aria-label="HRB FAST"><img src="/hrb-logo.png" alt="" draggable={false}/></button>
  <button type="button" className="ff-go" onClick={onGo} aria-label="GO"><span className="ff-go-ring"/><span className="ff-go-text">GO</span></button>
  <button type="button" className="ff-ver" onClick={onVersionTap} aria-label="Versi aplikasi">{version}</button>
 </div>
}
