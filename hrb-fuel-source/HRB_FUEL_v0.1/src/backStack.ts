import { useEffect, useRef } from 'react'

/**
 * Tombol/gestur kembali di HP (Android) menutup layar teratas (sheet, detail, tab selain Beranda)
 * dan baru keluar dari aplikasi kalau tidak ada lagi yang terbuka.
 * Setiap lapisan terbuka = satu entri riwayat browser; ditutup lewat tombol X, entrinya ikut dibuang.
 */
type Layer={close:()=>void}
const stack:Layer[]=[]
let pushed=0,ignore=0,wired=false,queued=false

function reconcile(){
 queued=false
 while(pushed<stack.length){try{window.history.pushState({hrbLayer:pushed+1},'')}catch{/* abaikan */};pushed++}
 if(pushed>stack.length){
  const n=pushed-stack.length;pushed=stack.length;ignore++
  try{window.history.go(-n)}catch{ignore--}
 }
}
function schedule(){if(!queued){queued=true;queueMicrotask(reconcile)}}
function onPop(){
 if(ignore>0){ignore--;return}
 if(pushed>0)pushed--
 const top=stack.pop()
 if(top)top.close()
}
function wire(){if(!wired){wired=true;window.addEventListener('popstate',onPop)}}

/** Daftarkan lapisan selama `active` bernilai true. `onClose` dipanggil saat pengguna menekan kembali. */
export function useBackLayer(active:boolean,onClose:()=>void){
 const ref=useRef(onClose);ref.current=onClose
 useEffect(()=>{
  if(!active)return
  wire()
  const layer:Layer={close:()=>ref.current()}
  stack.push(layer);schedule()
  return()=>{
   const i=stack.indexOf(layer)
   if(i>=0){stack.splice(i,1);schedule()}
  }
 },[active])
}
