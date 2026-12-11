import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertCircle, Check, Pencil, Plus, Power, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { supabase, roleLabels, textValue, type DataMap } from './lib'
import { TeamAdmin } from './TeamAdmin'

type Acc={
 id:string;email:string;created_at:string
 profile:{full_name:string;employee_code:string|null;is_active:boolean;site_id:string|null;department_id:string|null}|null
 roles:{role_code:string;site_id:string|null;station_id:string|null;is_active:boolean}[]
}
const ROLES:{code:string;label:string}[]=[
 {code:'DRIVER_OPERATOR',label:'Driver'},
 {code:'DEPARTMENT_APPROVER',label:'Kepala Site (atasan)'},
 {code:'SITE_LOGISTICS_ADMIN',label:'Admin Logistik'},
 {code:'HEAD_LOGISTICS',label:'Kepala Logistik'},
 {code:'APP_ADMIN',label:'Super Admin'}
]
const errText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):String(e)
async function fnError(e:unknown){
 const ctx=(e as {context?:Response})?.context
 if(ctx&&typeof ctx.json==='function'){try{const j=await ctx.json();if(j?.error)return String(j.error)}catch{/* abaikan */}}
 return errText(e)
}
type Form={email:string;full_name:string;employee_code:string;roles:string[];site_id:string;department_id:string}
const empty:Form={email:'',full_name:'',employee_code:'',roles:['DRIVER_OPERATOR'],site_id:'',department_id:''}

