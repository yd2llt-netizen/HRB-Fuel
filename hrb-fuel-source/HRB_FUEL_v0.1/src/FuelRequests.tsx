import { useEffect, useState, useCallback, type FormEvent } from 'react'
import { RefreshCw, ClipboardList, Ticket, X } from 'lucide-react'
import { VoucherModal } from './FuelVoucher'
import { supabase, type DataMap } from './lib'

type EventRow={actor:string;stage:string;action:string;revision:number;liters:number;note:string;created_at:string}
type RequestRow={id:string;voucher_no?:string|null;unit_id:string;version:number;revision:number;unit_label:string;station_label:string;requester_name:string;requester_profile_name?:string|null;requester_employee_code?:string|null;requester_id:string;purpose:string;requested_liters:number;current_liters:number;status:string;created_at:string;approved_at:string|null;expires_at:string|null;can_act:boolean;can_cancel?:boolean;events:EventRow[];workflow_version:number;meter_type:string|null;meter_start:number|null;meter_end:number|null;meter_ended_at:string|null}
type UnitMeterState={blocked:boolean;message:string;last_meter_end:number|null}
type OpenMeterRow={request_id:string;unit_id:string;unit_label:string;station_label:string;meter_type:string;meter_start:number;completed_at:string;actual_liters:number}
const stages:Record<string,string>={REQUEST:'Pengajuan',DEPT:'Atasan/Kepala Site',SITE:'Admin Logistik Site',HEAD:'Kepala Logistik',APPROVED:'Disetujui final',REJECTED:'Ditolak',CANCELLED:'Dibatalkan',FILL:'Realisasi Pengisian BBM'}
const stageLabel=(r:RequestRow)=>stages[r.status]||r.status
const literValue=(v:number)=>Number(v).toLocaleString('id-ID',{maximumFractionDigits:2})
const meterInputValid=(v:string)=>v.trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<1000000000000&&Number(v)===Math.round(Number(v)*100)/100
const actions:Record<string,string>={SUBMIT:'Mengajukan',APPROVE:'Menyetujui',REJECT:'Menolak',CORRECT:'Koreksi liter',COMPLETE:'Selesai pengisian',CANCEL:'Membatalkan pengajuan'}
const fmt=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String(e.message):String(e)
const explainSubmitError=(e:unknown)=>{
 const message=fmt(e)
 if(message.includes('Belum ada Atasan Site aktif'))return 'Site pengisian belum memiliki pemetaan Atasan Site yang valid. Administrator: buka Manajemen Akun → Per Stasiun, pilih stasiun pada site pengisian, tetapkan Atasan Site aktif, lalu simpan. Akun atasan yang aktif saja belum cukup.'
 if(message.includes('Belum ada Admin Logistik Site'))return 'Site pengisian belum memiliki Admin Logistik Site yang aktif. Administrator perlu mengaktifkan akun dengan role Admin Logistik Site pada site pengisian ini.'
 if(message.includes('Belum ada Kepala Logistik aktif'))return 'Belum ada akun Kepala Logistik aktif. Administrator perlu mengaktifkan satu akun HEAD_LOGISTICS agar pengajuan bisa diteruskan ke tahap final.'
 return message
}
const date=(s:string)=>new Date(s).toLocaleString('id-ID',{timeZone:'Asia/Makassar'})+' WITA'
const driverIdentity=(r:RequestRow)=>r.requester_employee_code?.trim()||r.requester_id?.slice(0,8).toUpperCase()||'—'
const driverFullName=(r:RequestRow)=>r.requester_profile_name?.trim()||r.requester_name?.trim()||'Nama driver belum diisi'
export function FuelRequestPage({data,roles,userId,focusNew=0,listOnly=false}:{data:DataMap;roles:string[];userId:string;focusNew?:number;listOnly?:boolean}){
 useEffect(()=>{
  if(!focusNew)return
  const t=setTimeout(()=>document.querySelector('form.approval-form')?.scrollIntoView({behavior:'smooth',block:'start'}),250)
  return()=>clearTimeout(t)
 },[focusNew])
 const [rows,setRows]=useState<RequestRow[]>([])
 const [page,setPage]=useState(0),[busy,setBusy]=useState(false),[ready,setReady]=useState(false)
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[search,setSearch]=useState('')
 const [unitSearch,setUnitSearch]=useState(''),[fillingSite,setFillingSite]=useState('')
 const [unit,setUnit]=useState(''),[station,setStation]=useState(''),[liters,setLiters]=useState(''),[purpose,setPurpose]=useState('')
 const [meterStart,setMeterStart]=useState('')
 const [meterState,setMeterState]=useState<UnitMeterState|null>(null)
 const [meterStateError,setMeterStateError]=useState('')
 const [meterChecking,setMeterChecking]=useState(false)
 const [openMeters,setOpenMeters]=useState<OpenMeterRow[]>([])
 const [endInputs,setEndInputs]=useState<Record<string,string>>({})
 const isDriver=roles.includes('DRIVER_OPERATOR')
 const [requestId,setRequestId]=useState(()=>crypto.randomUUID())
 const [detail,setDetail]=useState(''),[note,setNote]=useState(''),[correction,setCorrection]=useState('')
 const [working,setWorking]=useState(false)
 const [cancelId,setCancelId]=useState(''),[cancelReason,setCancelReason]=useState('')
  const [voucherId,setVoucherId]=useState('')
 const reload=useCallback(async()=>{
   const c=supabase;if(!c)return
   setBusy(true);setReady(false);setError('')
   try{
    const [res,meters]=await Promise.all([
      c.rpc('hrb_v05_list',{p_offset:page*50}),
      isDriver?c.rpc('hrb_v072_my_open_meters'):Promise.resolve(null)
    ])
    if(res.error)throw res.error
    if(!Array.isArray(res.data))throw new Error('Respons pengajuan tidak valid')
    if(meters){
      if(meters.error)throw meters.error
      if(!Array.isArray(meters.data))throw new Error('Daftar KM/HM yang belum ditutup tidak valid')
      setOpenMeters(meters.data as OpenMeterRow[])
    }else setOpenMeters([])
    setRows(res.data as RequestRow[]);setReady(true)
   }
   catch(e){setRows([]);setOpenMeters([]);const code=e&&typeof e==='object'&&'code' in e?String(e.code):'';setError(code==='PGRST202'?'SQL HRB FAST v0.7.2 belum dipasang di Supabase atau skema API belum dimuat ulang. Hubungi Administrator.':'Modul pengajuan belum siap: '+fmt(e))}
   finally{setBusy(false)}
 },[page,isDriver])
 useEffect(()=>{void reload()},[reload])
 useEffect(()=>{setMeterStart('')},[unit])
 useEffect(()=>{
  let live=true
  setMeterState(null);setMeterStateError('')
  if(!isDriver||!unit){setMeterChecking(false);return}
  const client=supabase
  if(!client)return
  setMeterChecking(true)
  void (async()=>{
   try{
    const result=await client.rpc('hrb_v072_unit_state',{p_unit:unit})
    if(!live)return
    if(result.error)throw result.error
    if(!result.data||typeof result.data!=='object'||typeof result.data.blocked!=='boolean')
      throw new Error('Status KM/HM unit belum tersedia')
    setMeterState(result.data as UnitMeterState)
   }catch(e){
    if(live)setMeterStateError('Status meter unit tidak dapat diperiksa: '+fmt(e))
   }finally{if(live)setMeterChecking(false)}
  })()
  return()=>{live=false}
 },[isDriver,unit])
 // Kendaraan boleh berasal dari site mana pun. Site pengisian dipilih terpisah
 // dan menentukan jalur persetujuan melalui station.site_id di server.
 const units=data.units.filter(u=>u.is_active===true&&
  [u.unit_code,u.registration_plate,u.unit_number,u.brand,u.model].join(' ').toLowerCase().includes(unitSearch.trim().toLowerCase()))
 const fillingSites=data.sites.filter(s=>s.is_active===true&&data.fuel_stations.some(st=>
  st.is_active===true&&String(st.site_id)===String(s.id)))
 const siteStations=data.fuel_stations.filter(st=>st.is_active===true&&String(st.site_id)===fillingSite)
 const selectedStation=siteStations.find(st=>String(st.id)===station)
 const selectedFillingSite=fillingSites.find(s=>String(s.id)===fillingSite)
 function chooseFillingSite(nextSite:string){
  setFillingSite(nextSite)
  const matching=data.fuel_stations.filter(st=>st.is_active===true&&String(st.site_id)===nextSite)
  setStation(matching.length===1?String(matching[0].id):'')
 }
 const selectedUnit=data.units.find(u=>u.id===unit)
 const selectedMeterType=String(selectedUnit?.meter_type||'').toUpperCase()
 const meterSupported=['KM','HM'].includes(selectedMeterType)
 const canSubmitMeter=!!meterState&&!meterState.blocked&&!meterChecking&&!meterStateError&&meterSupported&&meterInputValid(meterStart)
 const canCloseMeter=(v:string)=>meterInputValid(v)
 async function closeMeter(row:OpenMeterRow){
  const client=supabase,v=endInputs[row.request_id]||''
  if(!client||working||!canCloseMeter(v))return
  if(Number(v)<Number(row.meter_start)){setError('KM/HM Akhir tidak boleh lebih kecil daripada KM/HM Awal.');return}
  if(!window.confirm('Simpan '+row.meter_type+' Akhir '+literValue(Number(v))+' untuk '+row.unit_label+'? Nilai hanya dapat dicatat sekali.'))return
  setWorking(true);setError('');setNotice('')
  try{
   const res=await client.rpc('hrb_v072_close_meter',{p_request:row.request_id,p_meter_end:Number(v)})
   if(res.error)throw res.error
   if(res.data!==true)throw new Error('Database belum mengonfirmasi KM/HM Akhir')
   setEndInputs(old=>{const next={...old};delete next[row.request_id];return next})
   setNotice(row.meter_type+' Akhir berhasil dicatat. Silakan pilih ulang unit untuk memeriksa pengajuan berikutnya.')
   if(unit===row.unit_id)setUnit('')
   await reload()
  }catch(e){setError('KM/HM Akhir belum dapat dipastikan: '+fmt(e)+'. Periksa riwayat sebelum mengirim ulang.')}
  finally{setWorking(false)}
 }
 async function cancelRequest(r:RequestRow){
  const c=supabase,reason=cancelReason.trim()
  if(!c||!ready||working||r.can_cancel!==true)return
  if(reason.length<5||reason.length>500){setError('Alasan pembatalan wajib diisi (5–500 karakter).');return}
  if(!window.confirm('Batalkan pengajuan '+r.unit_label+' ('+literValue(r.current_liters)+' L)? Voucher yang belum digunakan menjadi tidak berlaku. Data dan histori tetap disimpan.'))return
  setWorking(true);setError('');setNotice('')
  try{
   const res=await c.rpc('hrb_v0721_cancel',{p_id:r.id,p_version:r.version,p_reason:reason})
   if(res.error)throw res.error
   if(res.data!==true)throw new Error('Database belum mengonfirmasi pembatalan')
   setCancelId('');setCancelReason('');setDetail('')
   setNotice('Pengajuan '+r.unit_label+' berhasil dibatalkan. Histori disimpan; stok tidak berubah.')
   await reload()
   if(unit&&r.unit_label&&selectedUnit&&r.unit_id===selectedUnit.id)setUnit('')
  }catch(e){
   const code=e&&typeof e==='object'&&'code' in e?String(e.code):''
   setError(code==='PGRST202'
    ?'SQL HRB_FUEL_v0.7.2.1_cancellation.sql belum terpasang di Supabase. Hubungi Administrator.'
    :'Pembatalan gagal: '+fmt(e)+'. Muat ulang untuk melihat status terbaru.')
  }finally{setWorking(false)}
 }
 const filtered=rows.filter(r=>[r.id,r.voucher_no,r.unit_label,r.station_label,driverFullName(r),r.requester_employee_code,r.requester_name,stageLabel(r)].join(' ').toLowerCase().includes(search.toLowerCase()))
 const canDecideInWorkspace=(r:RequestRow)=>Boolean(r.can_act&&(
   (r.status==='DEPT'&&roles.includes('DEPARTMENT_APPROVER'))||
   (r.status==='SITE'&&roles.includes('SITE_LOGISTICS_ADMIN'))||
   (r.status==='HEAD'&&roles.includes('HEAD_LOGISTICS'))
 ))
 async function submit(e:FormEvent){
   e.preventDefault();const c=supabase;if(!c||!ready||working||!units.some(u=>String(u.id)===unit)||!selectedStation||!canSubmitMeter)return
   setWorking(true);setError('');setNotice('')
   try{
    const res=await c.rpc('hrb_v072_submit',{
     p_id:requestId,p_unit:unit,p_station:station,p_liters:Number(liters),
     p_purpose:purpose,p_meter_type:selectedMeterType,p_meter_start:Number(meterStart)
    })
    if(res.error)throw res.error
    if(res.data!==requestId)throw new Error('ID pengajuan belum dikonfirmasi database')
    setNotice('Pengajuan berhasil dikirim ke Admin Logistik Site sebagai pemeriksa pertama.')
    setPurpose('');setLiters('');setUnit('');setMeterStart('')
    setRequestId(crypto.randomUUID())
    if(page===0)await reload();else setPage(0)
   }
   catch(e){setError(explainSubmitError(e))}
   finally{setWorking(false)}
 }
 async function decide(r:RequestRow,action:string){
   const c=supabase;if(!c||!ready||working||!canDecideInWorkspace(r))return
   if(action!=='APPROVE'&&note.trim().length<3){setError('Isi alasan terlebih dahulu.');return}
   if(action==='CORRECT'&&(!correction||Number(correction)<=0||Number(correction)===Number(r.current_liters))){setError('Isi jumlah liter koreksi yang berbeda dan lebih besar dari nol.');return}
   if(!window.confirm(action==='APPROVE'?'Setujui '+r.current_liters+' liter pada tahap '+stageLabel(r)+' menggunakan tanda tangan tersimpan?':action==='CORRECT'?(r.workflow_version===2?'Catat koreksi dan ulangi validasi Admin Logistik Site?':'Kirim koreksi ke Atasan Site untuk persetujuan ulang?'):'Tolak pengajuan ini?'))return
   setWorking(true);setError('');setNotice('')
   try{const res=await c.rpc('hrb_v05_decide',{p_id:r.id,p_version:r.version,p_action:action,p_liters:action==='CORRECT'?Number(correction):null,p_note:note});if(res.error)throw res.error;if(res.data!==true)throw new Error('Database belum mengonfirmasi keputusan.');setNotice('Keputusan berhasil disimpan.');setNote('');setCorrection('');await reload();setDetail('')}
   catch(e){setError(fmt(e))}
   finally{setWorking(false)}
 }
 return <div className="page-content">
 {!listOnly&&<>
 <div className="page-title"><div><div className="eyebrow">FUEL WORKFLOW · V0.7.2.1</div><h1>Pengajuan & Approval BBM</h1><p>Ajukan, setujui, dan pantau pengajuan BBM.</p></div><button className="btn outline" disabled={busy||working} onClick={()=>void reload()}><RefreshCw size={16}/> Muat ulang</button></div>
 <div className="info-note"><ClipboardList size={18}/><p>Alur: <strong>Admin Logistik Site → Atasan Site → Kepala Logistik</strong>. Setelah solar diisi, driver mencatat KM/HM akhir.</p></div>
 </>}
 {error&&<div className="error" role="alert">{error}</div>}{notice&&<div className="notice-banner" role="status">{notice}</div>}
 {isDriver&&openMeters.length>0&&<section className="panel approval-form" style={{marginTop:18}}>
  <h3>Isi KM/HM akhir</h3>
  <p className="approval-caption">Unit bisa diajukan lagi setelah KM/HM akhir dicatat.</p>
  {openMeters.map(m=><div key={m.request_id} className="info-note" style={{display:'grid',gap:10,marginBottom:10}}>
   <strong>{m.unit_label} · {m.station_label} · Pengisian {date(m.completed_at)}</strong>
   <span>{m.meter_type} Awal: {literValue(m.meter_start)} · BBM Aktual: {literValue(m.actual_liters)} L</span>
   <div style={{display:'flex',alignItems:'end',gap:10,flexWrap:'wrap'}}>
    <label style={{display:'grid',gap:5}}>{m.meter_type} Akhir *
     <input aria-label={m.meter_type+' Akhir '+m.unit_label} type="number" min={m.meter_start} step="0.01"
      value={endInputs[m.request_id]||''}
      onChange={e=>setEndInputs(old=>({...old,[m.request_id]:e.target.value}))}/>
    </label>
    <button type="button" className="btn primary" disabled={working||!canCloseMeter(endInputs[m.request_id]||'')||Number(endInputs[m.request_id])<Number(m.meter_start)}
     onClick={()=>void closeMeter(m)}>Simpan {m.meter_type} Akhir</button>
   </div>
  </div>)}
 </section>}
 {isDriver&&!listOnly&&<form className="panel approval-form" onSubmit={submit} style={{marginTop:18}}>
  <h3>Pengajuan Pengisian BBM</h3>
  <p className="approval-caption">Pilih kendaraan dari seluruh site, lalu tentukan lokasi pengisian. Persetujuan otomatis mengikuti lokasi pengisian, bukan site kendaraan.</p>
  <div className="approval-fields">
   <label>Cari kendaraan / mesin
    <input value={unitSearch} onChange={e=>{setUnitSearch(e.target.value);setUnit('')}} placeholder="Cari kode unit, nomor polisi, merek atau model"/>
   </label>
   <label>Kendaraan / mesin *
    <select required value={unit} onChange={e=>setUnit(e.target.value)}>
     <option value="">Pilih kendaraan aktif (semua site)</option>
     {units.map(u=><option key={String(u.id)} value={String(u.id)}>
      {String(u.unit_code||'Tanpa kode')} — {String(u.registration_plate||u.unit_number||'Tanpa plat')} — {String(data.sites.find(s=>String(s.id)===String(u.site_id))?.name||'Site unit tidak tercatat')}
     </option>)}
    </select>
   </label>
   <label>Site Pengisian BBM *
    <select required value={fillingSite} onChange={e=>chooseFillingSite(e.target.value)}>
     <option value="">Pilih site tempat BBM akan diisi</option>
     {fillingSites.map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}
    </select>
   </label>
   <label>Stasiun Pengisian BBM *
    <select required value={station} disabled={!fillingSite} onChange={e=>setStation(e.target.value)}>
     <option value="">{fillingSite?'Pilih stasiun pada site ini':'Pilih site pengisian dahulu'}</option>
     {siteStations.map(st=><option key={String(st.id)} value={String(st.id)}>{String(st.name)}</option>)}
    </select>
   </label>
   <label>Jumlah liter *
    <input type="number" min="0.01" max="100000" step="0.01" required value={liters} onChange={e=>setLiters(e.target.value)}/>
   </label>
   <label>Keperluan *
    <input required minLength={3} maxLength={500} value={purpose} onChange={e=>setPurpose(e.target.value)} placeholder="Contoh: operasional kendaraan"/>
   </label>
   <label>{meterSupported?selectedMeterType:'KM/HM'} Awal * (sesuai meter kendaraan / mesin)
    <input required type="number" min="0" max="999999999999.99" step="0.01"
     disabled={!unit||!meterSupported} value={meterStart} onChange={e=>setMeterStart(e.target.value)}
     placeholder="Angka aktual pada meter"/>
   </label>
  </div>
  {!fillingSites.length&&<div className="error" role="alert">Belum ada site pengisian yang memiliki stasiun aktif. Hubungi Administrator.</div>}
  {unit&&<div className="approval-caption">
   {meterChecking?'Memeriksa penggunaan sebelumnya...':meterStateError||(!meterSupported?'Jenis meter kendaraan tidak tersedia/valid. Periksa Master Unit.':meterState?.blocked?meterState.message:'Kendaraan siap diajukan jika KM/HM Awal diisi sesuai angka fisik.')}
   {meterState?.last_meter_end!=null&&<div>{selectedMeterType} Akhir terakhir: <strong>{literValue(meterState.last_meter_end)}</strong></div>}
  </div>}
  {selectedStation&&selectedFillingSite&&<div className="info-note" role="status">
   <ClipboardList size={18}/>
   <p>Persetujuan untuk <strong>{String(selectedFillingSite.name)}</strong>:
    <strong> Admin Logistik Site → Atasan/Kepala Site → Kepala Logistik (final)</strong>.
    Lokasi asal kendaraan tidak mengubah jalur persetujuan.</p>
  </div>}
  <button className="btn primary" disabled={!ready||busy||working||!unit||!selectedStation||!canSubmitMeter}>
   {working?'Mengirim pengajuan...':'Kirim Pengajuan'}
  </button>
 </form>}
 <div className="panel master-panel" style={{marginTop:18}}><div className="master-toolbar"><input aria-label="Cari pengajuan" placeholder="Cari unit, status, pemohon" value={search} onChange={e=>setSearch(e.target.value)}/><span className="results-count">{filtered.length}</span></div>
 <ul className="rq-list">{filtered.map(r=>{
  const expired=r.status==='APPROVED'&&r.expires_at&&Date.parse(r.expires_at)<=Date.now()
  const tone=expired?'bad':r.status==='APPROVED'?'ok':r.status==='REJECTED'||r.status==='CANCELLED'?'bad':'wait'
  return <li key={r.id} className={'rq-card '+tone}>
   <div className="rq-top"><h3>{r.unit_label}</h3><span className={'rq-chip '+tone}>{expired?'Kedaluwarsa':stageLabel(r)}</span></div>
   {r.voucher_no&&<div className="rq-vno">No. Voucher <b>{r.voucher_no}</b></div>}
   <div className="rq-mid"><span className="rq-station">{r.station_label}</span><span className="rq-liter">{literValue(r.current_liters)}<small> L</small></span></div>
   <div className="rq-meta"><span>{driverFullName(r)}</span><span>{date(r.created_at).replace(' WITA','')}</span></div>
   <div className="rq-act">
    <button type="button" className="rq-btn main" onClick={()=>{setDetail(r.id);setNote('');setCorrection('');setError('')}} aria-label={(canDecideInWorkspace(r)?'Proses':'Lihat detail')+' pengajuan '+r.unit_label}>{canDecideInWorkspace(r)?'Proses':'Detail'}</button>
    {r.status==='APPROVED'&&r.voucher_no&&<button type="button" className="rq-btn" onClick={()=>setVoucherId(r.id)}><Ticket size={15}/>Voucher</button>}
    {r.can_cancel===true&&<button type="button" className="rq-btn danger" onClick={()=>{setCancelId(r.id);setCancelReason('');setError('')}}>Batalkan</button>}
   </div>
  </li>})}</ul>
 {!filtered.length&&<p className="rq-empty">{busy?'Memuat...':'Belum ada pengajuan.'}</p>}
 <div className="master-toolbar"><button className="btn outline" disabled={busy||working||page===0} onClick={()=>{setDetail('');setPage(p=>p-1)}}>Sebelumnya</button><span>Halaman {page+1}</span><button className="btn outline" disabled={busy||working||rows.length<50} onClick={()=>{setDetail('');setPage(p=>p+1)}}>Berikutnya</button></div></div>
 {rows.filter(r=>r.id===detail).map(r=>
   <div className="modal-backdrop" key={r.id} role="presentation">
    <section className="modal approval-detail-modal" role="dialog" aria-modal="true" aria-labelledby={'hrb-approval-detail-title-'+r.id}
     onKeyDown={e=>{if(e.key==='Escape'&&!working)setDetail('')}}>
     <div className="modal-header">
      <div>
       <div className="eyebrow">HRB FAST · PERSETUJUAN BBM</div>
       <h2 id={'hrb-approval-detail-title-'+r.id}>{canDecideInWorkspace(r)?'Proses Pengajuan':'Detail Pengajuan'} {r.voucher_no?'· Voucher '+r.voucher_no:r.id.slice(0,8).toUpperCase()}</h2>
      </div>
      <button type="button" className="icon-button" autoFocus disabled={working} onClick={()=>setDetail('')} aria-label="Tutup detail pengajuan"><X size={20}/></button>
     </div>
     <div className="modal-body">
      <div className="info-note" style={{margin:'0 0 13px'}}>
       <ClipboardList size={18}/><p>
        <strong>Driver / Operator: {driverFullName(r)}</strong> · ID: {driverIdentity(r)}
        {r.requester_profile_name&&r.requester_profile_name.trim()!==(r.requester_name||'').trim()&&
         <span> · Nama saat pengajuan: {r.requester_name}</span>}
       </p>
      </div>
      <div className="approval-detail-facts">
       <div><span>Unit / Stasiun</span><strong>{r.unit_label} · {r.station_label}</strong></div>
       <div><span>Keperluan</span><strong>{r.purpose}</strong></div>
       <div><span>Liter Disetujui / Diajukan</span><strong>{literValue(r.current_liters)} / {literValue(r.requested_liters)}</strong></div>
       <div><span>Status</span><strong>{r.status==='APPROVED'&&r.expires_at&&Date.parse(r.expires_at)<=Date.now()?'Persetujuan kedaluwarsa':stageLabel(r)}</strong></div>
       <div><span>Revisi / Alur</span><strong>R{r.revision} · {r.workflow_version===2?'Admin Site → Atasan Site → Kepala Logistik':'Atasan Site → Admin Site → Kepala Logistik'}</strong></div>
       {r.expires_at&&<div><span>Voucher berlaku hingga</span><strong>{date(r.expires_at)}</strong></div>}
       {r.workflow_version===2&&<div><span>KM/HM Awal / Akhir</span><strong>{r.meter_start!=null?literValue(r.meter_start):'—'} / {r.meter_end!=null?literValue(r.meter_end):'Belum diisi'}</strong></div>}
      </div>
      {isDriver&&r.requester_id===userId&&r.workflow_version===2&&r.meter_end==null&&
       <p className="approval-caption">KM/HM akhir belum dicatat.</p>}
      {canDecideInWorkspace(r)&&<div className="approval-detail-decision">
       <h3>Keputusan Persetujuan</h3>
       <label className="form-field"><span>Catatan (wajib untuk koreksi / penolakan)</span>
        <input value={note} maxLength={500} onChange={e=>setNote(e.target.value)} disabled={working} placeholder="Masukkan alasan atau catatan persetujuan"/>
       </label>
       {r.status==='SITE'&&<label className="form-field"><span>Usulan koreksi liter</span>
        <input type="number" min="0.01" max="100000" step="0.01" value={correction} onChange={e=>setCorrection(e.target.value)} disabled={working}/>
       </label>}
      </div>}
      {error&&<div className="error" role="alert" style={{marginTop:12}}>{error}</div>}
      <h3 className="approval-detail-history-title">Riwayat Persetujuan</h3>
      <div className="table-scroll"><table className="data-table"><thead><tr>
       <th>Waktu</th><th>Pelaku</th><th>Aksi</th><th>Liter</th><th>Catatan</th>
      </tr></thead><tbody>{(r.events||[]).map((e,i)=><tr key={i}>
       <td>{date(e.created_at)}</td><td>{e.actor}</td><td>{stages[e.stage]||e.stage} — {actions[e.action]||e.action} (R{e.revision})</td><td>{e.liters}</td><td>{e.note||'—'}</td>
      </tr>)}</tbody></table></div>
     </div>
     <div className="modal-footer approval-detail-footer">
      <button type="button" className="btn outline" disabled={working} onClick={()=>setDetail('')}>Tutup</button>
      {canDecideInWorkspace(r)&&<>
       <button type="button" className="btn primary" disabled={!ready||working} onClick={()=>void decide(r,'APPROVE')}>{working?'Memproses...':r.status==='SITE'?'Validasi':'Setujui'}</button>
       <button type="button" className="btn outline" disabled={!ready||working} onClick={()=>void decide(r,'REJECT')}>Tolak</button>
       {r.status==='SITE'&&<button type="button" className="btn outline" disabled={!ready||working} onClick={()=>void decide(r,'CORRECT')}>{r.workflow_version===2?'Koreksi Liter':'Koreksi & Validasi Ulang'}</button>}
      </>}
     </div>
    </section>
   </div>
  )}

  {voucherId&&rows.some(r=>r.id===voucherId&&r.status==='APPROVED'&&r.voucher_no)&&<VoucherModal key={voucherId} requestId={voucherId} onClose={()=>setVoucherId('')}/>}
  {rows.filter(r=>r.id===cancelId).map(r=><div className="modal-backdrop" key={r.id} role="presentation">
  <div className="modal" role="dialog" aria-modal="true" aria-labelledby="hrb-cancel-title">
   <div className="modal-header"><div><div className="eyebrow">HRB FAST · AUDIT PEMBATALAN</div>
    <h2 id="hrb-cancel-title">Batalkan Pengajuan BBM</h2></div>
    <button type="button" className="btn outline" onClick={()=>{if(!working){setCancelId('');setCancelReason('');setError('')}}} disabled={working}>Tutup</button>
   </div>
   <form onSubmit={e=>{e.preventDefault();void cancelRequest(r)}}>
    <div className="modal-body">
     <p><strong>{r.unit_label}</strong> · {r.station_label}</p>
     <p className="approval-caption">Pemohon: {driverFullName(r)} · {literValue(r.current_liters)} L · Status saat ini: {stageLabel(r)}</p>
     <div className="info-note"><ClipboardList size={18}/><p>Voucher dinonaktifkan, riwayat tetap tersimpan. Stok tidak berubah.</p></div>
     <label className="form-field" style={{display:'grid',gap:8,marginTop:18}}>Alasan pembatalan (wajib, 5–500 karakter)
      <textarea value={cancelReason} onChange={e=>setCancelReason(e.target.value)} minLength={5} maxLength={500}
       required rows={4} disabled={working} placeholder="Tuliskan alasan pembatalan agar tercatat pada histori..."/>
     </label>
     {error&&<div className="error" role="alert" style={{marginTop:12}}>{error}</div>}
    </div>
    <div className="modal-footer">
     <button type="button" className="btn outline" disabled={working} onClick={()=>{setCancelId('');setCancelReason('');setError('')}}>Kembali</button>
     <button type="submit" className="btn primary" disabled={working||r.can_cancel!==true||cancelReason.trim().length<5||cancelReason.trim().length>500}
      style={{background:'#af493e',borderColor:'#af493e'}}>{working?'Memproses...':'Konfirmasi Pembatalan'}</button>
    </div>
   </form>
  </div>
 </div>)}
 </div>
}
