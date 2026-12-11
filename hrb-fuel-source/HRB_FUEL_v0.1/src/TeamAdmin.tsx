import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, Check, Fuel, Plus, RefreshCw, UserPlus, X } from 'lucide-react'
import { supabase } from './lib'
import './team.css'

type PRole={role:string;site_id:string|null;station_id:string|null}
type Person={id:string;name:string;code:string|null;active:boolean;site_id:string|null;roles:PRole[]}
type Station={
 id:string;name:string;active:boolean;site_id:string;site_name:string;site_code:string
 tanks:{id:string;name:string;code:string|null;capacity:number|null}[]
 attendants:string[];site_admins:string[];drivers:string[];approver:string|null;approver_ok:boolean
}
type Team={people:Person[];stations:Station[];heads:string[]}
const errText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):String(e)
const nice=(e:unknown)=>{
 const code=e&&typeof e==='object'&&'code' in e?String((e as {code:unknown}).code):''
 return code==='PGRST202'?'SQL HRB_FAST_v0.16 belum dipasang di Supabase. Hubungi Administrator.':errText(e)
}

type ChipsProps={
 title:string;hint?:string;ids:string[];people:Map<string,Person>;pool:Person[]
 busy:boolean;onAdd:(id:string)=>void;onRemove:(id:string)=>void;addLabel:string
}
function Chips({title,hint,ids,people,pool,busy,onAdd,onRemove,addLabel}:ChipsProps){
 const [pick,setPick]=useState('')
 const free=pool.filter(p=>!ids.includes(p.id))
 return <div className="tm2-grp">
  <div className="tm2-gt"><b>{title}</b><span className="tm2-n">{ids.length}</span></div>
  {hint&&<p className="tm2-hint">{hint}</p>}
  <div className="tm2-chips">
   {ids.map(id=>{const p=people.get(id);return <span key={id} className="tm2-chip">{p?.name||'(akun tidak dikenal)'}
    <button type="button" disabled={busy} aria-label={'Lepas '+(p?.name||'')} onClick={()=>onRemove(id)}><X size={13}/></button></span>})}
   {!ids.length&&<span className="tm2-none">Belum ada</span>}
  </div>
  <div className="tm2-add">
   <select aria-label={addLabel} value={pick} disabled={busy||!free.length} onChange={e=>setPick(e.target.value)}>
    <option value="">{free.length?addLabel:'Tidak ada akun lain'}</option>
    {free.map(p=><option key={p.id} value={p.id}>{p.name}{p.code?` (${p.code})`:''}</option>)}
   </select>
   <button type="button" className="rq-btn main" disabled={busy||!pick} onClick={()=>{onAdd(pick);setPick('')}}><Plus size={15}/>Tambah</button>
  </div>
 </div>
}

