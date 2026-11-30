import { useEffect, useState, useCallback, type FormEvent } from 'react'
import { RefreshCw, ClipboardList } from 'lucide-react'
import { supabase, type DataMap } from './lib'

type EventRow={actor:string;stage:string;action:string;revision:number;liters:number;note:string;created_at:string}
type RequestRow={id:string;version:number;revision:number;unit_label:string;station_label:string;requester_name:string;requester_profile_name?:string|null;requester_employee_code?:string|null;requester_id:string;purpose:string;requested_liters:number;current_liters:number;status:string;created_at:string;expires_at:string|null;can_act:boolean;events:EventRow[]}
const stages:Record<string,string>={REQUEST:'Pengajuan',DEPT:'Atasan Site Pengisian',SITE:'Admin Logistik Site',HEAD:'Kepala Logistik',APPROVED:'Disetujui final',REJECTED:'Ditolak',FILL:'Realisasi Pengisian BBM'}
const actions:Record<string,string>={SUBMIT:'Mengajukan',APPROVE:'Menyetujui',REJECT:'Menolak',CORRECT:'Koreksi liter',COMPLETE:'Selesai pengisian'}
const fmt=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String(e.message):String(e)
const explainSubmitError=(e:unknown)=>{
 const message=fmt(e)
 if(message.includes('Belum ada Atasan Site aktif'))return 'Site pengisian belum memiliki pemetaan Atasan Site yang valid. Administrator: buka Persetujuan → Pemetaan Atasan Site, pilih site stasiun pengisian, tetapkan atasan aktif, lalu simpan. Akun atasan yang aktif saja belum cukup.'
 if(message.includes('Belum ada Admin Logistik Site'))return 'Site pengisian belum memiliki Admin Logistik Site yang aktif. Administrator perlu mengaktifkan akun dengan role Admin Logistik Site pada site pengisian ini.'
 if(message.includes('Belum ada Kepala Logistik aktif'))return 'Belum ada akun Kepala Logistik aktif. Administrator perlu mengaktifkan satu akun HEAD_LOGISTICS agar pengajuan bisa diteruskan ke tahap final.'
 return message
}
const date=(s:string)=>new Date(s).toLocaleString('id-ID',{timeZone:'Asia/Makassar'})+' WITA'
const driverFullName=(r:RequestRow)=>r.requester_profile_name?.trim()||r.requester_name?.trim()||'Nama driver belum diisi'
const driverIdentity=(r:RequestRow)=>r.requester_employee_code?.trim()||r.requester_id?.slice(0,8).toUpperCase()||'—'
const genericDriverName=(name:string)=>['DRIVER','OPERATOR','DRIVER / OPERATOR','PETUGAS','USER'].includes(name.trim().toUpperCase())
export function FuelRequestPage({data,roles}:{data:DataMap;roles:string[]}){
 const [rows,setRows]=useState<RequestRow[]>([])
 const [page,setPage]=useState(0),[busy,setBusy]=useState(false),[ready,setReady]=useState(false)
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[search,setSearch]=useState('')
 const [unitSearch,setUnitSearch]=useState(''),[site,setSite]=useState(''),[dept,setDept]=useState(''),[location,setLocation]=useState('')
 const [unit,setUnit]=useState(''),[station,setStation]=useState(''),[liters,setLiters]=useState(''),[purpose,setPurpose]=useState('')
 const [requestId,setRequestId]=useState(()=>crypto.randomUUID())
 const [detail,setDetail]=useState(''),[note,setNote]=useState(''),[correction,setCorrection]=useState('')
 const [working,setWorking]=useState(false)
 const reload=useCallback(async()=>{
   const c=supabase;if(!c)return
   setBusy(true);setReady(false);setError('')
   try{const res=await c.rpc('hrb_v05_list',{p_offset:page*50});if(res.error)throw res.error;if(!Array.isArray(res.data))throw new Error('Respons pengajuan tidak valid');setRows(res.data as RequestRow[]);setReady(true)}
   catch(e){setRows([]);const code=e&&typeof e==='object'&&'code' in e?String(e.code):'';setError(code==='PGRST202'?'Database v0.5 belum dipasang. Hubungi Administrator untuk menjalankan SQL HRB_FUEL_v0.5_requests.sql.':'Modul pengajuan belum siap atau tidak dapat diakses: '+fmt(e))}
   finally{setBusy(false)}
 },[page])
 useEffect(()=>{void reload()},[reload])
 const units=data.units.filter(u=>u.is_active===true&&(!site||u.site_id===site)&&(!dept||u.department_id===dept)&&(!location||u.current_location===location)&&[u.unit_code,u.registration_plate,u.unit_number].join(' ').toLowerCase().includes(unitSearch.toLowerCase()))
 const filtered=rows.filter(r=>[r.id,r.unit_label,r.station_label,driverFullName(r),r.requester_employee_code,r.requester_name,stages[r.status]].join(' ').toLowerCase().includes(search.toLowerCase()))
 const canDecideInWorkspace=(r:RequestRow)=>Boolean(r.can_act&&(
   (r.status==='DEPT'&&roles.includes('DEPARTMENT_APPROVER'))||
   (r.status==='SITE'&&roles.includes('SITE_LOGISTICS_ADMIN'))||
   (r.status==='HEAD'&&roles.includes('HEAD_LOGISTICS'))
 ))
 async function submit(e:FormEvent){
   e.preventDefault();const c=supabase;if(!c||!ready||working||!units.some(u=>u.id===unit))return
   setWorking(true);setError('');setNotice('')
   try{const res=await c.rpc('hrb_v05_submit',{p_id:requestId,p_unit:unit,p_station:station,p_liters:Number(liters),p_purpose:purpose});if(res.error)throw res.error;setNotice('Pengajuan berhasil dikirim ke Atasan Site Pengisian.');setPurpose('');setLiters('');setUnit('');setRequestId(crypto.randomUUID());if(page===0)await reload();else setPage(0)}
   catch(e){setError(explainSubmitError(e))}
   finally{setWorking(false)}
 }
 async function decide(r:RequestRow,action:string){
   const c=supabase;if(!c||!ready||working||!canDecideInWorkspace(r))return
   if(action!=='APPROVE'&&note.trim().length<3){setError('Isi alasan terlebih dahulu.');return}
   if(action==='CORRECT'&&(!correction||Number(correction)<=0||Number(correction)===Number(r.current_liters))){setError('Isi jumlah liter koreksi yang berbeda dan lebih besar dari nol.');return}
   if(!window.confirm(action==='APPROVE'?'Setujui '+r.current_liters+' liter pada tahap '+stages[r.status]+' menggunakan tanda tangan tersimpan?':action==='CORRECT'?'Kirim koreksi ke Atasan Site Pengisian untuk persetujuan ulang?':'Tolak pengajuan ini?'))return
   setWorking(true);setError('');setNotice('')
   try{const res=await c.rpc('hrb_v05_decide',{p_id:r.id,p_version:r.version,p_action:action,p_liters:action==='CORRECT'?Number(correction):null,p_note:note});if(res.error)throw res.error;setNotice('Keputusan berhasil disimpan.');setNote('');setCorrection('');await reload()}
   catch(e){setError(fmt(e))}
   finally{setWorking(false)}
 }
 return <div className="page-content">
 <div className="page-title"><div><div className="eyebrow">FUEL WORKFLOW · V0.7.1</div><h1>Pengajuan & Approval BBM</h1><p>Pengajuan lintas site, validasi berjenjang, dan histori persetujuan.</p></div><button className="btn outline" disabled={busy||working} onClick={()=>void reload()}><RefreshCw size={16}/> Muat ulang</button></div>
 <div className="info-note"><ClipboardList size={18}/><p>Alur approval saat ini: Atasan Site → Admin Logistik Site → Kepala Logistik. Urutan baru (Admin Site → Kepala Site → Kepala Logistik) bersama KM/HM mulai diterapkan di v0.7.2. Nama driver diambil dari profil karyawan, bukan label role.</p></div>
 {error&&<div className="error" role="alert">{error}</div>}{notice&&<div className="notice-banner" role="status">{notice}</div>}
 {roles.includes('DRIVER_OPERATOR')&&<form className="panel approval-form" onSubmit={submit} style={{marginTop:18}}><h3>Pengajuan baru</h3><div className="approval-fields">
 <label>Cari unit<input value={unitSearch} onChange={e=>{setUnitSearch(e.target.value);setUnit('')}} placeholder="Kode unit / nomor polisi"/></label>
 <label>Site unit<select value={site} onChange={e=>{setSite(e.target.value);setUnit('')}}><option value="">Semua site</option>{data.sites.filter(s=>s.is_active).map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select></label>
 <label>Departemen<select value={dept} onChange={e=>{setDept(e.target.value);setUnit('')}}><option value="">Semua departemen</option>{data.departments.filter(d=>d.is_active).map(d=><option key={String(d.id)} value={String(d.id)}>{String(d.name)}</option>)}</select></label>
 <label>Lokasi unit<select value={location} onChange={e=>{setLocation(e.target.value);setUnit('')}}><option value="">Semua lokasi</option>{Array.from(new Set(data.units.filter(u=>u.is_active&&u.current_location).map(u=>String(u.current_location)))).sort().map(l=><option key={l}>{l}</option>)}</select></label>
 <label>Kendaraan / mesin<select required value={unit} onChange={e=>setUnit(e.target.value)}><option value="">Pilih unit aktif</option>{units.map(u=><option key={String(u.id)} value={String(u.id)}>{String(u.unit_code)} — {String(u.registration_plate||u.unit_number||'')} — {String(u.current_location||'')}</option>)}</select></label>
 <label>Stasiun pengisian<select required value={station} onChange={e=>setStation(e.target.value)}><option value="">Pilih stasiun</option>{data.fuel_stations.filter(s=>s.is_active).map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select></label>
 <label>Jumlah liter<input type="number" min="0.01" max="100000" step="0.01" required value={liters} onChange={e=>setLiters(e.target.value)}/></label>
 <label>Keperluan<input required minLength={3} maxLength={500} value={purpose} onChange={e=>setPurpose(e.target.value)}/></label>
 </div><button className="btn primary" disabled={!ready||busy||working||!unit||!station}>Kirim Pengajuan</button></form>}
 <div className="panel master-panel" style={{marginTop:18}}><div className="master-toolbar"><input aria-label="Cari pengajuan" placeholder="Cari unit, status, pemohon" value={search} onChange={e=>setSearch(e.target.value)}/><span className="results-count">{filtered.length} pengajuan pada halaman ini</span></div>
 <div className="table-scroll"><table className="data-table"><thead><tr><th>Driver / Pemohon</th><th>Unit / stasiun</th><th>Liter</th><th>Status</th><th>Aksi</th></tr></thead><tbody>{filtered.map(r=><tr key={r.id}><td className="primary-cell"><strong>{driverFullName(r)}</strong>
  <div>ID: {driverIdentity(r)} · {date(r.created_at)}</div>
  {genericDriverName(driverFullName(r))&&<div style={{color:'#ad6428'}}>Nama profil masih generik; Administrator perlu melengkapi nama karyawan.</div>}
 </td><td>{r.unit_label}<div>{r.station_label}</div></td><td>{r.current_liters} L</td><td>{r.status==='APPROVED'&&r.expires_at&&Date.parse(r.expires_at)<=Date.now()?'Persetujuan kedaluwarsa':stages[r.status]}</td><td><button className="small-action" onClick={()=>{setDetail(r.id);setNote('');setCorrection('')}}>{canDecideInWorkspace(r)?'Proses':'Detail'}</button></td></tr>)}</tbody></table>{!filtered.length&&<p style={{padding:16}}>{busy?'Memuat...':'Belum ada pengajuan.'}</p>}</div>
 <div className="master-toolbar"><button className="btn outline" disabled={busy||working||page===0} onClick={()=>{setDetail('');setPage(p=>p-1)}}>Sebelumnya</button><span>Halaman {page+1}</span><button className="btn outline" disabled={busy||working||rows.length<50} onClick={()=>{setDetail('');setPage(p=>p+1)}}>Berikutnya</button></div></div>
 {rows.filter(r=>r.id===detail).map(r=><div className="panel approval-form" key={r.id} style={{marginTop:18}}><h3>Detail pengajuan {r.id.slice(0,8).toUpperCase()}</h3><div className="info-note" style={{margin:'8px 0 13px'}}><ClipboardList size={18}/><p>
 <strong>Nama Driver / Operator: {driverFullName(r)}</strong> · ID: {driverIdentity(r)}
 {r.requester_profile_name&&r.requester_profile_name.trim()!==r.requester_name.trim()&&
   <span> · Nama saat pengajuan: {r.requester_name}</span>}
 </p></div>
 <p>{r.unit_label} · {r.purpose}</p><p>Liter awal: {r.requested_liters} L | Liter terakhir: {r.current_liters} L | Revisi {r.revision}</p><p>Status: {stages[r.status]} {r.expires_at?'· Persetujuan berlaku hingga '+date(r.expires_at):''}</p>
 <div className="table-scroll"><table className="data-table"><thead><tr><th>Waktu</th><th>Pelaku</th><th>Aksi</th><th>Liter</th><th>Catatan</th></tr></thead><tbody>{r.events.map((e,i)=><tr key={i}><td>{date(e.created_at)}</td><td>{e.actor}</td><td>{stages[e.stage]} — {actions[e.action]} (R{e.revision})</td><td>{e.liters}</td><td>{e.note||'—'}</td></tr>)}</tbody></table></div>
 {canDecideInWorkspace(r)&&<><label className="form-field"><span>Catatan (wajib untuk koreksi / penolakan)</span><input value={note} maxLength={500} onChange={e=>setNote(e.target.value)}/></label><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button className="btn primary" disabled={!ready||working} onClick={()=>void decide(r,'APPROVE')}>{r.status==='SITE'?'Validasi':'Setujui'}</button><button className="btn outline" disabled={!ready||working} onClick={()=>void decide(r,'REJECT')}>Tolak</button></div>
 {r.status==='SITE'&&<><label className="form-field"><span>Usulan koreksi liter</span><input type="number" min="0.01" max="100000" step="0.01" value={correction} onChange={e=>setCorrection(e.target.value)}/></label><button className="btn outline" disabled={!ready||working} onClick={()=>void decide(r,'CORRECT')}>Koreksi & ajukan ulang ke atasan</button></>}</>}
 <button className="btn outline" disabled={working} onClick={()=>setDetail('')}>Tutup detail</button></div>)}
 </div>
}
