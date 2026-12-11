import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

export type Theme='light'|'dark'
const KEY='hrb_fast_theme'
const MQ='(prefers-color-scheme: dark)'

/** Pilihan yang disimpan pengguna ('light'/'dark'), atau null bila belum pernah memilih. */
function stored():Theme|null{
 try{const v=localStorage.getItem(KEY);return v==='dark'||v==='light'?v:null}catch{return null}
}
function systemTheme():Theme{
 try{return window.matchMedia&&window.matchMedia(MQ).matches?'dark':'light'}catch{return 'light'}
}
/** Belum memilih = ikut mode gelap/terang bawaan HP; sudah memilih = pilihan itu yang dipakai. */
export function currentTheme():Theme{return stored()||systemTheme()}

export function applyTheme(t:Theme){
 const root=document.documentElement
 root.dataset.theme=t
 // Beri tahu browser tema mana yang sedang dipakai agar HP dengan "mode gelap paksa" tidak menggelapkan ulang halaman terang.
 root.style.colorScheme=t==='dark'?'dark':'only light'
 let cs=document.querySelector('meta[name="color-scheme"]')
 if(!cs){cs=document.createElement('meta');cs.setAttribute('name','color-scheme');document.head.appendChild(cs)}
 cs.setAttribute('content',t==='dark'?'dark':'only light')
 const meta=document.querySelector('meta[name="theme-color"]')
 if(meta)meta.setAttribute('content',t==='dark'?'#0b1220':'#0f1e3a')
}
export function setTheme(t:Theme){
 try{localStorage.setItem(KEY,t)}catch{/* penyimpanan diblokir */}
 applyTheme(t);window.dispatchEvent(new Event('hrb-theme'))
}
export function initTheme(){
 applyTheme(currentTheme())
 // Bila pengguna belum memilih, ikuti perubahan mode gelap/terang HP secara langsung.
 try{
  const mq=window.matchMedia(MQ)
  const on=()=>{if(!stored()){applyTheme(systemTheme());window.dispatchEvent(new Event('hrb-theme'))}}
  if(mq.addEventListener)mq.addEventListener('change',on);else if((mq as MediaQueryList).addListener)(mq as MediaQueryList).addListener(on)
 }catch{/* browser lama */}
 window.addEventListener('pageshow',()=>applyTheme(currentTheme()))
}

/** Satu tombol, hanya simbol: matahari = ke terang, bulan = ke gelap. Sebelum dipilih, tema mengikuti HP. */
export function ThemeToggle({className=''}:{className?:string}){
 const [t,setT]=useState<Theme>(currentTheme)
 useEffect(()=>{const f=()=>setT(currentTheme());window.addEventListener('hrb-theme',f);return()=>window.removeEventListener('hrb-theme',f)},[])
 const dark=t==='dark'
 return <button type="button" className={'theme-toggle '+className} onClick={()=>setTheme(dark?'light':'dark')} aria-label={dark?'Tema terang':'Tema gelap'}>
  {dark?<Sun size={19}/>:<Moon size={19}/>}
 </button>
}

/** 'fl' = tampilan mobile driver/atasan (tema gelap asli); 'classic' = shell admin (tema gelap inversi). */
export function useShell(kind:'fl'|'classic'){
 useEffect(()=>{document.documentElement.dataset.shell=kind},[kind])
}
