import { useState, type FormEvent, type ReactNode } from 'react'
import { Check, LogOut, Plus, RefreshCw, UserRound, X, type LucideIcon } from 'lucide-react'
import { FuelFront } from './FuelFront'
import { ThemeToggle, useShell } from './theme'
import { forgetAccount, listAccounts, switchAccount } from './accounts'
import { supabase } from './lib'

export type ShellApi={goTab:(id:string)=>void;openSheet:()=>void}
export type NavItem={id:string;label:string;icon:LucideIcon;node:ReactNode|((api:ShellApi)=>ReactNode)}
const SKIP='hrb_fast_skip_front'

/** Cangkang mobile Driver / Atasan: layar GO -> beranda -> navigasi bawah, gaya FuelLog. */
export function SimpleShell({name,roleText,currentId,version,nav,sheet,sheetIcon:SheetIcon,modes,mode,onMode,loading,notice,onGo,onRefresh,onLogout,onVersionTap}:{
 name:string;roleText:string;currentId:string;version:string;nav:NavItem[]
 sheet?:(close:()=>void)=>ReactNode;sheetIcon?:LucideIcon
 modes:{id:string;label:string}[];mode:string;onMode:(id:string)=>void
 loading:boolean;notice:string;onGo:()=>void;onRefresh:()=>void;onLogout:()=>Promise<void>;onVersionTap:()=>void
}){
 useShell('fl')
 const [view,setView]=useState<'front'|'main'>(()=>{
  try{if(sessionStorage.getItem(SKIP)){sessionStorage.removeItem(SKIP);return 'main'}}catch{/* abaikan */}
  return 'front'
 })
 const [tab,setTab]=useState(nav[0]?.id||'akun')
 const [sheetOpen,setSheetOpen]=useState(false)
 if(view==='front')return <div className="ff-public"><FuelFront version={version} onVersionTap={onVersionTap} onGo={()=>{onGo();setView('main')}}/></div>
 const items:NavItem[]=[...nav,{id:'akun',label:'Akun',icon:UserRound,node:<Akun currentId={currentId} modes={modes} mode={mode} onMode={onMode} onLogout={onLogout}/>}]
 const cur=items.find(i=>i.id===tab)||items[0]
 const half=sheet?Math.ceil((items.length)/2):items.length
 const left=items.slice(0,sheet?Math.min(2,half):items.length),right=sheet?items.slice(left.length):[]
 const first=(name||'').trim().split(/\s+/)[0]
 const NavBtn=({i}:{i:NavItem})=><button className={cur.id===i.id?'on':''} onClick={()=>setTab(i.id)}><i.icon size={21}/><span>{i.label}</span></button>
 return <div className="fl2 enter">
  <header className="fl2-hdr">
   <button className="fl2-logo" onClick={()=>setView('front')} aria-label="Layar GO"><img src="/fast-logo.svg" alt="" draggable={false}/></button>
   <div className="fl2-who"><b>HRB FAST</b><small>Halo, {first||roleText}</small></div>
   <button className="fl2-ib" onClick={onRefresh} disabled={loading} aria-label="Muat ulang"><RefreshCw size={18} className={loading?'spin':''}/></button>
   <ThemeToggle className="fl2-ib"/>
  </header>
  {notice&&<div className="fl2-note"><Check size={15}/>{notice}</div>}
  <main className="fl2-main" key={cur.id}>{typeof cur.node==='function'?cur.node({goTab:setTab,openSheet:()=>setSheetOpen(true)}):cur.node}</main>
  <nav className="fl2-nav" aria-label="Navigasi">
   {left.map(i=><NavBtn key={i.id} i={i}/>)}
   {sheet&&SheetIcon&&<button className="fl2-plus" onClick={()=>setSheetOpen(true)} aria-label="GO pengajuan baru"><SheetIcon size={26}/><span>GO</span></button>}
   {right.map(i=><NavBtn key={i.id} i={i}/>)}
  </nav>
  {sheet&&sheetOpen&&sheet(()=>setSheetOpen(false))}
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
  <button className="d-btn out" onClick={()=>void onLogout()}><LogOut size={17}/>Keluar dari akun ini</button>
 </div>
}
