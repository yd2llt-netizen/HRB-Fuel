import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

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

/** Dua halaman yang bertukar mengikuti mode (digeser lewat toolbar bawah, bukan lewat isi halaman). */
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

/** Dua titik penanda halaman (tidak bisa diketuk, hanya indikator geser). */
export function ModeDots(){
 const m=useFmode()
 return <div className="pg-dots" aria-hidden="true"><i className={m==='trip'?'on':''}/><i className={m==='tank'?'on':''}/></div>
}
