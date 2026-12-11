import { useEffect, useRef, useState, type FormEvent, type ReactNode, type TouchEvent } from 'react'
import { BookOpen, Check, LogOut, Plus, RefreshCw, UserRound, X, type LucideIcon } from 'lucide-react'
import { FuelFront } from './FuelFront'
import { useBackLayer } from './backStack'
import { Credit } from './Credit'
import { FastMark } from './FastMark'
import { ModeDots, getFmode, setFmode, useFmode, type FMode } from './Pager'
import { ThemeToggle, useShell } from './theme'
import { forgetAccount, listAccounts, switchAccount } from './accounts'
import { supabase } from './lib'
import { GuideView } from './Guide'

export type ShellApi={goTab:(id:string)=>void}
export type NavItem={id:string;label:string;icon:LucideIcon;pager?:boolean;node:ReactNode|((api:ShellApi)=>ReactNode)}
export type Fab={icon:LucideIcon;label:(m:FMode)=>string;sheet:(m:FMode,close:()=>void)=>ReactNode}
const SKIP='hrb_fast_skip_front'
/** Dipanggil tepat sebelum login: setelah masuk, langsung ke aplikasi tanpa layar GO. */
export function skipFrontOnce(){try{sessionStorage.setItem(SKIP,'1')}catch{/* abaikan */}}
export function cancelSkipFront(){try{sessionStorage.removeItem(SKIP)}catch{/* abaikan */}}

function FabButton({fab,onOpen}:{fab:Fab;onOpen:(m:FMode)=>void}){
 const m=useFmode(),I=fab.icon
 return <button className="fl2-plus" onClick={()=>onOpen(m)} aria-label={fab.label(m)}><span className="fl2-plus-c"><I size={28} strokeWidth={2.4}/></span><b>{fab.label(m)}</b></button>
}

/** Geser kiri/kanan pada toolbar bawah untuk pindah mode (Perjalanan, Pengajuan tangki). */
function useSwipe(on:boolean){
 const st=useRef<{x:number;y:number}|null>(null)
 if(!on)return {}
 return {
  onTouchStart:(e:TouchEvent<HTMLElement>)=>{const t=e.touches[0];st.current={x:t.clientX,y:t.clientY}},
  onTouchEnd:(e:TouchEvent<HTMLElement>)=>{
   const s0=st.current;st.current=null;if(!s0)return
   const t=e.changedTouches[0],dx=t.clientX-s0.x,dy=t.clientY-s0.y
   if(Math.abs(dx)<36||Math.abs(dx)<Math.abs(dy)*1.3)return
   const next:FMode=dx<0?'tank':'trip'
   if(next!==getFmode()){setFmode(next);try{navigator.vibrate?.(10)}catch{/* abaikan */}}
  },
  onTouchCancel:()=>{st.current=null}
 }
}

/** Cangkang mobile Driver / Atasan: layar GO sekali di awal, lalu beranda dengan navigasi bawah. */
export function SimpleShell({name,roleText,currentId,version,nav,fab,banner,overlay,toast,modes,mode,onMode,loading,notice,onRefresh,onLogout,onVersionTap}:{
 name:string;roleText:string;currentId:string;version:string;nav:NavItem[];fab?:Fab;banner?:ReactNode;overlay?:ReactNode;toast?:{id:number;text:string}|null
 modes:{id:string;label:string}[];mode:string;onMode:(id:string)=>void
 loading:boolean;notice:string;onRefresh:()=>void;onLogout:()=>Promise<void>;onVersionTap:()=>void
}){
 useShell('fl')
 const swipe=useSwipe(Boolean(fab))
 const [front,setFront]=useState(()=>{
  try{if(sessionStorage.getItem(SKIP))return false}catch{/* abaikan */}
  return true
 })
 useEffect(()=>{if(!front)cancelSkipFront()},[front])
 const [tab,setTab]=useState(nav[0]?.id||'akun')
 useBackLayer(!front&&tab!==(nav[0]?.id||'akun'),()=>setTab(nav[0]?.id||'akun'))
 const [sheet,setSheet]=useState<FMode|null>(null)
 const [tt,setTt]=useState<{id:number;text:string}|null>(null)
 useEffect(()=>{setFmode('trip');return()=>setFmode('trip')},[])
 useEffect(()=>{
  if(!toast)return
  setTt(toast)
  const id=window.setTimeout(()=>setTt(x=>x&&x.id===toast.id?null:x),3600)
  return()=>window.clearTimeout(id)
 },[toast])
 if(front)return <div className="ff-public"><FuelFront version={version} onVersionTap={onVersionTap} onGo={()=>setFront(false)}/></div>
 const items:NavItem[]=[...nav,{id:'akun',label:'Akun',icon:UserRound,node:<Akun currentId={currentId} modes={modes} mode={mode} onMode={onMode} onLogout={onLogout}/>}]
 const cur=items.find(i=>i.id===tab)||items[0]
 const split=fab?Math.min(2,items.length):items.length
 const left=items.slice(0,split),right=fab?items.slice(split):[]
 const first=(name||'').trim().split(/\s+/)[0]
 const navBtn=(i:NavItem)=><button key={i.id} className={cur.id===i.id?'on':''} onClick={()=>setTab(i.id)}><i.icon size={21}/><span>{i.label}</span></button>
 return <div className="fl2 enter">
  <header className="fl2-hdr">
   <span className="fl2-logo"><FastMark/></span>
   <div className="fl2-who"><b>HRB FAST</b><small>Halo, {first||roleText}</small></div>
   <button className="fl2-ib" onClick={onRefresh} disabled={loading} aria-label="Muat ulang"><RefreshCw size={18} className={loading?'spin':''}/></button>
   <ThemeToggle className="fl2-ib"/>
  </header>
  {notice&&<div className="fl2-note"><Check size={15}/>{notice}</div>}
  {cur.id!=='home'&&banner}
  <main className="fl2-main" key={cur.id}>{typeof cur.node==='function'?cur.node({goTab:setTab}):cur.node}</main>
  <nav className="fl2-nav" aria-label="Navigasi" {...swipe}>
   {left.map(navBtn)}
   {fab&&<FabButton fab={fab} onOpen={setSheet}/>}
   {right.map(navBtn)}
   {fab&&<ModeDots/>}
  </nav>
  {tt&&<div className="fl2-toast" key={tt.id} role="status">{tt.text}</div>}
  {fab&&sheet&&fab.sheet(sheet,()=>setSheet(null))}
  {overlay}
 </div>
}

