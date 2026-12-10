import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

export type Theme='light'|'dark'
const KEY='hrb_fast_theme'

export function currentTheme():Theme{
 try{return localStorage.getItem(KEY)==='dark'?'dark':'light'}catch{return 'light'}
}
export function applyTheme(t:Theme){
 document.documentElement.dataset.theme=t
 const meta=document.querySelector('meta[name="theme-color"]')
 if(meta)meta.setAttribute('content',t==='dark'?'#0b1220':'#0f1e3a')
}
export function setTheme(t:Theme){
 try{localStorage.setItem(KEY,t)}catch{/* penyimpanan diblokir */}
 applyTheme(t);window.dispatchEvent(new Event('hrb-theme'))
}
export function initTheme(){applyTheme(currentTheme())}

/** Satu tombol, hanya simbol: matahari = ke terang, bulan = ke gelap. Tanpa mode otomatis. */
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
