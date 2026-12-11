import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, ArrowRight, CheckCircle2, ClipboardList, RefreshCw } from 'lucide-react'
import { supabase } from './lib'

type Row={id:string;unit_label:string;station_label:string;requester_name:string;requester_profile_name?:string|null;requested_liters:number;current_liters:number;status:string;created_at:string;can_act:boolean}

const STAGE:Record<string,string>={REQUEST:'Pengajuan',DEPT:'Menunggu Atasan Site',SITE:'Menunggu Admin Site',HEAD:'Menunggu Kepala Logistik',APPROVED:'Disetujui',FILL:'Siap diisi',REJECTED:'Ditolak',CANCELLED:'Dibatalkan'}
const PENDING=['REQUEST','DEPT','SITE','HEAD']
const ACTOR:Record<string,string>={DEPT:'DEPARTMENT_APPROVER',SITE:'SITE_LOGISTICS_ADMIN',HEAD:'HEAD_LOGISTICS'}
const L=(n:number)=>Number(n||0).toLocaleString('id-ID',{maximumFractionDigits:2})
const when=(s:string)=>new Date(s).toLocaleString('id-ID',{timeZone:'Asia/Makassar',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})
const tone=(s:string)=>s==='REJECTED'||s==='CANCELLED'?'bad':s==='APPROVED'||s==='FILL'?'ok':'wait'

/**
 * Panel pengajuan di bagian paling atas dashboard admin / Kepala Logistik.
 * `focus` = true (Kepala Logistik): yang perlu diputuskan ditampilkan lebih besar dan lebih banyak.
 */
export function RequestInbox({role,focus=false,onOpen}:{role:string;focus?:boolean;onOpen:()=>void}){
 const [rows,setRows]=useState<Row[]|null>(null)
 const [err,setErr]=useState(''),[busy,setBusy]=useState(false)
 const load=useCallback(async()=>{
  const c=supabase;if(!c)return
  setBusy(true);setErr('')
  const r=await c.rpc('hrb_v05_list',{p_offset:0})
  if(r.error||!Array.isArray(r.data)){setRows([]);setErr(r.error?.message||'Daftar pengajuan tidak valid')}
  else setRows(r.data as Row[])
  setBusy(false)
 },[])
 useEffect(()=>{void load()},[load])
 const mine=useMemo(()=>(rows||[]).filter(r=>r.can_act&&ACTOR[r.status]===role),[rows,role])
 const pending=useMemo(()=>(rows||[]).filter(r=>PENDING.includes(r.status)),[rows])
 const rest=useMemo(()=>{
  const seen=new Set(mine.map(r=>r.id))
  const p=pending.filter(r=>!seen.has(r.id))
  const done=(rows||[]).filter(r=>!PENDING.includes(r.status))
  return [...p,...done]
 },[rows,mine,pending])
 const count=(s:string)=>(rows||[]).filter(r=>r.status===s).length
 const limitMine=focus?8:5
 const limitRest=focus?5:6
 const show=(r:Row,act:boolean)=><li key={r.id} className={'ri-row '+tone(r.status)+(act?' act':'')}>
  <button type="button" onClick={onOpen}>
   <span className="ri-m"><b>{r.unit_label}</b><small>{r.station_label} · {r.requester_profile_name||r.requester_name||'—'} · {when(r.created_at)}</small></span>
   <span className="ri-r"><b>{L(r.current_liters||r.requested_liters)} L</b><i className={'ri-chip '+(act?'act':tone(r.status))}>{act?'Perlu keputusan Anda':STAGE[r.status]||r.status}</i></span>
  </button>
 </li>
 return <section className={'panel ri'+(focus?' ri-focus':'')} aria-label="Daftar pengajuan">
  <div className="ri-head">
   <div><div className="eyebrow">PENGAJUAN</div><h2>{focus?'Persetujuan Kepala Logistik':'Pengajuan pengisian BBM'}</h2></div>
   <div className="ri-actions">
    <button type="button" className="icon-button" onClick={()=>void load()} disabled={busy} aria-label="Muat ulang pengajuan"><RefreshCw size={16} className={busy?'spin':''}/></button>
    <button type="button" className="btn outline" onClick={onOpen}>Buka semua<ArrowRight size={15}/></button>
   </div>
  </div>
  {err&&<div className="error"><AlertCircle size={16}/>{err}</div>}
  <div className="ri-stats">
   <div className={'ri-stat'+(mine.length?' hot':'')}><b>{mine.length}</b><span>Perlu keputusan Anda</span></div>
   <div className="ri-stat"><b>{pending.length}</b><span>Sedang berjalan</span></div>
   <div className="ri-stat"><b>{count('APPROVED')+count('FILL')}</b><span>Disetujui</span></div>
   <div className="ri-stat"><b>{count('REJECTED')}</b><span>Ditolak</span></div>
  </div>
  {rows===null&&!err&&<p className="ri-empty">Memuat pengajuan…</p>}
  {rows!==null&&mine.length>0&&<>
   <h3 className="ri-sub">Menunggu keputusan Anda</h3>
   <ul className="ri-list">{mine.slice(0,limitMine).map(r=>show(r,true))}</ul>
   {mine.length>limitMine&&<button type="button" className="ri-more" onClick={onOpen}>+{mine.length-limitMine} pengajuan lain menunggu Anda</button>}
  </>}
  {rows!==null&&mine.length===0&&!err&&<p className="ri-ok"><CheckCircle2 size={16}/>Tidak ada pengajuan yang menunggu keputusan Anda.</p>}
  {rows!==null&&rest.length>0&&<>
   <h3 className="ri-sub">{pending.length>mine.length?'Pengajuan lain & terbaru':'Pengajuan terbaru'}</h3>
   <ul className="ri-list">{rest.slice(0,limitRest).map(r=>show(r,false))}</ul>
  </>}
  {rows!==null&&rows.length===0&&!err&&<p className="ri-empty"><ClipboardList size={16}/>Belum ada pengajuan. Pengajuan driver akan muncul di sini.</p>}
 </section>
}