function Akun({currentId,modes,mode,onMode,onLogout}:{currentId:string;modes:{id:string;label:string}[];mode:string;onMode:(m:string)=>void;onLogout:()=>Promise<void>}){
 const [list,setList]=useState(listAccounts)
 const [busy,setBusy]=useState('')
 const [err,setErr]=useState('')
 const [adding,setAdding]=useState(false)
 const [email,setEmail]=useState(''),[pw,setPw]=useState('')
 async function pick(id:string){
  if(id===currentId||busy)return
  setBusy(id);setErr('')
  try{sessionStorage.setItem(SKIP,'1')}catch{/* abaikan */}
  const e=await switchAccount(id)
  if(e){try{sessionStorage.removeItem(SKIP)}catch{/* abaikan */};setErr(e);setList(listAccounts())}
  setBusy('')
 }
 async function add(ev:FormEvent){
  ev.preventDefault();if(!supabase||busy)return
  setBusy('add');setErr('')
  try{sessionStorage.setItem(SKIP,'1')}catch{/* abaikan */}
  const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password:pw})
  if(error){try{sessionStorage.removeItem(SKIP)}catch{/* abaikan */};setErr(error.message)}
  setBusy('')
 }
 function remove(id:string){forgetAccount(id);setList(listAccounts())}
 return <div className="fl2-akun">
  {modes.length>1&&<section className="d-card"><h4>Mode kerja</h4>
   <div className="d-chips">{modes.map(m=><button key={m.id} type="button" className={mode===m.id?'on':''} onClick={()=>onMode(m.id)}>{m.label}</button>)}</div>
  </section>}
  <section className="d-card"><h4>Akun di HP ini</h4>
   <ul className="ss-acc">
    {list.map(a=><li key={a.id} className={a.id===currentId?'cur':''}>
     <button type="button" className="ss-acc-main" onClick={()=>void pick(a.id)} disabled={Boolean(busy)}>
      <span className="ss-av">{(a.name||a.email).slice(0,1).toUpperCase()}</span>
      <span className="ss-acc-t"><b>{a.name||a.email}</b><small>{a.role}</small></span>
      {a.id===currentId?<Check size={18}/>:busy===a.id?<RefreshCw size={16} className="spin"/>:null}
     </button>
     {a.id!==currentId&&<button type="button" className="icon-button" onClick={()=>remove(a.id)} aria-label="Hapus dari HP ini"><X size={16}/></button>}
    </li>)}
    {!list.some(a=>a.id===currentId)&&<li className="cur"><span className="ss-acc-main"><span className="ss-av"><UserRound size={17}/></span><span className="ss-acc-t"><b>Akun aktif</b></span><Check size={18}/></span></li>}
   </ul>
   {err&&<div className="d-warn big">{err}</div>}
   {!adding?<button className="d-btn ghost" onClick={()=>{setAdding(true);setErr('')}}><Plus size={17}/>Tambah akun</button>
    :<form className="ss-form" onSubmit={e=>void add(e)}>
     <input type="email" required autoComplete="username" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)}/>
     <input type="password" required autoComplete="current-password" placeholder="Password" value={pw} onChange={e=>setPw(e.target.value)}/>
     <div><button type="button" className="d-btn ghost" onClick={()=>setAdding(false)}>Batal</button><button className="d-btn" disabled={Boolean(busy)}>{busy==='add'?'Masuk…':'Masuk & simpan'}</button></div>
    </form>}
   <p className="ss-note">Akun tersimpan di perangkat ini. Jangan dipakai di HP milik orang lain.</p>
  </section>
  <section className="d-card"><h4><BookOpen size={16}/>Panduan</h4><GuideView role={mode}/></section>
  <button className="d-btn out" onClick={()=>void onLogout()}><LogOut size={17}/>Keluar dari akun ini</button>
  <Credit/>
 </div>
}