export function AccountsAdmin({data,currentId}:{data:DataMap;currentId:string}){
 const [rows,setRows]=useState<Acc[]>([])
 const [page,setPage]=useState(1),[more,setMore]=useState(false)
 const [busy,setBusy]=useState(false),[work,setWork]=useState('')
 const [err,setErr]=useState(''),[ok,setOk]=useState(''),[q,setQ]=useState('')
 const [edit,setEdit]=useState<{id:string|null;form:Form}|null>(null)
 const [tab,setTab]=useState<'team'|'all'>('team'),[rk,setRk]=useState(0)
 const sites=data.sites.filter(s=>s.is_active!==false),depts=data.departments.filter(d=>d.is_active!==false)
 const siteName=(id:string|null)=>id?textValue(data.sites.find(s=>s.id===id)||{},'name'):''

 const load=useCallback(async()=>{
  const c=supabase;if(!c)return
  setBusy(true);setErr('')
  try{
   const r=await c.functions.invoke('hrb-user-admin',{body:{action:'list',page}})
   if(r.error)throw new Error(await fnError(r.error))
   const d=r.data as {users?:Acc[];hasMore?:boolean;error?:string}
   if(d.error)throw new Error(d.error)
   setRows(d.users||[]);setMore(Boolean(d.hasMore))
  }catch(e){setErr('Tidak dapat memuat akun: '+errText(e))}
  finally{setBusy(false)}
 },[page])
 useEffect(()=>{void load()},[load])

 const list=useMemo(()=>{
  const s=q.trim().toLowerCase()
  return rows.filter(r=>!s||[r.email,r.profile?.full_name,r.profile?.employee_code,...r.roles.map(x=>roleLabels[x.role_code])].join(' ').toLowerCase().includes(s))
 },[rows,q])

 function openCreate(){setErr('');setOk('');setEdit({id:null,form:empty})}
 function openEdit(r:Acc){
  setErr('');setOk('')
  setEdit({id:r.id,form:{email:r.email,full_name:r.profile?.full_name||'',employee_code:r.profile?.employee_code||'',
   roles:r.roles.filter(x=>x.is_active).map(x=>x.role_code),site_id:r.profile?.site_id||r.roles.find(x=>x.site_id)?.site_id||'',department_id:r.profile?.department_id||''}})
 }
 const toggleRole=(code:string)=>setEdit(e=>e&&({...e,form:{...e.form,roles:e.form.roles.includes(code)?e.form.roles.filter(x=>x!==code):[...e.form.roles,code]}}))
 const patch=(k:keyof Form,v:string)=>setEdit(e=>e&&({...e,form:{...e.form,[k]:v}}))

 async function save(ev:FormEvent){
  ev.preventDefault();const c=supabase;if(!c||!edit||work)return
  const f=edit.form
  if(!f.roles.length){setErr('Pilih minimal satu peran.');return}
  if(f.roles.includes('SITE_LOGISTICS_ADMIN')&&!f.site_id){setErr('Admin Logistik wajib memiliki site.');return}
  setWork('save');setErr('');setOk('')
  try{
   let uid=edit.id
   if(!uid){
    const first=f.roles.find(r=>r!=='APP_ADMIN')||'DRIVER_OPERATOR'
    const r=await c.functions.invoke('hrb-user-admin',{body:{action:'invite',email:f.email.trim(),full_name:f.full_name.trim(),employee_code:f.employee_code.trim(),
     role_code:first,site_id:first==='SITE_LOGISTICS_ADMIN'?f.site_id||null:(f.site_id||null),department_id:f.department_id||null,station_id:null}})
    if(r.error)throw new Error(await fnError(r.error))
    const d=r.data as {user_id?:string;error?:string}
    if(d.error)throw new Error(d.error)
    uid=d.user_id||null
   }
   if(uid&&(edit.id||f.roles.length>1||f.roles[0]==='APP_ADMIN')){
    const s=await c.rpc('hrb_v12_set_account',{p_user:uid,p_full_name:f.full_name.trim(),p_employee_code:f.employee_code.trim()||null,p_roles:f.roles,p_site:f.site_id||null,p_department:f.department_id||null})
    if(s.error){
     if(s.error.code==='PGRST202')throw new Error('SQL HRB_FAST_v0.12 belum dipasang.')
     throw s.error
    }
   }
   setOk(edit.id?'Akun diperbarui.':'Undangan dikirim ke '+f.email.trim()+'.');setEdit(null);setRk(k=>k+1);await load()
  }catch(e){setErr(errText(e))}
  finally{setWork('')}
 }
 async function toggle(r:Acc){
  const c=supabase;if(!c||!r.profile||work)return
  const next=!r.profile.is_active
  if(!window.confirm(`${next?'Aktifkan':'Nonaktifkan'} akun ${r.profile.full_name}?`))return
  setWork(r.id);setErr('');setOk('')
  try{
   const x=await c.functions.invoke('hrb-user-admin',{body:{action:'set_active',user_id:r.id,is_active:next}})
   if(x.error)throw new Error(await fnError(x.error))
   const d=x.data as {error?:string}
   if(d.error)throw new Error(d.error)
   setOk(next?'Akun diaktifkan.':'Akun dinonaktifkan.');setRk(k=>k+1);await load()
  }catch(e){setErr(errText(e))}finally{setWork('')}
 }
 async function remove(r:Acc){
  const c=supabase;if(!c||work)return
  const v=window.prompt('Hapus permanen akun ini? Tidak bisa dibatalkan.\nKetik email lengkap untuk konfirmasi:\n'+r.email)
  if(v===null)return
  if(v.trim().toLowerCase()!==r.email.toLowerCase()){setErr('Email konfirmasi tidak cocok. Tidak ada yang dihapus.');return}
  setWork(r.id);setErr('');setOk('')
  try{
   const x=await c.functions.invoke('hrb-user-delete',{body:{action:'delete',user_id:r.id,confirm_email:v.trim().toLowerCase()}})
   if(x.error)throw new Error(await fnError(x.error))
   const d=x.data as {success?:boolean;error?:string;message?:string}
   if(d.error||!d.success)throw new Error(d.error||'Gagal menghapus')
   setOk('Akun dihapus permanen.');setRk(k=>k+1);await load()
  }catch(e){setErr(errText(e)+' Jika akun punya riwayat transaksi, nonaktifkan saja.')}
  finally{setWork('')}
 }

 return <div className="page-content ac">
  <div className="page-title"><div><h1>Manajemen Akun</h1><p>Atur tim per stasiun/tangki, atau kelola semua akun.</p></div>
   {tab==='all'&&<button className="btn primary" onClick={openCreate}><Plus size={17}/><span>Tambah</span></button>}</div>
  <div className="ac-tabs" role="tablist" aria-label="Tampilan akun">
   <button type="button" role="tab" aria-selected={tab==='team'} className={tab==='team'?'on':''} onClick={()=>setTab('team')}>Per Stasiun</button>
   <button type="button" role="tab" aria-selected={tab==='all'} className={tab==='all'?'on':''} onClick={()=>setTab('all')}>Semua Akun</button>
  </div>
  {err&&<div className="error"><AlertCircle size={16}/>{err}</div>}
  {ok&&<div className="notice-banner" role="status"><Check size={16}/>{ok}</div>}
  {tab==='team'&&<TeamAdmin reloadKey={rk} onCreate={openCreate}/>}
  {tab==='all'&&<div className="panel">
   <div className="master-toolbar"><div className="search-field"><Search size={17}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Cari nama, email, peran"/></div>
    <button className="btn outline" onClick={()=>void load()} disabled={busy} aria-label="Muat ulang"><RefreshCw size={16} className={busy?'spin':''}/></button></div>
   <ul className="ac-list">{list.map(r=>{
    const active=r.profile?.is_active
    return <li key={r.id} className={'ac-card'+(active?'':' off')}>
     <div className="ac-top"><div className="ac-av">{(r.profile?.full_name||r.email).slice(0,1).toUpperCase()}</div>
      <div className="ac-id"><b>{r.profile?.full_name||'Profil belum dibuat'}{r.id===currentId&&<em> (Anda)</em>}</b><span>{r.email}</span></div>
      <span className={'ac-st '+(active?'on':'off')}>{r.profile?(active?'Aktif':'Nonaktif'):'Belum lengkap'}</span></div>
     <div className="ac-roles">{r.roles.filter(x=>x.is_active).map((x,i)=><span key={i} className={'ac-role '+x.role_code}>{roleLabels[x.role_code]||x.role_code}{x.site_id?` · ${siteName(x.site_id)}`:''}</span>)}
      {!r.roles.some(x=>x.is_active)&&<span className="ac-role">Tanpa peran</span>}</div>
     <div className="ac-act">
      {r.profile&&<button className="rq-btn main" onClick={()=>openEdit(r)}><Pencil size={15}/>Edit</button>}
      {r.profile&&r.id!==currentId&&<button className="rq-btn" disabled={work===r.id} onClick={()=>void toggle(r)}><Power size={15}/>{active?'Nonaktifkan':'Aktifkan'}</button>}
      {r.id!==currentId&&<button className="rq-btn danger" disabled={work===r.id} onClick={()=>void remove(r)} aria-label="Hapus permanen"><Trash2 size={15}/></button>}
     </div>
    </li>})}</ul>
   {!list.length&&<p className="rq-empty">{busy?'Memuat…':'Tidak ada akun.'}</p>}
   <div className="master-toolbar" style={{justifyContent:'flex-end'}}>
    <button className="btn outline" disabled={page===1||busy} onClick={()=>setPage(p=>p-1)}>Sebelumnya</button>
    <span className="results-count">Hal. {page}</span>
    <button className="btn outline" disabled={!more||busy} onClick={()=>setPage(p=>p+1)}>Berikutnya</button></div>
  </div>}

  {edit&&<div className="modal-backdrop"><form className="modal" role="dialog" aria-modal="true" aria-label={edit.id?'Edit akun':'Tambah akun'} onSubmit={e=>void save(e)}>
   <div className="modal-header"><h2>{edit.id?'Edit akun':'Tambah akun'}</h2><button type="button" className="icon-button" onClick={()=>!work&&setEdit(null)} aria-label="Tutup"><X size={18}/></button></div>
   <div className="modal-body">
    <label className="form-field"><span>Email</span><input type="email" required disabled={Boolean(edit.id)} value={edit.form.email} onChange={e=>patch('email',e.target.value)}/></label>
    <label className="form-field"><span>Nama lengkap</span><input required minLength={3} value={edit.form.full_name} onChange={e=>patch('full_name',e.target.value)}/></label>
    <label className="form-field"><span>NIK / kode karyawan</span><input value={edit.form.employee_code} onChange={e=>patch('employee_code',e.target.value)}/></label>
    <div className="form-field"><span>Peran</span>
     <div className="ac-checks">{ROLES.filter(r=>edit.id||r.code!=='APP_ADMIN').map(r=><label key={r.code} className={edit.form.roles.includes(r.code)?'on':''}>
      <input type="checkbox" checked={edit.form.roles.includes(r.code)} onChange={()=>toggleRole(r.code)}/>{r.label}</label>)}</div></div>
    <label className="form-field"><span>Site</span><select value={edit.form.site_id} onChange={e=>patch('site_id',e.target.value)}><option value="">—</option>{sites.map(s=><option key={String(s.id)} value={String(s.id)}>{textValue(s,'name')}</option>)}</select></label>
    <label className="form-field"><span>Departemen</span><select value={edit.form.department_id} onChange={e=>patch('department_id',e.target.value)}><option value="">—</option>{depts.map(s=><option key={String(s.id)} value={String(s.id)}>{textValue(s,'name')}</option>)}</select></label>
   </div>
   <div className="modal-footer"><button type="button" className="btn outline" onClick={()=>setEdit(null)} disabled={Boolean(work)}>Batal</button><button className="btn primary" disabled={Boolean(work)}>{work?'Menyimpan…':'Simpan'}</button></div>
  </form></div>}
 </div>
}
