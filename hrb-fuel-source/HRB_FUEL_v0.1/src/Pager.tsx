import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'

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

/** Dua halaman geser horizontal (scroll-snap native). Tanpa state React saat menggeser. */
export function Pager({pages}:{pages:ReactNode[]}){
 const ref=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{const el=ref.current;if(el)el.scrollLeft=getFmode()==='tank'?el.clientWidth:0},[])
 useEffect(()=>{
  const el=ref.current;if(!el)return
  let raf=0
  const on=()=>{
   if(raf)return
   raf=requestAnimationFrame(()=>{raf=0;setFmode(Math.round(el.scrollLeft/Math.max(1,el.clientWidth))>=1?'tank':'trip')})
  }
  el.addEventListener('scroll',on,{passive:true})
  return()=>{el.removeEventListener('scroll',on);if(raf)cancelAnimationFrame(raf)}
 },[])
 return <div className="pg-track" ref={ref}>{pages.map((n,i)=><div className="pg-page" key={i}>{n}</div>)}</div>
}

/** Dua titik penanda halaman (tidak bisa diketuk, hanya indikator geser). */
export function ModeDots({hidden}:{hidden?:boolean}){
 const m=useFmode()
 if(hidden)return null
 return <div className="pg-dots" aria-hidden="true"><i className={m==='trip'?'on':''}/><i className={m==='tank'?'on':''}/></div>
}
