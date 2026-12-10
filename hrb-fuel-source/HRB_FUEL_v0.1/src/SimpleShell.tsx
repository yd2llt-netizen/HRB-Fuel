import { useState, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronLeft, LogOut, Plus, RefreshCw, Settings, UserRound, X } from 'lucide-react'
import { FuelFront } from './FuelFront'
import { ThemeToggle } from './theme'
import { forgetAccount, listAccounts, switchAccount } from './accounts'
import { supabase } from './lib'

export type SimpleTab={id:string;label:string;node:ReactNode}
const SKIP='hrb_fast_skip_front'

/** Cangkang paling sederhana untuk Driver & Atasan: layar GO -> halaman kerja -> pengaturan. */
export function SimpleShell({name,roleText,currentId,version,tabs,loading,notice,onGo,onRefresh,onLogout,onVersionTap}:{
 name:string;roleText:string;currentId:string;version:string;tabs:SimpleTab[];loading:boolean;notice:string
 onGo:()=>void;onRefresh:()=>void;onLogout:()=>Promise<void>;onVersionTap:()=>void
}){
 const [view,setView]=useState<'front'|'main'|'settings'>(()=>{
  try{if(sessionStorage.getItem(SKIP)){sessionStorage.removeItem(SKIP);return 'main'}}catch{/* abaikan */}
  return 'front'
 })
 const [tab,setTab]=useState(tabs[0]?.id||'')
 if(view==='front')return <div className="ff-public"><FuelFront version={version} onVersionTap={onVersionTap} onGo={()=>{onGo();setView('main')}}/></div>
 const cur=tabs.find(t=>t.id===tab)||tabs[0]
 return <div className="ss">
  <header className="ss-bar">
   {view==='settings'
    ?<button className="icon-button" onClick={()=>setView('main')} aria-label="Kembali"><ChevronLeft size={21}/></button>
    :<button className="ss-logo" onClick={()=>setView('front')} aria-label="Layar GO"><img src="/hrb-logo.png" alt="" draggable={false}/></button>}
   <div className="ss-who"><b>{view==='settings'?'Pengaturan':name||'HRB FAST'}</b>{view!=='settings'&&<small>{roleText}</small>}</div>
   {view==='main'&&<button className="icon-button" onClick={onRefresh} disabled={loading} aria-label="Muat ulang"><RefreshCw size={18} className={loading?'spin':''}/></button>}
   <ThemeToggle/>
   {view==='main'&&<button className="icon-button" onClick={()=>setView('settings')} aria-label="Pengaturan"><Settings size={19}/></button>}
  </header>
  {notice&&<div className="notice-banner"><Check size={15}/>{notice}</div>}
  {view==='main'&&<>
   {tabs.length>1&&<nav className="ss-tabs" role="tablist">{tabs.map(t=><button key={t.id} role="tab" aria-selected={cur?.id===t.id} className={cur?.id===t.id?'on':''} onClick={()=>setTab(t.id)}>{t.label}</button>)}</nav>}
   <main className="ss-main" key={cur?.id}>{cur?.node}</main>
  </>}
  {view==='settings'&&<Settings_ currentId={currentId} onLogout={onLogout}/>}
 </div>
}

function Settings_({currentId,onLogout}:{currentId:string;onLogout:()=>Promise<void>}){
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
 const mine=list.filter(a=>a.id!==currentId)
 return <main className="ss-main ss-set">
  <section className="ss-card">
   <h2>Akun di HP ini</h2>
   <ul className="ss-acc">
    {list.map(a=><li key={a.id} className={a.id===currentId?'cur':''}>
     <button type="button" className="ss-acc-main" onClick={()=>void pick(a.id)} disabled={Boolean(busy)}>
      <span className="ss-av">{(a.name||a.email).slice(0,1).toUpperCase()}</span>
      <span className="ss-acc-t"><b>{a.name||a.email}</b><small>{a.role}</small></span>
      {a.id===currentId?<Check size={18}/>:busy===a.id?<RefreshCw size={16} className="spin"/>:null}
     </button>
     {a.id!==currentId&&<button type="button" className="icon-button" onClick={()=>remove(a.id)} aria-label={'Hapus '+(a.name||a.email)+' dari HP ini'}><X size={16}/></button>}
    </li>)}
    {!list.some(a=>a.id===currentId)&&<li className="cur"><span className="ss-acc-main"><span className="ss-av"><UserRound size={17}/></span><span className="ss-acc-t"><b>Akun aktif</b></span><Check size={18}/></span></li>}
   </ul>
   {err&&<div className="error">{err}</div>}
   {!adding?<button className="btn outline ss-add" onClick={()=>{setAdding(true);setErr('')}}><Plus size={17}/>Tambah akun</button>
    :<form className="ss-form" onSubmit={e=>void add(e)}>
     <input type="email" required autoComplete="username" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)}/>
     <input type="password" required autoComplete="current-password" placeholder="Password" value={pw} onChange={e=>setPw(e.target.value)}/>
     <div><button type="button" className="btn outline" onClick={()=>setAdding(false)}>Batal</button><button className="btn primary" disabled={Boolean(busy)}>{busy==='add'?'Masuk…':'Masuk & simpan'}</button></div>
    </form>}
   {mine.length>0&&<p className="ss-note">Akun tersimpan di perangkat ini. Jangan dipakai di HP milik orang lain.</p>}
  </section>
  <button className="btn outline ss-out" onClick={()=>void onLogout()}><LogOut size={17}/>Keluar dari akun ini</button>
 </main>
}
