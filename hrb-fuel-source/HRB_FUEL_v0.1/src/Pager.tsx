import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Fuel, Route } from 'lucide-react'

/**
 * Mode kerja driver: 'trip' (perjalanan & nota BBM, halaman 1) atau 'tank' (pengisian tangki site, halaman 2).
 * Disimpan di luar React supaya menggeser halaman tidak merender ulang seluruh aplikasi:
 * hanya atribut html[data-fmode] (warna) dan komponen kecil yang berlangganan yang berubah.
 */
export type FMode='trip'|'tank'
let mode:FMode='trip'
const subs=new Set<()=>void>()
export const getFmode=()=>mode
export function setFmode(m:FMode){
 if(m===mode&&document.documentElement.dataset.fmode===m)return
 mode=m;document.documentElement.dataset.fmode=m
 subs.forEach(f=>f())
}
export function useFmode(){return useSyncExternalStore(cb=>{subs.add(cb);return()=>{subs.delete(cb)}},getFmode)}

/** Dua halaman yang bertukar mengikuti mode (dipilih lewat tombol ModeSwitch di bawah header). */
export function Pager({pages}:{pages:ReactNode[]}){
 const m=useFmode(),idx=m==='tank'?1:0
 const [moving,setMoving]=useState(false),first=useRef(true)
 useEffect(()=>{
  if(first.current){first.current=false;return}
  setMoving(true);const t=window.setTimeout(()=>setMoving(false),340)
  return()=>window.clearTimeout(t)
 },[idx])
 return <div className="pg-view"><div className="pg-track" style={{transform:`translate3d(${-idx*100}%,0,0)`}}>
  {pages.map((n,i)=><div className={'pg-page'+(i!==idx&&!moving?' off':'')} key={i} aria-hidden={i!==idx}>{n}</div>)}
 </div></div>
}

/** Dua tombol jelas untuk pindah jenis pengisian: di SPBU (perjalanan & nota) atau di tangki site (pengajuan). */
export function ModeSwitch(){
 const m=useFmode()
 return <div className="pg-switch" role="tablist" aria-label="Jenis pengisian BBM">
  <button type="button" role="tab" aria-selected={m==='trip'} className={m==='trip'?'on':''} onClick={()=>setFmode('trip')}><Route size={17}/><span>Isi di SPBU</span></button>
  <button type="button" role="tab" aria-selected={m==='tank'} className={m==='tank'?'on':''} onClick={()=>setFmode('tank')}><Fuel size={17}/><span>Isi di Tangki</span></button>
 </div>
}
