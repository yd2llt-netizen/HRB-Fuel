import { useEffect, useState } from 'react'
import { Moon, Sun, SunMoon } from 'lucide-react'

export type Theme='light'|'dark'
const KEY='hrb_fast_theme'
const MQ='(prefers-color-scheme: dark)'

/** Pilihan yang disimpan pengguna ('light' | 'dark' | 'auto'), atau null bila belum pernah memilih. */
function stored():Pref|null{
 try{const v=localStorage.getItem(KEY);return v==='dark'||v==='light'||v==='auto'?v:null}catch{return null}
}
function systemTheme():Theme{
 try{return window.matchMedia&&window.matchMedia(MQ).matches?'dark':'light'}catch{return 'light'}
}
/** Bawaan = Terang (tampilan sama di semua HP, apa pun mode HP-nya). 'Otomatis' hanya aktif bila pengguna memilihnya sendiri. */
export function currentTheme():Theme{const p=stored()||'light';return p==='auto'?systemTheme():p}

export function applyTheme(t:Theme){
 const root=document.documentElement
 root.dataset.theme=t
 // Beri tahu browser tema mana yang sedang dipakai agar HP dengan "mode gelap paksa" tidak menggelapkan ulang halaman terang.
 root.style.colorScheme=t==='dark'?'dark':'only light'
 let cs=document.querySelector('meta[name="color-scheme"]')
 if(!cs){cs=document.createElement('meta');cs.setAttribute('name','color-scheme');document.head.appendChild(cs)}
 cs.setAttribute('content',t==='dark'?'dark':'only light')
 const meta=document.querySelector('meta[name="theme-color"]')
 if(meta)meta.setAttribute('content',t==='dark'?'#080d16':'#0d1a31')
}
/** 'auto' = ikuti mode gelap/terang bawaan HP; 'light'/'dark' = dipaksa pengguna. */
export type Pref='auto'|'light'|'dark'
export function currentPref():Pref{return stored()||'light'}
export function setPref(p:Pref){
 try{localStorage.setItem(KEY,p)}catch{/* penyimpanan diblokir */}
 applyTheme(currentTheme());window.dispatchEvent(new Event('hrb-theme'))
}
export function setTheme(t:Theme){setPref(t)}
export function initTheme(){
 applyTheme(currentTheme())
 // Hanya bila pengguna memilih 'Otomatis', ikuti perubahan mode gelap/terang HP secara langsung.
 try{
  const mq=window.matchMedia(MQ)
  const on=()=>{if(currentPref()==='auto'){applyTheme(systemTheme());window.dispatchEvent(new Event('hrb-theme'))}}
  if(mq.addEventListener)mq.addEventListener('change',on);else if((mq as MediaQueryList).addListener)(mq as MediaQueryList).addListener(on)
 }catch{/* browser lama */}
 window.addEventListener('pageshow',()=>applyTheme(currentTheme()))
}

const PREF_LABEL:Record<Pref,string>={auto:'Tema otomatis (ikut HP)',light:'Tema terang',dark:'Tema gelap'}
const NEXT:Record<Pref,Pref>={light:'dark',dark:'auto',auto:'light'}
let toastTimer=0
function flash(msg:string){
 try{
  let el=document.getElementById('hrb-theme-toast')
  if(!el){el=document.createElement('div');el.id='hrb-theme-toast';el.setAttribute('role','status');el.setAttribute('aria-live','polite');document.body.appendChild(el)}
  el.textContent=msg;el.classList.add('show')
  window.clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>el&&el.classList.remove('show'),1800)
 }catch{/* tidak kritis */}
}

/** Satu tombol, tiga mode berputar: Terang (bawaan) → Gelap → Otomatis (ikut HP). Simbol menunjukkan mode yang sedang aktif. */
export function ThemeToggle({className=''}:{className?:string}){
 const [p,setP]=useState<Pref>(currentPref)
 useEffect(()=>{const f=()=>setP(currentPref());window.addEventListener('hrb-theme',f);return()=>window.removeEventListener('hrb-theme',f)},[])
 function next(){const n=NEXT[p];setPref(n);flash(PREF_LABEL[n])}
 return <button type="button" className={'theme-toggle '+className} data-pref={p} onClick={next} aria-label={PREF_LABEL[p]+'. Ketuk untuk mengganti.'} title={PREF_LABEL[p]}>
  {p==='auto'?<SunMoon size={19}/>:p==='dark'?<Moon size={19}/>:<Sun size={19}/>}
 </button>
}

/** 'fl' = tampilan mobile driver/atasan (tema gelap asli); 'classic' = shell admin (tema gelap inversi). */
export function useShell(kind:'fl'|'classic'){
 useEffect(()=>{document.documentElement.dataset.shell=kind},[kind])
}