export function TeamAdmin({reloadKey,onCreate}:{reloadKey:number;onCreate:()=>void}){
 const [team,setTeam]=useState<Team|null>(null)
 const [err,setErr]=useState(''),[ok,setOk]=useState(''),[loading,setLoading]=useState(false),[work,setWork]=useState(false)
 const [appr,setAppr]=useState<Record<string,string>>({})

 const load=useCallback(async()=>{
  const c=supabase;if(!c)return
  setLoading(true)
  try{
   const r=await c.rpc('hrb_v16_team')
   if(r.error)throw r.error
   setTeam(r.data as Team);setErr('')
  }catch(e){setErr('Tidak dapat memuat tim: '+nice(e))}
  finally{setLoading(false)}
 },[])
 useEffect(()=>{void load()},[load,reloadKey])

 const people=useMemo(()=>new Map((team?.people||[]).map(p=>[p.id,p])),[team])
 const active=useMemo(()=>(team?.people||[]).filter(p=>p.active),[team])

 async function run(label:string,fn:()=>PromiseLike<{error:unknown}|{error:null}>,confirm?:string){
  if(work)return
  if(confirm&&!window.confirm(confirm))return
  setWork(true);setErr('');setOk('')
  try{
   const r=await fn()
   if(r.error)throw r.error
   setOk(label);await load()
  }catch(e){setErr(nice(e))}
  finally{setWork(false)}
 }
 const assign=(user:string,role:string,site:string|null,station:string|null,on:boolean,label:string,confirm?:string)=>{
  const c=supabase;if(!c)return
  return run(label,()=>c.rpc('hrb_v16_assign',{p_user:user,p_role:role,p_site:site,p_station:station,p_on:on}),confirm)
 }
 const nameOf=(id:string)=>people.get(id)?.name||'akun ini'

 const stations=team?.stations||[]
 const heads=team?.heads||[]

 return <div className="tm2">
  {err&&<div className="error" role="alert"><AlertCircle size={16}/>{err}</div>}
  {ok&&<div className="notice-banner" role="status"><Check size={16}/>{ok}</div>}
  <div className="tm2-bar">
   <p>Atur siapa yang bertugas di setiap stasiun/tangki. Perubahan langsung berlaku. Akun baru dibuat lewat tombol di kanan.</p>
   <div className="tm2-bar-act">
    <button className="btn outline" onClick={()=>void load()} disabled={loading||work} aria-label="Muat ulang"><RefreshCw size={16} className={loading?'spin':''}/></button>
    <button className="btn primary" onClick={onCreate}><UserPlus size={17}/><span>Akun baru</span></button>
   </div>
  </div>

  <section className="tm2-card tm2-global">
   <header><div><h3>Kepala Logistik</h3><span>Persetujuan final untuk semua site</span></div>
    <span className={'tm2-ready '+(heads.length?'ok':'bad')}>{heads.length?'Siap':'Belum ada'}</span></header>
   <Chips title="Kepala Logistik aktif" ids={heads} people={people} pool={active} busy={work} addLabel="Pilih akun…"
    onAdd={id=>void assign(id,'HEAD_LOGISTICS',null,null,true,nameOf(id)+' ditetapkan sebagai Kepala Logistik.')}
    onRemove={id=>void assign(id,'HEAD_LOGISTICS',null,null,false,nameOf(id)+' dilepas dari Kepala Logistik.',
     'Lepas '+nameOf(id)+' dari Kepala Logistik? Pengajuan di tahap final tidak bisa disetujui sampai ada penggantinya.')}/>
  </section>

  {stations.map(st=>{
   const apprPick=appr[st.id]??(st.approver||'')
   const ready=[
    {k:'Admin Logistik',ok:st.site_admins.length>0},
    {k:'Atasan Site',ok:Boolean(st.approver&&st.approver_ok)},
    {k:'Petugas Pengisian',ok:st.attendants.length>0},
    {k:'Driver',ok:st.drivers.length>0}
   ]
   const allOk=ready.every(x=>x.ok)&&heads.length>0
   return <section key={st.id} className={'tm2-card'+(st.active?'':' off')}>
    <header>
     <div><h3><Fuel size={17}/>{st.name}</h3><span>{st.site_name} ({st.site_code}){st.active?'':' · nonaktif'}</span></div>
     <span className={'tm2-ready '+(allOk?'ok':'warn')}>{allOk?'Siap dipakai':'Belum lengkap'}</span>
    </header>
    <div className="tm2-tanks">{st.tanks.length?st.tanks.map(t=><span key={t.id}>{t.name}{t.capacity?` · ${Number(t.capacity).toLocaleString('id-ID')} L`:''}</span>):<span className="tm2-none">Belum ada tangki aktif</span>}</div>
    <div className="tm2-checks">{ready.map(x=><span key={x.k} className={x.ok?'ok':'bad'}>{x.ok?'✓':'!'} {x.k}</span>)}</div>

    <div className="tm2-cols">
     <div className="tm2-col">
      <h4>Di stasiun ini</h4>
      <Chips title="Petugas Pengisian" hint="Memproses voucher dan mencatat realisasi di stasiun ini." ids={st.attendants} people={people} pool={active} busy={work} addLabel="Pilih petugas…"
       onAdd={id=>void assign(id,'FUEL_ATTENDANT',null,st.id,true,nameOf(id)+' ditugaskan di '+st.name+'.')}
       onRemove={id=>void assign(id,'FUEL_ATTENDANT',null,st.id,false,nameOf(id)+' dilepas dari '+st.name+'.',
        'Lepas '+nameOf(id)+' dari stasiun '+st.name+'?')}/>
     </div>
     <div className="tm2-col">
      <h4>Untuk seluruh site {st.site_code}</h4>
      <div className="tm2-grp">
       <div className="tm2-gt"><b>Atasan Site</b><span className={'tm2-n '+(st.approver&&st.approver_ok?'':'bad')}>{st.approver?(st.approver_ok?'aktif':'perlu cek'):'kosong'}</span></div>
       <p className="tm2-hint">Menyetujui pengajuan untuk site ini (satu orang).</p>
       <div className="tm2-add">
        <select aria-label={'Atasan Site '+st.name} value={apprPick} disabled={work} onChange={e=>setAppr(o=>({...o,[st.id]:e.target.value}))}>
         <option value="">Pilih atasan…</option>
         {active.map(p=><option key={p.id} value={p.id}>{p.name}{p.code?` (${p.code})`:''}{p.id===st.approver?' — saat ini':''}</option>)}
        </select>
        <button type="button" className="rq-btn main" disabled={work||!apprPick||apprPick===st.approver}
         onClick={()=>{const c=supabase;if(!c)return;void run(nameOf(apprPick)+' ditetapkan sebagai Atasan '+st.site_name+'.',()=>c.rpc('hrb_v16_set_approver',{p_site:st.site_id,p_user:apprPick}))}}>Simpan</button>
        {st.approver&&<button type="button" className="rq-btn danger" disabled={work} aria-label="Lepas atasan"
         onClick={()=>{const c=supabase;if(!c)return;void run('Atasan '+st.site_name+' dilepas.',()=>c.rpc('hrb_site_approval_disable',{p_site:st.site_id}),'Lepas '+nameOf(st.approver||'')+' sebagai Atasan '+st.site_name+'? Pengajuan baru di site ini tidak bisa dikirim sampai atasan baru ditetapkan.')}}><X size={15}/></button>}
       </div>
      </div>
      <Chips title="Admin Logistik Site" hint="Memvalidasi pengajuan dan menyerahkan BBM." ids={st.site_admins} people={people} pool={active} busy={work} addLabel="Pilih admin…"
       onAdd={id=>void assign(id,'SITE_LOGISTICS_ADMIN',st.site_id,null,true,nameOf(id)+' ditetapkan sebagai Admin Logistik '+st.site_name+'.')}
       onRemove={id=>void assign(id,'SITE_LOGISTICS_ADMIN',st.site_id,null,false,nameOf(id)+' dilepas dari Admin Logistik '+st.site_name+'.',
        'Lepas '+nameOf(id)+' dari Admin Logistik '+st.site_name+'?')}/>
      <Chips title="Driver / Operator" hint="Pengaju BBM yang berbasis di site ini." ids={st.drivers} people={people} pool={active} busy={work} addLabel="Pilih driver…"
       onAdd={id=>void assign(id,'DRIVER_OPERATOR',st.site_id,null,true,nameOf(id)+' ditambahkan sebagai driver '+st.site_name+'.')}
       onRemove={id=>void assign(id,'DRIVER_OPERATOR',st.site_id,null,false,nameOf(id)+' dilepas dari driver '+st.site_name+'.',
        'Lepas '+nameOf(id)+' dari peran Driver?')}/>
     </div>
    </div>
   </section>})}
  {!stations.length&&!loading&&!err&&<p className="rq-empty">Belum ada stasiun aktif. Tambahkan di menu Tangki & Stasiun.</p>}
  {loading&&!team&&<p className="rq-empty">Memuat…</p>}
  {team&&<p className="tm2-foot">{team.people.length} akun terdaftar{team.people.some(p=>!p.active)?' · akun nonaktif tidak muncul di pilihan':''}. Peran Super Admin dan data akun diubah di tab Semua Akun.</p>}
 </div>
}
